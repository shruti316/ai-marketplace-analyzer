/**
 * Neural Packaging OCR Service (Milestone 4.3 — Workstreams A, B, C, E).
 *
 * Bridges TrustSphere backend orchestrator to the cross-platform Python RapidOCR ONNX Runtime
 * (with Windows WinRT OCR fallback) and Indian Statutory Label Extractor.
 *
 * Guarantees:
 * - Never fabricates missing text or statutory values.
 * - Never runs packaging OCR indiscriminately when all candidate images are ordinary product photos.
 * - Explicit failure state on download failures, timeouts, or engine unavailability.
 * - Strict Zero-Penalty invariant and counterfeit_probability = null.
 */

import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { AdmissionControlError, mlWorkerAdmission } from './ml_worker_admission';
import { FetchBatchMetrics, safeFetchImageBatch, SafeFetchOptions } from './ssrf_image_fetcher';

export type PackagingIdentificationStatus =
  | 'PACKAGING_IMAGE_FOUND'
  | 'NO_PACKAGING_IMAGE'
  | 'PACKAGING_IMAGE_UNCERTAIN'
  | 'IMAGE_DOWNLOAD_FAILED';

export interface OcrBoundingLine {
  line_id?: string;
  text: string;
  confidence: number;
  bbox: [number, number, number, number];
  polygon: number[][];
  norm_bbox?: [number, number, number, number];
  norm_polygon?: number[][];
  script_detected?: string;
}

export interface PackagingCandidateInput {
  image_path?: string;
  image_base64?: string;
  image_url?: string;
  image_source: 'LISTING_MAIN_IMAGE' | 'MARKETPLACE_GALLERY' | 'USER_SUPPLIED_PACKAGING' | 'USER_SUPPLIED_IMAGE' | 'LOCAL_FILE';
  acquisition_timestamp?: string;
  download_failed?: boolean;
  failure_reason?: string;
  explicit_packaging_evidence?: boolean;
}

export interface StatutoryFieldEvidence {
  field_name: string;
  applicable_for_category: boolean;
  raw_extracted_text: string | null;
  normalized_value: string | null;
  currency: string | null;
  source_image_sha256: string;
  ocr_engine: string;
  ocr_model_version: string;
  confidence: number;
  bounding_box: number[] | null;
  validation_status:
    | 'EXTRACTED_AND_FORMAT_VALIDATED'
    | 'EXTRACTED_UNVERIFIED_FORMAT'
    | 'AMBIGUOUS_MULTIPLE_CANDIDATES'
    | 'INVALID_VALUE'
    | 'NOT_VISIBLE_ON_IMAGE'
    | 'UNREADABLE_LOW_CONFIDENCE'
    | 'NOT_APPLICABLE_FOR_CATEGORY';
  extraction_timestamp: string;
  candidate_values?: string[] | null;
  calibrated_confidence?: number | null;
  reliability_band?: string;
  validation_notes?: string[] | null;
  source_image_url?: string | null;
  source_candidate_index?: number | null;
  orientation_recovered_deg?: number;
  preprocessing_applied?: string[];
}

export interface OCREngineProvenance {
  ocr_engine: string;
  ocr_model_version: string;
  inference_status: string;
  fallback_applied: boolean;
  fallback_reason: string | null;
  execution_time_ms: number;
  orientation_recovered_deg: number;
  preprocessing_applied: string[];
  supported_scripts: string[];
  winrt_installed_languages?: string[] | null;
  stage_timings_ms?: Record<string, number> | null;
  confidence_calibrated?: boolean;
  confidence_calibration_status?: string;
}

export interface BarcodeFindingItem {
  code: string;
  symbology: string;
  is_qr: boolean;
  ean13_checksum_valid: boolean | null;
  checksum_valid: boolean | null;
  polygon?: number[][];
  bbox?: [number, number, number, number] | null;
  norm_bbox?: [number, number, number, number] | null;
}

export interface BarcodeFindings {
  status: 'DETECTED' | 'NONE_DETECTED' | 'UNASSESSED' | string;
  counts: {
    total: number;
    barcodes: number;
    qr_codes: number;
    ean13_valid: number;
    ean13_invalid: number;
  };
  items: BarcodeFindingItem[];
  image_dimensions?: [number, number] | null;
  real_photo_validation_status?: string;
  zero_penalty_applied: boolean;
  reason?: string;
}

export interface PackagingOCRResult {
  contract_version?: string;
  packaging_identification_status: PackagingIdentificationStatus;
  compliance_status: string;
  admission_status?: 'EXECUTED' | 'BUSY' | 'TIMEOUT' | 'MODEL_UNAVAILABLE';
  worker_queue_wait_ms?: number;
  candidates_inspected_count: number;
  deduplicated_candidates_count?: number;
  packaging_images_count: number;
  ocr_executed_count: number;
  zero_penalty_applied: boolean;
  counterfeit_probability: null;
  primary_packaging_image: {
    image_source: string;
    image_url: string | null;
    dimensions: number[] | null;
    sha256: string | null;
    acquisition_timestamp: string;
    download_status: string;
    failure_reason?: string | null;
  } | null;
  ocr_engine_provenance: OCREngineProvenance | null;
  raw_ocr_text: string | null;
  statutory_fields_extracted_count: number;
  sku_or_model?: string | null;
  fields: Record<string, StatutoryFieldEvidence>;
  barcode_findings?: BarcodeFindings | null;
  per_image_results: any[];
  calibration_metadata?: {
    calibrated: boolean;
    status: string;
    calibrator_type: string | null;
    ece_reference: number | null;
  };
  fetch_metrics?: FetchBatchMetrics | null;
  worker_rss_mb?: number | null;
  legal_disclaimer: string;
  timestamp: string;
}

export interface InspectPackagingOptions {
  category?: string;
  engine?: 'auto' | 'rapidocr' | 'winrt' | 'force_fail';
  lang?: 'auto' | 'en' | 'hi' | 'mixed';
  timeoutMs?: number;
  maxOcrCandidates?: number;
}

export class NeuralOCRService {
  private static resolvePythonPath(): string {
    const candidates = [
      path.resolve(process.cwd(), '.venv/Scripts/python.exe'),
      path.resolve(process.cwd(), '../.venv/Scripts/python.exe'),
      path.resolve(__dirname, '../../../../.venv/Scripts/python.exe'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return 'python';
  }

  private static resolveScriptPath(): string {
    const candidates = [
      path.resolve(process.cwd(), 'src/ocr/packaging_ocr_service.py'),
      path.resolve(process.cwd(), '../src/ocr/packaging_ocr_service.py'),
      path.resolve(__dirname, '../../../../src/ocr/packaging_ocr_service.py'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return path.resolve(process.cwd(), 'src/ocr/packaging_ocr_service.py');
  }

  /**
   * Downloads candidate remote URLs securely using SSRF-hardened bounded parallel fetcher
   * with magic-byte & decompression-bomb guards plus SHA-256 deduplication.
   */
  public async prepareUrlCandidatesDetailed(
    urls: string[],
    sourceType: 'LISTING_MAIN_IMAGE' | 'MARKETPLACE_GALLERY' = 'MARKETPLACE_GALLERY',
    maxFetch: number = 5,
    fetchOptions: SafeFetchOptions = {}
  ): Promise<{ candidates: PackagingCandidateInput[]; fetch_metrics: FetchBatchMetrics }> {
    const cleanUrls = urls.filter((u) => typeof u === 'string' && u.trim().length > 0).slice(0, maxFetch);
    const { outcomes, metrics } = await safeFetchImageBatch(cleanUrls, fetchOptions);
    const ts = new Date().toISOString();
    const out: PackagingCandidateInput[] = [];

    for (const oc of outcomes) {
      if (!oc.ok) {
        out.push({
          image_url: oc.url,
          image_source: sourceType,
          acquisition_timestamp: ts,
          download_failed: true,
          failure_reason: oc.failureReason || 'FETCH_ERROR',
        });
        continue;
      }
      if (oc.deduplicated || !oc.buffer) {
        continue;
      }
      out.push({
        image_url: oc.url,
        image_base64: oc.buffer.toString('base64'),
        image_source: sourceType,
        acquisition_timestamp: ts,
        download_failed: false,
      });
    }
    return { candidates: out, fetch_metrics: metrics };
  }

  public async prepareUrlCandidates(
    urls: string[],
    sourceType: 'LISTING_MAIN_IMAGE' | 'MARKETPLACE_GALLERY' = 'MARKETPLACE_GALLERY',
    maxFetch: number = 5,
    fetchOptions: SafeFetchOptions = {}
  ): Promise<PackagingCandidateInput[]> {
    const { candidates } = await this.prepareUrlCandidatesDetailed(urls, sourceType, maxFetch, fetchOptions);
    return candidates;
  }

  private workerProc: ChildProcessWithoutNullStreams | null = null;
  private workerReady: boolean = false;
  private workerWarmed: boolean = false;
  private workerReadyWaiters: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];
  private workerPending: Map<string, { resolve: (res: PackagingOCRResult) => void; reject: (err: Error) => void }> = new Map();
  private workerStdoutBuf: string = '';
  private workerReqSeq: number = 0;
  private workerIdleTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Shuts down the persistent warm OCR Python worker if running.
   */
  public shutdownWorker(): void {
    if (this.workerIdleTimer) {
      clearTimeout(this.workerIdleTimer);
      this.workerIdleTimer = null;
    }
    if (this.workerProc) {
      try {
        this.workerProc.stdin?.destroy();
        this.workerProc.stdout?.destroy();
        this.workerProc.stderr?.destroy();
        this.workerProc.kill('SIGTERM');
      } catch {
        // best effort
      }
      this.workerProc = null;
      this.workerReady = false;
      this.workerWarmed = false;
    }
  }

  private scheduleWorkerIdleShutdown(): void {
    if (this.workerIdleTimer) clearTimeout(this.workerIdleTimer);
    if (this.workerPending.size > 0 || !this.workerProc) return;
    this.workerIdleTimer = setTimeout(() => {
      if (this.workerPending.size === 0) {
        this.shutdownWorker();
      }
    }, 15000);
    this.workerIdleTimer.unref();
  }

  private unrefWorkerHandles(): void {
    if (!this.workerProc) return;
    try {
      this.workerProc.unref();
      (this.workerProc.stdin as any)?.unref?.();
      (this.workerProc.stdout as any)?.unref?.();
      (this.workerProc.stderr as any)?.unref?.();
    } catch {
      // best effort
    }
  }

  private ensureWarmWorker(initTimeoutMs: number = 18000): Promise<void> {
    if (this.workerProc && this.workerReady) {
      return Promise.resolve();
    }

    if (!this.workerProc) {
      const pythonPath = NeuralOCRService.resolvePythonPath();
      const scriptPath = NeuralOCRService.resolveScriptPath();
      const proc = spawn(pythonPath, [scriptPath, '--worker'], {
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.workerProc = proc;
      this.workerReady = false;
      this.workerStdoutBuf = '';

      proc.stdout.on('data', (chunk) => {
        this.workerStdoutBuf += chunk.toString('utf-8');
        let idx = this.workerStdoutBuf.indexOf('\n');
        while (idx !== -1) {
          const line = this.workerStdoutBuf.slice(0, idx).trim();
          this.workerStdoutBuf = this.workerStdoutBuf.slice(idx + 1);
          idx = this.workerStdoutBuf.indexOf('\n');
          if (!line) continue;
          try {
            const msg = JSON.parse(line);
            if (msg.worker_ready) {
              this.workerReady = true;
              const waiters = this.workerReadyWaiters.splice(0);
              waiters.forEach((w) => w.resolve());
              continue;
            }
            if (msg.id && this.workerPending.has(msg.id)) {
              const handler = this.workerPending.get(msg.id)!;
              this.workerPending.delete(msg.id);
              if (this.workerPending.size === 0) {
                this.unrefWorkerHandles();
                this.scheduleWorkerIdleShutdown();
              }
              if (msg.ok && msg.result) {
                handler.resolve(msg.result as PackagingOCRResult);
              } else {
                handler.reject(new Error(msg.error || 'WORKER_INFERENCE_ERROR'));
              }
            }
          } catch {
            // ignore non-JSON diagnostic noise
          }
        }
      });

      proc.on('error', (err) => {
        const waiters = this.workerReadyWaiters.splice(0);
        waiters.forEach((w) => w.reject(new Error(`SPAWN_ERROR: ${err.message}`)));
        this.workerPending.forEach((p) => p.reject(new Error(`SPAWN_ERROR: ${err.message}`)));
        this.workerPending.clear();
        this.workerProc = null;
        this.workerReady = false;
      });

      proc.on('close', (code) => {
        const waiters = this.workerReadyWaiters.splice(0);
        waiters.forEach((w) => w.reject(new Error(`PYTHON_WORKER_EXIT_${code}`)));
        this.workerPending.forEach((p) => p.reject(new Error(`PYTHON_WORKER_EXIT_${code}`)));
        this.workerPending.clear();
        if (this.workerProc === proc) {
          this.workerProc = null;
          this.workerReady = false;
        }
      });

      this.unrefWorkerHandles();
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.shutdownWorker();
        reject(new Error(`CIRCUIT_BREAKER_TIMEOUT: OCR worker cold initialization exceeded ${initTimeoutMs}ms`));
      }, initTimeoutMs);
      this.workerReadyWaiters.push({
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
    });
  }

  /**
   * Executes the full Packaging Identification -> OCR -> Statutory Extraction pipeline
   * guarded by single-worker admission control, warm worker reuse, and separate cold-init vs warm budgets.
   */
  public async inspectPackaging(
    candidates: PackagingCandidateInput[],
    options: InspectPackagingOptions = {}
  ): Promise<PackagingOCRResult> {
    if (!candidates || candidates.length === 0) {
      return this.buildFailureFallback('NO_CANDIDATE_IMAGES_PROVIDED', 'NO_PACKAGING_IMAGE', 'EXECUTED', 0);
    }

    const activeCount = candidates.filter((c) => !c.download_failed).length;
    const boundedCandidates = Math.min(options.maxOcrCandidates ?? 3, Math.max(1, activeCount));
    const warmBudgetMs = options.timeoutMs ?? Math.min(45000, 12000 + boundedCandidates * 8500);
    const effectiveBudgetMs =
      options.timeoutMs === undefined && !this.workerWarmed
        ? Math.min(45000, warmBudgetMs + 12000)
        : warmBudgetMs;

    let lease = null;
    try {
      lease = await mlWorkerAdmission.acquire('OCR');
      const res =
        options.timeoutMs !== undefined && options.timeoutMs < 100
          ? await this.executePythonPipeline(candidates, options, options.timeoutMs)
          : await this.executeWarmWorkerPipeline(candidates, options, effectiveBudgetMs);
      res.admission_status =
        res.ocr_engine_provenance?.inference_status === 'OCR_ENGINE_UNAVAILABLE'
          ? 'MODEL_UNAVAILABLE'
          : 'EXECUTED';
      res.worker_queue_wait_ms = lease.queueWaitMs;
      return res;
    } catch (err: any) {
      if (err instanceof AdmissionControlError) {
        return this.buildFailureFallback(
          err.message,
          err.code === 'BUSY' ? 'OCR_BUSY' : 'OCR_TIMEOUT',
          err.code,
          err.queueWaitMs
        );
      }
      const msg = String(err?.message || 'OCR_PIPELINE_FAILED');
      const isTimeout = msg.includes('CIRCUIT_BREAKER_TIMEOUT');
      const isUnavailable = msg.includes('SPAWN_ERROR') || msg.includes('ENOENT') || msg.includes('MODEL_UNAVAILABLE');
      return this.buildFailureFallback(
        msg,
        isTimeout ? 'OCR_TIMEOUT' : isUnavailable ? 'OCR_ENGINE_UNAVAILABLE' : 'OCR_FAILED',
        isTimeout ? 'TIMEOUT' : isUnavailable ? 'MODEL_UNAVAILABLE' : 'EXECUTED',
        lease?.queueWaitMs ?? 0
      );
    } finally {
      lease?.release();
    }
  }

  private async executeWarmWorkerPipeline(
    candidates: PackagingCandidateInput[],
    options: InspectPackagingOptions,
    inferenceBudgetMs: number
  ): Promise<PackagingOCRResult> {
    try {
      await this.ensureWarmWorker(18000);
    } catch {
      // Fall back to one-shot spawn with separated init + inference budget if persistent worker fails
      return this.executePythonPipeline(candidates, options, inferenceBudgetMs);
    }

    if (!this.workerProc || !this.workerReady) {
      return this.executePythonPipeline(candidates, options, inferenceBudgetMs);
    }

    const reqId = `ocr_${++this.workerReqSeq}_${Date.now()}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.workerPending.delete(reqId);
        this.shutdownWorker();
        reject(new Error(`CIRCUIT_BREAKER_TIMEOUT: Packaging OCR exceeded ${inferenceBudgetMs}ms threshold`));
      }, inferenceBudgetMs);

      this.workerPending.set(reqId, {
        resolve: (res) => {
          clearTimeout(timer);
          this.workerWarmed = true;
          resolve(res);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      const payload = JSON.stringify({
        id: reqId,
        candidates,
        category: options.category,
        engine: options.engine || 'auto',
        lang: options.lang || 'auto',
        maxOcrCandidates: options.maxOcrCandidates || 3,
      });
      this.workerProc!.stdin.write(payload + '\n', 'utf-8');
    });
  }

  private executePythonPipeline(
    candidates: PackagingCandidateInput[],
    options: InspectPackagingOptions,
    timeoutMs: number
  ): Promise<PackagingOCRResult> {
    return new Promise((resolve, reject) => {
      let timedOut = false;
      const tempJsonPath = path.join(
        os.tmpdir(),
        `ts_ocr_cands_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.json`
      );

      fs.writeFileSync(tempJsonPath, JSON.stringify(candidates), 'utf-8');

      const cleanup = () => {
        if (fs.existsSync(tempJsonPath)) {
          try {
            fs.unlinkSync(tempJsonPath);
          } catch {
            // best effort
          }
        }
      };

      const pythonPath = NeuralOCRService.resolvePythonPath();
      const scriptPath = NeuralOCRService.resolveScriptPath();
      const args = [scriptPath, '--images-json', tempJsonPath];
      if (options.category) args.push('--category', options.category);
      if (options.engine) args.push('--engine', options.engine);
      if (options.lang) args.push('--lang', options.lang);
      if (options.maxOcrCandidates) args.push('--max-ocr-candidates', String(options.maxOcrCandidates));

      const child = spawn(pythonPath, args, { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
      const timer = setTimeout(() => {
        timedOut = true;
        cleanup();
        child.kill('SIGTERM');
        reject(new Error(`CIRCUIT_BREAKER_TIMEOUT: Packaging OCR exceeded ${timeoutMs}ms threshold`));
      }, timeoutMs);

      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf-8');
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf-8');
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        cleanup();
        reject(new Error(`SPAWN_ERROR: ${err.message}`));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        cleanup();
        if (timedOut) return;
        if (code !== 0) {
          reject(new Error(`PYTHON_EXIT_${code}: ${stderr.trim()}`));
          return;
        }
        try {
          const parsed = JSON.parse(stdout);
          resolve(parsed as PackagingOCRResult);
        } catch (e: any) {
          reject(new Error(`JSON_PARSE_ERROR: ${e.message}`));
        }
      });
    });
  }

  public buildFailureFallback(
    reason: string,
    status: string = 'OCR_FAILED',
    admissionStatus: 'EXECUTED' | 'BUSY' | 'TIMEOUT' | 'MODEL_UNAVAILABLE' = 'MODEL_UNAVAILABLE',
    queueWaitMs: number = 0
  ): PackagingOCRResult {
    const ts = new Date().toISOString();
    const isNoPkg = status === 'NO_PACKAGING_IMAGE';
    return {
      contract_version: '4.4.0-ocr-v1',
      packaging_identification_status: isNoPkg ? 'NO_PACKAGING_IMAGE' : 'PACKAGING_IMAGE_UNCERTAIN',
      compliance_status: isNoPkg ? 'NO_PACKAGING_TEXT_DETECTED' : status,
      admission_status: isNoPkg ? 'EXECUTED' : admissionStatus,
      worker_queue_wait_ms: queueWaitMs,
      candidates_inspected_count: 0,
      deduplicated_candidates_count: 0,
      packaging_images_count: 0,
      ocr_executed_count: 0,
      zero_penalty_applied: true,
      counterfeit_probability: null,
      primary_packaging_image: null,
      ocr_engine_provenance: {
        ocr_engine: 'OCR_UNAVAILABLE',
        ocr_model_version: 'none',
        inference_status: status,
        fallback_applied: true,
        fallback_reason: reason,
        execution_time_ms: 0,
        orientation_recovered_deg: 0,
        preprocessing_applied: [],
        supported_scripts: [],
        confidence_calibrated: false,
        confidence_calibration_status: 'UNCALIBRATED_FEASIBILITY_INSUFFICIENT',
      },
      raw_ocr_text: null,
      statutory_fields_extracted_count: 0,
      sku_or_model: null,
      fields: {},
      per_image_results: [],
      calibration_metadata: {
        calibrated: false,
        status: 'UNCALIBRATED_FEASIBILITY_INSUFFICIENT',
        calibrator_type: null,
        ece_reference: null,
      },
      legal_disclaimer:
        'OCR service unavailable or no packaging image found. Missing fields or OCR failures do NOT impose trust-score penalties and never imply counterfeit.',
      timestamp: ts,
    };
  }
}

export interface ListingPackagingConflicts {
  mrp_status: 'MATCH' | 'MISMATCH_LOWER_PACK_MRP' | 'MISMATCH_HIGHER_PACK_MRP' | 'AMBIGUOUS_OCR_MRP' | 'UNVERIFIABLE';
  mrp_matches_listing_claimed_mrp: boolean | null;
  observed_price_exceeds_printed_mrp: boolean | null;
  mrp_high_confidence?: boolean;
  mrp_read_confidence?: number | null;
  net_quantity_status: 'MATCH' | 'MISMATCH' | 'UNVERIFIABLE';
  brand_relation_status: 'DIRECT_NAME_MATCH' | 'MARKETER_ENTITY_PRESENT_UNVERIFIED' | 'UNVERIFIABLE';
  manufacturer_matches_listing_brand: boolean | null;
  expiry_status: 'WITHIN_SHELF_LIFE' | 'EXPIRED_ON_PACK_DATE' | 'UNVERIFIABLE';
  field_statuses?: {
    mrp: 'ASSESSED' | 'UNASSESSED';
    selling_vs_mrp: 'ASSESSED' | 'UNASSESSED';
    net_quantity: 'ASSESSED' | 'UNASSESSED';
    brand: 'ASSESSED' | 'UNASSESSED';
    expiry: 'ASSESSED' | 'UNASSESSED';
  };
  zero_penalty_applied?: boolean;
  conflicts_count: number;
  summary_notes: string[];
}

function normalizeUnitValue(raw?: string | null): { value: number; baseUnit: 'g' | 'ml' | 'n' } | null {
  if (!raw) return null;
  const m = raw.match(/(\d+(?:\.\d+)?)\s*(kg|g|gm|gms|grams?|mg|ltr|l|ml|n|pcs|units?|pack)\b/i);
  if (!m) return null;
  const num = parseFloat(m[1]);
  const u = m[2].toLowerCase();
  if (Number.isNaN(num) || num <= 0) return null;
  if (u === 'kg') return { value: num * 1000, baseUnit: 'g' };
  if (u === 'mg') return { value: num / 1000, baseUnit: 'g' };
  if (u.startsWith('g')) return { value: num, baseUnit: 'g' };
  if (u === 'l' || u === 'ltr') return { value: num * 1000, baseUnit: 'ml' };
  if (u === 'ml') return { value: num, baseUnit: 'ml' };
  return { value: num, baseUnit: 'n' };
}

function parseValidatedDateMs(raw?: string | null): number | null {
  if (!raw) return null;
  const s = raw.trim().toUpperCase();
  const months: Record<string, number> = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
  const mNamed = s.match(/^(\d{1,2})\s+([A-Z]{3,9})\s+(\d{2,4})$/);
  if (mNamed && mNamed[2].slice(0, 3) in months) {
    const yr = Number(mNamed[3]) + (mNamed[3].length === 2 ? 2000 : 0);
    return Date.UTC(yr, months[mNamed[2].slice(0, 3)], Number(mNamed[1]));
  }
  const mFull = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (mFull) {
    const yr = Number(mFull[3]) + (mFull[3].length === 2 ? 2000 : 0);
    return Date.UTC(yr, Number(mFull[2]) - 1, Number(mFull[1]));
  }
  return null;
}

/**
 * Evaluates listing claims against extracted packaging OCR evidence strictly as neutral
 * factual discrepancies (never implies counterfeiting, legal non-compliance, or trust penalty).
 */
export function evaluateListingPackagingConflicts(params: {
  title: string;
  brand: string;
  listingMrp: number | null;
  observedPrice: number | null;
  specs?: Record<string, string>;
  ocrResult: PackagingOCRResult;
  referenceTimestampIso?: string;
}): ListingPackagingConflicts {
  const f = params.ocrResult.fields || {};
  const notes: string[] = [];
  let conflicts = 0;

  // 1. MRP & price comparison (never guess on AMBIGUOUS_MULTIPLE_CANDIDATES; warn only on high-confidence MRP)
  const mrpField = f.mrp;
  let mrpStatus: ListingPackagingConflicts['mrp_status'] = 'UNVERIFIABLE';
  let mrpMatches: boolean | null = null;
  let priceExceeds: boolean | null = null;

  const rawMrpConf =
    typeof mrpField?.calibrated_confidence === 'number'
      ? mrpField.calibrated_confidence
      : typeof mrpField?.confidence === 'number'
      ? mrpField.confidence
      : null;
  const isHighConfMrp =
    Boolean(mrpField) &&
    mrpField?.validation_status === 'EXTRACTED_AND_FORMAT_VALIDATED' &&
    (mrpField?.reliability_band === 'HIGH_CORROBORATED' || (rawMrpConf !== null && rawMrpConf >= 0.85));

  if (mrpField?.validation_status === 'AMBIGUOUS_MULTIPLE_CANDIDATES') {
    mrpStatus = 'AMBIGUOUS_OCR_MRP';
    notes.push(`Multiple competing prices detected on packaging (${(mrpField.candidate_values || []).join(', ')}); manual verification recommended.`);
  } else {
    const ocrMrpNum = mrpField?.normalized_value ? parseFloat(mrpField.normalized_value.replace(/[^0-9.]/g, '')) : NaN;
    if (!Number.isNaN(ocrMrpNum) && ocrMrpNum > 0 && isHighConfMrp) {
      if (params.listingMrp !== null && params.listingMrp > 0) {
        const tol = Math.max(2, params.listingMrp * 0.02);
        if (Math.abs(ocrMrpNum - params.listingMrp) <= tol) {
          mrpStatus = 'MATCH';
          mrpMatches = true;
        } else if (ocrMrpNum < params.listingMrp) {
          mrpStatus = 'MISMATCH_LOWER_PACK_MRP';
          mrpMatches = false;
          conflicts += 1;
          notes.push(`Printed packaging MRP (₹${ocrMrpNum.toFixed(2)}) is lower than listing claimed MRP (₹${params.listingMrp.toFixed(2)}).`);
        } else {
          mrpStatus = 'MISMATCH_HIGHER_PACK_MRP';
          mrpMatches = false;
          conflicts += 1;
          notes.push(`Printed packaging MRP (₹${ocrMrpNum.toFixed(2)}) differs from listing claimed MRP (₹${params.listingMrp.toFixed(2)}).`);
        }
      }
      if (params.observedPrice !== null && params.observedPrice > 0) {
        // Strict check (no 2% tolerance) for selling price above high-confidence printed MRP
        priceExceeds = Number(params.observedPrice.toFixed(2)) > Number(ocrMrpNum.toFixed(2));
        if (priceExceeds) {
          conflicts += 1;
          notes.push(`Observed selling price (₹${params.observedPrice.toFixed(2)}) exceeds printed packaging MRP (₹${ocrMrpNum.toFixed(2)}).`);
        }
      }
    }
  }

  // 2. Unit-normalized net quantity check
  let netQtyStatus: ListingPackagingConflicts['net_quantity_status'] = 'UNVERIFIABLE';
  const packQty = normalizeUnitValue(f.net_quantity?.normalized_value);
  const specText = [params.title, ...Object.values(params.specs || {})].join(' ');
  const listQty = normalizeUnitValue(specText);
  if (packQty && listQty && packQty.baseUnit === listQty.baseUnit) {
    if (Math.abs(packQty.value - listQty.value) <= Math.max(1, packQty.value * 0.02)) {
      netQtyStatus = 'MATCH';
    } else {
      netQtyStatus = 'MISMATCH';
      conflicts += 1;
      notes.push(`Net quantity mismatch between listing (${listQty.value}${listQty.baseUnit}) and packaging (${packQty.value}${packQty.baseUnit}).`);
    }
  }

  // 3. Conservative brand vs corporate manufacturer check
  const mfgNorm = f.manufacturer?.normalized_value || null;
  const importerNorm = f.importer?.normalized_value || null;
  const entityText = `${mfgNorm || ''} ${importerNorm || ''}`.trim();
  let brandStatus: ListingPackagingConflicts['brand_relation_status'] = 'UNVERIFIABLE';
  let brandMatchesMfg: boolean | null = null;
  if (params.brand && params.brand.toLowerCase() !== 'generic' && entityText.length > 0) {
    if (entityText.toLowerCase().includes(params.brand.toLowerCase())) {
      brandStatus = 'DIRECT_NAME_MATCH';
      brandMatchesMfg = true;
    } else {
      brandStatus = 'MARKETER_ENTITY_PRESENT_UNVERIFIED';
      brandMatchesMfg = false;
      notes.push(`Packaging names "${entityText}" cleanly; brand "${params.brand}" may use a licensed/contract manufacturer (observational note only).`);
    }
  }

  // 4. Expiry vs acquisition date check (only when format validated with full day/month/year)
  let expiryStatus: ListingPackagingConflicts['expiry_status'] = 'UNVERIFIABLE';
  const expField = f.expiry_or_best_before;
  if (expField?.validation_status === 'EXTRACTED_AND_FORMAT_VALIDATED' && expField.normalized_value) {
    const expMs = parseValidatedDateMs(expField.normalized_value);
    const refMs = Date.parse(params.referenceTimestampIso || params.ocrResult.timestamp || new Date().toISOString());
    if (expMs !== null && !Number.isNaN(refMs)) {
      if (expMs < refMs - 86_400_000) {
        expiryStatus = 'EXPIRED_ON_PACK_DATE';
        conflicts += 1;
        notes.push(`Recognized packaging expiry date (${expField.normalized_value}) precedes capture date; verify batch freshness visually.`);
      } else {
        expiryStatus = 'WITHIN_SHELF_LIFE';
      }
    }
  }

  return {
    mrp_status: mrpStatus,
    mrp_matches_listing_claimed_mrp: mrpMatches,
    observed_price_exceeds_printed_mrp: priceExceeds,
    mrp_high_confidence: isHighConfMrp,
    mrp_read_confidence: rawMrpConf !== null ? Number(rawMrpConf.toFixed(4)) : null,
    net_quantity_status: netQtyStatus,
    brand_relation_status: brandStatus,
    manufacturer_matches_listing_brand: brandMatchesMfg,
    expiry_status: expiryStatus,
    field_statuses: {
      mrp: mrpMatches !== null ? 'ASSESSED' : 'UNASSESSED',
      selling_vs_mrp: priceExceeds !== null ? 'ASSESSED' : 'UNASSESSED',
      net_quantity: netQtyStatus !== 'UNVERIFIABLE' ? 'ASSESSED' : 'UNASSESSED',
      brand: brandStatus !== 'UNVERIFIABLE' ? 'ASSESSED' : 'UNASSESSED',
      expiry: expiryStatus !== 'UNVERIFIABLE' ? 'ASSESSED' : 'UNASSESSED',
    },
    zero_penalty_applied: true,
    conflicts_count: conflicts,
    summary_notes: notes,
  };
}

export const neuralOcrService = new NeuralOCRService();
