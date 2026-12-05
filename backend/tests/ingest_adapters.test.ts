import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { urlRetrieverService } from '../src/modules/investigate/url_retriever';

console.log('=============================================================================');
console.log('TEST SUITE: REAL MARKETPLACE ADAPTER EXTRACTION (AMAZON, FLIPKART, MYNTRA)');
console.log('=============================================================================');

async function runAdapterUnitTests() {
  const fixturesDir = path.join(__dirname, 'fixtures');

  // Test 1: Amazon Product Fixture
  console.log('[1/3] Testing Amazon India extraction from HTML fixture...');
  const amazonHtml = fs.readFileSync(path.join(fixturesDir, 'amazon_product.html'), 'utf-8');
  
  const amazonJsonLd = urlRetrieverService.parseJsonLd(amazonHtml);
  const amazonPrices = urlRetrieverService.parseDomPrices(amazonHtml);
  const amazonReviews = urlRetrieverService.parseDomReviews(amazonHtml, 'Amazon India');

  assert(amazonJsonLd, 'Amazon JSON-LD should be parsed');
  assert.strictEqual(amazonJsonLd.title, 'Sonata Analog Quartz Men Watch');
  assert.strictEqual(amazonJsonLd.brand, 'Sonata');
  assert.strictEqual(amazonJsonLd.price, 1299);
  assert(amazonJsonLd.image && amazonJsonLd.image.includes('71xyzWatch'));
  assert.strictEqual(amazonPrices.price, 1299);
  assert.strictEqual(amazonPrices.mrp, 1999);
  assert.strictEqual(amazonReviews.length, 3, `Expected 3 Amazon reviews, got ${amazonReviews.length}`);
  assert(amazonReviews.some((r) => r.review_text.includes('Paisa vasool watch')));
  console.log('✓ Amazon India extraction passed all assertions.');

  // Test 2: Flipkart Product Fixture
  console.log('[2/3] Testing Flipkart extraction from HTML fixture...');
  const flipkartHtml = fs.readFileSync(path.join(fixturesDir, 'flipkart_product.html'), 'utf-8');
  
  const flipkartJsonLd = urlRetrieverService.parseJsonLd(flipkartHtml);
  const flipkartPrices = urlRetrieverService.parseDomPrices(flipkartHtml);
  const flipkartReviews = urlRetrieverService.parseDomReviews(flipkartHtml, 'Flipkart');

  assert(flipkartJsonLd, 'Flipkart JSON-LD should be parsed');
  assert.strictEqual(flipkartJsonLd.title, 'RED TAPE Casual Sneaker Shoes For Men');
  assert.strictEqual(flipkartJsonLd.brand, 'RED TAPE');
  assert.strictEqual(flipkartJsonLd.price, 1499);
  assert.strictEqual(flipkartPrices.price, 1499);
  assert.strictEqual(flipkartPrices.mrp, 5499);
  assert(flipkartReviews.length >= 2, `Expected at least 2 Flipkart reviews, got ${flipkartReviews.length}`);
  assert(flipkartReviews.some((r) => r.review_text.includes('Mast shoes')));
  console.log('✓ Flipkart extraction passed all assertions.');

  // Test 3: Myntra Product Fixture
  console.log('[3/3] Testing Myntra extraction from HTML fixture...');
  const myntraHtml = fs.readFileSync(path.join(fixturesDir, 'myntra_product.html'), 'utf-8');
  
  const myntraJsonLd = urlRetrieverService.parseJsonLd(myntraHtml);
  const myntraPrices = urlRetrieverService.parseDomPrices(myntraHtml);

  assert(myntraJsonLd, 'Myntra JSON-LD should be parsed');
  assert.strictEqual(myntraJsonLd.title, 'Roadster Men Washed Denim Jacket');
  assert.strictEqual(myntraJsonLd.brand, 'Roadster');
  assert.strictEqual(myntraJsonLd.price, 1899);
  assert.strictEqual(myntraPrices.price, 1899);
  assert.strictEqual(myntraPrices.mrp, 3999);
  console.log('✓ Myntra extraction passed all assertions.');

  console.log('=============================================================================');
  console.log('ALL MARKETPLACE ADAPTER FIXTURE TESTS PASSED (100%).');
  console.log('=============================================================================');
}

runAdapterUnitTests().catch((err) => {
  console.error('Adapter fixture test failed:', err);
  process.exit(1);
});
