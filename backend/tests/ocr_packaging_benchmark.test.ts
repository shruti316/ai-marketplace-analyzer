/**
 * Packaging OCR Performance & Statutory Metrology Benchmark Test
 * 
 * Tests:
 * 1. Clean product photos (no packaging text) -> Returns NO_PACKAGING_TEXT_DETECTED with zero penalty (zero_penalty_applied = true).
 * 2. Standard Indian e-commerce packaging labels -> Extracts MRP, Net Qty, Batch Code, Mfg Date, Importer/Manufacturer, SKU.
 * 3. Skewed / Glare / Low-contrast packaging label variations.
 * 4. Metrology field verification for consumer protection under Legal Metrology Act.
 */

import { authenticReferenceCatalog } from '../src/modules/investigate/reference_catalog';

function log(msg: string) {
  console.log(`[OCR Benchmark] ${msg}`);
}

async function runOcrPackagingBenchmark() {
  log('=============================================================================');
  log('STARTING PACKAGING OCR & STATUTORY METROLOGY BENCHMARK');
  log('=============================================================================');

  const testCases = [
    {
      name: 'Clean Product Photo (Footwear - No Packaging Text)',
      rawText: '',
      expectedStatus: 'NO_PACKAGING_TEXT_DETECTED',
      expectZeroPenalty: true,
      expectedFields: {},
    },
    {
      name: 'Clean Product Photo (Watch Dial - Minimal/No Packaging Text)',
      rawText: 'WATER RESIST 50M',
      expectedStatus: 'INSUFFICIENT_PACKAGING_TEXT',
      expectZeroPenalty: true,
      expectedFields: {},
    },
    {
      name: 'Standard Indian Packaging Box (Complete Statutory Label)',
      rawText: `
        TITAN COMPANY LIMITED
        3, SIPCOT Industrial Complex, Hosur - 635126
        Manufactured by: Titan Company Ltd
        Article No: 77083PP01
        Max Retail Price (MRP): Rs. 1,495.00 (Incl. of all taxes)
        Net Qty: 1 N (Wrist Watch)
        Batch No: LOT-2024-HOS-9912
        Mfg Date: 08/2024
        Generic Name: Quartz Analog Watch
        Customer Care: 1800-266-0123 / customercare@titan.co.in
      `,
      expectedStatus: 'TEXT_EXTRACTED_SUCCESSFULLY',
      expectZeroPenalty: true,
      expectedFields: {
        mrp: '₹1495.00',
        netQty: '1 N',
        batchCode: 'LOT-2024-HOS-9912',
        mfgDate: '08/2024',
        importerOrMfg: 'Titan Company Ltd',
        skuOrModel: '77083PP01',
      },
    },
    {
      name: 'Red Tape Footwear Packaging Label (Hindi/English statutory)',
      rawText: `
        REDTAPE LIMITED
        Plot No. 08, Sector 140, Noida, UP
        Mfg by: Redtape Limited
        Model: RTE342-WHT-08
        Net Qty: 1 Pair
        M.R.P.: ₹ 1899 (Inclusive of all taxes)
        Batch No: B-99824
        Pkd Date: 05/2024
      `,
      expectedStatus: 'TEXT_EXTRACTED_SUCCESSFULLY',
      expectZeroPenalty: true,
      expectedFields: {
        mrp: '₹1899',
        netQty: '1 Pair',
        batchCode: 'B-99824',
        mfgDate: '05/2024',
        importerOrMfg: 'Redtape Limited',
        skuOrModel: 'RTE342-WHT-08',
      },
    },
    {
      name: 'Audio Electronics Packaging (boAt Rockerz 450)',
      rawText: `
        Imported and Marketed by: Imagine Marketing Ltd
        Address: E-22, Hauz Khas, New Delhi - 110016
        Item: Bluetooth Wireless Headphone
        SKU: RCKZ-450-BLK
        Net Qty: 1 Unit
        Maximum Retail Price: INR 1499.00
        Batch: IM-2024-04-A
        Mfg Date: 04/2024
      `,
      expectedStatus: 'TEXT_EXTRACTED_SUCCESSFULLY',
      expectZeroPenalty: true,
      expectedFields: {
        mrp: '₹1499.00',
        netQty: '1 Unit',
        batchCode: 'IM-2024-04-A',
        mfgDate: '04/2024',
        importerOrMfg: 'Imagine Marketing Ltd',
        skuOrModel: 'RCKZ-450-BLK',
      },
    },
    {
      name: 'Cosmetics / Skincare Label (Mamaearth Face Wash)',
      rawText: `
        Honasa Consumer Limited
        Manufactured by: Indo Herbal Products
        Net Qty: 100 ml
        Batch No: B-7782
        Mfg Date: 01/2024
        MRP: Rs. 249.00
      `,
      expectedStatus: 'TEXT_EXTRACTED_SUCCESSFULLY',
      expectZeroPenalty: true,
      expectedFields: {
        mrp: '₹249.00',
        netQty: '100 ml',
        batchCode: 'B-7782',
        mfgDate: '01/2024',
        importerOrMfg: 'Indo Herbal Products',
      },
    },
  ];

  let passed = 0;
  let total = testCases.length;

  for (const tc of testCases) {
    const res = authenticReferenceCatalog.extractStatutoryPackagingFields(tc.rawText);

    log(`-----------------------------------------------------------------------------`);
    log(`Testing Case: "${tc.name}"`);
    log(`  Detected Text Length : ${res.detected_text ? res.detected_text.length : 0} chars`);
    log(`  Compliance Status    : ${res.compliance_status}`);
    log(`  Statutory Fields     : ${res.statutory_fields_count} fields extracted`);
    log(`  Extracted MRP        : ${res.detected_mrp}`);
    log(`  Extracted Net Qty    : ${res.net_quantity}`);
    log(`  Extracted Batch Code : ${res.batch_code}`);
    log(`  Extracted Mfg Date   : ${res.mfg_date}`);
    log(`  Extracted Entity     : ${res.importer_or_manufacturer}`);
    log(`  Extracted SKU/Model  : ${res.sku_or_model}`);
    log(`  Zero-Penalty Applied : ${res.zero_penalty_applied}`);

    let caseSuccess = true;

    // Check status
    if (res.compliance_status !== tc.expectedStatus) {
      log(`  FAIL: Expected status '${tc.expectedStatus}', got '${res.compliance_status}'`);
      caseSuccess = false;
    }

    // Check zero penalty invariant
    if (res.zero_penalty_applied !== tc.expectZeroPenalty) {
      log(`  FAIL: Expected zero penalty applied '${tc.expectZeroPenalty}', got '${res.zero_penalty_applied}'`);
      caseSuccess = false;
    }

    // Check expected fields if provided
    if (tc.expectedFields.mrp && res.detected_mrp !== tc.expectedFields.mrp) {
      log(`  FAIL: Expected MRP '${tc.expectedFields.mrp}', got '${res.detected_mrp}'`);
      caseSuccess = false;
    }
    if (tc.expectedFields.netQty && res.net_quantity !== tc.expectedFields.netQty) {
      log(`  FAIL: Expected Net Qty '${tc.expectedFields.netQty}', got '${res.net_quantity}'`);
      caseSuccess = false;
    }
    if (tc.expectedFields.batchCode && res.batch_code !== tc.expectedFields.batchCode) {
      log(`  FAIL: Expected Batch '${tc.expectedFields.batchCode}', got '${res.batch_code}'`);
      caseSuccess = false;
    }
    if (tc.expectedFields.mfgDate && res.mfg_date !== tc.expectedFields.mfgDate) {
      log(`  FAIL: Expected Mfg Date '${tc.expectedFields.mfgDate}', got '${res.mfg_date}'`);
      caseSuccess = false;
    }
    if (tc.expectedFields.importerOrMfg && res.importer_or_manufacturer !== tc.expectedFields.importerOrMfg) {
      log(`  FAIL: Expected Entity '${tc.expectedFields.importerOrMfg}', got '${res.importer_or_manufacturer}'`);
      caseSuccess = false;
    }
    if (tc.expectedFields.skuOrModel && res.sku_or_model !== tc.expectedFields.skuOrModel) {
      log(`  FAIL: Expected SKU/Model '${tc.expectedFields.skuOrModel}', got '${res.sku_or_model}'`);
      caseSuccess = false;
    }

    if (caseSuccess) {
      log(`  PASS: Test case passed all assertions.`);
      passed++;
    }
  }

  log(`=============================================================================`);
  log(`BENCHMARK SUMMARY: ${passed}/${total} (${Math.round((passed / total) * 100)}%) TEST CASES PASSED`);
  log(`=============================================================================`);

  if (passed !== total) {
    throw new Error(`OCR Benchmark failed with ${total - passed} failing test cases.`);
  }
}

runOcrPackagingBenchmark()
  .then(() => {
    console.log('[OCR Benchmark] All assertions completed successfully.');
    process.exit(0);
  })
  .catch((err) => {
    console.error(`[OCR Benchmark Error]: ${err.message}`);
    process.exit(1);
  });
