// Vercel Serverless Function Proxy — Security Hardened Network Boundary
// Enforces method whitelisting, SSRF/path-traversal protection, header sanitization,
// payload size limits (10MB), and origin standardization for TrustSphere backend communication.

import https from 'https';
import http from 'http';

export const config = {
  api: {
    bodyParser: false, // Stream request body directly to enforce custom size caps
  },
};

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);
const MAX_PAYLOAD_BYTES = 10 * 1024 * 1024; // 10 Megabytes max (supports image OCR uploads)
const TIMEOUT_MS = 75000; // 75 seconds for Render free tier cold starts

/**
 * Resolves and validates the backend target host.
 * Strictly requires BACKEND_HOST in production; supports VITE_API_BASE_URL for local testing.
 * Removes any unsafe hardcoded defaults.
 */
export function resolveBackendHost() {
  const raw = (process.env.BACKEND_HOST || process.env.VITE_API_BASE_URL || '').trim();
  if (!raw) {
    return null;
  }
  // Sanitize: strip http://, https://, and any trailing slashes or paths
  return raw.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim() || null;
}

export default function handler(req, res) {
  // 1. Method Validation
  if (!ALLOWED_METHODS.has(req.method)) {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Allow', Array.from(ALLOWED_METHODS).join(', '));
    return res.end(
      JSON.stringify({
        status: 'error',
        code: 'METHOD_NOT_ALLOWED',
        message: `HTTP method ${req.method} is not permitted.`,
      })
    );
  }

  // 2. Validate Backend Target Host Configuration
  const backendHost = resolveBackendHost();
  if (!backendHost) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    return res.end(
      JSON.stringify({
        status: 'error',
        code: 'BACKEND_HOST_NOT_CONFIGURED',
        message:
          'The BACKEND_HOST environment variable is not configured. Please configure BACKEND_HOST in your Vercel Project Settings (e.g. ai-marketplace-backend.onrender.com).',
      })
    );
  }

  // 3. Request Size Validation (Content-Length Header Check)
  const declaredLength = parseInt(req.headers['content-length'] || '0', 10);
  if (declaredLength > MAX_PAYLOAD_BYTES) {
    res.statusCode = 413;
    res.setHeader('Content-Type', 'application/json');
    return res.end(
      JSON.stringify({
        status: 'error',
        code: 'PAYLOAD_TOO_LARGE',
        message: `Request payload (${declaredLength} bytes) exceeds maximum limit of ${MAX_PAYLOAD_BYTES} bytes (10MB).`,
      })
    );
  }

  // 4. Path Validation and Anti-SSRF / Anti-Traversal Guards
  let subPath = req.query.path || '';
  if (Array.isArray(subPath)) {
    subPath = subPath.join('/');
  }

  // Reject null bytes, backslashes, double slashes, and directory traversal
  if (
    subPath.includes('\0') ||
    subPath.includes('..') ||
    subPath.includes('\\') ||
    subPath.includes('//')
  ) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json');
    return res.end(
      JSON.stringify({
        status: 'error',
        code: 'INVALID_PATH',
        message: 'Path traversal or malformed URL path rejected.',
      })
    );
  }

  const cleanPath = subPath.replace(/^\/+/, '');

  // 5. Whitelist permitted API route prefixes
  // Explicitly permits:
  // - Versioned API routes: /v1/*
  // - Ingestion routes: /ingest and /v1/ingest (used by Chrome Extension & web UI)
  // - Operational health & diagnostic probes: /health, /ready, /live
  const isPermittedRoute =
    cleanPath === 'v1' ||
    cleanPath.startsWith('v1/') ||
    cleanPath === 'ingest' ||
    cleanPath.startsWith('ingest/') ||
    cleanPath === 'health' ||
    cleanPath.startsWith('health/') ||
    cleanPath === 'ready' ||
    cleanPath.startsWith('ready/') ||
    cleanPath === 'live' ||
    cleanPath.startsWith('live/');

  if (!isPermittedRoute) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    return res.end(
      JSON.stringify({
        status: 'error',
        code: 'ROUTE_NOT_FOUND',
        message: `Route /api/${cleanPath} is not recognized by TrustSphere API.`,
      })
    );
  }

  // 6. Construct Upstream URL & Query Parameters
  const urlObj = new URL(req.url, 'http://localhost');
  urlObj.searchParams.delete('path'); // Remove Vercel rewrite parameter
  const qs = urlObj.searchParams.toString();

  let upstreamPath = `/api/${cleanPath}`;
  if (cleanPath === 'live' || cleanPath.startsWith('live/')) {
    upstreamPath = `/${cleanPath}`;
  } else if (cleanPath === 'ready' || cleanPath.startsWith('ready/')) {
    upstreamPath = `/${cleanPath}`;
  } else if (cleanPath === 'health' || cleanPath.startsWith('health/')) {
    upstreamPath = `/${cleanPath}`;
  }
  const targetPath = `${upstreamPath}${qs ? '?' + qs : ''}`;

  // 7. Header Sanitization and Hop-by-Hop Filtering
  const hopByHopHeaders = new Set([
    'host',
    'connection',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
    'content-length', // Node request calculates this for the pipe stream
  ]);

  const forwardHeaders = {};
  for (const [key, val] of Object.entries(req.headers)) {
    const lk = key.toLowerCase();
    if (hopByHopHeaders.has(lk) || lk.startsWith('x-vercel-')) {
      continue;
    }
    forwardHeaders[key] = val;
  }

  // Standardize Origin and Host to target host
  forwardHeaders.origin = 'https://ai-marketplace-analyzer.vercel.app';
  forwardHeaders.host = backendHost;

  const isLocalHost = backendHost.startsWith('localhost') || backendHost.startsWith('127.0.0.1');
  const [hostname, portStr] = backendHost.split(':');
  const port = portStr ? parseInt(portStr, 10) : (isLocalHost ? 5000 : 443);
  const transport = (isLocalHost && port !== 443) ? http : https;

  const requestOptions = {
    hostname,
    port,
    path: targetPath,
    method: req.method,
    headers: forwardHeaders,
    timeout: TIMEOUT_MS,
  };

  // 8. Upstream Proxy Execution with Active Streaming Byte Counter
  let totalBytesReceived = 0;
  let isAborted = false;

  const proxyReq = transport.request(requestOptions, (proxyRes) => {
    res.statusCode = proxyRes.statusCode || 200;

    for (const [key, val] of Object.entries(proxyRes.headers)) {
      if (!val) continue;
      const lk = key.toLowerCase();
      // Forward all response headers except hop-by-hop or conflicting CORS headers
      if (!lk.startsWith('access-control-') && lk !== 'connection' && lk !== 'transfer-encoding') {
        res.setHeader(key, val);
      }
    }

    proxyRes.pipe(res);
  });

  proxyReq.on('timeout', () => {
    isAborted = true;
    proxyReq.destroy();
    if (!res.headersSent) {
      res.statusCode = 504;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          status: 'error',
          code: 'GATEWAY_TIMEOUT',
          message: 'The backend server took longer than 75s to respond (possible cold start). Please retry.',
        })
      );
    }
  });

  proxyReq.on('error', (err) => {
    if (!res.headersSent && !isAborted) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          status: 'error',
          code: 'BAD_GATEWAY',
          message: 'Unable to reach TrustSphere backend service: ' + err.message,
        })
      );
    }
  });

  // Track chunked body size during piping to prevent unbounded stream abuse
  req.on('data', (chunk) => {
    totalBytesReceived += chunk.length;
    if (totalBytesReceived > MAX_PAYLOAD_BYTES) {
      isAborted = true;
      req.destroy();
      proxyReq.destroy();
      if (!res.headersSent) {
        res.statusCode = 413;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            status: 'error',
            code: 'PAYLOAD_TOO_LARGE',
            message: `Stream exceeded maximum payload size of ${MAX_PAYLOAD_BYTES} bytes (10MB).`,
          })
        );
      }
    }
  });

  req.pipe(proxyReq);
}
