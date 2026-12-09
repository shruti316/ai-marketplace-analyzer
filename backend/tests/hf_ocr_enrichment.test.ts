import assert from 'node:assert';
import { enrichHfOcrFindings, parseOcrFieldsFromRawText } from '../src/modules/investigate/hf_ocr_enrichment';

function run() {
  const sampleDetectedText = [
    'boAt Rockerz 450 Wireless Headphones',
    'Model: Rockerz 450 Pro',
    'MRP: Rs. 1,499.00 (Incl. of all taxes)',
    'Net Qty: 1 Unit',
    'Batch No: BT26A09',
    'Mfg Date: 09/2026',
    'Mfd by: Imagine Marketing Ltd., Mumbai 400093',
  ].join('\n');

  const parsed = parseOcrFieldsFromRawText(sampleDetectedText, 'boAt');
  assert.strictEqual(parsed.extracted_brand, 'boAt');
  assert.strictEqual(parsed.extracted_product_name, 'boAt Rockerz 450 Wireless Headphones');
  assert.strictEqual(parsed.extracted_model_number, 'Rockerz 450 Pro');
  assert.strictEqual(parsed.extracted_mrp, 1499);
  assert.strictEqual(parsed.extracted_net_quantity, '1 Unit');
  assert.strictEqual(parsed.extracted_batch_code, 'BT26A09');
  assert.strictEqual(parsed.extracted_mfg_date, '09/2026');
  assert.strictEqual(parsed.extracted_manufacturer, 'Imagine Marketing Ltd., Mumbai 400093');
  assert.strictEqual(parsed.extracted_expiry_date, null);

  // Verify enrichment overrides comma-truncated legacy HF values (e.g. 149 instead of 1499, BT26A instead of BT26A09)
  const enriched = enrichHfOcrFindings({
    ocrFindings: {
      detected_text: sampleDetectedText,
      word_count: 37,
      compliance_status: 'MRP Inflation Mismatch',
      extracted_mrp: 149,
      extracted_batch_code: 'BT26A',
      extracted_net_quantity: null,
      extracted_manufacturer: null,
      statutory_fields: null,
    },
    productTitle: 'boAt Rockerz 450 Bluetooth Headphones (1 Unit)',
    canonicalBrand: 'boAt',
    listingMrp: 1499,
    timestampIso: '2026-12-08T21:45:00Z',
  });

  assert.strictEqual(enriched.extracted_mrp, 1499);
  assert.strictEqual(enriched.extracted_batch_code, 'BT26A09');
  assert.strictEqual(enriched.extracted_net_quantity, '1 Unit');
  assert.strictEqual(enriched.extracted_manufacturer, 'Imagine Marketing Ltd., Mumbai 400093');
  assert.strictEqual(enriched.extracted_model_number, 'Rockerz 450 Pro');
  assert.strictEqual(enriched.compliance_status, 'COMPLIANT_MATCH');
  assert.ok(enriched.statutory_fields?.mrp);
  assert.strictEqual(enriched.statutory_fields.mrp.normalized_value, '₹1499.00');
  assert.strictEqual(enriched.listing_conflicts.mrp_status, 'MATCH');
  assert.strictEqual(enriched.listing_conflicts.mrp_matches_listing_claimed_mrp, true);
  assert.strictEqual(enriched.listing_conflicts.conflicts_count, 0);

  // Verify genuine MRP mismatch still surfaces accurately
  const mismatched = enrichHfOcrFindings({
    ocrFindings: {
      detected_text: 'Sample Pack\nMRP: Rs. 999.00\nNet Qty: 200 g',
      word_count: 9,
      compliance_status: 'UNASSESSED',
      extracted_mrp: 999,
      statutory_fields: null,
    },
    productTitle: 'Sample Pack 200 g',
    canonicalBrand: 'SampleBrand',
    listingMrp: 1499,
    timestampIso: '2026-12-08T21:45:00Z',
  });
  assert.strictEqual(mismatched.compliance_status, 'MRP_DISCREPANCY_OBSERVED');
  assert.strictEqual(mismatched.listing_conflicts.mrp_status, 'MISMATCH_LOWER_PACK_MRP');
  assert.strictEqual(mismatched.listing_conflicts.conflicts_count, 1);

  // Verify empty OCR never fabricates fields
  const emptyEnriched = enrichHfOcrFindings({
    ocrFindings: {
      detected_text: '',
      word_count: 0,
      compliance_status: 'NO_PACKAGING_TEXT_DETECTED',
      statutory_fields: null,
    },
    productTitle: 'Unlabeled Mug',
    canonicalBrand: 'Generic',
    listingMrp: 299,
  });
  assert.strictEqual(emptyEnriched.extracted_mrp, null);
  assert.strictEqual(emptyEnriched.extracted_brand, null);
  assert.strictEqual(emptyEnriched.extracted_batch_code, null);
  assert.strictEqual(emptyEnriched.statutory_fields, null);

  console.log('hf_ocr_enrichment.test.ts PASSED (all assertions green)');
}

run();
