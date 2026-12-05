import { describe, it } from 'node:test';
import assert from 'node:assert';
import { URL } from 'node:url';
import { decoupledTrustEngine } from '../src/modules/investigate/decoupled_trust_engine';
import { reviewNlpEngine } from '../src/modules/investigate/review_nlp_engine';

describe('Part 8 — Decoupled Trust Score Audit (8 Controlled Scenarios)', () => {
  it('verifies all 8 scenarios produce transparent, earned, non-inflated scores', () => {
    const scenarios: Array<{ name: string; score: number; risk: string; rec: string; breakdown: any }> = [];

    // 1. Excellent product
    const excellentReviews = [
      'Excellent running shoes with superb heel cushioning and breathable upper.',
      'Super comfortable sole for 5km morning jogs on concrete roads.',
      'Genuine Decathlon Kalenji build quality, clean stitching and solid outsole.',
      'Lightweight pair, great value for money compared to pricier sneakers.',
      'Very satisfied with the arch support and ankle padding.',
      'Delivered on time in neat box, fits true to size US 9.',
      'Good grip even on slightly wet pavement, zero blisters so far.',
      'Sturdy foam midsole retains bounce after three weeks of daily wear.',
      'My brother loved the navy finish and responsive toe box.',
      'Highly recommend for beginners looking for reliable walking footwear.',
      'Durable rubber tread and airy mesh keeps feet cool in humid weather.',
      'Impressive finish, spotless glue lines and original barcode tag.',
    ].map((review_text) => ({
      review_text,
      rating: 5,
      source_type: 'LIVE_SCRAPED' as const,
    }));
    const nlp1 = reviewNlpEngine.analyzeReviews(excellentReviews, { category: 'Footwear', claimedStarRating: 4.8, ratingsCount: 1250 });
    const res1 = decoupledTrustEngine.evaluateFiveDimensions({
      url: new URL('https://www.decathlon.in/p/8832420/jogflow-190-1'),
      platformName: 'Decathlon India',
      brand: 'DECATHLON',
      category: 'Footwear',
      observedPrice: 2499,
      mrp: 2999,
      priceVerificationStatus: 'VERIFIED',
      sellerName: 'Decathlon Sports India Pvt Ltd',
      sellerRating: 4.8,
      claimedStarRating: 4.8,
      ratingsCount: 1250,
      nlpReport: nlp1,
      reviewCount: 12,
    });
    assert.ok(res1.overall_trust_score >= 85 && res1.overall_trust_score <= 98, `1. Excellent score=${res1.overall_trust_score}`);
    assert.strictEqual(res1.overall_risk_level, 'MINIMAL_RISK');
    assert.strictEqual(res1.recommendation, 'PROCEED_CONFIDENTLY');
    assert.strictEqual(res1.score_breakdown.mathematical_identity_verified, true);
    scenarios.push({ name: '1. Excellent product', score: res1.overall_trust_score, risk: res1.overall_risk_level, rec: res1.recommendation, breakdown: res1.score_breakdown });

    // 2. Good product with a few isolated negative reviews
    const goodMostlyPositive = [
      ...[
        'Very comfortable jogging shoes with soft foam cushioning.',
        'Great daily trainer, breathable fabric and good heel stability.',
        'Clean finishing, lightweight design and reliable outsole grip.',
        'Been wearing these for evening walks, feels supportive and airy.',
        'True to size fit with durable laces and nice navy shade.',
        'Worth the price for casual running and gym cardio sessions.',
        'Solid mid-sole bounce, reduces knee strain on hard track.',
        'Original Decathlon packaging with intact MRP label and tags.',
        'Comfortable toe room and sturdy heel counter for long shifts.',
        'My second pair from Kalenji, holds shape well after washing.',
        'Good value athletic shoe, very satisfied with comfort level.',
        'Nice traction on treadmill and road surfaces alike.',
        'Fast delivery and fresh stock manufactured this year.',
      ].map((review_text) => ({
        review_text,
        rating: 5,
        source_type: 'LIVE_SCRAPED' as const,
      })),
      { review_text: 'Size delivered slightly small for my wide foot.', rating: 2, source_type: 'LIVE_SCRAPED' as const },
      { review_text: 'Color looked slightly dull, maybe duplicate box print?', rating: 3, source_type: 'LIVE_SCRAPED' as const },
    ];
    const nlp2 = reviewNlpEngine.analyzeReviews(goodMostlyPositive, { category: 'Footwear', claimedStarRating: 4.6, ratingsCount: 4760 });
    const res2 = decoupledTrustEngine.evaluateFiveDimensions({
      url: new URL('https://www.decathlon.in/p/8832420/jogflow-190-1'),
      platformName: 'Decathlon India',
      brand: 'DECATHLON',
      category: 'Footwear',
      observedPrice: 2499,
      mrp: 3399,
      priceVerificationStatus: 'VERIFIED',
      sellerName: 'Decathlon Sports India Pvt Ltd',
      sellerRating: 4.6,
      claimedStarRating: 4.6,
      ratingsCount: 4760,
      nlpReport: nlp2,
      reviewCount: 15,
    });
    assert.ok(res2.overall_trust_score >= 76, `2. Good product with few negative reviews should not collapse below 76 (got ${res2.overall_trust_score})`);
    assert.strictEqual(res2.score_breakdown.non_masking_applied, false);
    assert.strictEqual(res2.score_breakdown.mathematical_identity_verified, true);
    scenarios.push({ name: '2. Good product + few negative reviews', score: res2.overall_trust_score, risk: res2.overall_risk_level, rec: res2.recommendation, breakdown: res2.score_breakdown });

    // 3. Mixed product feedback
    const mixedReviews = [
      { review_text: 'Good grip and comfortable sole for short walks.', rating: 4, source_type: 'LIVE_SCRAPED' as const },
      { review_text: 'Design is decent, average cushioning.', rating: 3, source_type: 'LIVE_SCRAPED' as const },
      { review_text: 'Stitching came loose slightly after a month, uncomfortable heel.', rating: 2, source_type: 'LIVE_SCRAPED' as const },
      { review_text: 'Packaging was torn and poor value for money.', rating: 2, source_type: 'LIVE_SCRAPED' as const },
      { review_text: 'Fits nicely and looks neat.', rating: 4, source_type: 'LIVE_SCRAPED' as const },
      { review_text: 'Average quality, neither great nor terrible.', rating: 3, source_type: 'LIVE_SCRAPED' as const },
    ];
    const nlp3 = reviewNlpEngine.analyzeReviews(mixedReviews, { category: 'Footwear', claimedStarRating: 3.6, ratingsCount: 220 });
    const res3 = decoupledTrustEngine.evaluateFiveDimensions({
      url: new URL('https://www.amazon.in/dp/B0MIXED123'),
      platformName: 'Amazon India',
      brand: 'Campus',
      category: 'Footwear',
      observedPrice: 1299,
      mrp: 1999,
      priceVerificationStatus: 'VERIFIED',
      sellerName: 'Appario Retail Private Ltd',
      sellerRating: 4.2,
      claimedStarRating: 3.6,
      ratingsCount: 220,
      nlpReport: nlp3,
      reviewCount: 6,
    });
    assert.ok(res3.overall_trust_score >= 55 && res3.overall_trust_score < 80, `3. Mixed product should land in moderate band (got ${res3.overall_trust_score})`);
    assert.strictEqual(res3.score_breakdown.mathematical_identity_verified, true);
    scenarios.push({ name: '3. Mixed product feedback', score: res3.overall_trust_score, risk: res3.overall_risk_level, rec: res3.recommendation, breakdown: res3.score_breakdown });

    // 4. Poor product with recurring serious complaints
    const poorReviews = [
      { review_text: 'Fake product, sole broke within 2 days. Total fraud and worst quality.', rating: 1, source_type: 'LIVE_SCRAPED' as const },
      { review_text: 'Nakli shoes, duplicate first copy item with broken stitching.', rating: 1, source_type: 'LIVE_SCRAPED' as const },
      { review_text: 'Very uncomfortable and cheap defective glue peeling off immediately.', rating: 1, source_type: 'LIVE_SCRAPED' as const },
      { review_text: 'Terrible durability, torn box and damaged heel.', rating: 1, source_type: 'LIVE_SCRAPED' as const },
      { review_text: 'Complete waste of money, defective sole.', rating: 2, source_type: 'LIVE_SCRAPED' as const },
    ];
    const nlp4 = reviewNlpEngine.analyzeReviews(poorReviews, { category: 'Footwear', claimedStarRating: 2.1, ratingsCount: 190 });
    const res4 = decoupledTrustEngine.evaluateFiveDimensions({
      url: new URL('https://www.amazon.in/dp/B0POOR999'),
      platformName: 'Amazon India',
      brand: 'Nike',
      category: 'Footwear',
      observedPrice: 1899,
      mrp: 5999,
      priceVerificationStatus: 'VERIFIED',
      sellerName: 'Appario Retail Private Ltd',
      claimedStarRating: 2.1,
      ratingsCount: 190,
      nlpReport: nlp4,
      reviewCount: 5,
    });
    assert.ok(res4.overall_trust_score <= 48, `4. Recurring severe complaints must trigger non-masking cap <= 48 (got ${res4.overall_trust_score})`);
    assert.strictEqual(res4.score_breakdown.non_masking_applied, true);
    assert.ok(/HIGH_OBSERVED_RISK|CRITICAL_RISK/.test(res4.overall_risk_level));
    assert.ok(/INVESTIGATE_FURTHER|DO_NOT_RECOMMEND/.test(res4.recommendation));
    scenarios.push({ name: '4. Poor product (recurring serious complaints)', score: res4.overall_trust_score, risk: res4.overall_risk_level, rec: res4.recommendation, breakdown: res4.score_breakdown });

    // 5. Unknown seller
    const res5 = decoupledTrustEngine.evaluateFiveDimensions({
      url: new URL('https://www.amazon.in/dp/B0UNKOWN11'),
      platformName: 'Amazon India',
      brand: 'Sonata',
      category: 'Watches',
      observedPrice: 1499,
      mrp: 1999,
      priceVerificationStatus: 'VERIFIED',
      sellerName: null,
      sellerRating: null,
      fulfillmentType: null,
      claimedStarRating: 4.4,
      ratingsCount: 350,
      nlpReport: nlp1,
      reviewCount: 12,
    });
    assert.strictEqual(res5.dimensions.seller_reliability.status, 'UNASSESSED');
    assert.strictEqual(res5.score_breakdown.contributions.find(c => c.key === 'seller')?.delta, 0);
    assert.ok(res5.overall_trust_score >= 70, `5. Unknown seller alone must not tank good product into fraud (got ${res5.overall_trust_score})`);
    assert.strictEqual(res5.recommendation, 'PROCEED_WITH_CAUTION');
    assert.ok(res5.evidence.confidence_score <= 0.55, 'Missing seller should reduce confidence');
    scenarios.push({ name: '5. Unknown seller', score: res5.overall_trust_score, risk: res5.overall_risk_level, rec: res5.recommendation, breakdown: res5.score_breakdown });

    // 6. Verified brand seller
    const res6 = decoupledTrustEngine.evaluateFiveDimensions({
      url: new URL('https://www.sonatawatches.in/product/77083pp01'),
      platformName: 'Sonata Official Store',
      brand: 'Sonata',
      category: 'Watches',
      observedPrice: 1499,
      mrp: 1999,
      priceVerificationStatus: 'VERIFIED',
      sellerName: 'Titan Company Limited',
      sellerRating: 4.8,
      claimedStarRating: 4.7,
      ratingsCount: 600,
      nlpReport: nlp1,
      reviewCount: 12,
    });
    assert.strictEqual(res6.dimensions.seller_reliability.risk_level, 'MINIMAL_RISK');
    assert.strictEqual(res6.score_breakdown.contributions.find(c => c.key === 'seller')?.delta, 12);
    assert.ok(res6.overall_trust_score > res5.overall_trust_score);
    scenarios.push({ name: '6. Verified brand seller', score: res6.overall_trust_score, risk: res6.overall_risk_level, rec: res6.recommendation, breakdown: res6.score_breakdown });

    // 7. Suspicious price inconsistency (selling price > MRP OR extreme MAP discount on luxury brand)
    const res7 = decoupledTrustEngine.evaluateFiveDimensions({
      url: new URL('https://www.flipkart.com/apple-airpods-pro/p/itm999'),
      platformName: 'Flipkart',
      brand: 'Apple',
      category: 'Electronics',
      observedPrice: 2499,
      mrp: 24900,
      priceVerificationStatus: 'VERIFIED',
      sellerName: 'Random Unverified Trader',
      claimedStarRating: 4.2,
      ratingsCount: 80,
      nlpReport: nlp3,
      reviewCount: 6,
    });
    assert.strictEqual(res7.score_breakdown.non_masking_applied, true);
    assert.ok(res7.overall_trust_score <= 48, `7. Extreme luxury discount anomaly must cap trust <= 48 (got ${res7.overall_trust_score})`);
    assert.strictEqual(res7.recommendation, 'INVESTIGATE_FURTHER');
    scenarios.push({ name: '7. Suspicious price inconsistency', score: res7.overall_trust_score, risk: res7.overall_risk_level, rec: res7.recommendation, breakdown: res7.score_breakdown });

    // 8. Insufficient evidence
    const res8 = decoupledTrustEngine.evaluateFiveDimensions({
      url: new URL('https://www.amazon.in/dp/B0BLOCKED1'),
      platformName: 'Amazon India',
      brand: 'Generic',
      category: 'Footwear',
      observedPrice: null,
      mrp: null,
      priceVerificationStatus: 'BLOCKED',
      sellerName: null,
      claimedStarRating: null,
      ratingsCount: null,
      nlpReport: null,
      reviewCount: 0,
    });
    assert.strictEqual(res8.recommendation, 'INSUFFICIENT_EVIDENCE');
    assert.ok(res8.evidence.coverage_percent <= 25);
    assert.ok(res8.evidence.confidence_score <= 0.52);
    scenarios.push({ name: '8. Insufficient evidence', score: res8.overall_trust_score, risk: res8.overall_risk_level, rec: res8.recommendation, breakdown: res8.score_breakdown });

    console.log('TRUST_SCORE_AUDIT_SCENARIOS:', JSON.stringify(scenarios.map(s => ({
      name: s.name,
      score: s.score,
      risk: s.risk,
      rec: s.rec,
      baseline: s.breakdown.baseline,
      deltas: s.breakdown.contributions.map((c: any) => `${c.key}:${c.delta}`),
      nonMask: s.breakdown.non_masking_penalty,
      sparse: s.breakdown.sparse_evidence_penalty,
    })), null, 2));
  });
});
