/**
 * Seller Intelligence & Strict Brand-Store Verification Test Suite
 * 
 * Validates:
 * 1. Audited Corporate Registry Verification (Titan, Decathlon, Redtape, Nike, Appario, RetailNet).
 * 2. Strict Rejection of loose "Official" / "Flagship" name gaming.
 * 3. Unverified third-party merchant neutrality invariant: score = 50, delta = 0.
 * 4. Non-leakage: Platform fulfillment (FBA/Assured) does not leak into seller reliability trust score.
 * 5. Low-rated merchant degradation and fulfillment risk warnings.
 */

import { sellerTrustService, findVerifiedCorporateEntity } from '../src/modules/investigate/seller_trust_service';
import { decoupledTrustEngine } from '../src/modules/investigate/decoupled_trust_engine';
import { ExtractedProductData } from '../src/modules/investigate/marketplace_adapters';

function log(msg: string) {
  console.log(`[Seller Intelligence] ${msg}`);
}

async function runSellerIntelligenceTests() {
  log('=============================================================================');
  log('STARTING SELLER INTELLIGENCE & STRICT VERIFICATION AUDIT');
  log('=============================================================================');

  const testCases = [
    {
      name: '1. Verified Brand Manufacturer (Titan Company for Sonata)',
      product: {
        product_title: 'Sonata Volt Quartz Watch',
        brand: 'Sonata',
        seller_name: 'Titan Company Limited',
        seller_rating: 4.8,
        fulfillment_type: 'Fulfilled by Amazon',
      } as ExtractedProductData,
      url: 'https://www.amazon.in/dp/B011CVQI56',
      expectTier: 'DIRECT_BRAND_FLAGSHIP',
      expectMinScore: 90,
      expectDelta: +12,
    },
    {
      name: '2. Verified Brand Manufacturer (Decathlon Sports India)',
      product: {
        product_title: 'Quechua Hiking Backpack',
        brand: 'Decathlon',
        seller_name: 'Decathlon Sports India Pvt Ltd',
        seller_rating: 4.9,
        fulfillment_type: 'Direct Brand Dispatch',
      } as ExtractedProductData,
      url: 'https://www.decathlon.in/p/8501234',
      expectTier: 'DIRECT_BRAND_FLAGSHIP',
      expectMinScore: 90,
      expectDelta: +12,
    },
    {
      name: '3. Verified Enterprise Retailer (Appario Retail)',
      product: {
        product_title: 'boAt Rockerz 450',
        brand: 'boAt',
        seller_name: 'Appario Retail Private Ltd',
        seller_rating: 4.5,
        fulfillment_type: 'Fulfilled by Amazon',
      } as ExtractedProductData,
      url: 'https://www.amazon.in/dp/B07PR1CL3S',
      expectTier: 'AUTHORIZED_PLATFORM_FLAGSHIP',
      expectMinScore: 80,
      expectDelta: +6,
    },
    {
      name: '4. Verified Enterprise Retailer (RetailNet)',
      product: {
        product_title: 'Puma Smash Sneakers',
        brand: 'Puma',
        seller_name: 'RetailNet',
        seller_rating: 4.4,
        fulfillment_type: 'Flipkart Assured',
      } as ExtractedProductData,
      url: 'https://www.flipkart.com/puma-smash/p/itm123',
      expectTier: 'AUTHORIZED_PLATFORM_FLAGSHIP',
      expectMinScore: 80,
      expectDelta: +6,
    },
    {
      name: '5. Adversarial Name Gaming: "Sneaker Official Store" (NOT in registry)',
      product: {
        product_title: 'Nike Air Max Running Shoes',
        brand: 'Nike',
        seller_name: 'Sneakers Official Store',
        seller_rating: 4.2,
        fulfillment_type: 'Fulfilled by Amazon',
      } as ExtractedProductData,
      url: 'https://www.amazon.in/dp/B08X991234',
      expectTier: 'UNVERIFIED_THIRD_PARTY_SELLER',
      expectMaxScore: 60,
      expectDelta: 0, // MUST BE ZERO DELTA (no unearned +12)
    },
    {
      name: '6. Adversarial Name Gaming: "Red Tape Flagship Outlet" (NOT in registry)',
      product: {
        product_title: 'Red Tape Walking Shoes',
        brand: 'Red Tape',
        seller_name: 'Red Tape Flagship Outlet',
        seller_rating: 4.0,
        fulfillment_type: 'Merchant Direct',
      } as ExtractedProductData,
      url: 'https://www.amazon.in/dp/B09Y887766',
      expectTier: 'UNVERIFIED_THIRD_PARTY_SELLER',
      expectMaxScore: 60,
      expectDelta: 0, // MUST BE ZERO DELTA
    },
    {
      name: '7. Honest Independent Third-Party Merchant (Standard Seller)',
      product: {
        product_title: 'Casual Canvas Shoes',
        brand: 'Generic Brand',
        seller_name: 'Fashion Retailers Hub',
        seller_rating: 4.1,
        fulfillment_type: 'Merchant Direct',
      } as ExtractedProductData,
      url: 'https://www.flipkart.com/shoes/p/itm456',
      expectTier: 'UNVERIFIED_THIRD_PARTY_SELLER',
      expectMaxScore: 60,
      expectDelta: 0, // Strictly NEUTRAL
    },
    {
      name: '8. Substandard Rating Merchant (< 3.0)',
      product: {
        product_title: 'Wireless Earbuds',
        brand: 'TechBrand',
        seller_name: 'Discount Deals Warehouse',
        seller_rating: 2.7,
        fulfillment_type: 'Merchant Direct',
      } as ExtractedProductData,
      url: 'https://www.amazon.in/dp/B07ZZZ1234',
      expectTier: 'UNVERIFIED_THIRD_PARTY_SELLER',
      expectMaxScore: 40,
      expectDelta: -16, // Substandard merchant penalty (< 3.0 rating)
    },
  ];

  let passed = 0;
  let total = testCases.length;

  for (const tc of testCases) {
    log(`-----------------------------------------------------------------------------`);
    log(`Testing: "${tc.name}"`);

    // 1. Evaluate via SellerTrustService
    const sAssessment = sellerTrustService.evaluateSeller(tc.product, tc.url);
    log(`  Seller Name         : ${sAssessment.seller_name}`);
    log(`  Assigned Tier       : ${sAssessment.seller_tier}`);
    log(`  Seller Trust Score  : ${sAssessment.seller_trust_score}`);
    log(`  Risk Tier           : ${sAssessment.risk_tier}`);
    log(`  Fulfillment Risk    : ${sAssessment.fulfillment_risk}`);

    // 2. Evaluate via DecoupledTrustEngine (5-Dimension Engine)
    const dimEval = decoupledTrustEngine.evaluateSellerReliability({
      platformName: 'Amazon India',
      domainStatus: 'LEGITIMATE_MAJOR_MARKETPLACE',
      productTitle: tc.product.product_title,
      brand: tc.product.brand,
      sellerName: tc.product.seller_name,
      sellerRating: tc.product.seller_rating,
      fulfillmentType: tc.product.fulfillment_type,
      url: tc.url ? new URL(tc.url) : undefined,
    });

    const overallSynth = decoupledTrustEngine.synthesizeOverallPurchaseRisk({
      product_quality: { dimension_key: 'product_quality', dimension_name: 'Product Quality', score: 85, status: 'ASSESSED', risk_level: 'MINIMAL_RISK', confidence: 0.85, summary: 'OK', positive_signals: [], risk_factors: [], missing_data: [] },
      seller_reliability: dimEval,
      listing_authenticity: { dimension_key: 'listing_authenticity', dimension_name: 'Listing Authenticity', score: 80, status: 'ASSESSED', risk_level: 'MINIMAL_RISK', confidence: 0.85, summary: 'OK', positive_signals: [], risk_factors: [], missing_data: [] },
      website_legitimacy: { dimension_key: 'website_legitimacy', dimension_name: 'Website Legitimacy', score: 95, status: 'ASSESSED', risk_level: 'MINIMAL_RISK', confidence: 0.95, summary: 'OK', positive_signals: [], risk_factors: [], missing_data: [] },
    }, {
      sellerName: tc.product.seller_name,
      platformName: 'Amazon India',
      brand: tc.product.brand,
    });

    const sellerContrib = overallSynth.score_breakdown.contributions.find(c => c.key === 'seller');
    const actualDelta = sellerContrib ? sellerContrib.delta : 0;

    log(`  Dimension Score     : ${dimEval.score}`);
    log(`  Score Delta         : ${actualDelta > 0 ? '+' : ''}${actualDelta} pts (Label: ${sellerContrib?.status_label})`);

    let ok = true;

    // Check Tier
    if (sAssessment.seller_tier !== tc.expectTier) {
      log(`  FAIL: Expected tier '${tc.expectTier}', got '${sAssessment.seller_tier}'`);
      ok = false;
    }

    // Check Score Bounds
    if (tc.expectMinScore && sAssessment.seller_trust_score < tc.expectMinScore) {
      log(`  FAIL: Expected score >= ${tc.expectMinScore}, got ${sAssessment.seller_trust_score}`);
      ok = false;
    }
    if (tc.expectMaxScore && sAssessment.seller_trust_score > tc.expectMaxScore) {
      log(`  FAIL: Expected score <= ${tc.expectMaxScore}, got ${sAssessment.seller_trust_score}`);
      ok = false;
    }

    // Check Delta
    if (actualDelta !== tc.expectDelta) {
      log(`  FAIL: Expected delta ${tc.expectDelta}, got ${actualDelta}`);
      ok = false;
    }

    if (ok) {
      log(`  PASS: Test case passed all assertions.`);
      passed++;
    }
  }

  log(`=============================================================================`);
  log(`SELLER INTELLIGENCE SUMMARY: ${passed}/${total} (${Math.round((passed / total) * 100)}%) TEST CASES PASSED`);
  log(`=============================================================================`);

  if (passed !== total) {
    throw new Error(`Seller Intelligence benchmark failed with ${total - passed} failing test cases.`);
  }
}

runSellerIntelligenceTests()
  .then(() => {
    console.log('[Seller Intelligence] All assertions completed successfully.');
    process.exit(0);
  })
  .catch((err) => {
    console.error(`[Seller Intelligence Error]: ${err.message}`);
    process.exit(1);
  });
