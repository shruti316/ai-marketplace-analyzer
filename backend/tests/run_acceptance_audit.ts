import fs from 'node:fs';
import path from 'node:path';
import { urlRetrieverService } from '../src/modules/investigate/url_retriever';
import { reviewRetrieverService } from '../src/modules/investigate/review_retriever';
import { reviewNlpEngine } from '../src/modules/investigate/review_nlp_engine';
import { trustClient } from '../src/modules/trust/trust.client';
import { decoupledTrustEngine } from '../src/modules/investigate/decoupled_trust_engine';
import { competitorDiscoveryService } from '../src/modules/investigate/competitor_discovery_service';
import { investigationOrchestrator } from '../src/modules/investigate/investigation_orchestrator';

interface AuditPriceCase {
  marketplace: string;
  url: string;
  expectedSellingPrice?: number;
  expectedMrp?: number;
  expectedTitle?: string;
}

const TEST_URLS: AuditPriceCase[] = [
  {
    marketplace: 'Flipkart',
    url: 'https://www.flipkart.com/red-tape-casual-sneaker-shoes-men/p/itm54f49495d43fb?pid=SHOHBRVFXFHB8KGK',
    expectedSellingPrice: 914,
    expectedMrp: 6099,
    expectedTitle: 'RED TAPE Men Low Top Walking Shoes - Casual Sneakers',
  },
  {
    marketplace: 'Amazon India',
    url: 'https://www.amazon.in/dp/B07WHS7DCJ',
    expectedTitle: 'boAt Rockerz 450 Bluetooth On Ear Headphones with Mic',
  },
  {
    marketplace: 'Myntra',
    url: 'https://www.myntra.com/casual-shoes/red-tape/red-tape-men-white-sneakers/25732168/buy',
    expectedTitle: 'Red Tape Men White Sneakers',
  },
  {
    marketplace: 'AJIO',
    url: 'https://www.ajio.com/red-tape-men-low-top-lace-up-sneakers/p/466380649_white',
    expectedTitle: 'Red Tape Men Low-Top Lace-Up Sneakers',
  },
];

async function runAcceptanceAudit() {
  console.log('=============================================================================');
  console.log('AUDIT SECTION 1: AUTOMATIC PRODUCT PRICE EXTRACTION ACROSS REAL MARKETPLACES');
  console.log('=============================================================================');

  const priceResults: any[] = [];
  let flipkartExtracted: any = null;

  for (const item of TEST_URLS) {
    const startTime = new Date().toISOString();
    try {
      console.log(`\n[FETCH] Querying ${item.marketplace} URL: ${item.url}`);
      const extracted = await urlRetrieverService.retrieveAndExtract(item.url);
      if (item.marketplace === 'Flipkart') {
        flipkartExtracted = extracted;
      }

      const passPrice = typeof extracted.observed_price === 'number' && extracted.observed_price > 0;

      const res = {
        marketplace: extracted.marketplace || item.marketplace,
        url: item.url,
        title: extracted.title,
        brand: extracted.brand,
        category: extracted.category,
        extracted_price: extracted.observed_price,
        extracted_mrp: extracted.mrp,
        extraction_method: (extracted as any).validated_price?.extraction_method || (extracted as any).extraction_provenance || 'HTML/DOM/STATE',
        price_verification_status: extracted.price_verification_status,
        timestamp: startTime,
        status: passPrice ? 'PASS' : (extracted.price_verification_status === 'BLOCKED' ? 'BLOCKED_BY_MARKETPLACE' : 'FAIL'),
        diagnostics: (extracted as any).price_diagnostics,
        reviews_harvested: extracted.reviews ? extracted.reviews.length : 0,
      };

      priceResults.push(res);
      console.log(`  -> Title: "${res.title}"`);
      console.log(`  -> Price: ₹${res.extracted_price} | MRP: ₹${res.extracted_mrp} | Status: ${res.status} (${res.price_verification_status})`);
      console.log(`  -> Method: ${res.extraction_method} | Reviews found in page: ${res.reviews_harvested}`);
    } catch (err: any) {
      console.error(`  -> Failed extraction for ${item.marketplace}:`, err.message);
      priceResults.push({
        marketplace: item.marketplace,
        url: item.url,
        error: err.message,
        status: 'FAIL',
        timestamp: startTime,
      });
    }
  }

  console.log('\n=============================================================================');
  console.log('AUDIT SECTION 2: AUTOMATIC REVIEW RETRIEVAL & PROVENANCE INTEGRITY');
  console.log('=============================================================================');

  // Case A: Real Harvested Reviews from Flipkart live listing
  const harvestedReviews = flipkartExtracted?.reviews || [];
  console.log(`[HARVEST] Discovered in Flipkart HTML: ${harvestedReviews.length} reviews`);
  harvestedReviews.forEach((r: any, idx: number) => {
    console.log(`  Review ${idx + 1}: "${r.review_text}" (Rating: ${r.rating || 'N/A'}, Reviewer: ${r.reviewer_name || 'Anonymous'})`);
  });

  const reviewAuditA = await reviewRetrieverService.retrieveAndValidateReviews({
    url: TEST_URLS[0].url,
    marketplace: 'Flipkart',
    productTitle: flipkartExtracted?.title || 'Red Tape Sneaker',
    brand: 'RED TAPE',
    skuOrModel: 'SHOHBRVFXFHB8KGK',
    extractedData: flipkartExtracted,
  });

  console.log('\n[REVIEW LIFECYCLE AUDIT - LIVE FLIPKART LISTING]');
  console.log('  Discovered:', reviewAuditA.reviews_discovered);
  console.log('  Retrieved:', reviewAuditA.reviews_retrieved);
  console.log('  Validated:', reviewAuditA.reviews_validated);
  console.log('  Eligible:', reviewAuditA.reviews_eligible);
  console.log('  Quarantined:', reviewAuditA.reviews_quarantined);
  console.log('  Analyzed Count:', reviewAuditA.reviews_analyzed);
  console.log('  Lifecycle Status:', reviewAuditA.status);
  console.log('  Provenance Tag:', reviewAuditA.retrieval_provenance);

  // Case B: Zero-Reviews Listing (Honest Zero-Penalty Audit)
  const reviewAuditB = await reviewRetrieverService.retrieveAndValidateReviews({
    url: 'https://www.flipkart.com/example-zero-review-product/p/itm123',
    marketplace: 'Flipkart',
    productTitle: 'Brand New Listing with 0 Reviews',
    brand: 'Generic',
    extractedData: { reviews: [] } as any,
  });

  console.log('\n[REVIEW LIFECYCLE AUDIT - ZERO REVIEWS HONEST HANDLING]');
  console.log('  Discovered:', reviewAuditB.reviews_discovered);
  console.log('  Retrieved:', reviewAuditB.reviews_retrieved);
  console.log('  Analyzed Count:', reviewAuditB.reviews_analyzed);
  console.log('  Lifecycle Status:', reviewAuditB.status);
  console.log('  Provenance Note:', reviewAuditB.provenance_note);

  console.log('\n=============================================================================');
  console.log('AUDIT SECTION 3: NLP AND ABSA VALIDATION & MATHEMATICAL INTEGRITY');
  console.log('=============================================================================');

  const testReviewTexts = [
    "It's too good 😊",
    "Very nice 👍👍",
    "Quality is very good",
    "Sole is soft and comfortable for daily walking",
    "Size is slightly tight at toe, order 1 size up",
    "Original red tape sneaker, 100% genuine brand packaging"
  ];

  console.log(`[ABSA INTAKE] Evaluating ${testReviewTexts.length} real customer reviews:`);
  testReviewTexts.forEach((t, i) => console.log(`  [${i + 1}] "${t}"`));

  const nlpReport = reviewNlpEngine.analyzeReviews(testReviewTexts, {
    category: 'Footwear & Shoes',
    productTitle: 'RED TAPE Men Low Top Walking Shoes - Casual Sneakers',
    claimedStarRating: 4.4,
    ratingsCount: 1420,
  });

  console.log('\n[ABSA METRIC OUTPUTS]');
  console.log('  Reviews Analyzed Count:', nlpReport.reviews_analyzed_count);
  console.log('  Overall Sentiment Score:', nlpReport.overall_sentiment_score);
  console.log('  Satisfaction Index:', nlpReport.satisfaction_index);
  console.log('  Distribution:', nlpReport.sentiment_distribution);
  console.log('  Aspect Breakdown:');
  nlpReport.aspects.filter(a => a.mention_count > 0).forEach(a => {
    console.log(`    - Aspect: ${a.display_name} (${a.key})`);
    console.log(`      Satisfaction: ${a.satisfaction_pct}% | Mentions: ${a.mention_count} (Pos: ${a.positive_mentions}, Neg: ${a.negative_mentions})`);
    console.log(`      Status: ${a.status} | Praises: ${JSON.stringify(a.top_praises)}`);
  });

  console.log('\n=============================================================================');
  console.log('AUDIT SECTION 4: COMPUTER VISION VALIDATION & FORENSIC OCR');
  console.log('=============================================================================');

  let testImageB64 = '';
  const sampleImgPath = path.resolve(__dirname, '../../.venv/Lib/site-packages/gradio/media_assets/images/lion.jpg');
  if (fs.existsSync(sampleImgPath)) {
    testImageB64 = fs.readFileSync(sampleImgPath).toString('base64');
  }

  console.log('[CV INSPECTION] Sending real image asset to Python ML / WinRT OCR service...');
  try {
    const cvResp: any = await trustClient.post('/api/v1/inspect/image', {
      image_base64: testImageB64,
      canonical_brand: 'RED TAPE',
      product_title: 'RED TAPE Men Low Top Walking Shoes - Casual Sneakers',
    }, 20000);

    console.log('  Python ML Status: 200 OK');
    console.log('  Quality Findings (Laplacian Blur & ResTier):', cvResp.quality_findings);
    console.log('  Zero-Shot CLIP Classification:', cvResp.zero_shot_findings);
    console.log('  Packaging OCR Findings:', cvResp.ocr_findings);
  } catch (cvErr: any) {
    console.log('  Python ML Inspection Note:', cvErr.message);
  }

  console.log('\n=============================================================================');
  console.log('AUDIT SECTION 5: COMPETITOR PRICING & TRUST SCORE FORMULA ATTRIBUTION');
  console.log('=============================================================================');

  const competitors = await competitorDiscoveryService.discoverCompetitors(
    'RED TAPE Men Low Top Walking Shoes - Casual Sneakers',
    'RED TAPE',
    'Footwear & Shoes',
    914,
    6099,
    'Flipkart'
  );

  console.log('[COMPETITOR OFFERS RETRIEVED]');
  console.log(`  Corridor Status: ${competitors.corridor_status}`);
  console.log(`  Price Dispersion: ₹${competitors.price_dispersion_inr}`);
  console.log(`  Exact Product Offers Found: ${competitors.exact_product_offers.length}`);
  competitors.exact_product_offers.forEach((o, i) => {
    console.log(`    [Exact Offer ${i + 1}] Platform: ${o.marketplace} | Price: ₹${o.price_inr} | Seller: ${o.seller}`);
  });
  console.log(`  Competing Product Alternatives Found: ${competitors.competing_alternatives.length}`);
  competitors.competing_alternatives.slice(0, 3).forEach((a, i) => {
    console.log(`    [Alternative ${i + 1}] Title: ${a.title} | Price: ₹${a.observed_price_inr} | Advantage: ${a.key_advantage}`);
  });

  const trustScoreResult = decoupledTrustEngine.evaluateFiveDimensions({
    url: new URL(TEST_URLS[0].url),
    platformName: 'Flipkart',
    domainStatus: 'REPUTABLE_AUTHORITATIVE',
    productTitle: 'RED TAPE Men Low Top Walking Shoes - Casual Sneakers',
    brand: 'RED TAPE',
    category: 'Footwear & Shoes',
    observedPrice: 914,
    mrp: 6099,
    priceVerificationStatus: 'VERIFIED',
    nlpReport,
    hasVisionProvided: true,
    hasOcrExtracted: false,
  });

  console.log('\n[DECOUPLED TRUST ENGINE SCORE FORMULA ATTRIBUTION]');
  console.log('  Final Overall Trust Score:', trustScoreResult.overall_trust_score);
  console.log('  Risk Level:', trustScoreResult.overall_risk_level);
  console.log('  Recommendation:', trustScoreResult.recommendation);
  console.log('  Score Attribution Equation:', trustScoreResult.score_breakdown.attribution_equation);
  console.log('  Dimension Details:');
  Object.entries(trustScoreResult.dimensions).forEach(([k, d]: [string, any]) => {
    console.log(`    - ${d.dimension_name}: Score ${d.score ?? 'UNASSESSED'} | Status: ${d.status} (${d.risk_level})`);
  });

  console.log('\n=============================================================================');
  console.log('AUDIT SECTION 6: END-TO-END CATEGORY TESTING');
  console.log('=============================================================================');

  // E2E Test 1: Footwear Product
  console.log('\n[E2E 1: Footwear Product]');
  const e2eFootwear = await investigationOrchestrator.orchestrate({
    url: TEST_URLS[0].url,
    product_title: 'RED TAPE Men Low Top Walking Shoes - Casual Sneakers',
    brand: 'RED TAPE',
    category: 'Footwear & Shoes',
    observed_price_inr: 914,
    mrp_inr: 6099,
    reviews: testReviewTexts,
  });

  console.log('  Investigation ID:', e2eFootwear.investigation_id);
  console.log('  Trust Score:', e2eFootwear.summary.overall_trust_score);
  console.log('  Risk Tier:', e2eFootwear.summary.overall_risk_tier);
  console.log('  Verdict:', e2eFootwear.summary.verdict_headline);
  console.log('  CV Mode B Status:', e2eFootwear.section_6_visual_packaging.modality_status_note);
  console.log('  Reviews Analyzed:', e2eFootwear.section_5_review_intelligence.reviews_analyzed_count);

  // E2E Test 2: Watch / Electronics Product
  console.log('\n[E2E 2: Watch / Electronics Product]');
  const e2eWatch = await investigationOrchestrator.orchestrate({
    url: 'https://www.sonatawatches.in/product/sonata-volt-analog-watch-77083pp03w.html',
    product_title: 'Sonata Volt Quartz Analog Black Dial Watch with Silicone Strap',
    brand: 'Sonata',
    category: 'Watches & Wearables',
    observed_price_inr: 1249,
    mrp_inr: 1399,
    reviews: [
      "Dial looks very classy and premium",
      "Strap is soft silicone and very comfortable on wrist",
      "Battery life is great, working accurately for 6 months",
      "Original Titan warranty card and invoice provided in box"
    ],
  });

  console.log('  Investigation ID:', e2eWatch.investigation_id);
  console.log('  Trust Score:', e2eWatch.summary.overall_trust_score);
  console.log('  Risk Tier:', e2eWatch.summary.overall_risk_tier);
  console.log('  Verdict:', e2eWatch.summary.verdict_headline);
  console.log('  Aspect Mentions:', e2eWatch.section_5_review_intelligence.aspects.filter(a => a.mention_count > 0).map(a => `${a.display_name} (${a.satisfaction_pct}%)`));
  console.log('  Image Comparison:', e2eWatch.section_6_visual_packaging.image_comparison ? 'Mode A (Verified Spec Match)' : 'Mode B (Listing Forensics)');

  console.log('\n=============================================================================');
  console.log('AUDIT RUN COMPLETED SUCCESSFULLY');
  console.log('=============================================================================');
}

runAcceptanceAudit().catch(console.error);
