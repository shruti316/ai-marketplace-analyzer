/**
 * Milestone 4.3 Packaging OCR Performance & Statutory Metrology Integration Test Suite.
 *
 * Test classification breakdown (strictly documented per deliverable requirements):
 * - Real Image Inference Tests (1-4): Execute RapidOCR ONNX CPU & WinRT OCR on real photographs.
 * - Fallback / Explicit Failure-State Tests (5-6): Verify deterministic failure states without fabricated data.
 * - End-to-End Orchestrator Integration Tests (7-8): Full pipeline URL/image -> Packaging Classifier -> OCR -> Extraction -> Trust Report.
 */

import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { neuralOcrService } from '../src/modules/investigate/neural_ocr_service';
import { investigationOrchestrator } from '../src/modules/investigate/investigation_orchestrator';
import { closeApplicationPool } from '../src/config/database';

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const BENCH_IMG_DIR = path.join(PROJECT_ROOT, 'data/ocr_benchmark_images');
const REF_IMG_DIR = path.join(PROJECT_ROOT, 'data/reference_catalog_images');

async function runMilestone43Tests() {
  console.log('=============================================================================');
  console.log('MILESTONE 4.3 — PACKAGING OCR, STATUTORY EXTRACTION & ORCHESTRATOR TESTS');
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

  const tataAgniPath = path.join(BENCH_IMG_DIR, '8901052034598_ingredients_en.jpg');
  const patanjaliPath = path.join(BENCH_IMG_DIR, '8906021883191_ingredients_en.jpg');
  const sonataPath = path.join(REF_IMG_DIR, 'sonata_77083pp01.jpg');

  assert(fs.existsSync(tataAgniPath), 'Tata Tea Agni packaging image must exist');
  assert(fs.existsSync(patanjaliPath), 'Patanjali bilingual packaging image must exist');
  assert(fs.existsSync(sonataPath), 'Sonata watch ordinary photo must exist');

  // -------------------------------------------------------------------------
  // TEST 1 [Real Image Inference]: Clear English Indian Statutory Label
  // -------------------------------------------------------------------------
  console.log('\n--- TEST 1 [Real Image Inference]: Indian Statutory Packaging (Tata Tea Agni) ---');
  const t1 = await neuralOcrService.inspectPackaging(
    [{ image_path: tataAgniPath, image_source: 'LOCAL_FILE' }],
    { category: 'food', engine: 'rapidocr', lang: 'auto' }
  );

  console.log('Test 1 Summary:', {
    pkg_status: t1.packaging_identification_status,
    compliance: t1.compliance_status,
    engine: t1.ocr_engine_provenance?.ocr_engine,
    model_version: t1.ocr_engine_provenance?.ocr_model_version,
    latency_ms: t1.ocr_engine_provenance?.execution_time_ms,
    fields_count: t1.statutory_fields_extracted_count,
    mrp: t1.fields.mrp?.normalized_value,
    net_qty: t1.fields.net_quantity?.normalized_value,
    batch: t1.fields.batch_number?.normalized_value,
    fssai: t1.fields.licence_registrations?.normalized_value,
  });

  assert(t1.packaging_identification_status === 'PACKAGING_IMAGE_FOUND', 'Must identify genuine packaging image');
  assert(t1.compliance_status === 'TEXT_EXTRACTED_SUCCESSFULLY', 'Compliance status must be TEXT_EXTRACTED_SUCCESSFULLY');
  assert(t1.ocr_executed_count === 1, 'OCR must execute on the identified packaging image');
  assert(t1.ocr_engine_provenance?.ocr_engine === 'RAPIDOCR_ONNX_CPU', 'Must execute on RAPIDOCR_ONNX_CPU');
  assert(t1.fields.mrp?.normalized_value === '₹40.00', 'Must extract exact MRP ₹40.00');
  assert(t1.fields.mrp?.currency === 'INR', 'Must record currency INR');
  assert(t1.fields.mrp?.source_image_sha256.length === 64, 'Field must include 64-char source image SHA-256');
  assert(Array.isArray(t1.fields.mrp?.bounding_box) && t1.fields.mrp.bounding_box.length === 4, 'Field must preserve bounding box');
  assert(t1.fields.net_quantity?.normalized_value === '100 g', 'Must extract net quantity 100 g');
  assert(t1.fields.batch_number?.normalized_value === '18I162C', 'Must extract batch number 18I162C');
  assert(t1.fields.licence_registrations?.normalized_value?.includes('10014031001025') === true, 'Must extract FSSAI licence');
  assert(t1.counterfeit_probability === null, 'Counterfeit probability must remain null');
  assert(t1.zero_penalty_applied === true, 'Zero-penalty invariant must be true');

  // -------------------------------------------------------------------------
  // TEST 2 [Real Image Inference]: Bilingual Hindi (Devanagari) + English Label
  // -------------------------------------------------------------------------
  console.log('\n--- TEST 2 [Real Image Inference]: Bilingual Hindi+English Label (Patanjali) ---');
  const t2 = await neuralOcrService.inspectPackaging(
    [{ image_path: patanjaliPath, image_source: 'LOCAL_FILE' }],
    { category: 'cosmetics', engine: 'rapidocr', lang: 'auto' }
  );

  console.log('Test 2 Summary:', {
    pkg_status: t2.packaging_identification_status,
    scripts: t2.per_image_results[0]?.ocr_result?.detected_scripts,
    net_qty: t2.fields.net_quantity?.normalized_value,
    licence: t2.fields.licence_registrations?.normalized_value,
    packer_applicable: t2.fields.packer?.applicable_for_category,
    packer_status: t2.fields.packer?.validation_status,
  });

  assert(t2.packaging_identification_status === 'PACKAGING_IMAGE_FOUND', 'Must identify bilingual packaging image');
  assert(
    t2.per_image_results[0]?.ocr_result?.detected_scripts?.includes('Devanagari') === true,
    'Must detect real Devanagari/Hindi script characters on packaging'
  );
  assert(
    t2.fields.licence_registrations?.normalized_value?.includes('Uttra/Ayu-181/2009') === true,
    'Must extract AYUSH licence Uttra/Ayu-181/2009'
  );
  assert(t2.fields.packer?.applicable_for_category === false, 'Cosmetics profile must not require packer field blindly');
  assert(t2.fields.packer?.validation_status === 'NOT_APPLICABLE_FOR_CATEGORY', 'Unapplicable missing field must be marked NOT_APPLICABLE_FOR_CATEGORY');

  // -------------------------------------------------------------------------
  // TEST 3 [Real Image Inference]: Ordinary Product Photo Rejection + Multi-Image Support
  // -------------------------------------------------------------------------
  console.log('\n--- TEST 3 [Real Image Inference]: Negative Control (Ordinary Product Photo) & Multi-Image ---');
  const t3Single = await neuralOcrService.inspectPackaging(
    [{ image_path: sonataPath, image_source: 'LISTING_MAIN_IMAGE' }],
    { category: 'watches' }
  );

  assert(t3Single.packaging_identification_status === 'NO_PACKAGING_IMAGE', 'Clean watch photo must be classified as NO_PACKAGING_IMAGE');
  assert(t3Single.ocr_executed_count === 0, 'Statutory OCR MUST NOT run indiscriminately on ordinary product photos');
  assert(t3Single.compliance_status === 'NO_PACKAGING_TEXT_DETECTED', 'Missing packaging image must yield NO_PACKAGING_TEXT_DETECTED');
  assert(t3Single.zero_penalty_applied === true, 'Zero penalty must be guaranteed');

  const t3Multi = await neuralOcrService.inspectPackaging(
    [
      { image_path: sonataPath, image_source: 'LISTING_MAIN_IMAGE' },
      { image_path: tataAgniPath, image_source: 'MARKETPLACE_GALLERY' },
    ],
    { category: 'food' }
  );
  assert(t3Multi.candidates_inspected_count === 2, 'Multi-image pipeline must inspect all 2 candidates');
  assert(t3Multi.packaging_images_count === 1, 'Multi-image pipeline must identify exactly 1 packaging image');
  assert(t3Multi.ocr_executed_count === 1, 'Multi-image pipeline must execute OCR ONLY on the packaging image, skipping the hero shot');
  assert(t3Multi.fields.mrp?.normalized_value === '₹40.00', 'Multi-image aggregation must surface statutory MRP from gallery angle');

  // -------------------------------------------------------------------------
  // TEST 4 [Real Image Inference]: Windows WinRT OCR Fallback Engine
  // -------------------------------------------------------------------------
  console.log('\n--- TEST 4 [Real Image Inference]: Windows Native WinRT OCR Engine ---');
  const t4 = await neuralOcrService.inspectPackaging(
    [{ image_path: tataAgniPath, image_source: 'LOCAL_FILE' }],
    { category: 'food', engine: 'winrt' }
  );
  assert(t4.ocr_engine_provenance?.ocr_engine === 'WINRT_WINOCR', 'Explicit winrt mode must invoke WINRT_WINOCR');
  assert((t4.raw_ocr_text?.length ?? 0) > 50, 'WinRT must extract real text from image');

  // -------------------------------------------------------------------------
  // TEST 5 [Explicit Failure State]: Forced OCR Engine Unavailability & Download Failure
  // -------------------------------------------------------------------------
  console.log('\n--- TEST 5 [Explicit Failure State]: Forced OCR Failure & Download Failure ---');
  const t5Fail = await neuralOcrService.inspectPackaging(
    [{ image_path: tataAgniPath, image_source: 'USER_SUPPLIED_PACKAGING', explicit_packaging_evidence: true }],
    { category: 'food', engine: 'force_fail' }
  );
  assert(t5Fail.compliance_status === 'OCR_FAILED', 'Forced OCR failure must return explicit OCR_FAILED state');
  assert(t5Fail.ocr_engine_provenance?.fallback_applied === true, 'Fallback flag must be set on failure');
  assert(t5Fail.raw_ocr_text === null, 'Must never fabricate raw OCR text on failure');
  assert(t5Fail.statutory_fields_extracted_count === 0, 'Must never invent statutory fields on failure');
  assert(t5Fail.zero_penalty_applied === true, 'Failure must never penalize trust score');

  const t5DownloadFail = await neuralOcrService.inspectPackaging(
    [{ image_url: 'https://invalid.local/nonexistent_packaging.jpg', image_source: 'MARKETPLACE_GALLERY', download_failed: true, failure_reason: 'HTTP_404' }]
  );
  assert(t5DownloadFail.packaging_identification_status === 'IMAGE_DOWNLOAD_FAILED', 'Failed downloads must explicitly return IMAGE_DOWNLOAD_FAILED');
  assert(t5DownloadFail.ocr_executed_count === 0, 'Must not run OCR on failed image download');

  // -------------------------------------------------------------------------
  // TEST 6 [Integration Test]: End-to-End Orchestrator with Supplementary Packaging Image
  // -------------------------------------------------------------------------
  console.log('\n--- TEST 6 [Integration Test]: End-to-End Orchestrator with Packaging Evidence ---');
  const tataAgniB64 = fs.readFileSync(tataAgniPath).toString('base64');
  const sonataB64 = fs.readFileSync(sonataPath).toString('base64');

  const report = await investigationOrchestrator.orchestrate({
    product_title: 'Tata Tea Agni Special Leaf Blend 100 g',
    brand: 'Tata Consumer Products',
    category: 'Grocery',
    observed_price_inr: 38,
    mrp_inr: 40,
    image_base64: sonataB64,
    packaging_images: [tataAgniB64],
  });

  const ocrSec = report.section_6_visual_packaging.packaging_ocr;
  console.log('Orchestrator Packaging Section:', {
    pkg_status: ocrSec.packaging_identification_status,
    compliance: ocrSec.compliance_status,
    engine: ocrSec.ocr_engine_provenance?.ocr_engine,
    mrp: ocrSec.detected_mrp,
    net_qty: ocrSec.net_quantity,
    batch: ocrSec.batch_code,
    licence: ocrSec.licence_registrations,
    mrp_matches_listing: ocrSec.evidence_separation?.independently_verified_information?.mrp_matches_listing_claimed_mrp,
    brand_matches_mfg: ocrSec.evidence_separation?.independently_verified_information?.manufacturer_matches_listing_brand,
    counterfeit_prob: ocrSec.counterfeit_probability,
    trust_score: report.summary.overall_trust_score,
  });

  assert(ocrSec.packaging_identification_status === 'PACKAGING_IMAGE_FOUND', 'Orchestrator must report PACKAGING_IMAGE_FOUND');
  assert(ocrSec.compliance_status === 'TEXT_EXTRACTED_SUCCESSFULLY', 'Orchestrator must report TEXT_EXTRACTED_SUCCESSFULLY');
  assert(ocrSec.detected_mrp === '₹40.00', 'Orchestrator must expose normalized OCR MRP ₹40.00');
  assert(ocrSec.net_quantity === '100 g', 'Orchestrator must expose normalized Net Qty 100 g');
  assert(ocrSec.batch_code === '18I162C', 'Orchestrator must expose normalized Batch 18I162C');
  assert(ocrSec.evidence_separation !== undefined, 'Orchestrator must preserve strict evidence separation structure');
  assert(
    ocrSec.evidence_separation?.independently_verified_information?.mrp_matches_listing_claimed_mrp === true,
    'Must verify OCR MRP (₹40) matches declared listing MRP (₹40)'
  );
  assert(ocrSec.counterfeit_probability === null, 'OCR evidence must never establish counterfeit probability');
  assert(report.summary.overall_trust_score >= 0 && report.summary.overall_trust_score <= 100, 'Trust score must remain bounded [0,100]');

  // -------------------------------------------------------------------------
  // TEST 7 [M4.3-R1 Real-Image Regressions]: Damaged MRP, Multi-Numeric USP, Rot90 Speed, No ₹7 False Positive
  // -------------------------------------------------------------------------
  console.log('\n--- TEST 7 [M4.3-R1 Regressions]: Damaged MRP, USP Separation, Rot90 Speed & Noise Rejection ---');
  const nescafePath = path.join(BENCH_IMG_DIR, '89006733_ing.jpg');
  const milkbikisPath = path.join(BENCH_IMG_DIR, '8901063012493_packaging_en.jpg');
  const rot90Path = path.join(BENCH_IMG_DIR, '8901052034598_rot90.jpg');
  const blurPath = path.join(BENCH_IMG_DIR, '8901052034598_blur_lowres.jpg');

  const t7Nescafe = await neuralOcrService.inspectPackaging([{ image_path: nescafePath, image_source: 'LOCAL_FILE' }], { category: 'food', engine: 'rapidocr' });
  assert(t7Nescafe.fields.mrp?.normalized_value === '₹70.00', `Nescafe damaged MPP/tax label must extract ₹70.00 (got ${t7Nescafe.fields.mrp?.normalized_value})`);
  assert(t7Nescafe.fields.inclusive_of_taxes?.normalized_value === 'Inclusive of all taxes', 'Must detect damaged Inclusive of all taxes phrase');

  const t7Bikis = await neuralOcrService.inspectPackaging([{ image_path: milkbikisPath, image_source: 'LOCAL_FILE' }], { category: 'food', engine: 'rapidocr' });
  assert(t7Bikis.fields.mrp?.normalized_value === '₹5.00', `MilkBikis multi-numeric pack must extract ₹5.00 instead of 0.14/g (got ${t7Bikis.fields.mrp?.normalized_value})`);
  assert(t7Bikis.fields.mfg_or_pkd_date?.normalized_value === '24/05/25', `MilkBikis PKD date must not confuse 05.00 price as date (got ${t7Bikis.fields.mfg_or_pkd_date?.normalized_value})`);

  const t7Rot = await neuralOcrService.inspectPackaging([{ image_path: rot90Path, image_source: 'LOCAL_FILE' }], { category: 'food', engine: 'rapidocr' });
  assert(t7Rot.ocr_engine_provenance?.orientation_recovered_deg === 270, `Rot90 image must recover upright 270° angle (got ${t7Rot.ocr_engine_provenance?.orientation_recovered_deg})`);
  assert((t7Rot.ocr_engine_provenance?.execution_time_ms ?? 99999) < 15000, `Rot90 latency must stay well below old 28.9s overhead (got ${t7Rot.ocr_engine_provenance?.execution_time_ms}ms)`);

  const t7Blur = await neuralOcrService.inspectPackaging([{ image_path: blurPath, image_source: 'LOCAL_FILE' }], { category: 'food', engine: 'rapidocr' });
  assert(t7Blur.fields.mrp?.normalized_value !== '₹7' && t7Blur.fields.mrp?.normalized_value !== '₹7.00', `Blurry low-res label must reject spurious ₹7 recycling/symbol false positive (got ${t7Blur.fields.mrp?.normalized_value})`);

  // -------------------------------------------------------------------------
  // TEST 8 [M4.3-R1 Unit Regression]: Ambiguous Multiple Prices & Placeholder Non-Hallucination
  // -------------------------------------------------------------------------
  console.log('\n--- TEST 8 [M4.3-R1 Unit Regression]: Ambiguous Competing MRP & Placeholder Guard ---');
  const pythonExe = path.join(PROJECT_ROOT, '.venv/Scripts/python.exe');
  const pyCheck = execFileSync(pythonExe, [
    '-c',
    `
import json
from src.ocr.statutory_label_extractor import StatutoryLabelExtractor
c1 = StatutoryLabelExtractor.extract("N145,00-0.73Per97160.00-0.80Per9\\nBATCH NO. 23D06C", category="food")
c2 = StatutoryLabelExtractor.extract("FOR BATCH NO., MFD., USE BY, MRP ₹(Incl. of all taxes), Unit Sale Price ₹\\nSee the bottom of the can\\nNet Weight: 200g", category="food")
c3 = StatutoryLabelExtractor.extract("Date of Packaging\\nUse By\\n17/013/26\\n18/03/25", category="food")
print(json.dumps({"c1_mrp": c1["fields"]["mrp"], "c2_mrp": c2["fields"]["mrp"], "c3_date": c3["fields"]["mfg_or_pkd_date"]}))
    `.trim(),
  ], { cwd: PROJECT_ROOT, encoding: 'utf-8' });
  const parsedPy = JSON.parse(pyCheck);
  assert(parsedPy.c1_mrp.validation_status === 'AMBIGUOUS_MULTIPLE_CANDIDATES', `Multiple competing prices must report AMBIGUOUS_MULTIPLE_CANDIDATES (got ${parsedPy.c1_mrp.validation_status})`);
  assert(parsedPy.c1_mrp.normalized_value === null, 'Ambiguous competing prices must set normalized_value=null instead of guessing');
  assert(Array.isArray(parsedPy.c1_mrp.candidate_values) && parsedPy.c1_mrp.candidate_values.length === 2, 'Ambiguous MRP must preserve both candidate prices');
  assert(parsedPy.c2_mrp.normalized_value === null && parsedPy.c2_mrp.validation_status === 'NOT_VISIBLE_ON_IMAGE', 'Bottom-of-can placeholder must never invent MRP from net weight');
  assert(parsedPy.c3_date.normalized_value === '18/03/25', `Must reject invalid 17/013 and extract chronological earliest valid date 18/03/25 (got ${parsedPy.c3_date.normalized_value})`);

  // -------------------------------------------------------------------------
  // TEST 9 [M4.3-R2 Real-ONNX Generalization]: Watch/Screen Rejection, Devanagari Upright & Uncalibrated Semantics
  // -------------------------------------------------------------------------
  console.log('\n--- TEST 9 [M4.3-R2 Real-ONNX Regressions]: Watch Dial, Smartwatch UI Rejection & Devanagari Upright ---');
  const tagHeuerPath = path.join(PROJECT_ROOT, 'data/reference_catalog_images/tag_heuer_cau1116_ba0858.jpg');
  const noiseWatchPath = path.join(PROJECT_ROOT, 'data/reference_catalog_images/noise_colorfit_pulse.jpg');
  const daburHindiPath = path.join(PROJECT_ROOT, 'data/ocr_remediation_dev_images/rem_dabur_hingoli_hindi_curved.jpg');
  const maggiMixPath = path.join(PROJECT_ROOT, 'data/ocr_remediation_dev_images/rem_maggi_bottle_mixed_orient_side.jpg');

  const t9Tag = await neuralOcrService.inspectPackaging([{ image_path: tagHeuerPath, image_source: 'LOCAL_FILE' }], { category: 'watches', engine: 'rapidocr' });
  assert(t9Tag.packaging_identification_status === 'NO_PACKAGING_IMAGE', `Watch dial with bezel numerals must be rejected as NO_PACKAGING_IMAGE (got ${t9Tag.packaging_identification_status})`);
  assert(t9Tag.ocr_executed_count === 0 && t9Tag.zero_penalty_applied === true, 'Rejected watch dial must skip statutory OCR with zero penalty');

  const t9Noise = await neuralOcrService.inspectPackaging([{ image_path: noiseWatchPath, image_source: 'LOCAL_FILE' }], { category: 'wearables', engine: 'rapidocr' });
  assert(t9Noise.packaging_identification_status === 'NO_PACKAGING_IMAGE', `Smartwatch screen UI must be rejected as NO_PACKAGING_IMAGE (got ${t9Noise.packaging_identification_status})`);

  const t9Dabur = await neuralOcrService.inspectPackaging([{ image_path: daburHindiPath, image_source: 'LOCAL_FILE' }], { category: 'food', engine: 'rapidocr' });
  assert(t9Dabur.packaging_identification_status === 'PACKAGING_IMAGE_FOUND', 'Curved Devanagari packaging must pass classifier');
  assert(t9Dabur.ocr_engine_provenance?.inference_status === 'SUCCESS', 'Devanagari packaging must succeed on RapidOCR ONNX CPU');
  assert(t9Dabur.ocr_engine_provenance?.confidence_calibrated === false, 'Provenance must explicitly declare uncalibrated confidence');
  assert(/[\u0900-\u097F]/.test(t9Dabur.raw_ocr_text || ''), 'Devanagari shirorekha guard must recover upright Devanagari characters');

  const t9Maggi = await neuralOcrService.inspectPackaging([{ image_path: maggiMixPath, image_source: 'LOCAL_FILE' }], { category: 'food', engine: 'rapidocr' });
  assert(t9Maggi.ocr_engine_provenance?.inference_status === 'SUCCESS', `Mixed-orientation label must execute cleanly without fallback (got ${t9Maggi.ocr_engine_provenance?.inference_status})`);

  // -------------------------------------------------------------------------
  // TEST 10 [M4.3-R2 Unit Regression]: Dot-Matrix MRP3, Spatial Key-Value Pairs, PKD Above Value, Multipack & LIC.N0
  // -------------------------------------------------------------------------
  console.log('\n--- TEST 10 [M4.3-R2 Unit Regression]: Columnar Dot-Matrix MRP, Spatial Row Pairing, Multipack & Uncalibrated Flag ---');
  const pyR2Check = execFileSync(pythonExe, [
    '-c',
    `
import json
from src.ocr.statutory_label_extractor import StatutoryLabelExtractor

d1 = StatutoryLabelExtractor.extract(
    "240 (Rs.0.96/s)\\nMRP3\\nIncl. of all taxes\\n25/11/17\\nPKD.:\\nLIC.N0. 10012031000312",
    category="food"
)
d2_lines = [
    {"text": "BATCH NO.", "confidence": 0.95, "bbox": [10, 100, 90, 20]},
    {"text": "Zinc helps reduce fatigue", "confidence": 0.94, "bbox": [150, 140, 220, 22]},
    {"text": "37A.M2", "confidence": 0.92, "bbox": [210, 100, 80, 20]},
    {"text": "NET WEIGHT:", "confidence": 0.95, "bbox": [10, 180, 100, 20]},
    {"text": "4 N x 50 g = 200 g", "confidence": 0.94, "bbox": [130, 180, 150, 20]},
]
d2 = StatutoryLabelExtractor.extract("\\n".join(x["text"] for x in d2_lines), lines=d2_lines, category="food")
print(json.dumps({"d1": d1, "d2": d2}))
    `.trim(),
  ], { cwd: PROJECT_ROOT, encoding: 'utf-8' });
  const parsedR2 = JSON.parse(pyR2Check);
  assert(parsedR2.d1.fields.mrp?.normalized_value === '₹240.00', `Must extract columnar dot-matrix MRP3 + unit rate as ₹240.00 (got ${parsedR2.d1.fields.mrp?.normalized_value})`);
  assert(parsedR2.d1.fields.mfg_or_pkd_date?.normalized_value === '25/11/17', `Must extract date immediately above PKD label (got ${parsedR2.d1.fields.mfg_or_pkd_date?.normalized_value})`);
  assert(String(parsedR2.d1.fields.licence_registrations?.normalized_value || '').includes('10012031000312'), 'Must tolerate LIC.N0. zero-for-O substitution');
  assert(parsedR2.d1.confidence_calibrated === false && parsedR2.d1.confidence_calibration_status === 'UNCALIBRATED_HEURISTIC_CTC_SCORE', 'Statutory output must carry explicit uncalibrated flag');
  assert(parsedR2.d2.fields.batch_number?.normalized_value === '37A.M2', `Spatial row pairing must link BATCH NO. to 37A.M2 despite interleaved column (got ${parsedR2.d2.fields.batch_number?.normalized_value})`);
  assert(parsedR2.d2.fields.net_quantity?.normalized_value === '200 g', `Multipack expression must extract total 200 g net quantity (got ${parsedR2.d2.fields.net_quantity?.normalized_value})`);

  console.log('\n=============================================================================');
  console.log(`ALL MILESTONE 4.3 TESTS PASSED: ${passed}/${total} assertions verified!`);
  console.log('=============================================================================');
}

runMilestone43Tests()
  .catch((err) => {
    console.error('[FATAL M4.3 TEST ERROR]', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    neuralOcrService.shutdownWorker();
    await closeApplicationPool();
  });
