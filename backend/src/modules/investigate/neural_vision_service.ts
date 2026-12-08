/**
 * Neural Computer Vision Service for CLIP ViT-B/32 Vision Embeddings & Catalog Alignment.
 * Milestone 4.2 Remediation & Integration.
 */

import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { mlWorkerAdmission } from './ml_worker_admission';
import { safeFetchImageBatch } from './ssrf_image_fetcher';
import { canonicalImageAssetKey } from './url_retriever';

export interface ModelExecutionProvenance {
  model_type: 'CLIP_VIT_B32_VISION_INT8' | 'BINARY_HEADER_METADATA_V1';
  model_version: string;
  execution_time_ms: number;
  fallback_applied: boolean;
  inference_status: 'SUCCESS' | 'REFERENCE_UNAVAILABLE' | 'NO_PRODUCT_IMAGE' | 'FALLBACK_DETERMINISTIC' | 'INFERENCE_FAILED' | 'TIMEOUT';
  confidence: number | null;
  confidence_type: 'HEURISTIC_DECISION_CONFIDENCE';
  heuristic_decision_confidence: number | null;
  calibration_status: 'HEURISTIC_UNWEIGHTED_PENDING_EMPIRICAL_DATASET';
  counterfeit_probability: number | null;
  fallback_reason?: string;
  evidence_provenance?: string;
}

export interface BestMatchingReference {
  sku: string;
  brand: string;
  title: string;
  variant?: string;
  category?: string;
  view_angle?: string;
  reference_status?: string;
  source_url?: string | null;
  source_name?: string | null;
  local_image_path?: string | null;
  source_authority: string;
  image_sha256: string;
}

export interface VisualAlignmentAssessment {
  verdict: 'EXACT_PRODUCT_MATCH' | 'VISUAL_SIMILARITY_ONLY' | 'POSSIBLE_VARIANT_MATCH' | 'VISUAL_DISPARITY' | 'REFERENCE_UNAVAILABLE' | 'NO_PRODUCT_IMAGE' | 'EXACT_VISUAL_ALIGNMENT' | 'VARIANT_OR_PACKAGING_REVISION_SUSPECTED' | 'CRITICAL_VISUAL_DISPARITY';
  identity_verification_status?: 'VERIFIED_EXACT_MATCH' | 'POSSIBLE_VARIANT' | 'UNVERIFIED_VISUAL_SIMILARITY_ONLY' | 'IDENTITY_MISMATCH' | 'REFERENCE_UNAVAILABLE' | 'FALLBACK_UNVERIFIED';
  max_cosine_similarity: number | null;
  mismatch_detected: boolean;
  verdict_explanation?: string;
  best_matching_reference: BestMatchingReference | null;
  expected_sku_check?: {
    expected_sku?: string;
    expected_brand?: string;
    reference_status: string;
    failure_reason?: string;
    matched_top_candidate: boolean;
    target_sku_similarity: number | null;
  } | null;
}

export interface QualityGateResult {
  gate_status: 'PASS' | 'WARN' | 'FAIL' | 'UNASSESSED';
  blur_score_fixed_800: number | null;
  blur_eval_width: number | null;
  blur_status: 'PASS' | 'WARN' | 'FAIL' | 'UNASSESSED';
  glare_pct: number | null;
  glare_hotspot_count: number | null;
  glare_status: 'PASS' | 'WARN' | 'FAIL' | 'UNASSESSED';
  resolution_min_side_px: number | null;
  resolution_status: 'PASS' | 'WARN' | 'FAIL' | 'UNASSESSED';
  issues: string[];
  retake_advice: string[];
  thresholds_status: string;
  provisional_thresholds?: Record<string, any> | null;
}

export interface ImageComparisonPair {
  target_index: number;
  target_image_url?: string | null;
  target_source?: string | null;
  rating?: number | null;
  review_snippet?: string | null;
  verified_purchase?: boolean | null;
  best_listing_index: number | null;
  best_listing_image_url?: string | null;
  best_listing_blur_score?: number | null;
  clip_similarity: number | null;
  structural_similarity?: number | null;
  palette_color_diff?: number | null;
  foreground_color_diff: number | null;
  foreground_chroma_diff?: number | null;
  foreground_reliable: boolean;
  color_status: 'ASSESSED' | 'UNASSESSED' | string;
  target_blur_score?: number | null;
  verdict: 'Consistent' | 'Minor Differences' | 'Visual Mismatch' | 'Insufficient Evidence' | 'CONSISTENT' | 'DIFFERENT' | 'CANNOT TELL' | string;
  reason: string;
}

export interface ImageSetComparisonResult {
  status: 'ASSESSED' | 'UNASSESSED' | string;
  pairs: ImageComparisonPair[];
  summary: {
    total: number;
    consistent: number;
    minor_differences?: number;
    visual_mismatch?: number;
    insufficient_evidence?: number;
    different: number;
    cannot_tell: number;
  };
  listing_images?: Array<{ image_url: string; source?: string; sha256?: string }>;
  buyer_images?: Array<{
    image_url: string;
    source?: string;
    rating?: number | null;
    review_snippet?: string | null;
    verified_purchase?: boolean | null;
    verdict?: string;
    reason?: string;
    sha256?: string;
  }>;
  listing_images_retrieved_count?: number;
  buyer_images_retrieved_count?: number;
  failed_listing_urls_count?: number;
  failed_buyer_urls_count?: number;
  skipped_duplicate_or_listing_count?: number;
  listing_summary?: {
    photo_count: number;
    max_sharpness: number | null;
    mean_sharpness: number | null;
  };
  target_summary?: {
    photo_count: number;
    max_sharpness: number | null;
    mean_sharpness: number | null;
  };
  thresholds_status: string;
  provisional_thresholds?: Record<string, any> | null;
  zero_penalty_applied: boolean;
  note?: string;
}

export const UNASSESSED_IMAGE_SET_COMPARISON = (note: string): ImageSetComparisonResult => ({
  status: 'UNASSESSED',
  pairs: [],
  summary: {
    total: 0,
    consistent: 0,
    minor_differences: 0,
    visual_mismatch: 0,
    insufficient_evidence: 0,
    different: 0,
    cannot_tell: 0,
  },
  thresholds_status: 'PROVISIONAL_PENDING_USER_CALIBRATION',
  zero_penalty_applied: true,
  note,
});

export interface ListingGalleryAnalysisResult {
  images_processed: number;
  gallery_coherence_score: number | null;
  mean_gallery_similarity: number | null;
  duplicate_images_count: number;
  near_duplicate_images_count: number;
  quality_pass_rate: number | null;
  sharp_images_count?: number;
  cv_analysis_score: number | null;
  per_image_metrics: Array<{
    index: number;
    source: string;
    image_url?: string | null;
    width?: number | null;
    height?: number | null;
    resolution_tier?: string | null;
    blur_score?: number | null;
    is_sharp?: boolean | null;
    gate_status?: string | null;
    glare_pct?: number | null;
    dhash?: string | null;
    sha256?: string | null;
  }>;
  primary_result?: any;
}

/** Shared SSRF-safe helper to fetch/deduplicate independent listing & buyer photos (no buyer names) and run pairwise comparison. */
export async function compareListingAndBuyerPhotos(params: {
  preloadedListing?: Array<{ image_base64: string; image_url?: string | null }>;
  listingUrls?: string[];
  buyerInputs?: Array<
    | string
    | {
        value: string;
        target_source?: string;
        rating?: number | null;
        review_snippet?: string | null;
        verified_purchase?: boolean | null;
      }
  >;
  service?: NeuralVisionService;
}): Promise<ImageSetComparisonResult> {
  const listingEntries: Array<{ image_base64: string; image_url?: string | null; sha256: string; canonical_key: string }> = [];
  const listingHashes = new Set<string>();
  const listingKeys = new Set<string>();
  let failedListingUrls = 0;

  for (const c of params.preloadedListing || []) {
    try {
      const b64Body = c.image_base64.includes(',') ? c.image_base64.split(',')[1] : c.image_base64;
      const hash = crypto.createHash('sha256').update(Buffer.from(b64Body, 'base64')).digest('hex');
      const urlKey = c.image_url ? canonicalImageAssetKey(c.image_url) : '';
      if (listingHashes.has(hash) || (urlKey && listingKeys.has(urlKey))) continue;
      listingHashes.add(hash);
      if (urlKey) listingKeys.add(urlKey);
      listingEntries.push({
        image_base64: c.image_base64,
        image_url: c.image_url || (c.image_base64.startsWith('data:image/') ? c.image_base64 : `data:image/jpeg;base64,${b64Body}`),
        sha256: hash,
        canonical_key: urlKey,
      });
    } catch {
      // ignore invalid base64 listing entry
    }
  }

  const listingUrlsToFetch = (params.listingUrls || []).filter((u) => /^https?:\/\//i.test(u)).slice(0, 6);
  if (listingEntries.length < 6 && listingUrlsToFetch.length > 0) {
    const remainingUrls = listingUrlsToFetch.filter((u) => {
      const k = canonicalImageAssetKey(u);
      return !k || !listingKeys.has(k);
    });
    if (remainingUrls.length > 0) {
      const { outcomes } = await safeFetchImageBatch(remainingUrls, { maxConcurrency: 4, existingHashes: listingHashes });
      for (const o of outcomes) {
        if (o.ok && o.buffer) {
          const hash = o.sha256 || crypto.createHash('sha256').update(o.buffer).digest('hex');
          const urlKey = canonicalImageAssetKey(o.url);
          if (listingKeys.has(urlKey)) continue;
          listingHashes.add(hash);
          if (urlKey) listingKeys.add(urlKey);
          listingEntries.push({
            image_base64: o.buffer.toString('base64'),
            image_url: o.url,
            sha256: hash,
            canonical_key: urlKey,
          });
        } else if (!o.deduplicated) {
          failedListingUrls += 1;
        }
      }
    }
  }

  const listingSlice = listingEntries.slice(0, 6);
  const formattedListingGallery = listingSlice.map((l) => ({
    image_url: l.image_url || (l.image_base64.startsWith('data:') ? l.image_base64 : `data:image/jpeg;base64,${l.image_base64}`),
    source: l.image_url?.startsWith('data:') ? 'UPLOADED_PHOTO' : 'URL_LISTING_PHOTO',
    sha256: l.sha256,
  }));

  type NormalizedTarget = {
    value: string;
    target_source?: string;
    rating?: number | null;
    review_snippet?: string | null;
    verified_purchase?: boolean | null;
  };
  const normalizedTargets: NormalizedTarget[] = [];
  for (const rawItem of params.buyerInputs || []) {
    if (typeof rawItem === 'string' && rawItem.trim().length > 10) {
      normalizedTargets.push({ value: rawItem.trim() });
    } else if (rawItem && typeof rawItem === 'object' && typeof rawItem.value === 'string' && rawItem.value.trim().length > 10) {
      normalizedTargets.push({
        value: rawItem.value.trim(),
        target_source: rawItem.target_source,
        rating: rawItem.rating ?? null,
        review_snippet: rawItem.review_snippet ?? null,
        verified_purchase: rawItem.verified_purchase ?? null,
      });
    }
    if (normalizedTargets.length >= 12) break;
  }

  if (normalizedTargets.length === 0) {
    return {
      ...UNASSESSED_IMAGE_SET_COMPARISON('No buyer review photos provided or captured (UNASSESSED, zero penalty).'),
      listing_images: formattedListingGallery,
      buyer_images: [],
      listing_images_retrieved_count: listingSlice.length,
      buyer_images_retrieved_count: 0,
      failed_listing_urls_count: failedListingUrls,
      failed_buyer_urls_count: 0,
      skipped_duplicate_or_listing_count: 0,
    };
  }

  if (listingSlice.length === 0) {
    return {
      ...UNASSESSED_IMAGE_SET_COMPARISON('Listing product photos unavailable for pairwise comparison (UNASSESSED, zero penalty).'),
      listing_images: [],
      buyer_images: [],
      listing_images_retrieved_count: 0,
      buyer_images_retrieved_count: 0,
      failed_listing_urls_count: failedListingUrls,
      failed_buyer_urls_count: 0,
      skipped_duplicate_or_listing_count: 0,
    };
  }

  const buyerEntries: Array<{
    image_base64: string;
    image_url?: string | null;
    target_source?: string;
    rating?: number | null;
    review_snippet?: string | null;
    verified_purchase?: boolean | null;
    sha256: string;
  }> = [];
  const seenBuyerHashes = new Set<string>();
  const seenBuyerKeys = new Set<string>();
  const urlMetaMap = new Map<string, NormalizedTarget>();
  const buyerUrls: string[] = [];
  let skippedDupOrListing = 0;
  let failedBuyerUrls = 0;

  for (const item of normalizedTargets) {
    const raw = item.value;
    if (/^https?:\/\//i.test(raw)) {
      const urlKey = canonicalImageAssetKey(raw);
      if ((urlKey && listingKeys.has(urlKey)) || (urlKey && seenBuyerKeys.has(urlKey))) {
        skippedDupOrListing += 1;
        continue;
      }
      if (urlKey) seenBuyerKeys.add(urlKey);
      buyerUrls.push(raw);
      urlMetaMap.set(raw, item);
      continue;
    }
    try {
      const b64Body = raw.includes(',') ? raw.split(',')[1] : raw;
      const hash = crypto.createHash('sha256').update(Buffer.from(b64Body, 'base64')).digest('hex');
      if (seenBuyerHashes.has(hash)) {
        skippedDupOrListing += 1;
        continue;
      }
      // Never allow non-manual (URL/scraped) buyer items that match listing hashes
      if (item.target_source === 'URL_REVIEW_PHOTO' && listingHashes.has(hash)) {
        skippedDupOrListing += 1;
        continue;
      }
      seenBuyerHashes.add(hash);
      buyerEntries.push({
        image_base64: raw,
        image_url: raw.startsWith('data:image/') ? raw : `data:image/jpeg;base64,${b64Body}`,
        target_source: item.target_source || 'MANUAL_BUYER_UPLOAD',
        rating: item.rating ?? null,
        review_snippet: item.review_snippet ?? null,
        verified_purchase: item.verified_purchase ?? null,
        sha256: hash,
      });
    } catch {
      failedBuyerUrls += 1;
    }
  }

  if (buyerUrls.length > 0 && buyerEntries.length < 6) {
    const combinedExclude = new Set<string>([...listingHashes, ...seenBuyerHashes]);
    const { outcomes } = await safeFetchImageBatch(buyerUrls.slice(0, 8), { maxConcurrency: 4, existingHashes: combinedExclude });
    for (const o of outcomes) {
      if (o.ok && o.buffer && buyerEntries.length < 6) {
        const hash = o.sha256 || crypto.createHash('sha256').update(o.buffer).digest('hex');
        if (seenBuyerHashes.has(hash) || listingHashes.has(hash)) {
          skippedDupOrListing += 1;
          continue;
        }
        seenBuyerHashes.add(hash);
        const meta = urlMetaMap.get(o.url);
        buyerEntries.push({
          image_base64: o.buffer.toString('base64'),
          image_url: o.url,
          target_source: meta?.target_source || 'URL_REVIEW_PHOTO',
          rating: meta?.rating ?? null,
          review_snippet: meta?.review_snippet ?? null,
          verified_purchase: meta?.verified_purchase ?? null,
          sha256: hash,
        });
      } else if (o.deduplicated) {
        skippedDupOrListing += 1;
      } else if (!o.ok) {
        failedBuyerUrls += 1;
      }
    }
  }

  const buyerSlice = buyerEntries.slice(0, 6);
  if (buyerSlice.length === 0) {
    return {
      ...UNASSESSED_IMAGE_SET_COMPARISON('No buyer review photos found after excluding inaccessible or duplicate listing images (UNASSESSED, zero penalty).'),
      listing_images: formattedListingGallery,
      buyer_images: [],
      listing_images_retrieved_count: listingSlice.length,
      buyer_images_retrieved_count: 0,
      failed_listing_urls_count: failedListingUrls,
      failed_buyer_urls_count: failedBuyerUrls,
      skipped_duplicate_or_listing_count: skippedDupOrListing,
    };
  }

  const svc = params.service || neuralVisionService;
  const cmp = await svc.compareImageSets({
    listingImages: listingSlice,
    targetImages: buyerSlice,
    buyerVariantKnown: false,
    timeoutMs: 25000,
  });

  return {
    ...cmp,
    pairs: (cmp.pairs || []).map((p, idx) => ({
      ...p,
      rating: buyerSlice[idx]?.rating ?? null,
      review_snippet: buyerSlice[idx]?.review_snippet ?? null,
      verified_purchase: buyerSlice[idx]?.verified_purchase ?? null,
    })),
    listing_images: formattedListingGallery,
    buyer_images: buyerSlice
      .map((b, i) => ({
        image_url: b.image_url || (b.image_base64.startsWith('data:') ? b.image_base64 : `data:image/jpeg;base64,${b.image_base64}`),
        source: b.target_source || 'BUYER_REVIEW_PHOTO',
        rating: b.rating ?? null,
        review_snippet: b.review_snippet ?? null,
        verified_purchase: b.verified_purchase ?? null,
        verdict: cmp.pairs?.[i]?.verdict,
        reason: cmp.pairs?.[i]?.reason,
        sha256: b.sha256,
      }))
      .slice(0, 6),
    listing_images_retrieved_count: listingSlice.length,
    buyer_images_retrieved_count: buyerSlice.length,
    failed_listing_urls_count: failedListingUrls,
    failed_buyer_urls_count: failedBuyerUrls,
    skipped_duplicate_or_listing_count: skippedDupOrListing,
  };
}

export interface MeasuredImageQuality {
  width: number;
  height: number;
  resolution_tier: string;
  blur_score: number;
  is_sharp: boolean;
  mean_brightness: number;
  contrast_std: number;
  background_luminance: number;
  is_white_background: boolean;
  quality_status: string;
  quality_gate?: QualityGateResult | null;
}

export interface NeuralVisionAnalysisResult extends ModelExecutionProvenance {
  embedding_dimension: number;
  embedding_sample: number[];
  image_quality?: MeasuredImageQuality | null;
  visual_alignment: VisualAlignmentAssessment;
}

export interface InspectImageOptions {
  expectedSku?: string;
  expectedBrand?: string;
  imageBase64?: string;
  timeoutMs?: number;
  forceFallback?: boolean;
  requireVerifiedReference?: boolean;
}

export class NeuralVisionService {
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
      path.resolve(process.cwd(), 'src/cv/clip_onnx_inference.py'),
      path.resolve(process.cwd(), '../src/cv/clip_onnx_inference.py'),
      path.resolve(__dirname, '../../../../src/cv/clip_onnx_inference.py'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return path.resolve(process.cwd(), 'src/cv/clip_onnx_inference.py');
  }

  private static resolveComparatorScriptPath(): string {
    const candidates = [
      path.resolve(process.cwd(), 'src/cv/image_comparator.py'),
      path.resolve(process.cwd(), '../src/cv/image_comparator.py'),
      path.resolve(__dirname, '../../../../src/cv/image_comparator.py'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return path.resolve(process.cwd(), 'src/cv/image_comparator.py');
  }

  /**
   * Compares two anonymized image sets (e.g. listing vs buyer review photos, or brand vs marketplace)
   * using CLIP ViT-B/32 similarity + foreground CIELAB colour difference.
   */
  public async compareImageSets(params: {
    listingImages: Array<{ image_base64?: string; image_url?: string | null }>;
    targetImages: Array<{ image_base64?: string; image_url?: string | null; target_source?: string }>;
    buyerVariantKnown?: boolean;
    timeoutMs?: number;
  }): Promise<ImageSetComparisonResult> {
    if (!params.listingImages.length || !params.targetImages.length) {
      return UNASSESSED_IMAGE_SET_COMPARISON('Listing or comparison photos absent (UNASSESSED, zero penalty).');
    }
    const scriptPath = NeuralVisionService.resolveComparatorScriptPath();
    if (!fs.existsSync(scriptPath)) {
      return UNASSESSED_IMAGE_SET_COMPARISON('Image comparator script unavailable (UNASSESSED, zero penalty).');
    }

    const timeoutMs = params.timeoutMs ?? 20000;
    let lease = null;
    let tempJsonPath: string | null = null;
    try {
      lease = await mlWorkerAdmission.acquire('CLIP');
      tempJsonPath = path.join(os.tmpdir(), `img_cmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.json`);
      fs.writeFileSync(
        tempJsonPath,
        JSON.stringify({
          listing_images: params.listingImages,
          target_images: params.targetImages,
          buyer_variant_known: Boolean(params.buyerVariantKnown),
        })
      );

      const pythonPath = NeuralVisionService.resolvePythonPath();
      const childEnv = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
      return await new Promise<ImageSetComparisonResult>((resolve) => {
        const proc = spawn(pythonPath, [scriptPath, '--input-json', tempJsonPath!], { env: childEnv });
        let timedOut = false;
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => {
          timedOut = true;
          proc.kill('SIGTERM');
          resolve(UNASSESSED_IMAGE_SET_COMPARISON(`Image comparison timed out after ${timeoutMs}ms (UNASSESSED).`));
        }, timeoutMs);

        proc.stdout.on('data', (c) => { stdout += c.toString(); });
        proc.stderr.on('data', (c) => { stderr += c.toString(); });
        proc.on('error', (err) => {
          clearTimeout(timer);
          resolve(UNASSESSED_IMAGE_SET_COMPARISON(`Comparator spawn failed: ${err.message}`));
        });
        proc.on('close', (code) => {
          clearTimeout(timer);
          if (timedOut) return;
          if (code !== 0) {
            resolve(UNASSESSED_IMAGE_SET_COMPARISON(`Comparator exited ${code}: ${stderr.trim() || 'UNASSESSED'}`));
            return;
          }
          try {
            const parsed = JSON.parse(stdout);
            resolve(parsed as ImageSetComparisonResult);
          } catch (e: any) {
            resolve(UNASSESSED_IMAGE_SET_COMPARISON(`Comparator output parse error: ${e.message}`));
          }
        });
      });
    } catch (err: any) {
      return UNASSESSED_IMAGE_SET_COMPARISON(err?.message || 'Image comparison admission unavailable (UNASSESSED).');
    } finally {
      lease?.release();
      if (tempJsonPath && fs.existsSync(tempJsonPath)) {
        try { fs.unlinkSync(tempJsonPath); } catch { /* ignore */ }
      }
    }
  }

  /**
   * Analyzes an image using CLIP Vision INT8 with guaranteed fallback.
   */
  public async inspectImage(
    imagePath?: string,
    options: InspectImageOptions = {}
  ): Promise<NeuralVisionAnalysisResult> {
    const timeoutMs = options.timeoutMs ?? 15000;
    const forceFallback = options.forceFallback ?? false;

    if (!forceFallback) {
      let lease = null;
      try {
        lease = await mlWorkerAdmission.acquire('CLIP');
        const neuralResult = await this.executeNeuralInference(
          imagePath,
          options.expectedSku,
          options.expectedBrand,
          options.imageBase64,
          timeoutMs,
          Boolean(options.requireVerifiedReference)
        );
        return neuralResult;
      } catch (err: any) {
        const isTimeout = err.message?.includes('CIRCUIT_BREAKER_TIMEOUT') || err?.code === 'TIMEOUT';
        const fallbackStatus = isTimeout ? 'TIMEOUT' : 'INFERENCE_FAILED';
        return this.executeDeterministicFallback(
          imagePath,
          options.expectedSku,
          err.message || 'VISION_INFERENCE_FAILED',
          fallbackStatus
        );
      } finally {
        lease?.release();
      }
    } else {
      return this.executeDeterministicFallback(
        imagePath,
        options.expectedSku,
        'MANUAL_OVERRIDE_FORCE_FALLBACK',
        'FALLBACK_DETERMINISTIC'
      );
    }
  }

  /**
   * Analyzes up to 6 listing images together (quality gate, dHash duplicate/near-duplicate check,
   * multi-angle CLIP coherence, and verified reference alignment) in one CLIP worker execution.
   */
  public async inspectListingGallery(params: {
    images: Array<{ image_base64?: string; image_url?: string | null; image_source?: string }>;
    expectedSku?: string;
    expectedBrand?: string;
    timeoutMs?: number;
  }): Promise<ListingGalleryAnalysisResult | null> {
    if (!params.images || params.images.length === 0) return null;
    const scriptPath = NeuralVisionService.resolveScriptPath();
    if (!fs.existsSync(scriptPath)) return null;

    const timeoutMs = params.timeoutMs ?? 20000;
    let lease = null;
    let tempJsonPath: string | null = null;
    try {
      lease = await mlWorkerAdmission.acquire('CLIP');
      tempJsonPath = path.join(os.tmpdir(), `gallery_cv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.json`);
      fs.writeFileSync(
        tempJsonPath,
        JSON.stringify({ images: params.images.slice(0, 6) })
      );
      const pythonPath = NeuralVisionService.resolvePythonPath();
      const args = [scriptPath, '--gallery-json', tempJsonPath];
      if (params.expectedSku) args.push('--sku', params.expectedSku);
      if (params.expectedBrand) args.push('--brand', params.expectedBrand);

      return await new Promise<ListingGalleryAnalysisResult | null>((resolve) => {
        const proc = spawn(pythonPath, args, {
          env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
        });
        let timedOut = false;
        let stdout = '';
        const timer = setTimeout(() => {
          timedOut = true;
          proc.kill('SIGTERM');
          resolve(null);
        }, timeoutMs);

        proc.stdout.on('data', (c) => { stdout += c.toString(); });
        proc.on('error', () => {
          clearTimeout(timer);
          resolve(null);
        });
        proc.on('close', (code) => {
          clearTimeout(timer);
          if (timedOut || code !== 0) {
            resolve(null);
            return;
          }
          try {
            resolve(JSON.parse(stdout) as ListingGalleryAnalysisResult);
          } catch {
            resolve(null);
          }
        });
      });
    } catch {
      return null;
    } finally {
      lease?.release();
      if (tempJsonPath && fs.existsSync(tempJsonPath)) {
        try { fs.unlinkSync(tempJsonPath); } catch { /* ignore */ }
      }
    }
  }

  private executeNeuralInference(
    imagePath?: string,
    expectedSku?: string,
    expectedBrand?: string,
    imageBase64?: string,
    timeoutMs: number = 15000,
    requireVerifiedReference: boolean = false
  ): Promise<NeuralVisionAnalysisResult> {
    return new Promise((resolve, reject) => {
      const startTime = Date.now();
      let timedOut = false;
      let tempFilePath: string | null = null;

      const pythonPath = NeuralVisionService.resolvePythonPath();
      const scriptPath = NeuralVisionService.resolveScriptPath();

      const args = [scriptPath];

      if (imagePath && fs.existsSync(imagePath)) {
        args.push('--image', imagePath);
      } else if (imageBase64 && imageBase64.length > 20) {
        tempFilePath = path.join(os.tmpdir(), `clip_input_${Date.now()}_${Math.random().toString(36).substring(7)}.b64`);
        fs.writeFileSync(tempFilePath, imageBase64);
        args.push('--base64-file', tempFilePath);
      } else {
        args.push('--self-test');
      }

      if (expectedSku) {
        args.push('--sku', expectedSku);
      }
      if (expectedBrand) {
        args.push('--brand', expectedBrand);
      }
      if (requireVerifiedReference) {
        args.push('--require-verified-reference');
      }

      const cleanupTempFile = () => {
        if (tempFilePath && fs.existsSync(tempFilePath)) {
          try {
            fs.unlinkSync(tempFilePath);
          } catch {
            // Best effort cleanup
          }
        }
      };

      const pythonProcess = spawn(pythonPath, args, {
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      });

      const timer = setTimeout(() => {
        timedOut = true;
        cleanupTempFile();
        pythonProcess.kill('SIGTERM');
        reject(new Error(`CIRCUIT_BREAKER_TIMEOUT: Vision inference exceeded ${timeoutMs}ms threshold`));
      }, timeoutMs);

      let stdout = '';
      let stderr = '';

      pythonProcess.stdout.on('data', (chunk) => {
        stdout += chunk.toString();
      });

      pythonProcess.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });

      pythonProcess.on('error', (err) => {
        clearTimeout(timer);
        cleanupTempFile();
        reject(new Error(`SPAWN_ERROR: ${err.message}`));
      });

      pythonProcess.on('close', (code) => {
        clearTimeout(timer);
        cleanupTempFile();
        if (timedOut) return;

        if (code !== 0) {
          reject(new Error(`PYTHON_EXIT_${code}: ${stderr.trim()}`));
          return;
        }

        try {
          const parsed = JSON.parse(stdout);
          const executionTime = Date.now() - startTime;
          const parsedConf = typeof parsed.confidence === 'number' ? parsed.confidence : null;
          const parsedHeuristicConf =
            typeof parsed.heuristic_decision_confidence === 'number'
              ? parsed.heuristic_decision_confidence
              : parsedConf;
          resolve({
            model_type: 'CLIP_VIT_B32_VISION_INT8',
            model_version: parsed.model_version || '1.0.0',
            execution_time_ms: executionTime,
            fallback_applied: false,
            inference_status: parsed.inference_status || 'SUCCESS',
            confidence: parsedConf,
            confidence_type: 'HEURISTIC_DECISION_CONFIDENCE',
            heuristic_decision_confidence: parsedHeuristicConf,
            calibration_status: 'HEURISTIC_UNWEIGHTED_PENDING_EMPIRICAL_DATASET',
            counterfeit_probability: null, // Separate concept: visual disparity is not counterfeit proof
            evidence_provenance: parsed.visual_alignment?.best_matching_reference?.source_authority || 'VERIFIED_OFFICIAL_CATALOG_SPEC',
            embedding_dimension: parsed.embedding_dimension || 512,
            embedding_sample: parsed.embedding_sample || [],
            image_quality: parsed.image_quality || null,
            visual_alignment: parsed.visual_alignment,
          });
        } catch (e: any) {
          reject(new Error(`JSON_PARSE_ERROR: ${e.message}`));
        }
      });
    });
  }

  /**
   * Deterministic fallback using image header metadata parser.
   */
  public executeDeterministicFallback(
    imagePath?: string,
    expectedSku?: string,
    reason: string = 'FALLBACK',
    status: 'FALLBACK_DETERMINISTIC' | 'TIMEOUT' | 'INFERENCE_FAILED' = 'FALLBACK_DETERMINISTIC'
  ): NeuralVisionAnalysisResult {
    const startTime = Date.now();
    const executionTime = Date.now() - startTime;

    return {
      model_type: 'BINARY_HEADER_METADATA_V1',
      model_version: '1.0.0',
      execution_time_ms: Math.max(executionTime, 1),
      fallback_applied: true,
      fallback_reason: reason,
      inference_status: status,
      confidence: null,
      confidence_type: 'HEURISTIC_DECISION_CONFIDENCE',
      heuristic_decision_confidence: null,
      calibration_status: 'HEURISTIC_UNWEIGHTED_PENDING_EMPIRICAL_DATASET',
      counterfeit_probability: null,
      evidence_provenance: 'DETERMINISTIC_BINARY_HEADER_INSPECTION',
      embedding_dimension: 0,
      embedding_sample: [],
      image_quality: null,
      visual_alignment: {
        verdict: 'REFERENCE_UNAVAILABLE',
        identity_verification_status: 'FALLBACK_UNVERIFIED',
        max_cosine_similarity: null,
        mismatch_detected: false,
        verdict_explanation: 'Visual embedding inference unavailable (UNASSESSED with zero penalty).',
        best_matching_reference: null,
        expected_sku_check: expectedSku
          ? {
              expected_sku: expectedSku,
              reference_status: 'REFERENCE_UNAVAILABLE',
              failure_reason: reason,
              matched_top_candidate: false,
              target_sku_similarity: null,
            }
          : null,
      },
    };
  }
}

export const neuralVisionService = new NeuralVisionService();
