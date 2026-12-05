import { decoupledTrustEngine } from '../src/modules/investigate/decoupled_trust_engine';
import { reviewNlpEngine } from '../src/modules/investigate/review_nlp_engine';

interface ScenarioResult {
  name: string;
  score: number;
  risk_level: string;
  sparse_penalty: number;
  non_masking_applied: boolean;
  coverage_pct: number;
  dimensions: Record<string, number | null>;
}

async function testScenarioMatrix() {
  const results: ScenarioResult[] = [];

  // Scenario A: Strong evidence across all dimensions (Sonata Watch on Amazon)
  const nlpStrong = reviewNlpEngine.analyzeReviews([
    { review_text: "Excellent genuine watch, packaging was authentic with warranty card.", rating: 5, source_type: 'LIVE_SCRAPED', validation_status: 'VERIFIED_CORRESPONDENCE' },
    { review_text: "High build quality, accurate timekeeping, and nice finish.", rating: 5, source_type: 'LIVE_SCRAPED', validation_status: 'VERIFIED_CORRESPONDENCE' },
  ], {
    claimedStarRating: 4.5,
    ratingsCount: 1200,
    publishedReviewCount: 1200,
    retrievedReviewCount: 2,
    category: 'Watches / Accessories',
    productTitle: 'Sonata Analog Men Watch',
    targetMarketplace: 'Amazon India'
  });

  const resA = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.amazon.in/dp/B000000001'),
    platformName: 'Amazon India',
    domainStatus: 'AUTHORIZED_FLAGSHIP',
    isLookalike: false,
    productTitle: 'Sonata Analog Men Watch',
    brand: 'Sonata',
    category: 'Watches / Accessories',
    observedPrice: 1200,
    mrp: 1500,
    effectiveOfferPrice: 1200,
    referenceMarketPrice: 1250,
    priceVerificationStatus: 'VERIFIED',
    sellerName: 'Titan Company Limited',
    sellerRating: 4.6,
    fulfillmentType: 'Fulfilled by Amazon',
    claimedStarRating: 4.5,
    ratingsCount: 1200,
    nlpReport: nlpStrong,
    hasVisionProvided: true,
    hasOcrExtracted: true,
  });

  results.push({
    name: 'A. Strong Evidence (All Dimensions Available & Valid)',
    score: resA.overall_trust_score,
    risk_level: resA.overall_risk_level,
    sparse_penalty: resA.score_breakdown.sparse_evidence_applied ? 1 : 0,
    non_masking_applied: resA.score_breakdown.non_masking_applied,
    coverage_pct: resA.score_breakdown.modality_coverage_percent,
    dimensions: Object.fromEntries(Object.entries(resA.dimensions).map(([k, v]) => [k, v.score])),
  });

  // Scenario B: Missing review evidence (Zero Reviews)
  const resB = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.flipkart.com/item/itm12345'),
    platformName: 'Flipkart',
    domainStatus: 'AUTHORIZED_FLAGSHIP',
    isLookalike: false,
    productTitle: 'Sonata Analog Men Watch',
    brand: 'Sonata',
    category: 'Watches / Accessories',
    observedPrice: 1200,
    mrp: 1500,
    effectiveOfferPrice: 1200,
    referenceMarketPrice: 1250,
    priceVerificationStatus: 'VERIFIED',
    sellerName: 'RetailNet',
    sellerRating: 4.4,
    fulfillmentType: 'Flipkart Assured',
    claimedStarRating: null,
    ratingsCount: null,
    nlpReport: null,
    hasVisionProvided: true,
    hasOcrExtracted: true,
  });

  results.push({
    name: 'B. Missing Review Evidence (Zero-Penalty Active)',
    score: resB.overall_trust_score,
    risk_level: resB.overall_risk_level,
    sparse_penalty: resB.score_breakdown.sparse_evidence_applied ? 1 : 0,
    non_masking_applied: resB.score_breakdown.non_masking_applied,
    coverage_pct: resB.score_breakdown.modality_coverage_percent,
    dimensions: Object.fromEntries(Object.entries(resB.dimensions).map(([k, v]) => [k, v.score])),
  });

  // Scenario C: Missing seller evidence (Unrated / Unparsed seller)
  const resC = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.amazon.in/dp/B000000001'),
    platformName: 'Amazon India',
    domainStatus: 'AUTHORIZED_FLAGSHIP',
    isLookalike: false,
    productTitle: 'Sonata Analog Men Watch',
    brand: 'Sonata',
    category: 'Watches / Accessories',
    observedPrice: 1200,
    mrp: 1500,
    effectiveOfferPrice: 1200,
    referenceMarketPrice: 1250,
    priceVerificationStatus: 'VERIFIED',
    sellerName: null,
    sellerRating: null,
    fulfillmentType: null,
    claimedStarRating: 4.2,
    ratingsCount: 50,
    nlpReport: nlpStrong,
    hasVisionProvided: true,
    hasOcrExtracted: true,
  });

  results.push({
    name: 'C. Missing Seller Evidence (Unassessed)',
    score: resC.overall_trust_score,
    risk_level: resC.overall_risk_level,
    sparse_penalty: resC.score_breakdown.sparse_evidence_applied ? 1 : 0,
    non_masking_applied: resC.score_breakdown.non_masking_applied,
    coverage_pct: resC.score_breakdown.modality_coverage_percent,
    dimensions: Object.fromEntries(Object.entries(resC.dimensions).map(([k, v]) => [k, v.score])),
  });

  // Scenario D: Manual Price Entry (Provisional verification)
  const resD = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://www.flipkart.com/item/itm12345'),
    platformName: 'Flipkart',
    domainStatus: 'AUTHORIZED_FLAGSHIP',
    isLookalike: false,
    productTitle: 'Sonata Analog Men Watch',
    brand: 'Sonata',
    category: 'Watches / Accessories',
    observedPrice: 1200,
    mrp: 1500,
    priceVerificationStatus: 'MANUALLY_ENTERED',
    sellerName: 'RetailNet',
    sellerRating: 4.4,
    nlpReport: nlpStrong,
    hasVisionProvided: false,
    hasOcrExtracted: false,
  });

  results.push({
    name: 'D. Manual Price Entry + Missing Vision',
    score: resD.overall_trust_score,
    risk_level: resD.overall_risk_level,
    sparse_penalty: resD.score_breakdown.sparse_evidence_applied ? 1 : 0,
    non_masking_applied: resD.score_breakdown.non_masking_applied,
    coverage_pct: resD.score_breakdown.modality_coverage_percent,
    dimensions: Object.fromEntries(Object.entries(resD.dimensions).map(([k, v]) => [k, v.score])),
  });

  // Scenario E: Multiple Unavailable Modalities (Sparse Evidence Guard Active)
  const resE = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://independent-store.example.com/item/1'),
    platformName: 'Independent Webstore',
    domainStatus: 'UNVERIFIED_THIRD_PARTY',
    isLookalike: false,
    productTitle: 'Sneaker Shoes',
    brand: 'Generic',
    category: 'Footwear',
    observedPrice: 999,
    mrp: 1999,
    priceVerificationStatus: 'NOT_FOUND',
    sellerName: null,
    sellerRating: null,
    nlpReport: null,
    hasVisionProvided: false,
    hasOcrExtracted: false,
  });

  results.push({
    name: 'E. Multiple Unavailable Modalities (Sparse Evidence Active)',
    score: resE.overall_trust_score,
    risk_level: resE.overall_risk_level,
    sparse_penalty: resE.score_breakdown.sparse_evidence_applied ? 1 : 0,
    non_masking_applied: resE.score_breakdown.non_masking_applied,
    coverage_pct: resE.score_breakdown.modality_coverage_percent,
    dimensions: Object.fromEntries(Object.entries(resE.dimensions).map(([k, v]) => [k, v.score])),
  });

  // Scenario F: Critical Negative Evidence (Severe Counterfeit & Impersonation)
  const nlpNegative = reviewNlpEngine.analyzeReviews([
    { review_text: "Fake duplicate product! Do not buy, completely counterfeit.", rating: 1, source_type: 'LIVE_SCRAPED', validation_status: 'VERIFIED_CORRESPONDENCE' },
    { review_text: "Arrived broken with missing tags and duplicate packaging.", rating: 1, source_type: 'LIVE_SCRAPED', validation_status: 'VERIFIED_CORRESPONDENCE' },
  ], {
    claimedStarRating: 1.5,
    ratingsCount: 30,
    publishedReviewCount: 30,
    retrievedReviewCount: 2,
    category: 'Electronics',
    productTitle: 'Apple AirPods Pro',
    targetMarketplace: 'Unknown'
  });

  const resF = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL('https://apple-official-store.scam-domain.xyz/item/1'),
    platformName: 'Scam Webstore',
    domainStatus: 'SUSPECTED_IMPERSONATION',
    isLookalike: true,
    productTitle: 'Apple AirPods Pro',
    brand: 'Apple',
    category: 'Electronics',
    observedPrice: 999,
    mrp: 24900,
    priceVerificationStatus: 'NOT_FOUND',
    sellerName: 'Scam Seller Ltd',
    sellerRating: 1.2,
    nlpReport: nlpNegative,
    hasVisionProvided: true,
    hasOcrExtracted: false,
  });

  results.push({
    name: 'F. Critical Negative Evidence (Counterfeit + Impersonation)',
    score: resF.overall_trust_score,
    risk_level: resF.overall_risk_level,
    sparse_penalty: resF.score_breakdown.sparse_evidence_applied ? 1 : 0,
    non_masking_applied: resF.score_breakdown.non_masking_applied,
    coverage_pct: resF.score_breakdown.modality_coverage_percent,
    dimensions: Object.fromEntries(Object.entries(resF.dimensions).map(([k, v]) => [k, v.score])),
  });

  console.log('=== EVIDENCE SCENARIO MATRIX RESULTS ===');
  for (const r of results) {
    console.log(`\nScenario: ${r.name}`);
    console.log(`  Overall Trust Score: ${r.score}/100 | Risk Level: ${r.risk_level}`);
    console.log(`  Coverage: ${r.coverage_pct}% | Sparse Active: ${Boolean(r.sparse_penalty)} | Non-Masking Active: ${r.non_masking_applied}`);
    console.log(`  Dimension Scores:`, r.dimensions);
  }

  // Verification checks
  const scores = results.map(r => r.score);
  console.log('\n--- Invariant Checks ---');
  console.log('All scores distinct and dynamic:', new Set(scores).size === scores.length ? 'PASS' : 'FAIL');
  console.log('No score clamped to 68:', scores.every(s => s !== 68) ? 'PASS' : 'FAIL');
  console.log('Critical negative score collapsed below 25:', resF.overall_trust_score <= 25 ? 'PASS' : 'FAIL');
  console.log('Strong evidence score >= 80:', resA.overall_trust_score >= 80 ? 'PASS' : 'FAIL');
}

testScenarioMatrix().catch(err => {
  console.error('Error in scenario matrix:', err);
  process.exit(1);
});
