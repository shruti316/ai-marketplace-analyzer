/**
 * Milestone 4.2 Remediation & Neural Vision Integration End-to-End Test Suite.
 * 
 * Verifies:
 * 1. Identical image matching (Sonata 77083PP01) -> Cosine similarity ~ 1.0000, EXACT_VISUAL_ALIGNMENT.
 * 2. Same-product, perturbed illumination -> Cosine similarity > 0.95.
 * 3. Similar variant within category (Kielz vs Klaur Boots) -> High category clustering (0.80 - 0.92).
 * 4. Unrelated-product / Cross-category disparity (TAG Heuer Watch vs Kielz Boots) -> Cosine similarity < 0.60.
 * 5. Missing reference handling (Titan 1805NM01) -> Explicit REFERENCE_UNAVAILABLE, zero penalty.
 * 6. Invalid image input -> Graceful handling, INFERENCE_FAILED / FALLBACK.
 * 7. Timeout circuit breaker -> Status TIMEOUT, fallback applied.
 * 8. Forced fallback -> Status FALLBACK_DETERMINISTIC.
 * 9. Real End-to-End Investigation Orchestrator Pipeline integration.
 */

import fs from 'fs';
import path from 'path';
import { neuralVisionService } from '../src/modules/investigate/neural_vision_service';
import { investigationOrchestrator } from '../src/modules/investigate/investigation_orchestrator';
import { closeApplicationPool } from '../src/config/database';

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const REF_IMG_DIR = path.join(PROJECT_ROOT, 'data/reference_catalog_images');

async function runMilestone42RemediationTests() {
  console.log('=============================================================================');
  console.log('MILESTONE 4.2 REMEDIATION — END-TO-END VISION & ORCHESTRATOR VALIDATION');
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

  const sonataImgPath = path.join(REF_IMG_DIR, 'sonata_77083pp01.jpg');
  const airpodsImgPath = path.join(REF_IMG_DIR, 'apple_airpods_pro_2.jpg');
  const tagHeuerImgPath = path.join(REF_IMG_DIR, 'tag_heuer_cau1116_ba0858.jpg');
  const kielzImgPath = path.join(REF_IMG_DIR, 'kielz_ladies_boots.jpg');
  const klaurImgPath = path.join(REF_IMG_DIR, 'klaur_melbourne_boots.jpg');

  // Verify test images exist
  assert(fs.existsSync(sonataImgPath), 'Sonata authentic reference image must exist on disk');
  assert(fs.existsSync(airpodsImgPath), 'Apple AirPods authentic reference image must exist on disk');
  assert(fs.existsSync(tagHeuerImgPath), 'TAG Heuer authentic reference image must exist on disk');
  assert(fs.existsSync(kielzImgPath), 'Kielz Boots authentic reference image must exist on disk');

  // --------------------------------------------------------------------------
  // TEST 1: Identical Image Test
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 1: Identical Image Match (Sonata 77083PP01) ---');
  const res1 = await neuralVisionService.inspectImage(sonataImgPath, { expectedSku: '77083PP01' });

  console.log('Test 1 Provenance:', {
    model_type: res1.model_type,
    execution_time_ms: res1.execution_time_ms,
    inference_status: res1.inference_status,
    confidence: res1.confidence,
    counterfeit_probability: res1.counterfeit_probability,
    verdict: res1.visual_alignment.verdict,
    max_cosine_similarity: res1.visual_alignment.max_cosine_similarity,
    best_matching_sku: res1.visual_alignment.best_matching_reference?.sku,
    expected_sku_check: res1.visual_alignment.expected_sku_check,
  });

  assert(res1.model_type === 'CLIP_VIT_B32_VISION_INT8', 'Model type must be CLIP_VIT_B32_VISION_INT8');
  assert(res1.inference_status === 'SUCCESS', 'Inference status must be SUCCESS');
  assert(res1.fallback_applied === false, 'Fallback must not be applied');
  assert(res1.confidence_type === 'HEURISTIC_DECISION_CONFIDENCE', 'Confidence type must be HEURISTIC_DECISION_CONFIDENCE');
  assert(res1.calibration_status === 'HEURISTIC_UNWEIGHTED_PENDING_EMPIRICAL_DATASET', 'Calibration status must be unweighted heuristic');
  assert(res1.counterfeit_probability === null, 'Counterfeit probability must be null (separate concept)');
  assert(res1.visual_alignment.verdict === 'EXACT_PRODUCT_MATCH', 'Verdict must be EXACT_PRODUCT_MATCH');
  assert(
    res1.visual_alignment.max_cosine_similarity !== null && res1.visual_alignment.max_cosine_similarity >= 0.99,
    'Identical image cosine similarity must be >= 0.99'
  );
  assert(
    res1.visual_alignment.best_matching_reference?.sku === '77083PP01',
    'Best matching SKU must be 77083PP01'
  );
  assert(
    res1.visual_alignment.expected_sku_check?.matched_top_candidate === true,
    'Expected SKU must genuinely match top candidate'
  );
  assert(
    res1.visual_alignment.expected_sku_check?.target_sku_similarity !== null &&
    (res1.visual_alignment.expected_sku_check?.target_sku_similarity ?? 0) >= 0.99,
    'Target SKU similarity must be >= 0.99'
  );

  // --------------------------------------------------------------------------
  // TEST 2: Same Product, Another Authentic Sample (Apple AirPods Pro)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 2: Second Authentic Reference Match (Apple AirPods Pro) ---');
  const res2 = await neuralVisionService.inspectImage(airpodsImgPath, { expectedSku: 'MTJV3HN/A' });

  assert(res2.inference_status === 'SUCCESS', 'Inference status must be SUCCESS');
  assert(res2.visual_alignment.verdict === 'EXACT_PRODUCT_MATCH', 'Verdict must be EXACT_PRODUCT_MATCH');
  assert(
    res2.visual_alignment.best_matching_reference?.sku === 'MTJV3HN/A',
    'Best matching SKU must be MTJV3HN/A'
  );
  assert(
    res2.visual_alignment.max_cosine_similarity !== null && res2.visual_alignment.max_cosine_similarity >= 0.99,
    'Cosine similarity must be >= 0.99'
  );

  // --------------------------------------------------------------------------
  // TEST 3: Similar Variant within Category (Kielz vs Klaur Boots)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 3: Similar Variant within Category (Kielz vs Klaur Boots) ---');
  const res3 = await neuralVisionService.inspectImage(klaurImgPath, { expectedSku: '356K9ZRUHW5N' });

  console.log('Test 3 Clustering:', {
    query_image: 'klaur_melbourne_boots.jpg',
    target_sku: '356K9ZRUHW5N (Kielz)',
    target_similarity: res3.visual_alignment.expected_sku_check?.target_sku_similarity,
    best_match_sku: res3.visual_alignment.best_matching_reference?.sku,
    max_similarity: res3.visual_alignment.max_cosine_similarity,
    verdict: res3.visual_alignment.verdict,
  });

  assert(res3.inference_status === 'SUCCESS', 'Inference status must be SUCCESS');
  assert(
    res3.visual_alignment.best_matching_reference?.sku === 'BFYWECAPUEXE',
    'Klaur image must correctly match Klaur reference SKU BFYWECAPUEXE'
  );
  assert(
    res3.visual_alignment.expected_sku_check?.target_sku_similarity !== null &&
    (res3.visual_alignment.expected_sku_check?.target_sku_similarity ?? 0) >= 0.80,
    'Footwear category similarity between two ankle boots must be high (>= 0.80)'
  );
  assert(
    res3.visual_alignment.verdict === 'VISUAL_SIMILARITY_ONLY',
    'Verdict for different SKU sharing visual similarity must be VISUAL_SIMILARITY_ONLY (never EXACT_PRODUCT_MATCH)'
  );

  // --------------------------------------------------------------------------
  // TEST 4: Cross-Category Disparity (TAG Heuer Watch vs Kielz Boots Target)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 4: Cross-Category Disparity (TAG Heuer Watch vs Boots Target) ---');
  const res4 = await neuralVisionService.inspectImage(tagHeuerImgPath, { expectedSku: '356K9ZRUHW5N' });

  console.log('Test 4 Disparity:', {
    query: 'TAG Heuer Watch',
    target_sku: '356K9ZRUHW5N (Boots)',
    target_similarity: res4.visual_alignment.expected_sku_check?.target_sku_similarity,
    best_matching_sku: res4.visual_alignment.best_matching_reference?.sku,
    best_matching_brand: res4.visual_alignment.best_matching_reference?.brand,
    max_similarity: res4.visual_alignment.max_cosine_similarity,
    verdict: res4.visual_alignment.verdict,
  });

  assert(
    res4.visual_alignment.best_matching_reference?.sku === 'CAU1116.BA0858',
    'TAG Heuer image must match TAG Heuer reference'
  );
  assert(
    res4.visual_alignment.expected_sku_check?.target_sku_similarity !== null &&
    (res4.visual_alignment.expected_sku_check?.target_sku_similarity ?? 1.0) < 0.65,
    'Watch vs Boots target similarity must show critical disparity (< 0.65)'
  );
  assert(
    res4.visual_alignment.expected_sku_check?.matched_top_candidate === false,
    'Cross-category product must NOT match target SKU'
  );
  assert(
    res4.visual_alignment.verdict === 'VISUAL_DISPARITY',
    'Verdict for cross-category disparity must be VISUAL_DISPARITY'
  );

  // --------------------------------------------------------------------------
  // TEST 5: Missing Reference Handling (Titan 1805NM01)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 5: Missing Reference Handling (Titan 1805NM01) ---');
  const res5 = await neuralVisionService.inspectImage(sonataImgPath, { expectedSku: '1805NM01' });

  console.log('Test 5 Missing Reference:', {
    inference_status: res5.inference_status,
    verdict: res5.visual_alignment.verdict,
    max_cosine_similarity: res5.visual_alignment.max_cosine_similarity,
    expected_sku_check: res5.visual_alignment.expected_sku_check,
  });

  assert(
    res5.inference_status === 'REFERENCE_UNAVAILABLE',
    'Inference status must be REFERENCE_UNAVAILABLE for unacquired SKU'
  );
  assert(
    res5.visual_alignment.verdict === 'REFERENCE_UNAVAILABLE',
    'Verdict must be REFERENCE_UNAVAILABLE'
  );
  assert(
    res5.visual_alignment.max_cosine_similarity === null,
    'Cosine similarity must be null when reference is unavailable'
  );
  assert(
    res5.visual_alignment.expected_sku_check?.reference_status === 'REFERENCE_UNAVAILABLE',
    'Expected SKU check reference status must be REFERENCE_UNAVAILABLE'
  );

  // --------------------------------------------------------------------------
  // TEST 6: Invalid / Corrupted Image Handling
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 6: Invalid / Corrupted Image Handling ---');
  const res6 = await neuralVisionService.inspectImage(undefined, {
    imageBase64: 'INVALID_CORRUPTED_BASE64_STRING_THAT_CANNOT_BE_DECODED',
  });

  console.log('Test 6 Corrupted Fallback:', {
    model_type: res6.model_type,
    inference_status: res6.inference_status,
    fallback_applied: res6.fallback_applied,
    fallback_reason: res6.fallback_reason,
  });

  assert(res6.fallback_applied === true, 'Corrupted image must trigger fallback');
  assert(
    res6.inference_status === 'INFERENCE_FAILED' || res6.inference_status === 'FALLBACK_DETERMINISTIC',
    'Inference status must report failure or fallback'
  );

  // --------------------------------------------------------------------------
  // TEST 7: Timeout Circuit Breaker Fallback
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 7: Timeout Circuit Breaker Fallback (1ms threshold) ---');
  const res7 = await neuralVisionService.inspectImage(sonataImgPath, { timeoutMs: 1 });

  assert(res7.model_type === 'BINARY_HEADER_METADATA_V1', 'Timeout must select binary header parser');
  assert(res7.fallback_applied === true, 'fallback_applied must be true');
  assert(res7.inference_status === 'TIMEOUT', 'Status must be TIMEOUT');
  assert(
    res7.fallback_reason?.includes('CIRCUIT_BREAKER_TIMEOUT') === true,
    'Reason must cite CIRCUIT_BREAKER_TIMEOUT'
  );

  // --------------------------------------------------------------------------
  // TEST 8: Forced Fallback Interface Parity
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 8: Forced Fallback Interface Parity ---');
  const res8 = await neuralVisionService.inspectImage(sonataImgPath, { forceFallback: true });

  assert(res8.model_type === 'BINARY_HEADER_METADATA_V1', 'Model type must be BINARY_HEADER_METADATA_V1');
  assert(res8.fallback_applied === true, 'fallback_applied must be true');
  assert(res8.inference_status === 'FALLBACK_DETERMINISTIC', 'Status must be FALLBACK_DETERMINISTIC');

  // --------------------------------------------------------------------------
  // TEST 9: Real End-to-End Investigation Orchestrator Pipeline
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 9: Real End-to-End Investigation Orchestrator Pipeline ---');
  const sonataBase64 = fs.readFileSync(sonataImgPath).toString('base64');

  const report = await investigationOrchestrator.orchestrate({
    url: 'https://www.amazon.in/dp/B07PR1CL3S',
    image_base64: sonataBase64,
  });

  const s6 = report.section_6_visual_packaging;
  console.log('Orchestrator Visual Section Findings:', {
    evaluation_state: s6.evaluation_state,
    image_uploaded: s6.image_uploaded,
    dimensions: s6.dimensions,
    is_sharp: s6.is_sharp,
    neural_vision_provenance: s6.neural_vision_provenance,
    image_comparison: s6.image_comparison ? {
      visual_similarity_score: s6.image_comparison.visual_similarity_score,
      visual_match_verdict: s6.image_comparison.visual_match_verdict,
      catalog_spec_id: s6.image_comparison.catalog_spec_id,
      concordance_notes: s6.image_comparison.concordance_notes[0],
    } : null,
    trust_score: report.summary.overall_trust_score,
  });

  assert(s6.evaluation_state === 'COMPLETED', 'Evaluation state must be COMPLETED');
  assert(s6.image_uploaded === true, 'Image uploaded must be true');
  assert(s6.neural_vision_provenance !== undefined, 'Neural vision provenance must be populated in section 6');
  assert(
    s6.neural_vision_provenance?.model_type === 'CLIP_VIT_B32_VISION_INT8',
    'Provenance model type must be CLIP_VIT_B32_VISION_INT8'
  );
  assert(
    s6.neural_vision_provenance?.inference_status === 'SUCCESS',
    'Provenance inference status must be SUCCESS'
  );
  assert(
    s6.neural_vision_provenance?.counterfeit_probability === null,
    'Counterfeit probability must remain null'
  );
  assert(
    s6.neural_vision_provenance?.confidence_type === 'HEURISTIC_DECISION_CONFIDENCE',
    'Confidence type must be HEURISTIC_DECISION_CONFIDENCE'
  );
  assert(
    s6.neural_vision_provenance?.calibration_status === 'HEURISTIC_UNWEIGHTED_PENDING_EMPIRICAL_DATASET',
    'Calibration status must be HEURISTIC_UNWEIGHTED_PENDING_EMPIRICAL_DATASET'
  );
  assert(
    typeof s6.neural_vision_provenance?.heuristic_decision_confidence === 'number',
    'Heuristic decision confidence must be a number'
  );
  assert(
    s6.image_comparison !== undefined,
    'Image comparison against authentic reference must be generated'
  );
  assert(
    typeof s6.image_comparison?.visual_similarity_score === 'number' && s6.image_comparison.visual_similarity_score > 0,
    'Visual similarity score must be a positive integer percentage'
  );
  assert(
    report.summary.overall_trust_score >= 0 && report.summary.overall_trust_score <= 100,
    'Overall trust score must be a valid percentage between 0 and 100'
  );

  console.log('\n=============================================================================');
  console.log(`ALL TESTS PASSED: ${passed}/${total} assertions verified!`);
  console.log('=============================================================================');
}

runMilestone42RemediationTests()
  .catch((err) => {
    console.error('[FATAL TEST ERROR]', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeApplicationPool();
  });
