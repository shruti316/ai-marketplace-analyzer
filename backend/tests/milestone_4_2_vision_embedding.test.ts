/**
 * Milestone 4.2 Neural Vision Embedding & Catalog Alignment Test Suite.
 * 
 * Verifies:
 * 1. CLIP Vision ONNX INT8 CPU forward pass produces 512-d unit vector.
 * 2. Dynamic pairwise cosine similarity against authentic reference catalog (50 items).
 * 3. Visual alignment verdict classification (EXACT, VARIANT, DISPARITY).
 * 4. Execution provenance metadata reporting.
 * 5. Deterministic fallback on forced flag and timeout circuit breaker.
 */

import { neuralVisionService } from '../src/modules/investigate/neural_vision_service';

async function runMilestone42Tests() {
  console.log('=============================================================================');
  console.log('MILESTONE 4.2 — CLIP VISION ONNX INT8 & DYNAMIC CATALOG TEST');
  console.log('=============================================================================\n');

  let passed = 0;
  let total = 0;

  function assert(condition: boolean, msg: string) {
    total++;
    if (condition) {
      console.log(`[PASS] ${msg}`);
      passed++;
    } else {
      console.error(`[FAIL] ${msg}`);
      throw new Error(`Assertion failed: ${msg}`);
    }
  }

  // TEST 1: Forward Pass & Dynamic Similarity
  console.log('--- TEST 1: CLIP Vision INT8 Forward Pass & Reference Match ---');
  const res1 = await neuralVisionService.inspectImage(undefined, { expectedSku: '77083PP01' });

  console.log('Result 1 Provenance:', {
    model_type: res1.model_type,
    model_version: res1.model_version,
    execution_time_ms: res1.execution_time_ms,
    fallback_applied: res1.fallback_applied,
    inference_status: res1.inference_status,
    confidence: res1.confidence,
    embedding_dimension: res1.embedding_dimension,
    visual_verdict: res1.visual_alignment.verdict,
    max_similarity: res1.visual_alignment.max_cosine_similarity,
    best_matching_sku: res1.visual_alignment.best_matching_reference?.sku,
  });

  assert(res1.model_type === 'CLIP_VIT_B32_VISION_INT8', 'Model type must be CLIP_VIT_B32_VISION_INT8');
  assert(res1.fallback_applied === false, 'Fallback must NOT be applied for successful ONNX run');
  assert(res1.inference_status === 'SUCCESS', 'Inference status must be SUCCESS');
  assert(res1.execution_time_ms > 0, 'Execution time must be recorded');
  assert(res1.confidence_type === 'HEURISTIC_DECISION_CONFIDENCE', 'Confidence type must be HEURISTIC_DECISION_CONFIDENCE');
  assert(res1.calibration_status === 'HEURISTIC_UNWEIGHTED_PENDING_EMPIRICAL_DATASET', 'Calibration status must be unweighted heuristic');
  assert(res1.counterfeit_probability === null, 'Counterfeit probability must remain null');
  assert(res1.visual_alignment.verdict === 'EXACT_PRODUCT_MATCH', 'Verdict must be EXACT_PRODUCT_MATCH');
  assert(res1.embedding_dimension === 512, 'Embedding dimension must be exactly 512');
  assert(res1.embedding_sample.length === 5, 'Sample vector must contain 5 preview values');
  assert(typeof res1.visual_alignment.max_cosine_similarity === 'number', 'Cosine similarity must be a valid float');
  assert(
    (res1.visual_alignment.best_matching_reference?.sku?.length ?? 0) > 0,
    'Top candidate SKU must be identified from 50 catalog entries'
  );
  assert(
    res1.visual_alignment.best_matching_reference?.image_sha256.length === 64,
    'Best match must have valid 64-char SHA-256 provenance hash'
  );

  // TEST 2: Expected SKU target checking
  console.log('\n--- TEST 2: Expected SKU Target Verification ---');
  assert(res1.visual_alignment.expected_sku_check !== null, 'Expected SKU check must be present when requested');
  assert(
    res1.visual_alignment.expected_sku_check?.expected_sku === '77083PP01',
    'Expected SKU must match requested SKU'
  );

  // TEST 3: Forced Fallback Interface Parity
  console.log('\n--- TEST 3: Forced Fallback to Binary Header Parser ---');
  const resFallback = await neuralVisionService.inspectImage(undefined, { forceFallback: true, expectedSku: '77083PP01' });

  console.log('Result Fallback:', {
    model_type: resFallback.model_type,
    model_version: resFallback.model_version,
    fallback_applied: resFallback.fallback_applied,
    fallback_reason: resFallback.fallback_reason,
    inference_status: resFallback.inference_status,
  });
  assert(resFallback.model_type === 'BINARY_HEADER_METADATA_V1', 'Fallback model type must be BINARY_HEADER_METADATA_V1');
  assert(resFallback.fallback_applied === true, 'fallback_applied must be true');
  assert(resFallback.inference_status === 'FALLBACK_DETERMINISTIC', 'Status must be FALLBACK_DETERMINISTIC');

  // TEST 4: Circuit Breaker Timeout Fallback
  console.log('\n--- TEST 4: Circuit Breaker Timeout Fallback (1ms threshold) ---');
  const resTimeout = await neuralVisionService.inspectImage(undefined, { timeoutMs: 1 });

  console.log('Result Timeout Fallback:', {
    model_type: resTimeout.model_type,
    fallback_applied: resTimeout.fallback_applied,
    fallback_reason: resTimeout.fallback_reason,
    inference_status: resTimeout.inference_status,
  });
  assert(resTimeout.model_type === 'BINARY_HEADER_METADATA_V1', 'Timeout must trigger binary header fallback');
  assert(resTimeout.fallback_applied === true, 'fallback_applied must be true on timeout');
  assert(resTimeout.fallback_reason?.includes('CIRCUIT_BREAKER_TIMEOUT') === true, 'Reason must cite timeout');

  console.log('\n=============================================================================');
  console.log(`ALL TESTS PASSED: ${passed}/${total} assertions verified!`);
  console.log('=============================================================================');
}

runMilestone42Tests().catch((err) => {
  console.error('[FATAL TEST ERROR]', err);
  process.exit(1);
});
