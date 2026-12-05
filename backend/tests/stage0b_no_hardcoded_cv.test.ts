import assert from 'node:assert';
import path from 'node:path';
import { neuralVisionService } from '../src/modules/investigate/neural_vision_service';
import { authenticReferenceCatalog } from '../src/modules/investigate/reference_catalog';
import { ingestService } from '../src/modules/ingest/ingest.service';
import { hfGradioClient } from '../src/modules/trust/hf_gradio.client';
import { closeApplicationPool } from '../src/config/database';

async function runStage0bTests() {
  console.log('=============================================================================');
  console.log('STAGE 0B VERIFICATION: No Hardcoded CV/Quality/Similarity Fallbacks');
  console.log('=============================================================================\n');

  // 1. NeuralVisionService forced fallback -> null confidence & null similarity
  const fb = await neuralVisionService.inspectImage(undefined, { forceFallback: true, expectedSku: '77083PP01' });
  assert.strictEqual(fb.fallback_applied, true);
  assert.strictEqual(fb.confidence, null, 'Fallback confidence must be null');
  assert.strictEqual(fb.heuristic_decision_confidence, null, 'Fallback heuristic confidence must be null');
  assert.strictEqual(fb.visual_alignment.max_cosine_similarity, null, 'Fallback similarity must be null');
  assert.strictEqual(fb.visual_alignment.best_matching_reference, null, 'Fallback must not invent a reference');
  assert.strictEqual(fb.visual_alignment.expected_sku_check?.target_sku_similarity, null);
  assert.strictEqual(fb.image_quality, null);
  console.log('[PASS] NeuralVisionService fallback returns null confidence/similarity.');

  // 2. CLIP ONNX reference unavailable -> null confidence & zero penalty
  const sonataPath = path.resolve(__dirname, '../../data/reference_catalog_images/sonata_77083pp01.jpg');
  const unavail = await neuralVisionService.inspectImage(sonataPath, { expectedSku: '1805NM01' });
  assert.strictEqual(unavail.inference_status, 'REFERENCE_UNAVAILABLE');
  assert.strictEqual(unavail.confidence, null, 'Reference unavailable confidence must be null');
  assert.strictEqual(unavail.heuristic_decision_confidence, null);
  assert.strictEqual(unavail.visual_alignment.max_cosine_similarity, null);
  console.log('[PASS] CLIP ONNX reference unavailable returns null confidence and similarity.');

  // 3. Static reference catalog -> zero invented percentages (no 96.4 / 97.2 / 98 / 95)
  for (const brand of ['Sonata', 'Titan', 'Red Tape', 'Nike', 'Puma', 'Adidas', 'Apple', 'Sony', 'boAt']) {
    const spec = authenticReferenceCatalog.findReferenceSpec(brand, 'Watches');
    assert.ok(spec, `Expected metadata entry for ${brand}`);
    assert.strictEqual(spec!.visual_similarity_score, null, `${brand} static visual_similarity_score must be null`);
    assert.strictEqual(spec!.logo_alignment_pct, null, `${brand} static logo_alignment_pct must be null`);
    assert.strictEqual(spec!.material_finish_pct, null, `${brand} static material_finish_pct must be null`);
    assert.strictEqual(spec!.packaging_conformity_pct, null, `${brand} static packaging_conformity_pct must be null`);
    assert.strictEqual(spec!.visual_match_verdict, 'UNASSESSED');
  }
  console.log('[PASS] Static reference catalog contains zero invented similarity/alignment percentages.');

  // 4. IngestService empty + non-ML image -> UNASSESSED / null (no 1250.0 / 679 / 245.0 / 0.85 / 0.75)
  const emptyCv = await ingestService.analyzeImagesCv([], 'Sonata Watch', 'Sonata');
  assert.strictEqual(emptyCv.quality.blur_score, null);
  assert.strictEqual(emptyCv.quality.brightness, null);
  assert.strictEqual(emptyCv.quality.is_sharp, null);
  assert.strictEqual(emptyCv.quality.resolution, 'UNASSESSED');
  assert.strictEqual(emptyCv.category_classification.confidence, null);
  assert.strictEqual(emptyCv.brand_recognition.confidence, null);
  assert.strictEqual(emptyCv.title_image_consistency.similarity_score, null);
  assert.strictEqual(emptyCv.title_image_consistency.is_consistent, null);

  const sample1x1Png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const onePxCv = await ingestService.analyzeImagesCv([sample1x1Png], 'Sonata Watch', 'Sonata');
  assert.strictEqual(onePxCv.quality.resolution, '1 x 1px', 'IngestService must read real header dimensions instead of 679x679');
  assert.notStrictEqual(onePxCv.quality.blur_score, 1250.0);
  assert.notStrictEqual(onePxCv.quality.brightness, 245.0);
  assert.notStrictEqual(onePxCv.title_image_consistency.similarity_score, 0.85);
  assert.notStrictEqual(onePxCv.brand_recognition.confidence, 0.75);
  console.log('[PASS] IngestService returns real header dimensions and null/UNASSESSED when ML is absent.');

  // Sanity reference to hfGradioClient import
  assert.strictEqual(typeof hfGradioClient.inspectImage, 'function');

  console.log('\nPASS: All Stage 0b hardcoded-value removals verified.');
}

runStage0bTests()
  .then(async () => {
    await closeApplicationPool();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('[Stage 0b Test Error]:', err);
    await closeApplicationPool();
    process.exit(1);
  });
