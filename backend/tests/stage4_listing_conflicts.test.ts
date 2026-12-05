import assert from 'assert';
import { evaluateListingPackagingConflicts, PackagingOCRResult } from '../src/modules/investigate/neural_ocr_service';

function makeBaseOcr(mrpOverrides: Record<string, any> = {}): PackagingOCRResult {
  const ts = '2026-12-05T09:00:00Z';
  return {
    contract_version: '4.4.0-ocr-v1',
    packaging_identification_status: 'PACKAGING_IMAGE_FOUND',
    compliance_status: 'TEXT_EXTRACTED_SUCCESSFULLY',
    candidates_inspected_count: 1,
    deduplicated_candidates_count: 0,
    packaging_images_count: 1,
    ocr_executed_count: 1,
    zero_penalty_applied: true,
    counterfeit_probability: null,
    primary_packaging_image: null,
    ocr_engine_provenance: null,
    raw_ocr_text: 'MRP Rs 100.00 Net Qty 200 g',
    statutory_fields_extracted_count: 2,
    fields: {
      mrp: {
        field_name: 'mrp',
        applicable_for_category: true,
        raw_extracted_text: 'MRP Rs. 100.00',
        normalized_value: '₹100.00',
        currency: 'INR',
        source_image_sha256: 'abc',
        ocr_engine: 'rapidocr',
        ocr_model_version: '1.0',
        confidence: 0.94,
        reliability_band: 'HIGH_CORROBORATED',
        bounding_box: [10, 10, 120, 40],
        validation_status: 'EXTRACTED_AND_FORMAT_VALIDATED',
        extraction_timestamp: ts,
        ...mrpOverrides,
      },
      net_quantity: {
        field_name: 'net_quantity',
        applicable_for_category: true,
        raw_extracted_text: 'Net Qty 200 g',
        normalized_value: '200 g',
        currency: null,
        source_image_sha256: 'abc',
        ocr_engine: 'rapidocr',
        ocr_model_version: '1.0',
        confidence: 0.93,
        bounding_box: [10, 50, 120, 80],
        validation_status: 'EXTRACTED_AND_FORMAT_VALIDATED',
        extraction_timestamp: ts,
      },
    },
    calibration_metadata: {
      calibrated: false,
      status: 'UNCALIBRATED_FEASIBILITY_INSUFFICIENT',
      calibrator_type: null,
      ece_reference: null,
    },
    legal_disclaimer: 'Zero penalty disclaimer.',
    timestamp: ts,
  };
}

function run() {
  // 1. Selling price 1% above high-confidence MRP (101 vs 100) MUST trigger warning (no 2% tolerance)
  const strictOverMrp = evaluateListingPackagingConflicts({
    title: 'Sample Pack 200 g',
    brand: 'SampleBrand',
    listingMrp: 100,
    observedPrice: 101,
    ocrResult: makeBaseOcr(),
  });
  assert.strictEqual(strictOverMrp.mrp_high_confidence, true);
  assert.strictEqual(strictOverMrp.observed_price_exceeds_printed_mrp, true);
  assert.strictEqual(strictOverMrp.conflicts_count, 1);

  // 2. Equal to high-confidence printed MRP (100 vs 100) must NOT warn
  const equalMrp = evaluateListingPackagingConflicts({
    title: 'Sample Pack 200 g',
    brand: 'SampleBrand',
    listingMrp: 100,
    observedPrice: 100,
    ocrResult: makeBaseOcr(),
  });
  assert.strictEqual(equalMrp.observed_price_exceeds_printed_mrp, false);
  assert.strictEqual(equalMrp.conflicts_count, 0);

  // 3. Low-confidence MRP (confidence 0.60, MEDIUM_HEURISTIC) MUST NOT warn on MRP conflict or selling price > MRP
  const lowConfOcr = makeBaseOcr({
    confidence: 0.60,
    reliability_band: 'MEDIUM_HEURISTIC',
  });
  const lowConfRes = evaluateListingPackagingConflicts({
    title: 'Sample Pack 200 g',
    brand: 'SampleBrand',
    listingMrp: 150,
    observedPrice: 140,
    ocrResult: lowConfOcr,
  });
  assert.strictEqual(lowConfRes.mrp_high_confidence, false);
  assert.strictEqual(lowConfRes.observed_price_exceeds_printed_mrp, null);
  assert.strictEqual(lowConfRes.mrp_matches_listing_claimed_mrp, null);
  assert.strictEqual(lowConfRes.conflicts_count, 0);

  // 4. Missing values stay UNASSESSED with zero penalty
  const missingOcr = makeBaseOcr({
    normalized_value: null,
    raw_extracted_text: null,
    confidence: 0,
    validation_status: 'NOT_VISIBLE_ON_IMAGE',
    reliability_band: 'UNVERIFIED',
  });
  const missingRes = evaluateListingPackagingConflicts({
    title: 'Sample Pack',
    brand: '',
    listingMrp: null,
    observedPrice: null,
    ocrResult: missingOcr,
  });
  assert.strictEqual(missingRes.field_statuses?.mrp, 'UNASSESSED');
  assert.strictEqual(missingRes.field_statuses?.selling_vs_mrp, 'UNASSESSED');
  assert.strictEqual(missingRes.field_statuses?.net_quantity, 'UNASSESSED');
  assert.strictEqual(missingRes.zero_penalty_applied, true);
  assert.strictEqual(missingRes.conflicts_count, 0);

  console.log('PASS: Stage 4 listing-vs-printed-label checks verified (strict >MRP, high-conf MRP gate, zero-penalty UNASSESSED).');
}

run();
