import { describe, it, after } from 'node:test';
import assert from 'node:assert';
import { urlRetrieverService, validatePriceAndDiscount } from '../src/modules/investigate/url_retriever';
import { decoupledTrustEngine } from '../src/modules/investigate/decoupled_trust_engine';
import { investigationOrchestrator } from '../src/modules/investigate/investigation_orchestrator';
import { closeApplicationPool } from '../src/config/database';

describe('Priority 1: Marketplace Price Extraction & Discount Remediation Suite', () => {
  after(async () => {
    await closeApplicationPool();
  });

  it('1. Standard Formula: valid discount calculation ((MRP - SP) / MRP) * 100', () => {
    const res = validatePriceAndDiscount(1499, 2999, 'EXTRACTED');
    assert.strictEqual(res.price, 1499);
    assert.strictEqual(res.mrp, 2999);
    assert.strictEqual(res.discount_percent, 50); // ((2999 - 1499) / 2999) * 100 = 50.01% -> 50%
    assert.strictEqual(res.status, 'EXTRACTED');
    assert.strictEqual(res.is_price_inconsistent, false);
  });

  it('2. Inverted Price Anomaly: Selling Price (₹700) > Claimed MRP (₹378) must flag INVALID_PRICE_DATA and null discount', () => {
    const res = validatePriceAndDiscount(700, 378, 'EXTRACTED');
    assert.strictEqual(res.price, 700);
    assert.strictEqual(res.mrp, 378);
    assert.strictEqual(res.discount_percent, null, 'Inverted discount must never be displayed as a negative number');
    assert.strictEqual(res.status, 'INVALID_PRICE_DATA', 'Status must be INVALID_PRICE_DATA');
    assert.strictEqual(res.is_price_inconsistent, true, 'is_price_inconsistent must be true');
    assert.match(res.anomaly_note || '', /exceeds declared MRP/i);
  });

  it('3. Missing MRP: discount must remain null (unavailable), never 0% or equal to price', () => {
    const res = validatePriceAndDiscount(1299, null, 'EXTRACTED');
    assert.strictEqual(res.price, 1299);
    assert.strictEqual(res.mrp, null);
    assert.strictEqual(res.discount_percent, null, 'Discount must be unavailable when MRP is missing');
    assert.strictEqual(res.status, 'PARTIALLY_EXTRACTED');
    assert.strictEqual(res.is_price_inconsistent, false);
  });

  it('4. Blank Price Fields: must evaluate to UNASSESSED with delta 0, never +14', () => {
    const evaluation = decoupledTrustEngine.evaluateFiveDimensions({
      url: new URL('https://www.flipkart.com/sample-product/p/itm12345'),
      platformName: 'Flipkart',
      domainStatus: 'REPUTABLE_ESTABLISHED',
      isLookalike: false,
      productTitle: 'Running Shoes',
      brand: 'Puma',
      category: 'Footwear',
      observedPrice: null, // BLANK
      mrp: null, // BLANK
      priceVerificationStatus: 'NOT_FOUND',
      sellerName: 'RetailNet',
      sellerRating: 4.2,
      reviewCount: 0,
    });

    const pricingModality = evaluation.score_breakdown.contributions.find((c) => c.key === 'pricing');
    assert.ok(pricingModality, 'Pricing modality contribution must exist');
    assert.strictEqual(pricingModality.delta, 0, 'Pricing delta must be strictly 0 when price fields are blank');
    assert.strictEqual(pricingModality.status, 'UNASSESSED', 'Status must be UNASSESSED');
    assert.strictEqual(pricingModality.raw_score, null, 'Raw score must be null');
  });

  it('5. Inconsistent Price Scoring: Selling Price > MRP must penalize with delta -20, not positive delta', () => {
    const evaluation = decoupledTrustEngine.evaluateFiveDimensions({
      url: new URL('https://www.flipkart.com/sample-product/p/itm12345'),
      platformName: 'Flipkart',
      domainStatus: 'REPUTABLE_ESTABLISHED',
      isLookalike: false,
      productTitle: 'Running Shoes',
      brand: 'Puma',
      category: 'Footwear',
      observedPrice: 700,
      mrp: 378,
      priceVerificationStatus: 'INVALID_PRICE_DATA',
      sellerName: 'RetailNet',
      sellerRating: 4.2,
      reviewCount: 0,
    });

    const pricingModality = evaluation.score_breakdown.contributions.find((c) => c.key === 'pricing');
    assert.ok(pricingModality);
    assert.strictEqual(pricingModality.delta, -20, 'Pricing delta must penalize inverted price relationship');
    assert.strictEqual(pricingModality.status, 'EVALUATED');
    assert.strictEqual(pricingModality.status_label, 'Inconsistent Price');
  });

  it('6. Amazon India DOM Price Extraction: filters out EMI and extracts whole price & basisPrice MRP', () => {
    const amazonHtml = `
      <html>
        <div id="productTitle">boAt Bassheads 100 Wired Earphones</div>
        <div class="priceToPay"><span class="a-offscreen">₹399</span></div>
        <div class="basisPrice"><span class="a-offscreen">₹999</span></div>
        <div class="savingsPercentage">60% off</div>
        <div class="emi-text">EMI from ₹19/month. No Cost EMI available</div>
      </html>
    `;
    const domPrices = urlRetrieverService.parseDomPrices(amazonHtml);
    assert.strictEqual(domPrices.price, 399);
    assert.strictEqual(domPrices.mrp, 999);
  });

  it('7. Flipkart DOM Price Extraction: extracts Nx9bqj price and yRaY8j MRP, ignores EMI', () => {
    const flipkartHtml = `
      <html>
        <div class="Nx9bqj">₹1,249</div>
        <div class="yRaY8j">₹2,499</div>
        <div class="UkUFwK"><span>50% off</span></div>
        <div>No cost EMI ₹417/month on 3 month plans</div>
      </html>
    `;
    const domPrices = urlRetrieverService.parseDomPrices(flipkartHtml);
    assert.strictEqual(domPrices.price, 1249);
    assert.strictEqual(domPrices.mrp, 2499);
  });

  it('8. Myntra DOM Price Extraction: extracts pdp-price and pdp-mrp', () => {
    const myntraHtml = `
      <html>
        <h1 class="pdp-title">Roadster Men Cotton T-Shirt</h1>
        <span class="pdp-price"><strong>₹499</strong></span>
        <span class="pdp-mrp"><s>₹999</s></span>
      </html>
    `;
    const domPrices = urlRetrieverService.parseDomPrices(myntraHtml);
    assert.strictEqual(domPrices.price, 499);
    assert.strictEqual(domPrices.mrp, 999);
  });

  it('9. AJIO DOM Price Extraction: extracts prod-sp and prod-cp', () => {
    const ajioHtml = `
      <html>
        <span class="prod-sp">₹1,799</span>
        <span class="prod-cp">₹3,999</span>
        <span class="prod-discnt">55% OFF</span>
      </html>
    `;
    const domPrices = urlRetrieverService.parseDomPrices(ajioHtml);
    assert.strictEqual(domPrices.price, 1799);
    assert.strictEqual(domPrices.mrp, 3999);
  });

  it('10. Croma DOM Price Extraction: extracts cp-price and old-price', () => {
    const cromaHtml = `
      <html>
        <span class="cp-price">₹14,999</span>
        <span class="old-price">₹18,999</span>
      </html>
    `;
    const domPrices = urlRetrieverService.parseDomPrices(cromaHtml);
    assert.strictEqual(domPrices.price, 14999);
    assert.strictEqual(domPrices.mrp, 18999);
  });

  it('11. Decathlon DOM Price Extraction: extracts selling-price and cross-price', () => {
    const decathlonHtml = `
      <html>
        <span class="selling-price">₹2,499</span>
        <span class="cross-price">₹3,499</span>
      </html>
    `;
    const domPrices = urlRetrieverService.parseDomPrices(decathlonHtml);
    assert.strictEqual(domPrices.price, 2499);
    assert.strictEqual(domPrices.mrp, 3499);
  });

  it('12. URL Slug Token Safety: path tokens like /deal/123 or query param p=1 must NOT be extracted as product price', () => {
    const testUrl = new URL('https://www.example.com/products/deal/700/p/378?p=5&amt=10');
    const extracted = urlRetrieverService.extractPriceFromUrl(testUrl);
    assert.strictEqual(extracted.price, null, 'Ambiguous path and query tokens must not be treated as selling price');
    assert.strictEqual(extracted.mrp, null);
  });
});
