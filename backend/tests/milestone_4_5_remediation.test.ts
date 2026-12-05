/**
 * Milestone 4.5 Remediation Test Suite
 * Validates:
 * 1. Issue 3 Pricing Corridor Separation, Variant Matching, Promotional Discount Calibration, & Sample-Size-Aware Discordance (12 Cases)
 * 2. Issue 2 Grounded AI Assistant Custom Q&A Synthesis & Missing-Evidence Honesty
 */

import assert from 'node:assert/strict';
import { URL } from 'node:url';
import { decoupledTrustEngine, FiveDimensionInput } from '../src/modules/investigate/decoupled_trust_engine';
import { reviewNlpEngine, ReviewItem } from '../src/modules/investigate/review_nlp_engine';
import { competitorDiscoveryService } from '../src/modules/investigate/competitor_discovery_service';
import {
  buildGroundedEvidenceFromSnapshot,
  synthesizeGroundedAssistantReply,
} from '../src/modules/investigate/assistant_grounding';
import { investigateService } from '../src/modules/investigate/investigate.service';
import { closeApplicationPool } from '../src/config/database';

function makeReviews(texts: Array<{ text: string; rating: number }>): ReviewItem[] {
  return texts.map((item, idx) => ({
    review_text: item.text,
    rating: item.rating,
    verified_purchase: true,
    source_type: 'LIVE_SCRAPED',
    retrieval_method: 'AUTOMATED_SCRAPE',
    source_marketplace: 'Flipkart',
    source_url: 'https://www.flipkart.com/sample/p/itm1',
    reviewer_name: `Buyer ${idx + 1}`,
  }));
}

async function runTests() {
  console.log('=== RUNNING MILESTONE 4.5 REMEDIATION ACCEPTANCE TESTS ===\n');

  // ---------------------------------------------------------------------------
  // PART A: 12 REGRESSION CASES FOR ISSUE 3 (PRICING & DISCORDANCE)
  // ---------------------------------------------------------------------------

  // Case 1: Normal commercial discount (40% off) with matching peer selling & MRP corridors
  const cleanReviews = makeReviews([
    { text: 'Good build quality and sturdy finish. Accurate timekeeping and comfortable strap.', rating: 5 },
    { text: 'Genuine original watch, neat packaging and smooth delivery.', rating: 5 },
    { text: 'Value for money at this price point, looks classy on wrist.', rating: 4 },
    { text: 'Working great after two weeks, strap quality is solid.', rating: 5 },
    { text: 'Very nice product for daily office wear, good comfort.', rating: 4 },
  ]);
  const case1 = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.amazon.in/dp/B0TESTCASE1'),
    platformName: 'Amazon India',
    productTitle: 'Sonata Poze Analog Watch SP8005LKM03W',
    brand: 'Sonata',
    category: 'Watches',
    observedPrice: 1199,
    mrp: 1999,
    mrpReferenceMedian: 1999,
    sellingReferenceMedian: 1249,
    mrpCorridorStatus: 'ESTABLISHED',
    sellingCorridorStatus: 'ESTABLISHED',
    priceVerificationStatus: 'VERIFIED',
    sellerName: 'Appario Retail Private Ltd',
    sellerRating: 4.7,
    fulfillmentType: 'Fulfilled by Amazon',
    claimedStarRating: 4.5,
    ratingsCount: 1450,
    nlpReport: reviewNlpEngine.analyzeReviews(cleanReviews, { claimedStarRating: 4.5, ratingsCount: 1450 }),
    reviewCount: cleanReviews.length,
  });
  assert.ok(case1.overall_trust_score >= 76, `Case 1 score expected >= 76, got ${case1.overall_trust_score}`);
  assert.equal(case1.non_masking_applied, false, 'Case 1 must not trigger non-masking');

  // Case 2: Ordinary 75% promotional discount with clean reviews & reputable seller -> NOT counterfeit proof
  const case2 = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.myntra.com/watches/roadster/roadster-analog/12345/buy'),
    platformName: 'Myntra',
    productTitle: 'Roadster Casual Analog Watch Black Dial',
    brand: 'Roadster',
    category: 'Watches',
    observedPrice: 749,
    mrp: 2999, // 75% off promotional sale, no contradicting peer MRP
    mrpReferenceMedian: null,
    sellingReferenceMedian: null,
    mrpCorridorStatus: 'INSUFFICIENT_COMPARABLE_EVIDENCE',
    sellingCorridorStatus: 'INSUFFICIENT_COMPARABLE_EVIDENCE',
    priceVerificationStatus: 'VERIFIED',
    sellerName: 'Supercom Net',
    sellerRating: 4.5,
    fulfillmentType: 'Myntra Assured',
    claimedStarRating: 4.3,
    ratingsCount: 920,
    nlpReport: reviewNlpEngine.analyzeReviews(cleanReviews, { claimedStarRating: 4.3, ratingsCount: 920 }),
    reviewCount: cleanReviews.length,
  });
  assert.ok(case2.overall_trust_score >= 68, `Case 2 (75% clean promotional discount) must NOT fail/collapse, got ${case2.overall_trust_score}`);
  assert.ok(
    (case2.dimensions.listing_authenticity.score ?? 0) >= 65,
    `Case 2 listing authenticity should remain >= 65 without corroboration, got ${case2.dimensions.listing_authenticity.score}`
  );
  assert.equal(case2.non_masking_applied, false, 'Case 2 must not trigger non-masking');
  assert.notEqual(case2.recommendation, 'DO_NOT_RECOMMEND', 'Case 2 must never say DO_NOT_RECOMMEND on promotional discount alone');

  // Case 2b: Extreme uncorroborated 93% discount (₹200 selling vs ₹3,000 MRP) -> ZERO automatic penalty
  const case2b = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.amazon.in/dp/B0CLEARANCE93'),
    platformName: 'Amazon India',
    productTitle: 'Generic Everyday Analog Watch',
    brand: 'TimeWear',
    category: 'Watches',
    observedPrice: 200,
    mrp: 3000,
    priceVerificationStatus: 'VERIFIED',
    sellerName: 'Appario Retail Private Ltd',
    sellerRating: 4.5,
    fulfillmentType: 'Fulfilled by Amazon',
    claimedStarRating: 4.4,
    ratingsCount: 800,
    nlpReport: reviewNlpEngine.analyzeReviews(cleanReviews, { claimedStarRating: 4.4, ratingsCount: 800 }),
    reviewCount: cleanReviews.length,
  });
  const case2bPricingContrib = case2b.score_breakdown.contributions.find((c) => c.key === 'pricing');
  assert.ok((case2bPricingContrib?.delta ?? -1) >= 0, `Case 2b uncorroborated ₹200 vs ₹3,000 discount must have ZERO automatic penalty (got delta ${case2bPricingContrib?.delta})`);
  assert.ok(case2b.overall_trust_score >= 70, `Case 2b score must stay >= 70 without corroborating risk signals (got ${case2b.overall_trust_score})`);

  // Case 3: Extreme 88% discount WITH corroborated counterfeit complaints -> Low score & HIGH/CRITICAL risk
  const fakeComplaintReviews = makeReviews([
    { text: 'Fake counterfeit duplicate item, logo sticker fell off immediately.', rating: 1 },
    { text: 'First copy nakli watch, stopped working on day 1.', rating: 1 },
    { text: 'Duplicate cheap plastic quality, counterfeit item.', rating: 1 },
  ]);
  const case3 = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.flipkart.com/luxury-watch/p/itm999'),
    platformName: 'Flipkart',
    productTitle: 'Designer Chronograph Watch',
    brand: 'Generic',
    category: 'Watches',
    observedPrice: 599,
    mrp: 4999, // 88% off + corroborated counterfeit reviews
    priceVerificationStatus: 'VERIFIED',
    sellerName: 'Unknown Seller Mart',
    sellerRating: 2.9,
    nlpReport: reviewNlpEngine.analyzeReviews(fakeComplaintReviews, { claimedStarRating: 2.8, ratingsCount: 45 }),
    reviewCount: fakeComplaintReviews.length,
  });
  assert.ok(case3.overall_trust_score <= 48, `Case 3 corroborated 88% + fake reviews must drop <= 48, got ${case3.overall_trust_score}`);
  assert.equal(case3.non_masking_applied, true, 'Case 3 must trigger non-masking');

  // Case 4: Verified MRP Inflation across cross-marketplace identical-product MRP corridor
  const case4 = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.amazon.in/dp/B0MRPINFLATE'),
    platformName: 'Amazon India',
    productTitle: 'Audio Pro TWS Earbuds Model X10',
    brand: 'SoundCore',
    category: 'Electronics',
    observedPrice: 1299,
    mrp: 5999, // Seller claims MRP ₹5,999 when verified peer MRP corridor is ₹2,499
    mrpReferenceMedian: 2499,
    sellingReferenceMedian: 1399,
    mrpCorridorStatus: 'ESTABLISHED',
    sellingCorridorStatus: 'ESTABLISHED',
    priceVerificationStatus: 'VERIFIED',
    sellerName: 'RetailNet',
    sellerRating: 4.5,
    nlpReport: reviewNlpEngine.analyzeReviews(cleanReviews, { claimedStarRating: 4.3, ratingsCount: 500 }),
    reviewCount: cleanReviews.length,
  });
  assert.ok(
    case4.dimensions.listing_authenticity.risk_factors.some((r) => /MRP Inflation Flag/i.test(r)),
    'Case 4 must emit explicit MRP Inflation Flag against peer MRP median'
  );

  // Case 5: Extreme price undercutting vs verified peer selling-price corridor (< 50%)
  const case5 = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.amazon.in/dp/B0UNDERCUT'),
    platformName: 'Amazon India',
    productTitle: 'Sony WH-1000XM5 Headphones',
    brand: 'Sony',
    category: 'Electronics',
    observedPrice: 8999, // Peer verified selling price is ₹26,990
    mrp: 34990,
    mrpReferenceMedian: 34990,
    sellingReferenceMedian: 26990,
    mrpCorridorStatus: 'ESTABLISHED',
    sellingCorridorStatus: 'ESTABLISHED',
    priceVerificationStatus: 'VERIFIED',
    sellerName: 'FastDeals',
    sellerRating: 3.9,
    nlpReport: reviewNlpEngine.analyzeReviews(cleanReviews, { claimedStarRating: 4.0, ratingsCount: 200 }),
    reviewCount: cleanReviews.length,
  });
  assert.ok(case5.overall_trust_score < 60, `Case 5 strict-MAP + severe peer undercutting must drop < 60, got ${case5.overall_trust_score}`);

  // Case 6: High-volume 4.6★ (18,000 ratings) listing with 2 mild/negative comments inside N=10 retrieved reviews
  const tenSampleWithTwoComplaints = makeReviews([
    { text: 'Great watch for daily wear, very stylish dial and good comfort.', rating: 5 },
    { text: 'Amazing finish and sturdy metal case, worth the money.', rating: 5 },
    { text: 'Nice design, lightweight and accurate timing.', rating: 5 },
    { text: 'Original brand packaging and clean glass crystal.', rating: 4 },
    { text: 'Good battery backup and clear markers.', rating: 4 },
    { text: 'Decent look for office wear, happy with purchase.', rating: 5 },
    { text: 'Smooth clasp lock and nice dial texture.', rating: 4 },
    { text: 'Looks sharp on formal shirts, satisfied.', rating: 5 },
    { text: 'Strap comfort feels a bit stiff initially and quality could improve.', rating: 2 },
    { text: 'Build quality feels slightly average and strap is tight.', rating: 2 },
  ]);
  const nlpCase6 = reviewNlpEngine.analyzeReviews(tenSampleWithTwoComplaints, {
    claimedStarRating: 4.6,
    ratingsCount: 18000,
  });
  const case6 = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.flipkart.com/sonata-watch/p/itm460'),
    platformName: 'Flipkart',
    productTitle: 'Sonata Formal Watch Silver Dial',
    brand: 'Sonata',
    category: 'Watches',
    observedPrice: 1299,
    mrp: 1999,
    priceVerificationStatus: 'VERIFIED',
    sellerName: 'RetailNet',
    sellerRating: 4.6,
    fulfillmentType: 'Flipkart Assured',
    claimedStarRating: 4.6,
    ratingsCount: 18000,
    nlpReport: nlpCase6,
    reviewCount: tenSampleWithTwoComplaints.length,
  });
  assert.ok(
    case6.overall_trust_score >= 70,
    `Case 6 (4.6★ / 18k ratings with 2 isolated complaints in 10 samples) must NOT collapse below 70, got ${case6.overall_trust_score}`
  );
  assert.equal(case6.non_masking_applied, false, 'Case 6 must NOT falsely trigger Non-Masking critical collapse');

  // Case 7: Single discordant sarcasm comment inside N=6 reviews does NOT trigger product-wide dissonance flag
  const sixWithOneSarcastic = makeReviews([
    { text: 'Very sturdy and durable headphones, great battery and sound.', rating: 5 },
    { text: 'Awesome bass and clear mic quality.', rating: 5 },
    { text: 'Comfortable ear cushions, love the build.', rating: 5 },
    { text: 'Good battery backup for travel.', rating: 4 },
    { text: 'Works nicely with laptop and phone.', rating: 4 },
    { text: 'Terrible delivery box damaged, worst experience.', rating: 4 }, // 1/6 discordant (16.7% < 25%)
  ]);
  const nlpCase7 = reviewNlpEngine.analyzeReviews(sixWithOneSarcastic, { claimedStarRating: 4.5, ratingsCount: 520 });
  assert.equal(
    nlpCase7.suspicious_patterns.rating_review_dissonance_detected,
    false,
    'Case 7 singleton discordant review out of 6 must not set product-wide rating_review_dissonance_detected'
  );

  // Case 8: Genuine widespread critical defect / counterfeit reviews -> Non-Masking STILL enforces <= 45
  const case8 = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.amazon.in/dp/B0DEFECTIVE'),
    platformName: 'Amazon India',
    productTitle: 'Generic Smart Watch X',
    brand: 'WatchCo',
    category: 'Watches',
    observedPrice: 999,
    mrp: 2499,
    priceVerificationStatus: 'VERIFIED',
    sellerName: 'Appario Retail Private Ltd',
    sellerRating: 4.8,
    fulfillmentType: 'Fulfilled by Amazon',
    nlpReport: reviewNlpEngine.analyzeReviews(fakeComplaintReviews),
    reviewCount: fakeComplaintReviews.length,
  });
  assert.ok(case8.overall_trust_score <= 45, `Case 8 genuine counterfeit defects must cap <= 45, got ${case8.overall_trust_score}`);
  assert.equal(case8.non_masking_applied, true, 'Case 8 non-masking must remain enforced');

  // Case 9: Poor aggregate rating (2.9★ across 850 ratings) vs 4 cherry-picked positive reviews -> grounded down
  const fourGlowing = makeReviews([
    { text: 'Best product ever! Superb performance!', rating: 5 },
    { text: 'Amazing quality and value!', rating: 5 },
    { text: 'Loved it, works nicely!', rating: 5 },
    { text: 'Awesome product, recommend!', rating: 5 },
  ]);
  const nlpCase9 = reviewNlpEngine.analyzeReviews(fourGlowing, { claimedStarRating: 2.9, ratingsCount: 850 });
  const case9 = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.amazon.in/dp/B0LOWSTARS'),
    platformName: 'Amazon India',
    productTitle: 'Portable Blender Mini',
    brand: 'KitchenLite',
    category: 'Appliances',
    observedPrice: 799,
    mrp: 1499,
    priceVerificationStatus: 'VERIFIED',
    sellerName: 'ThirdPartyStore',
    sellerRating: 3.4,
    claimedStarRating: 2.9,
    ratingsCount: 850,
    nlpReport: nlpCase9,
    reviewCount: fourGlowing.length,
  });
  assert.equal(nlpCase9.suspicious_patterns.rating_review_dissonance_detected, true, 'Case 9 must flag poor rating vs tiny glowing sample');
  assert.ok(case9.overall_trust_score < 68, `Case 9 must stay cautious/low (< 68), got ${case9.overall_trust_score}`);

  // Case 10: Sparse evidence (0 reviews, unverified seller) -> Zero-Penalty on missing reviews, sparse confidence cap
  const case10 = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.croma.com/test-product/p/123'),
    platformName: 'Croma',
    productTitle: 'Croma 20000mAh Power Bank',
    brand: 'Croma',
    category: 'Electronics',
    observedPrice: 1499,
    mrp: 2499,
    priceVerificationStatus: 'VERIFIED',
    sellerName: null,
    sellerRating: null,
    nlpReport: reviewNlpEngine.analyzeReviews([]),
    reviewCount: 0,
  });
  assert.equal(case10.dimensions.product_quality.score, null, 'Case 10 missing reviews must stay null (Zero-Penalty)');
  assert.ok(case10.evidence.confidence_score <= 0.55, `Case 10 sparse confidence must stay conservative, got ${case10.evidence.confidence_score}`);

  // Case 11: Variant matching rejects 128GB vs 256GB, Pro vs Base, Pack of 2 vs single, different SKU
  const mStorageMismatch = competitorDiscoveryService.computeModelMatchConfidence(
    'Apple iPhone 15 (Blue, 128 GB)',
    'Apple iPhone 15 (Blue, 256 GB)',
    null
  );
  assert.equal(mStorageMismatch.isExactModel, false, 'Case 11 must reject 128GB vs 256GB as exact product match');

  const mTierMismatch = competitorDiscoveryService.computeModelMatchConfidence(
    'Noise Buds VS104 ANC True Wireless',
    'Noise Buds VS104 Pro True Wireless',
    null
  );
  assert.equal(mTierMismatch.isExactModel, false, 'Case 11 must reject ANC vs Pro variant mismatch');

  const mPackMismatch = competitorDiscoveryService.computeModelMatchConfidence(
    'Cetaphil Gentle Skin Cleanser 250ml',
    'Cetaphil Gentle Skin Cleanser 250ml Pack of 2',
    null
  );
  assert.equal(mPackMismatch.isExactModel, false, 'Case 11 must reject single vs Pack of 2 mismatch');

  const mExact = competitorDiscoveryService.computeModelMatchConfidence(
    'Sonata Poze SP8005LKM03W Analog Watch for Men',
    'Sonata Poze SP8005LKM03W Casual Analog Watch',
    'SP8005LKM03W'
  );
  assert.equal(mExact.isExactModel, true, 'Case 11 must match identical SKU SP8005LKM03W');

  // Case 12: Cross-marketplace snapshot separates MRP & Selling corridors without self-comparison when no peers match
  const snapSingle = await competitorDiscoveryService.discoverCompetitors(
    'Unique Unindexed Artisan Watch Z999999',
    'UnindexedBrand',
    'Watches',
    1499,
    2999,
    'Amazon India',
    'Z999999'
  );
  assert.equal(snapSingle.mrp_corridor.status, 'INSUFFICIENT_COMPARABLE_EVIDENCE', 'Case 12 MRP corridor must report INSUFFICIENT_COMPARABLE_EVIDENCE');
  assert.equal(snapSingle.selling_price_corridor.status, 'INSUFFICIENT_COMPARABLE_EVIDENCE', 'Case 12 selling corridor must report INSUFFICIENT_COMPARABLE_EVIDENCE');
  assert.equal(snapSingle.mrp_corridor.median_inr, null, 'Case 12 must not synthesize MRP median from inspected listing');
  assert.equal(snapSingle.selling_price_corridor.median_inr, null, 'Case 12 must not self-compare listing price against itself');

  console.log('[PASS] Issue 3 Regression Suite (12/12 cases passed)\n');

  // ---------------------------------------------------------------------------
  // PART B: ISSUE 2 AI ASSISTANT CUSTOM Q&A GROUNDING TESTS (15+ QUESTIONS)
  // ---------------------------------------------------------------------------
  const sampleReportSnapshot = {
    investigation_id: 'inv_m45_test_1',
    summary: {
      title: 'Roadster Chrono Analog Watch RX-400',
      brand: 'Roadster',
      category: 'Watches',
      marketplace: 'Myntra',
      overall_trust_score: case2.overall_trust_score,
      overall_risk_tier: 'LOW',
      buying_suitability_score: case2.overall_trust_score,
      verdict_headline: 'Promotional discount verified with healthy seller & positive sentiment.',
      provenance: 'LIVE_STRUCTURED_PAGE',
    },
    five_dimension_trust: case2,
    section_1_overview: {
      title: 'Roadster Chrono Analog Watch RX-400',
      brand: 'Roadster',
      category: 'Watches',
      marketplace: 'Myntra',
      sku_identifier: 'RX-400',
      observed_price_inr: 749,
      claimed_mrp_inr: 2999,
      discount_percentage: 75,
      price_verification_status: 'VERIFIED',
      specifications: { WaterResistance: '30m', StrapMaterial: 'PU Leather' },
    },
    section_2_website_trust: {
      trust_tier: 'REPUTABLE_ESTABLISHED',
    },
    section_3_seller_trust: {
      seller_name: 'Supercom Net',
      seller_tier: 'VERIFIED_ENTERPRISE_MERCHANT',
      seller_trust_score: 88,
      fulfillment_channel: 'Myntra Assured',
      explanation: 'Supercom Net is a verified institutional retail partner on Myntra.',
      pricing_integrity: {
        is_steep_discount_anomaly: false,
        discount_percentage: 75,
        observed_price_inr: 749,
        claimed_mrp_inr: 2999,
        category_corridor_status: 'PROMOTIONAL_RETAIL_DISCOUNT',
        anomaly_explanation: '75% discount falls within promotional bounds without peer contradiction.',
      },
    },
    section_5_review_intelligence: {
      status: 'EVALUATED',
      claimed_star_rating: 4.3,
      published_ratings_count: 920,
      reviews_analyzed_count: 5,
      overall_sentiment_score: 0.72,
      sentiment_distribution: { positive_percentage: 100, neutral_percentage: 0, negative_percentage: 0 },
      aspects: [
        { display_name: 'Build Quality', positive_mentions: 3, negative_mentions: 0, defect_risk_level: 'LOW' },
        { display_name: 'Strap Comfort', positive_mentions: 2, negative_mentions: 0, defect_risk_level: 'LOW' },
      ],
      duplicate_review_indicators: { duplicate_clusters_found: 0 },
      neural_model_status: { note: 'Supervised MuRIL heads are NOT trained; runtime uses lexicon ABSA + TF-IDF dedup.' },
    },
    section_6_visual_packaging: {
      evaluation_state: 'COMPLETED',
      packaging_ocr: { compliance_status: 'NO_PACKAGING_TEXT_DETECTED', detected_text: null },
      image_comparison: { visual_similarity_score: 91, visual_match_verdict: 'EXACT_PRODUCT_MATCH', predicted_brand: 'Roadster' },
      neural_vision_provenance: { model_type: 'CLIP ViT-B/32 ONNX INT8', cosine_similarity_score: 0.91 },
    },
    section_7_price_comparison: {
      mrp_corridor: { status: 'INSUFFICIENT_COMPARABLE_EVIDENCE', min_inr: null, median_inr: null, max_inr: null, offers_count: 0 },
      selling_price_corridor: { status: 'INSUFFICIENT_COMPARABLE_EVIDENCE', min_inr: null, median_inr: null, max_inr: null, offers_count: 0 },
      exact_offers: [{ marketplace: 'Myntra', price_inr: 749, mrp_inr: 2999 }],
    },
    section_9_buying_recommendation: {
      reasons_to_consider: ['Healthy seller Supercom Net', 'Positive review sentiment'],
      reasons_for_caution: ['No cross-marketplace peer MRP available'],
      doorstep_verification_checklist: ['Inspect seal and dial scratch film before accepting delivery.'],
    },
  };

  const ev = buildGroundedEvidenceFromSnapshot(sampleReportSnapshot, {
    investigation_id: 'inv_m45_test_1',
    source: 'report_context',
  });

  const questionsAndChecks: Array<{ q: string; verify: (ans: string) => void; name: string }> = [
    {
      name: 'Q1 Verdict & Score Breakdown',
      q: 'Why did this watch get this exact trust score and what dragged it down?',
      verify: (ans) => {
        assert.match(ans, /Roadster Chrono Analog Watch RX-400/);
        assert.match(ans, /baseline 50/i);
      },
    },
    {
      name: 'Q2 Promotional 75% Discount',
      q: 'Is the 75% discount on ₹2,999 MRP suspicious or counterfeit?',
      verify: (ans) => {
        assert.match(ans, /749/);
        assert.match(ans, /2,999/);
        assert.match(ans, /INSUFFICIENT_COMPARABLE_EVIDENCE/);
      },
    },
    {
      name: 'Q3 Seller Credibility',
      q: 'Who is selling this item and can I trust the fulfillment channel?',
      verify: (ans) => {
        assert.match(ans, /Supercom Net/);
        assert.match(ans, /Myntra Assured/);
      },
    },
    {
      name: 'Q4 Specific Review Aspect (Strap Comfort)',
      q: 'What do buyers say about strap comfort?',
      verify: (ans) => {
        assert.match(ans, /Strap Comfort/i);
        assert.match(ans, /\+2/);
      },
    },
    {
      name: 'Q5 Visual CLIP Interpretation',
      q: 'Does the CLIP image match prove this product is genuine?',
      verify: (ans) => {
        assert.match(ans, /91%/);
        assert.match(ans, /cannot independently prove physical authenticity/i);
      },
    },
    {
      name: 'Q6 Packaging OCR Transparency',
      q: 'What did packaging OCR extract for MRP or batch number?',
      verify: (ans) => {
        assert.match(ans, /No readable statutory packaging text/i);
      },
    },
    {
      name: 'Q7 MuRIL / ML Honesty',
      q: 'Was a trained MuRIL transformer used to classify these reviews?',
      verify: (ans) => {
        assert.match(ans, /NOT trained/i);
        assert.match(ans, /TF-IDF/i);
      },
    },
    {
      name: 'Q8 Missing Evidence & Confidence',
      q: 'What evidence is still missing or unassessed here?',
      verify: (ans) => {
        assert.match(ans, /Missing \/ Unassessed Evidence/i);
        assert.match(ans, /Zero-Penalty/i);
      },
    },
    {
      name: 'Q9 Unverified Warranty (No Hallucination)',
      q: 'Does this listing specify a 2-year official manufacturer warranty?',
      verify: (ans) => {
        assert.match(ans, /cannot confirm/i);
      },
    },
    {
      name: 'Q10 Extracted Spec Verification',
      q: 'Is it waterproof according to the specs?',
      verify: (ans) => {
        assert.match(ans, /WaterResistance:\s*30m/i);
      },
    },
    {
      name: 'Q11 Doorstep Delivery Guidance',
      q: 'What should I inspect at delivery time before sharing OTP?',
      verify: (ans) => {
        assert.match(ans, /Inspect seal and dial scratch film/i);
      },
    },
    {
      name: 'Q12 Multi-Topic Comparison',
      q: 'Compare price vs seller track record and review complaints.',
      verify: (ans) => {
        assert.match(ans, /749/);
        assert.match(ans, /Supercom Net/);
        assert.match(ans, /4\.3\/5/);
      },
    },
    {
      name: 'Q13 Arbitrary Novel Phrasing',
      q: 'Give me the honest bottom line — what is the catch?',
      verify: (ans) => {
        assert.match(ans, /Roadster Chrono Analog Watch RX-400/);
        assert.doesNotMatch(ans, /How can I assist you with analyzing/i);
      },
    },
    {
      name: 'Q14 Buying Safety Check',
      q: 'Should I buy this watch today?',
      verify: (ans) => {
        assert.match(ans, /Verdict & Score/);
        assert.match(ans, /PROCEED/i);
      },
    },
    {
      name: 'Q15 InvestigateService End-to-End chatAssistant',
      q: 'Explain the MRP corridor and review rating sample size',
      verify: (ans) => {
        assert.match(ans, /INSUFFICIENT_COMPARABLE_EVIDENCE/);
        assert.match(ans, /5 written reviews analyzed/);
      },
    },
  ];

  const seenReplies = new Set<string>();
  for (const testCase of questionsAndChecks) {
    const reply =
      testCase.name === 'Q15 InvestigateService End-to-End chatAssistant'
        ? await investigateService.chatAssistant({
            query: testCase.q,
            investigation_id: 'inv_m45_test_1',
            report_context: sampleReportSnapshot,
          })
        : synthesizeGroundedAssistantReply(testCase.q, ev);
    assert.ok(reply.message.content.length > 30, `${testCase.name} produced empty/short content`);
    testCase.verify(reply.message.content);
    seenReplies.add(reply.message.content);
  }
  assert.ok(seenReplies.size >= 10, `Expected distinct tailored answers across questions, got ${seenReplies.size}`);

  console.log(`[PASS] Issue 2 AI Assistant Grounding Suite (${questionsAndChecks.length}/${questionsAndChecks.length} passed)\n`);
  console.log('=== ALL MILESTONE 4.5 ACCEPTANCE TESTS PASSED (27/27) ===');
}

runTests()
  .catch((err) => {
    console.error('[FATAL M4.5 TEST FAILURE]', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeApplicationPool();
  });
