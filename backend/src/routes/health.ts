import fs from 'node:fs';
import path from 'node:path';
import { Router, Request, Response } from 'express';
import { checkDatabaseHealth } from '../config/database';

const router = Router();
const processStartTime = Date.now();

function resolveRepoFile(relPath: string): boolean {
  const candidates = [
    path.resolve(process.cwd(), relPath),
    path.resolve(process.cwd(), '..', relPath),
    path.resolve(__dirname, '../../..', relPath),
  ];
  return candidates.some((p) => fs.existsSync(p));
}

/**
 * Detailed Health Check Endpoint
 * Returns service status, uptime, and database connectivity.
 * Architectural Invariant: Never leaks database credentials, internal hosts, or SQL error stacks.
 */
router.get('/health', async (_req: Request, res: Response) => {
  const timestamp = new Date().toISOString();
  const uptimeSeconds = Math.round((Date.now() - processStartTime) / 10) / 100;

  let dbStatus = 'disconnected';
  let latencyMs: number | undefined;

  try {
    const probe = await checkDatabaseHealth();
    if (probe.healthy) {
      dbStatus = 'connected';
      latencyMs = probe.latencyMs;
      // Retain detailed operational telemetry in protected server-side logs
      console.info(`[HEALTH CHECK] Database connected successfully (latency: ${probe.latencyMs}ms)`);
    } else {
      console.warn(`[HEALTH CHECK WARNING] Database probe returned unhealthy: ${probe.error || 'unknown error'}`);
    }
  } catch (err: unknown) {
    dbStatus = 'disconnected';
    console.error('[HEALTH CHECK ERROR] Database connectivity check failed:', err instanceof Error ? err.message : err);
  }

  const isHealthy = dbStatus === 'connected';
  const statusCode = isHealthy ? 200 : 503;

  const clipModelPresent = resolveRepoFile('models/clip_onnx/clip_vision_int8.onnx') && resolveRepoFile('src/cv/clip_onnx_inference.py');
  const ocrModelPresent = resolveRepoFile('src/ocr/packaging_ocr_service.py') && resolveRepoFile('models/rapidocr/languages/english/rec.onnx');
  const nlpLexiconReady = resolveRepoFile('backend/src/modules/investigate/review_nlp_engine.ts') || resolveRepoFile('src/modules/investigate/review_nlp_engine.ts') || resolveRepoFile('dist/modules/investigate/review_nlp_engine.js');

  // Minimal public response: confirms operational status without leaking internal cluster latency or database metadata
  res.status(statusCode).json({
    status: isHealthy ? 'healthy' : 'degraded',
    service: 'ai-marketplace-trust-backend',
    version: '1.0.0',
    timestamp,
    uptimeSeconds,
    database: {
      status: dbStatus
    },
    ai_services: {
      nlp_absa: nlpLexiconReady ? 'active_lexicon' : 'unavailable',
      muril_neural_heads: 'untrained_quarantined',
      vision_clip: clipModelPresent ? 'ready_onnx_int8' : 'unavailable',
      packaging_ocr: ocrModelPresent ? 'ready_rapidocr' : 'unavailable',
    },
  });
});

/**
 * Kubernetes / Container Readiness Probe
 * Returns 200 only when the application is fully ready to accept database-backed traffic.
 */
router.get('/ready', async (_req: Request, res: Response) => {
  try {
    const probe = await checkDatabaseHealth();
    if (probe.healthy) {
      res.status(200).json({ status: 'ready', ready: true });
      return;
    }
  } catch {
    // Falls through to 503
  }

  res.status(503).json({ status: 'not_ready', ready: false });
});

/**
 * Kubernetes / Process Liveness Probe
 * Returns 200 to indicate the Node.js event loop is alive.
 */
router.get('/live', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'alive' });
});

export const healthRoutes = router;
