import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { investigateService } from '../src/modules/investigate/investigate.service';
import { neuralOcrService } from '../src/modules/investigate/neural_ocr_service';
import { closeApplicationPool } from '../src/config/database';

async function runStage0Tests() {
  console.log('=============================================================================');
  console.log('STAGE 0 TEST: Measured CV/OCR Metrics vs UNASSESSED (Zero Hardcoding)');
  console.log('=============================================================================\n');

  const imgAPath = path.resolve(__dirname, '../../data/reference_catalog_images/sonata_77083pp01.jpg');
  const imgBPath = path.resolve(__dirname, '../../data/ocr_remediation_dev_images/rem_hul_tea_back_clear.jpg');

  assert.ok(fs.existsSync(imgAPath), `Missing test image A: ${imgAPath}`);
  assert.ok(fs.existsSync(imgBPath), `Missing test image B: ${imgBPath}`);

  const imgAB64 = fs.readFileSync(imgAPath).toString('base64');
  const imgBB64 = fs.readFileSync(imgBPath).toString('base64');

  const resA = await investigateService.inspectImage({
    image_base64: imgAB64,
    canonical_product_id: '77083PP01',
    canonical_brand: 'Sonata',
    product_title: 'Sonata Analog Watch',
  });

  const resB = await investigateService.inspectImage({
    image_base64: imgBB64,
    canonical_brand: 'Brooke Bond',
    product_title: 'Red Label Tea Packaging',
  });

  console.log('Image A measured summary:', {
    status: resA.processing_status,
    dims: `${resA.image_metadata.width}x${resA.image_metadata.height}`,
    format: resA.image_metadata.format,
    blur: resA.quality_findings.blur_score,
    brightness: resA.quality_findings.mean_brightness,
    contrast: resA.quality_findings.contrast_std,
    clip_sim: resA.clip_alignment?.cosine_similarity,
    ocr_words: resA.ocr_findings.word_count,
  });

  console.log('Image B measured summary:', {
    status: resB.processing_status,
    dims: `${resB.image_metadata.width}x${resB.image_metadata.height}`,
    format: resB.image_metadata.format,
    blur: resB.quality_findings.blur_score,
    brightness: resB.quality_findings.mean_brightness,
    contrast: resB.quality_findings.contrast_std,
    clip_sim: resB.clip_alignment?.cosine_similarity,
    ocr_words: resB.ocr_findings.word_count,
  });

  // 1. Real measured dimensions and quality metrics (never null when completed, never identical across distinct images)
  assert.strictEqual(resA.processing_status, 'COMPLETED');
  assert.strictEqual(resB.processing_status, 'COMPLETED');
  assert.strictEqual(resA.quality_findings.status, 'ASSESSED');
  assert.strictEqual(resB.quality_findings.status, 'ASSESSED');

  assert.ok(typeof resA.image_metadata.width === 'number' && resA.image_metadata.width > 0);
  assert.ok(typeof resB.image_metadata.width === 'number' && resB.image_metadata.width > 0);
  assert.ok(typeof resA.quality_findings.blur_score === 'number');
  assert.ok(typeof resB.quality_findings.blur_score === 'number');

  // 2. Prove two different images yield genuinely different measured CV/OCR metrics
  const metricsDiffer =
    resA.image_metadata.width !== resB.image_metadata.width ||
    resA.image_metadata.height !== resB.image_metadata.height ||
    resA.quality_findings.blur_score !== resB.quality_findings.blur_score ||
    resA.quality_findings.contrast_std !== resB.quality_findings.contrast_std ||
    resA.quality_findings.mean_brightness !== resB.quality_findings.mean_brightness;
  assert.ok(metricsDiffer, 'Two distinct images MUST produce different measured dimensions/quality metrics');
  assert.notStrictEqual(
    resA.clip_alignment.cosine_similarity,
    resB.clip_alignment.cosine_similarity,
    'Two distinct images must produce different CLIP similarity measurements'
  );
  assert.notStrictEqual(
    resA.quality_findings.blur_score,
    185.0,
    'Legacy hardcoded blur_score 185.0 placeholder must not appear identically for real images'
  );

  // 3. Prove physical OCR actually ran on Image B packaging instead of returning null/0 placeholder
  assert.strictEqual(resB.ocr_findings.status, 'ASSESSED');
  assert.ok(
    typeof resB.ocr_findings.detected_text === 'string' && resB.ocr_findings.detected_text.trim().length > 0,
    'Packaging image must return real extracted OCR text rather than null placeholder'
  );
  assert.ok(
    typeof resB.ocr_findings.word_count === 'number' && resB.ocr_findings.word_count > 0,
    'Packaging image must return positive word count'
  );

  // 4. Prove invalid/undecodable image returns explicit UNASSESSED (null metrics, zero penalty)
  const badRes = await investigateService.inspectImage({
    image_base64: Buffer.from('not-an-image-payload').toString('base64'),
  });
  assert.strictEqual(badRes.processing_status, 'UNASSESSED');
  assert.strictEqual(badRes.quality_findings.status, 'UNASSESSED');
  assert.strictEqual(badRes.quality_findings.blur_score, null);
  assert.strictEqual(badRes.quality_findings.contrast_std, null);
  assert.strictEqual(badRes.quality_findings.mean_brightness, null);
  assert.strictEqual(badRes.ocr_findings.status, 'UNASSESSED');
  assert.strictEqual(badRes.ocr_findings.word_count, null);
  assert.strictEqual(badRes.clip_alignment.status, 'UNASSESSED');
  assert.strictEqual(badRes.clip_alignment.cosine_similarity, null);
  assert.strictEqual(badRes.zero_penalty_applied, true);
  assert.strictEqual(badRes.counterfeit_probability, null);

  console.log('\nPASS: Stage 0 test suite verified distinct measured metrics + UNASSESSED handling.');
}

runStage0Tests()
  .then(async () => {
    await neuralOcrService.shutdownWorker();
    await closeApplicationPool();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('[Stage 0 Test Error]:', err);
    await neuralOcrService.shutdownWorker();
    await closeApplicationPool();
    process.exit(1);
  });
