import { investigationOrchestrator } from '../src/modules/investigate/investigation_orchestrator';

async function main() {
  const result = await investigationOrchestrator.orchestrate({
    product_title: 'RED TAPE Men Low Top Walking Shoes - Casual Sneakers',
    brand: 'RED TAPE',
    category: 'Footwear / Shoes',
    observed_price_inr: 914,
    mrp_inr: 6099,
    marketplace: 'Flipkart',
    url: 'https://www.flipkart.com/red-tape-walking-shoes-men/p/itm12345?pid=SHOHBRVFXFHB8KGK',
    reviews: [
      { review_text: "It's too good", rating: 5, reviewer_name: 'Customer 1' },
      { review_text: 'Very nice and fits well', rating: 5, reviewer_name: 'Customer 2' },
      { review_text: 'Quality is very good and sole is comfortable', rating: 4, reviewer_name: 'Customer 3' }
    ]
  });

  console.log('=== RED TAPE INVESTIGATION RESULT ===');
  console.log('Trust Score:', result.summary.overall_trust_score);
  console.log('Risk Tier:', result.summary.overall_risk_tier);
  console.log('Verdict:', result.summary.verdict_headline);
  console.log('Reviews Analyzed Count:', result.section_5_review_intelligence.reviews_analyzed_count);
  console.log('Lifecycle Status:', result.section_5_review_intelligence.lifecycle_status);
  console.log('Satisfaction Index:', result.section_5_review_intelligence.satisfaction_index);
  console.log('Overall Sentiment Score:', result.section_5_review_intelligence.overall_sentiment_score);
  console.log('Aspects Count:', result.section_5_review_intelligence.aspects.length);
  console.log('Aspect Details:', result.section_5_review_intelligence.aspects.map(a => ({ name: a.display_name, sat: a.satisfaction_pct, pos: a.positive_mentions })));
  console.log('Price Corridor:', result.section_7_price_comparison.price_corridor_analysis);
  console.log('Image Comparison:', result.section_6_visual_packaging.image_comparison);
  console.log('Dimension Scores:', Object.entries(result.five_dimension_trust.dimensions).map(([k, v]) => `${k}: ${v.score}`));
  console.log('Sparse Guard Penalty:', result.five_dimension_trust.score_breakdown.sparse_evidence_applied);
  console.log('Non-Masking Penalty:', result.five_dimension_trust.score_breakdown.non_masking_applied);

  if (result.summary.overall_trust_score < 70) {
    throw new Error(`Trust score too low: ${result.summary.overall_trust_score}`);
  }
  if (result.summary.overall_trust_score === 68) {
    throw new Error('Trust score fell into the universal 68 fallback clamp');
  }
  if (result.section_5_review_intelligence.reviews_analyzed_count === 0) {
    throw new Error('0 reviews analyzed despite input reviews provided');
  }
  if (result.section_7_price_comparison.price_corridor_analysis.is_anomalous) {
    throw new Error('Standard Red Tape clearance discount falsely flagged as price anomaly');
  }
  if (result.section_6_visual_packaging.image_comparison !== undefined) {
    throw new Error('Fake image self-comparison generated when genuine catalog asset does not exist');
  }

  console.log('✓ ALL RED TAPE REMEDIATION INVARIANTS VERIFIED SUCCESSFULLY');
  process.exit(0);
}

main().catch(err => {
  console.error('Error during verification:', err);
  process.exit(1);
});
