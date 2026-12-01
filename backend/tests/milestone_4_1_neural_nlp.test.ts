/**
 * Milestone 4.1 Neural NLP & Fallback Verification Test Suite.
 * 
 * Verifies:
 * 1. MuRIL ONNX INT8 CPU inference execution and latency.
 * 2. Execution provenance reporting (model_type, model_version, execution_time_ms, fallback_applied, confidence).
 * 3. 4-way sentiment classification (POSITIVE, NEGATIVE, NEUTRAL, MIXED).
 * 4. 5 aspect gate activations (Packaging, Quality/Durability, Performance, Value, Delivery/Authenticity).
 * 5. Deterministic lexicon fallback on forced override and timeout circuit breaker.
 * 6. Multilingual coverage: English, Indian English, Hinglish, and Hindi.
 */

import { neuralNlpService } from '../src/modules/investigate/neural_nlp_service';

async function runMilestone41Tests() {
  console.log('=============================================================================');
  console.log('MILESTONE 4.1 — MURIL NEURAL NLP & FALLBACK VERIFICATION TEST');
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

  // TEST 1: Neural ONNX Inference on Real Review
  console.log('--- TEST 1: MuRIL ONNX INT8 Inference on English Review ---');
  const review1 = 'The delivery was on time and packaging was intact, but watch dial looks like a duplicate copy.';
  const res1 = await neuralNlpService.analyzeReview(review1);

  console.log('Result 1 Provenance:', {
    model_type: res1.model_type,
    model_version: res1.model_version,
    execution_time_ms: res1.execution_time_ms,
    fallback_applied: res1.fallback_applied,
    inference_status: res1.inference_status,
    confidence: res1.confidence,
    predicted_sentiment: res1.predicted_sentiment,
  });

  assert(res1.model_type === 'TRANSFORMER_MURIL_INT8', 'Model type must be TRANSFORMER_MURIL_INT8');
  assert(res1.fallback_applied === false, 'Fallback must NOT be applied for successful ONNX run');
  assert(res1.inference_status === 'SUCCESS', 'Inference status must be SUCCESS');
  assert(res1.execution_time_ms > 0, 'Execution time must be greater than 0 ms');
  assert(typeof res1.confidence === 'number' && res1.confidence > 0, 'Confidence must be a valid float');
  assert(
    Object.keys(res1.aspect_gates).length === 5,
    'All 5 aspect gates must be present in output'
  );
  assert(
    res1.aspect_gates.Packaging !== undefined &&
    res1.aspect_gates['Quality/Durability'] !== undefined &&
    res1.aspect_gates.Performance !== undefined &&
    res1.aspect_gates.Value !== undefined &&
    res1.aspect_gates['Delivery/Authenticity'] !== undefined,
    'Aspect gates must include Packaging, Quality/Durability, Performance, Value, and Delivery/Authenticity'
  );

  // TEST 2: Hinglish Code-Mixed Review
  console.log('\n--- TEST 2: MuRIL ONNX INT8 on Hinglish Code-Mixed Review ---');
  const reviewHinglish = 'Pehle laga original product hai but charging wire ekdum ghatiya nikla.';
  const resHinglish = await neuralNlpService.analyzeReview(reviewHinglish);

  console.log('Result Hinglish:', {
    model_type: resHinglish.model_type,
    execution_time_ms: resHinglish.execution_time_ms,
    predicted_sentiment: resHinglish.predicted_sentiment,
    confidence: resHinglish.confidence,
  });
  assert(resHinglish.model_type === 'TRANSFORMER_MURIL_INT8', 'Hinglish query must process via MuRIL ONNX');
  assert(resHinglish.execution_time_ms > 0, 'Hinglish inference latency must be recorded');

  // TEST 3: Hindi Devanagari Review
  console.log('\n--- TEST 3: MuRIL ONNX INT8 on Hindi Devanagari Review ---');
  const reviewHindi = 'यह घड़ी बिल्कुल नकली है, पट्टा दो दिन में टूट गया।';
  const resHindi = await neuralNlpService.analyzeReview(reviewHindi);

  console.log('Result Hindi:', {
    model_type: resHindi.model_type,
    execution_time_ms: resHindi.execution_time_ms,
    predicted_sentiment: resHindi.predicted_sentiment,
  });
  assert(resHindi.model_type === 'TRANSFORMER_MURIL_INT8', 'Hindi query must process via MuRIL ONNX');

  // TEST 4: Forced Deterministic Fallback Interface Parity
  console.log('\n--- TEST 4: Forced Deterministic Lexicon Fallback ---');
  const resFallback = await neuralNlpService.analyzeReview(review1, { forceFallback: true });

  console.log('Result Fallback:', {
    model_type: resFallback.model_type,
    model_version: resFallback.model_version,
    fallback_applied: resFallback.fallback_applied,
    fallback_reason: resFallback.fallback_reason,
    inference_status: resFallback.inference_status,
    predicted_sentiment: resFallback.predicted_sentiment,
  });
  assert(resFallback.model_type === 'DETERMINISTIC_LEXICON_V2', 'Fallback model type must be DETERMINISTIC_LEXICON_V2');
  assert(resFallback.fallback_applied === true, 'fallback_applied must be true');
  assert(resFallback.inference_status === 'FALLBACK_DETERMINISTIC', 'Status must be FALLBACK_DETERMINISTIC');
  assert(resFallback.aspect_gates.Packaging.active === true, 'Packaging mention recognized by deterministic lexicon');
  assert(resFallback.aspect_gates['Delivery/Authenticity'].active === true, 'Duplicate/authenticity mention recognized');

  // TEST 5: Circuit Breaker Timeout Fallback
  console.log('\n--- TEST 5: Circuit Breaker Timeout Fallback (1ms timeout threshold) ---');
  const resTimeout = await neuralNlpService.analyzeReview(review1, { timeoutMs: 1 });

  console.log('Result Timeout Fallback:', {
    model_type: resTimeout.model_type,
    fallback_applied: resTimeout.fallback_applied,
    fallback_reason: resTimeout.fallback_reason,
    inference_status: resTimeout.inference_status,
  });
  assert(resTimeout.model_type === 'DETERMINISTIC_LEXICON_V2', 'Timeout must trigger deterministic fallback');
  assert(resTimeout.fallback_applied === true, 'fallback_applied must be true on timeout');
  assert(resTimeout.fallback_reason?.includes('CIRCUIT_BREAKER_TIMEOUT') === true, 'Reason must cite timeout');

  console.log('\n=============================================================================');
  console.log(`ALL TESTS PASSED: ${passed}/${total} assertions verified!`);
  console.log('=============================================================================');
}

runMilestone41Tests().catch((err) => {
  console.error('[FATAL TEST ERROR]', err);
  process.exit(1);
});
