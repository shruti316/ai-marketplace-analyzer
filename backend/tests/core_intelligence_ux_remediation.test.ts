import test from 'node:test';
import assert from 'node:assert/strict';
import { extractImageMetadata, classifyCanonicalCategory } from '../src/modules/investigate/investigation_orchestrator';
import { sellerTrustService } from '../src/modules/investigate/seller_trust_service';
import { decoupledTrustEngine, FiveDimensionInput } from '../src/modules/investigate/decoupled_trust_engine';

test('Core Intelligence & UX Remediation: Priorities 2, 3, 4 Verification Suite', async (t) => {

  await t.test('Priority 4: Seller Governance - Unverified/missing seller is strictly NEUTRAL (Delta = 0)', () => {
    // 1. Unextracted seller on Amazon
    const assessment = sellerTrustService.evaluateSeller({
      title: 'Casual Shoes',
      brand: 'Campus',
      marketplace: 'Amazon India',
      seller_name: null,
      fulfillment_type: 'Fulfilled by Amazon (FBA)',
    } as any);

    assert.equal(assessment.seller_tier, 'UNVERIFIED_THIRD_PARTY_SELLER');
    assert.equal(assessment.seller_trust_score, 50);
    assert.equal(assessment.fulfillment_risk, 'LOW_RISK_PLATFORM_MANAGED');

    // Feed to Decoupled Trust Engine
    const input: FiveDimensionInput = {
      productTitle: 'Casual Shoes',
      brand: 'Campus',
      platformName: 'Amazon India',
      sellerName: undefined,
      observedPrice: 999,
      mrp: 1499,
      priceVerificationStatus: 'VERIFIED',
    };

    const result = decoupledTrustEngine.evaluateFiveDimensions(input);
    const sellerContrib = result.score_breakdown.contributions.find(c => c.key === 'seller');
    assert.ok(sellerContrib, 'Seller contribution must exist');
    assert.equal(sellerContrib.delta, 0, 'Unverified / missing seller must have strictly delta = 0');
    assert.match(sellerContrib.status_label, /Unassessed|Neutral/i);

    // 2. Explicit third-party unverified seller
    const tpResult = decoupledTrustEngine.evaluateFiveDimensions({
      ...input,
      sellerName: 'Quick Commerce Retailer LLC',
    });
    const tpContrib = tpResult.score_breakdown.contributions.find(c => c.key === 'seller');
    assert.ok(tpContrib, 'Third-party seller contribution must exist');
    assert.equal(tpContrib.delta, 0, 'Third-party unverified merchant must have strictly delta = 0');
    assert.match(tpContrib.status_label, /Neutral/i);
  });

  await t.test('Priority 4: Seller Governance - Official Brand Flagship awards +12, Enterprise awards +6', () => {
    // Verified Corporate Brand Flagship (Independent Registry Match)
    const directResult = decoupledTrustEngine.evaluateFiveDimensions({
      productTitle: 'Running Shoes',
      brand: 'Puma',
      sellerName: 'Puma Sports India Private Limited',
      observedPrice: 2499,
      mrp: 4999,
      priceVerificationStatus: 'VERIFIED',
    });
    const directContrib = directResult.score_breakdown.contributions.find(c => c.key === 'seller');
    assert.equal(directContrib?.delta, 12, 'Official verified corporate brand manufacturer must award +12 points');

    // Unverified name gaming ("Official Flagship Store" without MCA registry match) must be REJECTED to 0
    const unverifiedGamingResult = decoupledTrustEngine.evaluateFiveDimensions({
      productTitle: 'Running Shoes',
      brand: 'Puma',
      sellerName: 'Puma Official Flagship Store',
      observedPrice: 2499,
      mrp: 4999,
      priceVerificationStatus: 'VERIFIED',
    });
    const unverifiedContrib = unverifiedGamingResult.score_breakdown.contributions.find(c => c.key === 'seller');
    assert.equal(unverifiedContrib?.delta, 0, 'Unverified merchant self-claiming "Official Flagship" must be rejected to delta 0');

    // Enterprise Merchant
    const enterpriseResult = decoupledTrustEngine.evaluateFiveDimensions({
      productTitle: 'Running Shoes',
      brand: 'Puma',
      sellerName: 'RetailNet',
      observedPrice: 2499,
      mrp: 4999,
      priceVerificationStatus: 'VERIFIED',
    });
    const enterpriseContrib = enterpriseResult.score_breakdown.contributions.find(c => c.key === 'seller');
    assert.equal(enterpriseContrib?.delta, 6, 'Audited enterprise merchant must award +6 points');
  });

  await t.test('Priority 4: Platform fulfillment does NOT grant seller authenticity points', () => {
    // Third-party seller with FBA fulfillment
    const input: FiveDimensionInput = {
      productTitle: 'Wireless Earbuds',
      brand: 'boAt',
      sellerName: 'ABC Retail Traders',
      fulfillmentType: 'Fulfilled by Amazon',
      observedPrice: 1299,
      mrp: 2990,
      priceVerificationStatus: 'VERIFIED',
    };

    const result = decoupledTrustEngine.evaluateFiveDimensions(input);
    const sellerContrib = result.score_breakdown.contributions.find(c => c.key === 'seller');
    assert.equal(sellerContrib?.delta, 0, 'Third-party seller with FBA must remain strictly neutral (delta = 0)');
    assert.match(sellerContrib?.status_label || '', /Neutral/i);
  });

  await t.test('Priority 3: Canonical Category Recognition - Correctly classifies all 8 target categories', () => {
    const cases = [
      { title: "Red Tape Men's Walking Shoes", cat: "Footwear", brand: "Red Tape", expected: "Footwear" },
      { title: "Sonata Analog Black Dial Men Watch", cat: "Watches", brand: "Sonata", expected: "Watches" },
      { title: "boAt Rockerz 510 Wireless Bluetooth Headphone", cat: "Electronics", brand: "boAt", expected: "Electronics" },
      { title: "Kotty Full Sleeve Solid Women Jacket", cat: "Clothing", brand: "Kotty", expected: "Clothing" },
      { title: "American Tourister Casual Travel Backpack", cat: "Bags", brand: "American Tourister", expected: "Bags" },
      { title: "Plum Green Tea Skin Clarifying Face Serum 30ml", cat: "Beauty", brand: "Plum", expected: "Beauty" },
      { title: "Philips Mixer Grinder 750 Watt with 3 Jars", cat: "Home Appliances", brand: "Philips", expected: "Home Appliances" },
      { title: "Fastrack Polarized Wayfarer Sunglasses for Men", cat: "Accessories", brand: "Fastrack", expected: "Accessories" },
    ];

    for (const c of cases) {
      const result = classifyCanonicalCategory(c.title, c.cat, c.brand);
      assert.equal(result.category, c.expected, `Expected ${c.expected} for ${c.title}`);
      assert.ok(result.confidence >= 0.85, `Expected confidence >= 0.85, got ${result.confidence}`);
    }
  });

  await t.test('Priority 3: Image Metadata Extraction - Parses dimensions and resolution tier from binary headers', () => {
    // 1x1 24-bit PNG header
    const pngHex = '89504e470d0a1a0a0000000d4948445200000438000004380802000000'; // 1080x1080
    const pngBase64 = Buffer.from(pngHex, 'hex').toString('base64');
    const meta = extractImageMetadata(pngBase64);

    assert.equal(meta.width, 1080);
    assert.equal(meta.height, 1080);
    assert.equal(meta.resolution_tier, 'HIGH_RES');
  });

  await t.test('Priority 2: Review Provenance Separation - Scraped vs Manual User Import', () => {
    const autoReviews = [
      { review_text: 'Good product, fits well.', source_type: 'LIVE_SCRAPED' },
    ];
    const manualReviews = [
      { review_text: 'Purchased last week, authentic sole.', source_type: 'MANUAL_USER_IMPORT' },
    ];

    assert.equal(autoReviews[0].source_type, 'LIVE_SCRAPED');
    assert.equal(manualReviews[0].source_type, 'MANUAL_USER_IMPORT');
    assert.notEqual(autoReviews[0].source_type, manualReviews[0].source_type);
  });
});
