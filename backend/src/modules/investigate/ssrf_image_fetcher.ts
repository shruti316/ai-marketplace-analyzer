/**
 * SSRF-Hardened, Bounded Parallel Image Fetcher (Milestone 4.4 — Workstream E).
 *
 * Mitigates:
 * - IPv4/IPv6 private, loopback, link-local, CGNAT, and cloud metadata SSRF
 * - DNS rebinding TOCTOU (pins TCP socket lookup to pre-validated IP)
 * - Open redirect SSRF (manual redirect loop up to 3 hops, re-validating every hop)
 * - Non-standard schemes/ports (http/https on 80/443 only by default)
 * - Slowloris / stalled downloads (separate connect/header, read-idle, and total timeouts)
 * - MIME spoofing & decompression bombs (magic-byte format + 10MB + 40MP header bounds)
 */

import crypto from 'crypto';
import dns from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';

export interface SafeFetchOptions {
  allowTestLoopbackFixtures?: boolean;
  connectTimeoutMs?: number;
  readIdleTimeoutMs?: number;
  totalTimeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  maxConcurrency?: number;
  globalWallBudgetMs?: number;
  existingHashes?: Set<string>;
}

export interface SafeImageFetchOutcome {
  url: string;
  ok: boolean;
  buffer?: Buffer;
  sha256?: string;
  detectedFormat?: string;
  dimensions?: [number, number];
  deduplicated?: boolean;
  ssrfBlocked?: boolean;
  failureReason?: string;
  durationMs: number;
}

export interface FetchBatchMetrics {
  attempted: number;
  succeeded: number;
  failed: number;
  deduplicated: number;
  ssrf_blocked: number;
  duration_ms: number;
}

const ALLOWED_MIME_RE = /^image\/(?:jpeg|jpg|png|webp|bmp|tiff|x-ms-bmp)(?:\s*;|$)/i;

/** Returns true if an IPv4/IPv6 address belongs to loopback, private, link-local, CGNAT, or reserved blocks. */
export function isBlockedIpAddress(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];

  if (clean.startsWith('::ffff:')) {
    const mapped = clean.slice(7);
    if (net.isIPv4(mapped)) return isBlockedIpAddress(mapped);
  }

  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a >= 224) return true; // multicast & reserved 224.0.0.0+
    return false;
  }

  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // fc00::/7 ULA
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (clean.startsWith('ff')) return true; // ff00::/8 multicast
    if (clean.startsWith('2001:db8:')) return true; // documentation
    return false;
  }

  return true;
}

/** Validates decoded magic-byte image container and header dimensions before handing off to Python. */
export function inspectImageBufferHeader(buf: Buffer): {
  valid: boolean;
  format?: string;
  dimensions?: [number, number];
  reason?: string;
} {
  if (!buf || buf.length < 12) {
    return { valid: false, reason: 'INVALID_IMAGE_FORMAT:EMPTY_OR_SHORT' };
  }

  // Reject disguised text/HTML/SVG/JSON payloads explicitly
  const headAscii = buf.subarray(0, Math.min(256, buf.length)).toString('utf8').trimStart().toLowerCase();
  if (
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<svg') ||
    headAscii.startsWith('<?xml') ||
    headAscii.startsWith('{')
  ) {
    return { valid: false, reason: 'INVALID_IMAGE_FORMAT:TEXT_OR_MARKUP_DISGUISED' };
  }

  let format: string | undefined;
  let dims: [number, number] | undefined;

  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf.length >= 24) {
    format = 'PNG';
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    dims = [w, h];
  } else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    format = 'JPEG';
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1];
      offset += 2;
      if (marker === 0xd8 || marker === 0xd9) continue;
      if (offset + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(offset);
      if (segLen < 2) break;
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)) {
        if (offset + 7 <= buf.length) {
          const h = buf.readUInt16BE(offset + 3);
          const w = buf.readUInt16BE(offset + 5);
          dims = [w, h];
        }
        break;
      }
      offset += segLen;
    }
  } else if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    format = 'WEBP';
  } else if (buf[0] === 0x42 && buf[1] === 0x4d) {
    format = 'BMP';
    if (buf.length >= 26) {
      const w = Math.abs(buf.readInt32LE(18));
      const h = Math.abs(buf.readInt32LE(22));
      dims = [w, h];
    }
  } else if ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
             (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a)) {
    format = 'TIFF';
  }

  if (!format) {
    return { valid: false, reason: 'INVALID_IMAGE_FORMAT:UNKNOWN_MAGIC_BYTES' };
  }

  if (dims) {
    const [w, h] = dims;
    if (w <= 0 || h <= 0 || w * h > 40_000_000 || Math.max(w, h) > 10_000) {
      return {
        valid: false,
        format,
        dimensions: dims,
        reason: `DECOMPRESSION_BOMB_OR_OVERSIZED:${w}x${h}`,
      };
    }
  }

  return { valid: true, format, dimensions: dims };
}

async function resolveSafeTarget(
  rawUrl: string,
  allowTestLoopbackFixtures: boolean
): Promise<{ url: URL; pinnedIp: string; family: 4 | 6 }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('INVALID_URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`DISALLOWED_SCHEME:${parsed.protocol}`);
  }

  const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
  const isLoopbackLiteral = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]' || parsed.hostname === '::1';
  if (!allowTestLoopbackFixtures && port !== 80 && port !== 443) {
    throw new Error(`DISALLOWED_PORT:${port}`);
  }
  if (allowTestLoopbackFixtures && !isLoopbackLiteral && port !== 80 && port !== 443) {
    throw new Error(`DISALLOWED_PORT:${port}`);
  }

  const hostBare = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(hostBare)) {
    const blocked = isBlockedIpAddress(hostBare);
    const isTestLoopback = allowTestLoopbackFixtures && (hostBare === '127.0.0.1' || hostBare === '::1');
    if (blocked && !isTestLoopback) {
      throw new Error(`SSRF_BLOCKED_PRIVATE_IP:${hostBare}`);
    }
    return { url: parsed, pinnedIp: hostBare, family: net.isIPv6(hostBare) ? 6 : 4 };
  }

  const records = await dns.promises.lookup(hostBare, { all: true });
  if (!records || records.length === 0) {
    throw new Error('DNS_RESOLUTION_EMPTY');
  }
  for (const rec of records) {
    const isTestLoopback = allowTestLoopbackFixtures && (rec.address === '127.0.0.1' || rec.address === '::1');
    if (isBlockedIpAddress(rec.address) && !isTestLoopback) {
      throw new Error(`SSRF_BLOCKED_PRIVATE_IP:${rec.address}`);
    }
  }
  const chosen = records[0];
  return {
    url: parsed,
    pinnedIp: chosen.address,
    family: chosen.family === 6 ? 6 : 4,
  };
}

function fetchSingleHopPinned(
  target: { url: URL; pinnedIp: string; family: 4 | 6 },
  opts: Required<Pick<SafeFetchOptions, 'connectTimeoutMs' | 'readIdleTimeoutMs' | 'totalTimeoutMs' | 'maxBytes'>>
): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body?: Buffer }> {
  return new Promise((resolve, reject) => {
    const client = target.url.protocol === 'https:' ? https : http;
    let settled = false;
    const finish = (err?: Error, val?: { statusCode: number; headers: http.IncomingHttpHeaders; body?: Buffer }) => {
      if (settled) return;
      settled = true;
      clearTimeout(totalTimer);
      clearTimeout(connectTimer);
      if (idleTimer) clearTimeout(idleTimer);
      if (err) reject(err);
      else resolve(val!);
    };

    let idleTimer: NodeJS.Timeout | null = null;
    const req = client.request(
      {
        protocol: target.url.protocol,
        hostname: target.url.hostname,
        port: target.url.port ? Number(target.url.port) : target.url.protocol === 'https:' ? 443 : 80,
        path: `${target.url.pathname}${target.url.search}`,
        method: 'GET',
        lookup: (_hostname, lookupOpts, cb) => {
          if (lookupOpts && (lookupOpts as any).all) {
            (cb as any)(null, [{ address: target.pinnedIp, family: target.family }]);
          } else {
            cb(null, target.pinnedIp, target.family);
          }
        },
        headers: {
          Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8',
          'User-Agent': 'TrustSphere-ImageVerifier/4.4',
        },
      },
      (res) => {
        clearTimeout(connectTimer);
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400) {
          res.resume();
          finish(undefined, { statusCode: status, headers: res.headers });
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          finish(new Error(`HTTP_${status}`));
          return;
        }

        const ctype = String(res.headers['content-type'] || '');
        if (ctype && !ALLOWED_MIME_RE.test(ctype)) {
          res.destroy();
          finish(new Error(`INVALID_IMAGE_FORMAT:MIME_${ctype.split(';')[0].trim()}`));
          return;
        }

        const clen = Number(res.headers['content-length'] || 0);
        if (clen > opts.maxBytes) {
          res.destroy();
          finish(new Error(`COMPRESSED_PAYLOAD_TOO_LARGE:${clen}`));
          return;
        }

        const chunks: Buffer[] = [];
        let received = 0;
        const resetIdle = () => {
          if (idleTimer) clearTimeout(idleTimer);
          idleTimer = setTimeout(() => {
            req.destroy();
            finish(new Error('FETCH_READ_IDLE_TIMEOUT'));
          }, opts.readIdleTimeoutMs);
        };
        resetIdle();

        res.on('data', (chunk: Buffer) => {
          resetIdle();
          received += chunk.length;
          if (received > opts.maxBytes) {
            req.destroy();
            finish(new Error(`COMPRESSED_PAYLOAD_TOO_LARGE:${received}`));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          finish(undefined, { statusCode: status, headers: res.headers, body: Buffer.concat(chunks) });
        });
        res.on('error', (err) => finish(err));
      }
    );

    const connectTimer = setTimeout(() => {
      req.destroy();
      finish(new Error('FETCH_CONNECT_TIMEOUT'));
    }, opts.connectTimeoutMs);

    const totalTimer = setTimeout(() => {
      req.destroy();
      finish(new Error('FETCH_TOTAL_TIMEOUT'));
    }, opts.totalTimeoutMs);

    req.on('error', (err) => finish(err));
    req.end();
  });
}

export async function safeFetchSingleImage(
  rawUrl: string,
  options: SafeFetchOptions = {}
): Promise<SafeImageFetchOutcome> {
  const t0 = Date.now();
  const allowLoopback = Boolean(options.allowTestLoopbackFixtures);
  const maxRedirects = options.maxRedirects ?? 3;
  const reqOpts = {
    connectTimeoutMs: options.connectTimeoutMs ?? 3000,
    readIdleTimeoutMs: options.readIdleTimeoutMs ?? 3000,
    totalTimeoutMs: options.totalTimeoutMs ?? 6000,
    maxBytes: options.maxBytes ?? 10 * 1024 * 1024,
  };

  let currentUrl = rawUrl;
  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const target = await resolveSafeTarget(currentUrl, allowLoopback);
      const resp = await fetchSingleHopPinned(target, reqOpts);

      if (resp.statusCode >= 300 && resp.statusCode < 400) {
        const loc = resp.headers.location;
        if (!loc || hop === maxRedirects) {
          throw new Error(hop === maxRedirects ? 'TOO_MANY_REDIRECTS' : 'MISSING_REDIRECT_LOCATION');
        }
        currentUrl = new URL(String(loc), target.url).toString();
        continue;
      }

      const body = resp.body!;
      const headerInfo = inspectImageBufferHeader(body);
      if (!headerInfo.valid) {
        throw new Error(headerInfo.reason || 'INVALID_IMAGE_FORMAT');
      }

      const sha256 = crypto.createHash('sha256').update(body).digest('hex');
      if (options.existingHashes) {
        if (options.existingHashes.has(sha256)) {
          return {
            url: rawUrl,
            ok: true,
            sha256,
            detectedFormat: headerInfo.format,
            dimensions: headerInfo.dimensions,
            deduplicated: true,
            durationMs: Date.now() - t0,
          };
        }
        options.existingHashes.add(sha256);
      }

      return {
        url: rawUrl,
        ok: true,
        buffer: body,
        sha256,
        detectedFormat: headerInfo.format,
        dimensions: headerInfo.dimensions,
        deduplicated: false,
        durationMs: Date.now() - t0,
      };
    }
    throw new Error('TOO_MANY_REDIRECTS');
  } catch (err: any) {
    const msg = String(err?.message || 'FETCH_ERROR');
    const ssrf = msg.startsWith('SSRF_BLOCKED') || msg.startsWith('DISALLOWED_') || msg === 'TOO_MANY_REDIRECTS';
    return {
      url: rawUrl,
      ok: false,
      ssrfBlocked: ssrf,
      failureReason: msg.startsWith('HTTP_') || msg.startsWith('SSRF_') || msg.startsWith('DISALLOWED_') || msg.startsWith('INVALID_IMAGE') || msg.startsWith('COMPRESSED_PAYLOAD') || msg.startsWith('DECOMPRESSION_BOMB') || msg.startsWith('FETCH_')
        ? msg
        : `FETCH_ERROR:${msg}`,
      durationMs: Date.now() - t0,
    };
  }
}

export async function safeFetchImageBatch(
  urls: string[],
  options: SafeFetchOptions = {}
): Promise<{ outcomes: SafeImageFetchOutcome[]; metrics: FetchBatchMetrics }> {
  const t0 = Date.now();
  const concurrency = Math.max(1, options.maxConcurrency ?? 3);
  const globalBudget = options.globalWallBudgetMs ?? 8000;
  const deadline = t0 + globalBudget;

  const outcomes: SafeImageFetchOutcome[] = new Array(urls.length);
  let nextIdx = 0;

  const worker = async () => {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= urls.length) return;
      const remaining = deadline - Date.now();
      if (remaining <= 150) {
        outcomes[idx] = {
          url: urls[idx],
          ok: false,
          failureReason: 'FETCH_GLOBAL_BUDGET_EXCEEDED',
          durationMs: 0,
        };
        continue;
      }
      outcomes[idx] = await safeFetchSingleImage(urls[idx], {
        ...options,
        totalTimeoutMs: Math.min(options.totalTimeoutMs ?? 6000, remaining),
      });
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, urls.length)) }, () => worker()));

  const metrics: FetchBatchMetrics = {
    attempted: urls.length,
    succeeded: outcomes.filter((o) => o?.ok && !o.deduplicated).length,
    failed: outcomes.filter((o) => !o?.ok).length,
    deduplicated: outcomes.filter((o) => Boolean(o?.deduplicated)).length,
    ssrf_blocked: outcomes.filter((o) => Boolean(o?.ssrfBlocked)).length,
    duration_ms: Date.now() - t0,
  };
  return { outcomes, metrics };
}
