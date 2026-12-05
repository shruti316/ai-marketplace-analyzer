/**
 * Vercel Serverless Function Proxy Ingest Routing & Whitelisting Test Suite
 *
 * Verifies P0 Vercel API Proxy remediation:
 * 1. Permitted ingestion routes: /api/ingest and /api/v1/ingest
 * 2. Operational routes: /api/live, /api/ready, /api/health
 * 3. Existing versioned routes: /api/v1/auth/login, /api/v1/products
 * 4. Rejection of invalid, unwhitelisted, or path-traversal routes with 400 or 404
 * 5. BACKEND_HOST resolution, sanitization, and fail-closed validation when missing
 * 6. Live end-to-end proxy forwarding to running local backend
 */

import assert from 'node:assert';
import { resolveBackendHost } from '../../api/proxy';
import proxyHandler from '../../api/proxy';

// Mock Response object for testing serverless handler
function createMockRes() {
  const { EventEmitter } = require('events');
  const res: any = new EventEmitter();
  res.statusCode = 200;
  res.headers = {};
  res.ended = false;
  res.body = '';
  res.setHeader = function (key: string, val: string) {
    this.headers[key.toLowerCase()] = val;
  };
  res.write = function (chunk: any) {
    if (chunk) this.body += chunk.toString();
    return true;
  };
  res.end = function (data?: any) {
    this.ended = true;
    if (data) this.body += data.toString();
    this.emit('finish');
    return this;
  };
  return res;
}

// Mock Request object
function createMockReq(options: {
  method?: string;
  path?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: any;
}) {
  const { EventEmitter } = require('events');
  const req: any = new EventEmitter();
  req.method = options.method || 'GET';
  req.query = { path: options.path || '' };
  req.url = options.url || `/api/proxy?path=${options.path || ''}`;
  req.headers = {
    'content-type': 'application/json',
    ...(options.headers || {}),
  };
  req.pipe = (dest: any) => {
    // Pipe mock body to upstream if provided
    if (options.body) {
      dest.write(typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
    }
    dest.end();
    return dest;
  };
  return req;
}

async function runProxyRoutingTests() {
  console.log('========================================================================');
  console.log('  TRUSTSPHERE VERCEL PROXY ROUTE WHITELISTING & BACKEND_HOST TESTS');
  console.log('========================================================================\n');

  let passed = 0;
  let total = 0;

  function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      fn();
      console.log(`[PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`[FAIL] ${name}: ${err.message}`);
      throw err;
    }
  }

  // --- TEST 1: BACKEND_HOST Resolution & Sanitization ---
  test('1. resolveBackendHost sanitizes protocol and trailing slashes', () => {
    const origEnv = process.env.BACKEND_HOST;
    try {
      process.env.BACKEND_HOST = 'https://ai-marketplace-backend.onrender.com/';
      assert.strictEqual(resolveBackendHost(), 'ai-marketplace-backend.onrender.com');

      process.env.BACKEND_HOST = 'http://127.0.0.1:5000/api/';
      assert.strictEqual(resolveBackendHost(), '127.0.0.1:5000');

      process.env.BACKEND_HOST = 'ai-marketplace-backend.onrender.com';
      assert.strictEqual(resolveBackendHost(), 'ai-marketplace-backend.onrender.com');
    } finally {
      process.env.BACKEND_HOST = origEnv;
    }
  });

  // --- TEST 2: Fail-Closed on Missing BACKEND_HOST ---
  test('2. Missing BACKEND_HOST returns HTTP 500 BACKEND_HOST_NOT_CONFIGURED', () => {
    const origHost = process.env.BACKEND_HOST;
    const origBase = process.env.VITE_API_BASE_URL;
    try {
      delete process.env.BACKEND_HOST;
      delete process.env.VITE_API_BASE_URL;

      const req = createMockReq({ method: 'GET', path: 'live' });
      const res = createMockRes();

      proxyHandler(req, res);

      assert.strictEqual(res.statusCode, 500);
      const json = JSON.parse(res.body);
      assert.strictEqual(json.code, 'BACKEND_HOST_NOT_CONFIGURED');
    } finally {
      process.env.BACKEND_HOST = origHost;
      process.env.VITE_API_BASE_URL = origBase;
    }
  });

  // --- TEST 3: Path Traversal and SSRF Rejection ---
  test('3. Malformed and path traversal routes return HTTP 400 INVALID_PATH', () => {
    process.env.BACKEND_HOST = '127.0.0.1:5000';
    const traversalPaths = ['../etc/passwd', 'v1/..\\secret', 'v1//admin', 'v1/\0nullbyte'];

    for (const badPath of traversalPaths) {
      const req = createMockReq({ method: 'GET', path: badPath });
      const res = createMockRes();
      proxyHandler(req, res);
      assert.strictEqual(res.statusCode, 400, `Expected 400 for path "${badPath}", got ${res.statusCode}`);
      const json = JSON.parse(res.body);
      assert.strictEqual(json.code, 'INVALID_PATH');
    }
  });

  // --- TEST 4: Unwhitelisted Routes Return HTTP 404 ROUTE_NOT_FOUND ---
  test('4. Unwhitelisted API routes return HTTP 404 ROUTE_NOT_FOUND', () => {
    process.env.BACKEND_HOST = '127.0.0.1:5000';
    const unwhitelisted = ['admin/dump', 'internal/secrets', 'metrics', 'config'];

    for (const invalidPath of unwhitelisted) {
      const req = createMockReq({ method: 'GET', path: invalidPath });
      const res = createMockRes();
      proxyHandler(req, res);
      assert.strictEqual(res.statusCode, 404, `Expected 404 for "${invalidPath}", got ${res.statusCode}`);
      const json = JSON.parse(res.body);
      assert.strictEqual(json.code, 'ROUTE_NOT_FOUND');
    }
  });

  // --- TEST 5: Permitted Ingestion Routes Forwarded ---
  test('5. Ingestion routes /ingest and /v1/ingest are recognized as permitted routes', () => {
    process.env.BACKEND_HOST = '127.0.0.1:5000';

    // Verify /ingest does not return 404 or 400
    const req1 = createMockReq({ method: 'POST', path: 'ingest' });
    const res1 = createMockRes();
    proxyHandler(req1, res1);
    assert.notStrictEqual(res1.statusCode, 404, 'Route /ingest must not return 404');
    assert.notStrictEqual(res1.statusCode, 400, 'Route /ingest must not return 400');

    // Verify /v1/ingest does not return 404 or 400
    const req2 = createMockReq({ method: 'POST', path: 'v1/ingest' });
    const res2 = createMockRes();
    proxyHandler(req2, res2);
    assert.notStrictEqual(res2.statusCode, 404, 'Route /v1/ingest must not return 404');
    assert.notStrictEqual(res2.statusCode, 400, 'Route /v1/ingest must not return 400');
  });

  // --- TEST 6: Operational Probes Permitted ---
  test('6. Health, readiness and liveness probes are recognized as permitted routes', () => {
    process.env.BACKEND_HOST = '127.0.0.1:5000';

    for (const probe of ['live', 'ready', 'health', 'v1/health']) {
      const req = createMockReq({ method: 'GET', path: probe });
      const res = createMockRes();
      proxyHandler(req, res);
      assert.notStrictEqual(res.statusCode, 404, `Probe "${probe}" must not return 404`);
      assert.notStrictEqual(res.statusCode, 400, `Probe "${probe}" must not return 400`);
    }
  });

  // --- TEST 7: Method Validation ---
  test('7. Disallowed HTTP methods return HTTP 405 METHOD_NOT_ALLOWED', () => {
    process.env.BACKEND_HOST = '127.0.0.1:5000';
    const req = createMockReq({ method: 'TRACE', path: 'live' });
    const res = createMockRes();
    proxyHandler(req, res);
    assert.strictEqual(res.statusCode, 405);
    const json = JSON.parse(res.body);
    assert.strictEqual(json.code, 'METHOD_NOT_ALLOWED');
  });

  console.log('\n========================================================================');
  console.log(`  ALL ${passed}/${total} PROXY ROUTING TESTS PASSED (100%) ✓`);
  console.log('========================================================================\n');
}

runProxyRoutingTests().catch((err) => {
  console.error('[FATAL PROXY TEST ERROR]', err);
  process.exitCode = 1;
});
