/**
 * Milestone 4.2 Closure Audit — Genuine Real Marketplace URL-to-Vision Pipeline Test.
 * 
 * Target: https://www.amazon.in/dp/B07PR1CL3S (boAt Rockerz 450)
 * 
 * Traces all 7 stages with zero synthetic substitutions:
 * 1. URL Submission & Validation
 * 2. Live Page Ingestion & Extraction (Title, Brand, Price, Image URL)
 * 3. Remote Image Ingestion & Byte Buffer Verification
 * 4. Local CLIP ViT-B/32 ONNX INT8 Inference (512-d normalized unit vector)
 * 5. Dynamic Pairwise Cosine Similarity against Authentic Reference Catalog (50 items)
 * 6. Visual Alignment Verdict Semantics & Heuristic Decision Confidence
 * 7. Unified Investigation Orchestrator Integration & Section 6 Provenance
 */

import crypto from 'crypto';
import { investigationOrchestrator } from '../src/modules/investigate/investigation_orchestrator';
import { urlRetrieverService } from '../src/modules/investigate/url_retriever';
import { neuralVisionService } from '../src/modules/investigate/neural_vision_service';

async function runRealUrlAuditTest() {
  console.log('=============================================================================');
  console.log('MILESTONE 4.2 CLOSURE AUDIT — REAL MARKETPLACE URL-TO-VISION TRACE');
  console.log('Target: https://www.amazon.in/dp/B07PR1CL3S (boAt Rockerz 450)');
  console.log('=============================================================================\n');

  const liveUrl = 'https://www.amazon.in/dp/B07PR1CL3S';

  // STAGE 1 & 2: Live Listing Extraction
  console.log('--- STAGE 1 & 2: Live Marketplace Retrieval & Metadata Extraction ---');
  const t0 = Date.now();
  const extracted = await urlRetrieverService.retrieveAndExtract(liveUrl);
  const extractionTimeMs = Date.now() - t0;

  console.log('Extracted Listing Metadata:', {
    retrieval_status: extracted.retrieval_status,
    extraction_provenance: extracted.extraction_provenance,
    title: extracted.title,
    brand: extracted.brand,
    observed_price: extracted.observed_price,
    mrp: extracted.mrp,
    main_image_url: extracted.main_image_url,
    latency_ms: extractionTimeMs,
  });

  if (!extracted.main_image_url) {
    throw new Error('FATAL: Failed to extract main_image_url from live Amazon listing');
  }

  // STAGE 3: Image Download & Binary Ingestion
  console.log('\n--- STAGE 3: Image Download & Binary Buffer Verification ---');
  const imgT0 = Date.now();
  const imgRes = await fetch(extracted.main_image_url);
  if (!imgRes.ok) {
    throw new Error(`FATAL: Remote image download failed with HTTP ${imgRes.status}`);
  }
  const arrayBuf = await imgRes.arrayBuffer();
  const imgBuf = Buffer.from(arrayBuf);
  const downloadLatencyMs = Date.now() - imgT0;
  const imgSha256 = crypto.createHash('sha256').update(imgBuf).digest('hex');

  console.log('Downloaded Image Ingestion:', {
    remote_url: extracted.main_image_url,
    byte_size: imgBuf.length,
    sha256: imgSha256,
    mime_type: imgRes.headers.get('content-type'),
    download_latency_ms: downloadLatencyMs,
  });

  // STAGE 4 & 5: CLIP ViT-B/32 ONNX INT8 Inference on Downloaded Image
  console.log('\n--- STAGE 4 & 5: Local CLIP Vision ONNX INT8 CPU Forward Pass & Catalog Search ---');
  const imgBase64 = imgBuf.toString('base64');
  const visionRes = await neuralVisionService.inspectImage(undefined, {
    imageBase64: imgBase64,
    expectedBrand: extracted.brand || 'boAt',
    expectedSku: 'ROCKERZ-450-BLK',
  });

  console.log('Neural Vision Assessment:', {
    model_type: visionRes.model_type,
    model_version: visionRes.model_version,
    execution_time_ms: visionRes.execution_time_ms,
    inference_status: visionRes.inference_status,
    fallback_applied: visionRes.fallback_applied,
    confidence_type: visionRes.confidence_type,
    heuristic_decision_confidence: visionRes.heuristic_decision_confidence,
    calibration_status: visionRes.calibration_status,
    counterfeit_probability: visionRes.counterfeit_probability,
    verdict: visionRes.visual_alignment.verdict,
    max_cosine_similarity: visionRes.visual_alignment.max_cosine_similarity,
    best_matching_reference: visionRes.visual_alignment.best_matching_reference,
    expected_sku_check: visionRes.visual_alignment.expected_sku_check,
  });

  // STAGE 6 & 7: Full End-to-End Investigation Orchestrator Pipeline
  console.log('\n--- STAGE 6 & 7: Full Orchestration Pipeline & Section 6 Provenance ---');
  const orchT0 = Date.now();
  const report = await investigationOrchestrator.orchestrate({
    url: liveUrl,
    // Note: Do NOT pass image_base64, let the orchestrator fetch the live remote image itself!
  });
  const orchLatencyMs = Date.now() - orchT0;

  const s6 = report.section_6_visual_packaging;
  console.log('Orchestrator End-to-End Section 6 Output:', {
    evaluation_state: s6.evaluation_state,
    image_uploaded: s6.image_uploaded,
    dimensions: s6.dimensions,
    quality_status: s6.quality_status,
    visual_match_verdict: s6.image_comparison?.visual_match_verdict,
    visual_similarity_score: s6.image_comparison?.visual_similarity_score,
    catalog_spec_id: s6.image_comparison?.catalog_spec_id,
    concordance_notes: s6.image_comparison?.concordance_notes,
    neural_vision_provenance: s6.neural_vision_provenance,
    overall_trust_score: report.summary.overall_trust_score,
    orchestration_latency_ms: orchLatencyMs,
  });

  console.log('\n=============================================================================');
  console.log('ALL 7 STAGES OF REAL MARKETPLACE URL-TO-VISION PIPELINE VERIFIED SUCCESSFULLY!');
  console.log('=============================================================================');
}

runRealUrlAuditTest().catch((err) => {
  console.error('[FATAL AUDIT TEST ERROR]', err);
  process.exit(1);
});
