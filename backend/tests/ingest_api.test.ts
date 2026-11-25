import assert from 'node:assert';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import express from 'express';
import { createApp } from '../src/app';
import { closeApplicationPool } from '../src/config/database';

async function withTestServer(
  testApp: express.Express,
  callback: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = http.createServer(testApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await callback(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

async function runIngestApiTests() {
  console.log('=============================================================================');
  console.log('TEST SUITE: POST /api/ingest ENDPOINT INTEGRATION & STEP-BY-STEP VERIFICATION');
  console.log('=============================================================================');

  const SAMPLE_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const app = createApp();

  await withTestServer(app, async (baseUrl) => {
    // -------------------------------------------------------------------------
    // 1. Ingestion with 0 reviews
    // -------------------------------------------------------------------------
    console.log('\n--- Test 1: Ingestion with 0 Reviews ---');
    const t0_start = Date.now();
    const zeroRevRes = await fetch(`${baseUrl}/api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://www.amazon.in/dp/B0DTHWR1N4',
        source: 'browser_extension',
        title: 'Sonata Analog Quartz Men Watch',
        price: 1299,
        mrp: 1999,
        images: [SAMPLE_PNG],
        reviews: [],
        seller: 'Flashstar Commerce',
        description: 'Men minimalist watch with stainless steel mesh strap.',
      }),
    });
    const t0_duration = Date.now() - t0_start;

    assert.strictEqual(zeroRevRes.status, 200, 'Zero reviews ingest must succeed with 200');
    const zeroJson = (await zeroRevRes.json()) as any;
    assert.strictEqual(zeroJson.status, 'success');
    const r0 = zeroJson.data;

    assert(r0.summary, 'Summary must be present');
    assert.strictEqual(r0.summary.provenance, 'browser_extension');
    assert.strictEqual(r0.section_1_overview.observed_price_inr, 1299);
    assert.strictEqual(r0.section_1_overview.claimed_mrp_inr, 1999);
    assert.strictEqual(r0.section_5_review_intelligence.reviews_analyzed_count, 0);
    assert.strictEqual(r0.section_5_review_intelligence.status, 'NO_REVIEWS');
    assert.strictEqual(r0.section_6_visual_packaging.image_uploaded, true);
    assert(r0.section_6_visual_packaging.dimensions, 'Image dimensions should be analyzed');
    assert(typeof r0.summary.overall_trust_score === 'number', 'Trust score must be a number');
    console.log(`✓ Zero-reviews ingest verified. Score: ${r0.summary.overall_trust_score}/100. Duration: ${t0_duration}ms`);

    // -------------------------------------------------------------------------
    // 2. Ingestion with 5 Hinglish reviews & ABSA
    // -------------------------------------------------------------------------
    console.log('\n--- Test 2: Ingestion with 5 Hinglish Reviews & Aspect Sentiment ---');
    const t1_start = Date.now();
    const hinglishRes = await fetch(`${baseUrl}/api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://www.amazon.in/dp/B0DTHWR1N4',
        source: 'browser_extension',
        title: 'Sonata Analog Quartz Men Watch',
        price: 1299,
        mrp: 1999,
        images: [SAMPLE_PNG],
        reviews: [
          { text: 'Mast watch! Paisa vasool item, build quality is premium.', rating: 5 },
          { text: 'Very nice analog watch for daily office wear. Badiya finish.', rating: 5 },
          { text: 'Bilkul bekar experience! Strap broke on day 2. Cheap and kharab product.', rating: 1 },
          { text: 'Decent watch for the price point, battery backup seems fine so far.', rating: 4 },
          { text: 'Superb appearance and genuine brand packaging. Impressed with fast delivery.', rating: 5 },
        ],
        seller: 'Flashstar Commerce',
      }),
    });
    const t1_duration = Date.now() - t1_start;

    assert.strictEqual(hinglishRes.status, 200, 'Hinglish reviews ingest must succeed with 200');
    const hinglishJson = (await hinglishRes.json()) as any;
    const r1 = hinglishJson.data;

    assert.strictEqual(r1.section_5_review_intelligence.reviews_analyzed_count, 5);
    assert.strictEqual(r1.section_5_review_intelligence.status, 'EVALUATED');
    assert(r1.section_5_review_intelligence.aspects.length > 0, 'Aspects must be populated');
    assert(r1.section_5_review_intelligence.sample_reviews.length === 5, 'Sample reviews must match count');
    assert(r1.section_5_review_intelligence.satisfaction_index > 0, 'Satisfaction index should be positive');
    console.log(`✓ 5-review ABSA ingest verified. Satisfaction Index: ${r1.section_5_review_intelligence.satisfaction_index}%. Score: ${r1.summary.overall_trust_score}/100. Duration: ${t1_duration}ms`);

    // -------------------------------------------------------------------------
    // 3. Price Anomaly Flagging
    // -------------------------------------------------------------------------
    console.log('\n--- Test 3: Price Anomaly vs Claimed MRP Corridor ---');
    const anomalyRes = await fetch(`${baseUrl}/api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://www.flipkart.com/red-tape-shoes/p/itm123',
        source: 'user_input',
        title: 'RED TAPE Men Premium Leather Formal Shoes',
        price: 399,
        mrp: 5999, // 93% discount anomaly
        images: [SAMPLE_PNG],
        reviews: [
          { text: 'Good shoes for the price.', rating: 4 },
        ],
        seller: 'SuperDeals Wholesale',
      }),
    });

    assert.strictEqual(anomalyRes.status, 200);
    const anomalyJson = (await anomalyRes.json()) as any;
    const r2 = anomalyJson.data;

    assert.strictEqual(r2.section_3_seller_trust.pricing_integrity.is_steep_discount_anomaly, true, 'Steep discount anomaly must be flagged');
    assert(r2.section_1_overview.discount_percentage >= 90, 'Discount percentage should be >= 90%');
    console.log(`✓ Price anomaly successfully detected. Discount: ${r2.section_1_overview.discount_percentage}%. Anomaly Flag: ${r2.section_3_seller_trust.pricing_integrity.is_steep_discount_anomaly}`);

    // -------------------------------------------------------------------------
    // 4. Source Tagging Invariant Verification
    // -------------------------------------------------------------------------
    console.log('\n--- Test 4: True Source Provenance Attribution Invariant ---');
    assert.strictEqual(r0.summary.provenance, 'browser_extension');
    assert.strictEqual(r2.summary.provenance, 'user_input');
    console.log('✓ Provenance source tags preserved across all ingestion types.');

    console.log('\n=============================================================================');
    console.log('ALL INGEST API INTEGRATION TESTS PASSED (100%).');
    console.log('=============================================================================');
  });

  await closeApplicationPool();
}

runIngestApiTests().catch((err) => {
  console.error('Ingest API test failed:', err);
  process.exit(1);
});
