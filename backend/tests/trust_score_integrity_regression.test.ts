/**
 * Trust Score Integrity & Modality Contribution Regressions (Priority 0)
 * Validates:
 * 1. Scenario 1: No product image submitted (Zero-Penalty Invariant)
 * 2. Scenario 2: No manufacturer reference (Mode B Forensics) must be NEUTRAL (Delta = 0)
 * 3. Scenario 3: CLIP category classification only must NOT establish authenticity
 * 4. Scenario 4: OCR extraction alone without statutory metrology match must NOT establish authenticity (Delta = 0)
 * 5. Scenario 4b: Exact-model visual comparison contributes +4 ONLY when manufacturer spec match >= 90%
 * 6. Scenario 5: Three real reviews must trigger preliminary sample warning and cap recommendation
 * 7. Scenario 6: No reviews (Zero-Penalty Invariant active, recommendation restricted)
 * 8. Scenario 7: Unverified seller evidence must remain unassessed (Delta = 0), not positive or fraud
 * 9. Scenario 8: Conflicting price evidence applies steep discount risk penalty
 * 10. Scenario 9: Strong positive vs strong negative evidence (Non-Masking Invariant)
 * 11. Attribution Mathematical Identity: baseline + sum(deltas) + clamps = finalScore
 */

import { decoupledTrustEngine, FiveDimensionInput } from '../src/modules/investigate/decoupled_trust_engine';
import { reviewNlpEngine } from '../src/modules/investigate/review_nlp_engine';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`[FAIL] ${msg}`);
    throw new Error(`Assertion failed: ${msg}`);
  }
  console.log(`[PASS] ${msg}`);
}

async function runTests() {
  console.log('================================================================');
  console.log('  TRUST SCORE INTEGRITY & REGRESSION SUITE (PRIORITY 0)');
  console.log('================================================================\n');

  const baseInput: FiveDimensionInput = {
    url: new URL('https://www.flipkart.com/red-tape-shoes/p/itm12345'),
    platformName: 'Flipkart',
    domainStatus: 'ESTABLISHED_MAJOR',
    isLookalike: false,
    productTitle: 'RED TAPE Men White Walking Shoes',
    brand: 'RED TAPE',
    category: 'Footwear',
    observedPrice: 914,
    mrp: 6099,
    effectiveOfferPrice: 914,
    referenceMarketPrice: 1299,
    priceVerificationStatus: 'AUTOMATICALLY_VERIFIED',
    sellerName: 'CORONA FASHION',
    sellerRating: 4.4,
    fulfillmentType: 'Marketplace Assured',
    claimedStarRating: 4.4,
    ratingsCount: 2840,
    reviewCount: 3,
    hasVisionProvided: true,
    hasVisualComparison: false,
    hasVisionForensics: true,
    hasVerifiedOcrMetrology: false,
    hasOcrExtracted: true,
  };

  // Scenario 1: No product image submitted (Zero-Penalty Invariant)
  console.log('--- TEST 1: No Product Image Submitted (Zero-Penalty Invariant) ---');
  {
    const input: FiveDimensionInput = {
      ...baseInput,
      hasVisionProvided: false,
      hasVisualComparison: false,
      hasVisionForensics: false,
      hasOcrExtracted: false,
      hasVerifiedOcrMetrology: false,
    };
    const res = decoupledTrustEngine.evaluateFiveDimensions(input);
    const vision = res.score_breakdown.contributions.find(c => c.key === 'vision');
    const ocr = res.score_breakdown.contributions.find(c => c.key === 'ocr');
    assert(vision !== undefined && vision.delta === 0, 'Vision delta must be 0 when no image is provided');
    assert(vision!.status === 'NOT_PROVIDED', 'Vision status must be NOT_PROVIDED');
    assert(vision!.status_label === 'Zero-Penalty Invariant', 'Vision status label must reflect Zero-Penalty Invariant');
    assert(ocr !== undefined && ocr.delta === 0, 'OCR delta must be 0 when no image is provided');
    assert(ocr!.status === 'NOT_PROVIDED', 'OCR status must be NOT_PROVIDED');
  }

  // Scenario 2: No manufacturer reference (Mode B Forensics) must be NEUTRAL (Delta = 0)
  console.log('\n--- TEST 2: Mode B Forensics Neutrality (Delta = 0) ---');
  {
    const input: FiveDimensionInput = {
      ...baseInput,
      hasVisionProvided: true,
      hasVisualComparison: false,
      hasVisionForensics: true,
    };
    const res = decoupledTrustEngine.evaluateFiveDimensions(input);
    const vision = res.score_breakdown.contributions.find(c => c.key === 'vision');
    assert(vision !== undefined, 'Vision contribution must be defined');
    assert(vision!.delta === 0, `Mode B Forensics MUST NOT contribute positive points (got ${vision!.delta})`);
    assert(vision!.status_label.includes('Mode B Forensics (Neutral)'), 'Status label must indicate Mode B Forensics Neutral');
    assert(vision!.description.includes('authenticity cannot be established from listing images alone'), 'Description must state authenticity cannot be established from listing images alone');
  }

  // Scenario 3: CLIP category classification only must NOT establish authenticity
  console.log('\n--- TEST 3: CLIP Category Classification Non-Authenticity Proof ---');
  {
    const input: FiveDimensionInput = {
      ...baseInput,
      hasVisionProvided: true,
      hasVisualComparison: false,
    };
    const res = decoupledTrustEngine.evaluateFiveDimensions(input);
    const vision = res.score_breakdown.contributions.find(c => c.key === 'vision');
    assert(vision!.delta === 0, 'CLIP category alone must yield delta = 0');
    assert(vision!.description.includes('CLIP classification and image sharpness do not constitute authenticity proof'), 'Description must clarify CLIP and sharpness do not constitute authenticity proof');
  }

  // Scenario 4: OCR extraction alone without statutory metrology match must NOT establish authenticity
  console.log('\n--- TEST 4: OCR Text Alone Without Metrology Corroboration (Delta = 0) ---');
  {
    const input: FiveDimensionInput = {
      ...baseInput,
      hasOcrExtracted: true,
      hasVerifiedOcrMetrology: false,
    };
    const res = decoupledTrustEngine.evaluateFiveDimensions(input);
    const ocr = res.score_breakdown.contributions.find(c => c.key === 'ocr');
    assert(ocr !== undefined && ocr.delta === 0, 'OCR text alone without metrology corroboration must have delta = 0');
    assert(ocr!.status_label === 'OCR Text Detected (Neutral)', 'Status label must be OCR Text Detected (Neutral)');
    assert(ocr!.description.includes('OCR extraction alone without independent statutory metrology corroboration does not establish merchandise authenticity'), 'Description must explain statutory metrology requirement');
  }

  // Scenario 4b: Exact-model visual comparison contributes +4 ONLY when manufacturer spec match >= 90%
  console.log('\n--- TEST 5: Exact-Model Visual Comparison (+4 when match >= 90%) ---');
  {
    const inputWithValidSpec: FiveDimensionInput = {
      ...baseInput,
      hasVisionProvided: true,
      hasVisualComparison: true,
      visualComparisonSimilarity: 96.4,
    };
    const res = decoupledTrustEngine.evaluateFiveDimensions(inputWithValidSpec);
    const vision = res.score_breakdown.contributions.find(c => c.key === 'vision');
    assert(vision!.delta === 4, `Manufacturer spec match >= 90% must contribute +4 (got ${vision!.delta})`);
    assert(vision!.status_label === 'Manufacturer Spec Match', 'Status label must be Manufacturer Spec Match');
  }

  // Scenario 5: Three real reviews must trigger preliminary sample warning and cap recommendation
  console.log('\n--- TEST 6: Small Review Sample (N=3) Confidence Cap & Recommendation Guard ---');
  {
    const sampleReviews = [
      { review_text: "It's too good 😊", rating: 5 },
      { review_text: "Very nice 👍 👍", rating: 5 },
      { review_text: "Quality is very good", rating: 5 },
    ];
    const nlpReport = reviewNlpEngine.analyzeReviews(sampleReviews, {
      productTitle: 'RED TAPE Men White Walking Shoes',
      category: 'Footwear',
      claimedStarRating: 4.4,
      ratingsCount: 2840,
    });

    assert(nlpReport.reviews_analyzed_count === 3, 'Reviews analyzed count must be 3');
    assert(nlpReport.unique_reviews_count === 3, 'Unique reviews count must be 3');
    assert(nlpReport.confidence_score <= 0.50, `Confidence for N=3 must be <= 0.50 (got ${nlpReport.confidence_score})`);
    assert(Boolean(nlpReport.sample_size_warning), 'Sample size warning must be present');
    assert(nlpReport.sample_size_warning!.includes('Preliminary review sample (N=3)'), 'Sample size warning must mention Preliminary review sample (N=3)');

    const input: FiveDimensionInput = {
      ...baseInput,
      nlpReport,
      reviewCount: 3,
    };
    const res = decoupledTrustEngine.evaluateFiveDimensions(input);
    assert(res.recommendation !== 'PROCEED_CONFIDENTLY', 'Recommendation must not be PROCEED_CONFIDENTLY for preliminary sample');
    assert(res.recommendation === 'PROCEED_WITH_CAUTION', `Recommendation must be PROCEED_WITH_CAUTION (got ${res.recommendation})`);
    assert(res.recommendation_rationale.includes('preliminary'), 'Recommendation rationale must explain preliminary review sample');
  }

  // Scenario 6: No reviews (Zero-Penalty Invariant active, recommendation restricted)
  console.log('\n--- TEST 7: Zero Reviews (Zero-Penalty Invariant & Capped Recommendation) ---');
  {
    const input: FiveDimensionInput = {
      ...baseInput,
      claimedStarRating: null,
      ratingsCount: null,
      nlpReport: null,
      reviewCount: 0,
    };
    const res = decoupledTrustEngine.evaluateFiveDimensions(input);
    const reviews = res.score_breakdown.contributions.find(c => c.key === 'reviews');
    assert(reviews!.delta === 0, 'Zero reviews must have delta = 0');
    assert(reviews!.status_label === 'Zero-Penalty Invariant', 'Zero reviews status label must be Zero-Penalty Invariant');
    assert(res.recommendation === 'PROCEED_WITH_CAUTION', 'Recommendation must be restricted to PROCEED_WITH_CAUTION when reviews unassessed');
  }

  // Scenario 7: Unverified seller evidence must remain unassessed (Delta = 0), not positive or fraud
  console.log('\n--- TEST 8: Unverified Seller Unassessed (Delta = 0) ---');
  {
    const input: FiveDimensionInput = {
      ...baseInput,
      sellerName: null,
      sellerRating: null,
      fulfillmentType: null,
    };
    const res = decoupledTrustEngine.evaluateFiveDimensions(input);
    const seller = res.score_breakdown.contributions.find(c => c.key === 'seller');
    assert(seller !== undefined && seller.delta === 0, 'Unverified seller delta must be 0');
    assert(seller!.status === 'UNASSESSED', 'Seller status must be UNASSESSED');
    assert(seller!.status_label === 'Unassessed', 'Seller status label must be Unassessed');
    assert(res.recommendation === 'PROCEED_WITH_CAUTION', 'Recommendation must be PROCEED_WITH_CAUTION when seller is unassessed');
  }

  // Scenario 8: Conflicting price evidence applies steep discount risk penalty
  console.log('\n--- TEST 9: Conflicting Price Evidence & Anomaly Penalty ---');
  {
    const input: FiveDimensionInput = {
      ...baseInput,
      observedPrice: 299,
      mrp: 6099,
      referenceMarketPrice: 2499,
      effectiveOfferPrice: 299,
      priceVerificationStatus: 'CONFLICTING_SOURCES',
    };
    const res = decoupledTrustEngine.evaluateFiveDimensions(input);
    const pricing = res.score_breakdown.contributions.find(c => c.key === 'pricing');
    assert(pricing !== undefined && pricing.delta <= -10, `Conflicting price penalty must be <= -10 (got ${pricing?.delta})`);
    assert(res.dimensions.listing_authenticity.risk_factors.some(rf => rf.includes('Price mismatch')), 'Risk factors must record price mismatch');
    assert(res.recommendation !== 'PROCEED_CONFIDENTLY', 'Conflicting price must not allow PROCEED_CONFIDENTLY');
  }

  // Scenario 9: Strong positive vs strong negative evidence (Non-Masking Invariant)
  console.log('\n--- TEST 10: Non-Masking Invariant on Severe Counterfeit Reviews ---');
  {
    const criticalNlpReport = reviewNlpEngine.analyzeReviews([
      { review_text: "Totally fake product. Sole broke on first day. Duplicate copy!", rating: 1 },
      { review_text: "Damaged and torn shoes delivered. Complete waste of money.", rating: 1 },
      { review_text: "Very bad quality. Fake Redtape duplicate shoe.", rating: 1 },
      { review_text: "Duplicate counterfeit product. Never buy.", rating: 1 },
      { review_text: "Stitching came off in 2 days. Fraud item.", rating: 1 },
    ], {
      productTitle: 'RED TAPE Men White Walking Shoes',
      category: 'Footwear',
      claimedStarRating: 1.5,
    });

    const input: FiveDimensionInput = {
      ...baseInput,
      nlpReport: criticalNlpReport,
      reviewCount: 5,
    };
    const res = decoupledTrustEngine.evaluateFiveDimensions(input);
    assert(res.score_breakdown.non_masking_applied === true, 'Non-masking invariant must be applied');
    assert(res.overall_trust_score <= 48, `Overall trust score must be capped <= 48 (got ${res.overall_trust_score})`);
    assert(/CRITICAL_RISK|HIGH_OBSERVED_RISK/.test(res.overall_risk_level), `Risk level must be high/critical (got ${res.overall_risk_level})`);
    assert(/DO_NOT_RECOMMEND|INVESTIGATE_FURTHER/.test(res.recommendation), `Recommendation must not recommend purchase (got ${res.recommendation})`);
  }

  // Attribution Mathematical Identity
  console.log('\n--- TEST 11: Attribution Mathematical Identity (Sum of Deltas = Score) ---');
  {
    const res = decoupledTrustEngine.evaluateFiveDimensions(baseInput);
    const b = res.score_breakdown;
    const computed = b.baseline +
      b.contributions.reduce((acc, c) => acc + c.delta, 0) +
      b.boundary_clamp_adjustment +
      b.non_masking_penalty +
      b.sparse_evidence_penalty;

    assert(computed === b.final_trust_score, `Mathematical sum (${computed}) must equal final score (${b.final_trust_score})`);
    assert(b.mathematical_identity_verified === true, 'Mathematical identity verified flag must be true');
  }

  console.log('\n================================================================');
  console.log('  ALL 11 TRUST SCORE INTEGRITY TESTS PASSED (100%) ✓');
  console.log('================================================================');
}

runTests().catch(err => {
  console.error('\n[FATAL TEST FAILURE]', err);
  process.exit(1);
});
