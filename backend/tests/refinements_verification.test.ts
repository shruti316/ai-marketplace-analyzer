import { describe, it, after } from 'node:test';
import assert from 'node:assert';
import { sellerTrustService } from '../src/modules/investigate/seller_trust_service';
import { decoupledTrustEngine } from '../src/modules/investigate/decoupled_trust_engine';
import { comparisonService } from '../src/modules/comparison/comparison.service';
import { urlRetrieverService, canonicalImageAssetKey } from '../src/modules/investigate/url_retriever';
import { compareListingAndBuyerPhotos, neuralVisionService } from '../src/modules/investigate/neural_vision_service';
import { closeApplicationPool } from '../src/config/database';
import zlib from 'node:zlib';

function makeSolidPngB64(r: number, g: number, b: number, w = 140, h = 140): string {
  const crcTable = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    return c >>> 0;
  });
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const cBuf = Buffer.alloc(4);
    cBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, cBuf]);
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const p = row + 1 + x * 3;
      const inBox = x > 28 && x < w - 28 && y > 28 && y < h - 28;
      raw[p] = inBox ? r : 246;
      raw[p + 1] = inBox ? g : 242;
      raw[p + 2] = inBox ? b : 236;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

describe('TrustSphere Refinements Verification (Seller Governance, CV/OCR Attribution & Criteria Comparison)', () => {
  after(async () => {
    await closeApplicationPool();
  });

  it('1. Corporate Registry normalizes Puma Sports India as DIRECT_BRAND_FLAGSHIP without breaking unknown merchants', () => {
    const pumaEval = sellerTrustService.evaluateSeller({
      seller_name: 'Puma Sports India',
      brand: 'PUMA',
      marketplace: 'Amazon India',
      title: 'Puma Men Smash V2 Sneakers',
    } as any, 'https://www.amazon.in/dp/B09PUMA');

    assert.strictEqual(pumaEval.seller_tier, 'DIRECT_BRAND_FLAGSHIP');
    assert.ok(pumaEval.seller_trust_score >= 90, `Expected flagship trust score >= 90, got ${pumaEval.seller_trust_score}`);

    const unknownEval = sellerTrustService.evaluateSeller({
      seller_name: 'Random Local Seller 99',
      brand: 'PUMA',
      marketplace: 'Amazon India',
    } as any, 'https://www.amazon.in/dp/B09TEST');
    assert.strictEqual(unknownEval.seller_tier, 'UNVERIFIED_THIRD_PARTY_SELLER');
  });

  it('2. DecoupledTrustEngine surfaces measured CV/OCR scores while preserving Zero-Penalty Invariant', () => {
    const res = decoupledTrustEngine.evaluateFiveDimensions({
      observedPrice: 2019,
      claimedMrp: 4499,
      corridorMin: null,
      corridorMedian: null,
      corridorMax: null,
      fakeThreshold: null,
      isSteepDiscountAnomaly: false,
      reviewsAnalyzedCount: 14,
      satisfactionIndex: 79,
      sellerName: 'Puma Sports India',
      sellerTier: 'DIRECT_BRAND_FLAGSHIP',
      sellerTrustScore: 95,
      websiteTrustScore: 94,
      websiteDomain: 'amazon.in',
      websiteIsVerifiedMarketplace: true,
      hasVisionProvided: true,
      cvImagesProcessed: 5,
      cvAnalysisScore: 86,
      cvDuplicateCount: 0,
      hasOcrExtracted: true,
      ocrFieldsExtractedCount: 3,
      ocrExtractedFieldNames: ['Brand Name', 'MRP', 'Net Quantity'],
    } as any);

    const breakdown = res.score_breakdown?.contributions || [];
    const seller = breakdown.find((c) => c.key === 'seller');
    const vision = breakdown.find((c) => c.key === 'vision');
    const ocr = breakdown.find((c) => c.key === 'ocr');

    assert.ok(seller && seller.delta > 0, 'Verified Puma flagship seller should earn positive delta');
    assert.ok(vision && vision.status === 'EVALUATED' && vision.raw_score === 86);
    assert.strictEqual(vision?.delta, 0, 'Zero-penalty invariant must hold for standalone CV');
    assert.ok(ocr && ocr.status === 'EVALUATED' && (ocr.raw_score ?? 0) > 50);
    assert.strictEqual(ocr?.delta, 0, 'Zero-penalty invariant must hold for OCR');
  });

  it('3. Comparison Criteria API evaluates selected criteria and marks missing evidence as Cannot Evaluate without fake winners', async () => {
    const res = await comparisonService.evaluateCriteriaComparison({
      selected_criteria: ['price', 'specifications', 'packaging_ocr'],
      products: [
        {
          product_title: 'Sony WH-1000XM5 Wireless Headphones',
          brand: 'Sony',
          category: 'Electronics / Audio',
          marketplace: 'Amazon India',
          observed_price_inr: null, // intentionally missing price -> CANNOT_EVALUATE
          specifications: { Driver: '30mm', Battery: '30 hours', Weight: '250g' },
          images: [],
        },
        {
          product_title: 'Bose QuietComfort Ultra Headphones',
          brand: 'Bose',
          category: 'Electronics / Audio',
          marketplace: 'Flipkart',
          observed_price_inr: 29990,
          specifications: { Battery: '24 hours' },
          images: [],
        },
      ],
    });

    assert.deepStrictEqual(res.evaluated_bases, ['price', 'specifications', 'packaging_ocr']);
    const priceCrit = res.criteria_results.find((c) => c.criterion === 'price');
    const specsCrit = res.criteria_results.find((c) => c.criterion === 'specifications');
    const ocrCrit = res.criteria_results.find((c) => c.criterion === 'packaging_ocr');

    assert.strictEqual(priceCrit?.status, 'CANNOT_EVALUATE');
    assert.strictEqual(priceCrit?.better_product, 'Cannot Evaluate');

    assert.strictEqual(specsCrit?.status, 'EVALUATED');
    assert.strictEqual(specsCrit?.better_product, 'Product A');
    assert.ok((specsCrit?.spec_rows?.length ?? 0) >= 3);

    assert.strictEqual(ocrCrit?.status, 'CANNOT_EVALUATE');
    assert.strictEqual(ocrCrit?.better_product, 'Cannot Evaluate');
  });

  it('4. Buyer Review Images stay strictly separate from listing images, deduplicated, and preserve review metadata', () => {
    const html = `
      <div id="customer_review-R1" data-hook="review">
        <span class="a-icon-alt">4.0 out of 5 stars</span>
        <span>Verified Purchase</span>
        <span data-hook="review-body"><span>Real shade looks slightly warmer indoors.</span></span>
        <img src="https://m.media-amazon.com/images/I/LISTINGHERO._SY695_.jpg" />
        <img src="https://m.media-amazon.com/images/I/BUYERONE._SY88_.jpg" />
        <img src="https://m.media-amazon.com/images/I/BUYERONE._SL1000_.jpg" />
      </div>
      <div id="customer_review-R2" data-hook="review">
        <span class="a-icon-alt">5.0 out of 5 stars</span>
        <span data-hook="review-body"><span>Clean sole stitching after a week.</span></span>
        <img src="https://m.media-amazon.com/images/I/BUYERTWO._SY88_.jpg" />
      </div>
    `;
    const exclude = new Set([canonicalImageAssetKey('https://m.media-amazon.com/images/I/LISTINGHERO._SX500_.jpg')]);
    const records = urlRetrieverService.parseDomReviewImagesWithMetadata(html, exclude, 'Amazon India');

    // Only 2 distinct buyer images extracted; listing hero excluded & size duplicate collapsed
    assert.strictEqual(records.length, 2);
    assert.ok(records.every((r) => !r.image_url.includes('LISTINGHERO')));
    assert.strictEqual(records[0].rating, 4);
    assert.strictEqual(records[0].verified_purchase, true);
    assert.ok(records[0].review_snippet?.includes('Real shade'));
    assert.strictEqual(records[1].rating, 5);
  });

  it('5. Listing vs Buyer comparison handles 6+0 empty, 2-only, invalid URLs, and 6+6 manual uploads without fabrication', async () => {
    const listings6 = Array.from({ length: 6 }, (_, i) => ({
      image_base64: makeSolidPngB64(30 + i * 2, 42 + i * 2, 130 + i * 2),
      image_url: `https://example.com/list_${i + 1}.jpg`,
    }));

    // Scenario: 6 listing images + 0 buyer images -> preserves 6 listing images, 0 buyer images
    const res0 = await compareListingAndBuyerPhotos({
      preloadedListing: listings6,
      buyerInputs: [],
      service: neuralVisionService,
    });
    assert.strictEqual(res0.status, 'UNASSESSED');
    assert.strictEqual(res0.listing_images?.length, 6);
    assert.strictEqual(res0.buyer_images?.length, 0);

    // Scenario: scraped URL_REVIEW_PHOTO matching listing hash is rejected + SSRF private IP blocked safely
    const resBlocked = await compareListingAndBuyerPhotos({
      preloadedListing: listings6,
      buyerInputs: [
        { value: listings6[0].image_base64, target_source: 'URL_REVIEW_PHOTO' },
        { value: 'http://127.0.0.1/private.jpg', target_source: 'URL_REVIEW_PHOTO' },
      ],
      service: neuralVisionService,
    });
    assert.strictEqual(resBlocked.status, 'UNASSESSED');
    assert.strictEqual(resBlocked.buyer_images?.length, 0);
    assert.ok((resBlocked.skipped_duplicate_or_listing_count ?? 0) >= 1);

    // Scenario: 2 manual buyer uploads -> returns exactly 2 assessed pairs (not padded to 6)
    const manual2 = [
      { value: makeSolidPngB64(32, 44, 132), target_source: 'MANUAL_BUYER_UPLOAD' },
      { value: makeSolidPngB64(185, 32, 36), target_source: 'MANUAL_BUYER_UPLOAD' },
    ];
    const res2 = await compareListingAndBuyerPhotos({
      preloadedListing: listings6,
      buyerInputs: manual2,
      service: neuralVisionService,
    });
    assert.strictEqual(res2.status, 'ASSESSED');
    assert.strictEqual(res2.listing_images?.length, 6);
    assert.strictEqual(res2.buyer_images?.length, 2);
    assert.strictEqual(res2.pairs.length, 2);
  });

  it('6. Extracts up to 6 distinct buyer review photos from Amazon carousel / a-state and Flipkart background-image plus detailBullets specs', () => {
    const amazonSixHtml = `
      <div id="cm-cr-dp-review-images">
        <img data-a-hires="https://m.media-amazon.com/images/I/BUYER1._SL1000_.jpg" />
        <img data-src="https://m.media-amazon.com/images/I/BUYER2._SY88_.jpg" />
        <img src="https://m.media-amazon.com/images/I/LISTINGHERO._SY695_.jpg" />
      </div>
      <script type="a-state" data-a-state='{"key":"reviews-image-gallery"}'>
        {"galleryImages":[
          "https://m.media-amazon.com/images/I/BUYER3._SY88_.jpg",
          "https://m.media-amazon.com/images/I/BUYER4._SY88_.jpg",
          "https://m.media-amazon.com/images/I/BUYER5._SY88_.jpg",
          "https://m.media-amazon.com/images/I/BUYER6._SY88_.jpg",
          "https://m.media-amazon.com/images/I/BUYER7._SY88_.jpg"
        ]}
      </script>
      <div id="detailBullets_feature_div">
        <ul>
          <li><span class="a-list-item"><span class="a-text-bold">Manufacturer :</span> <span>PUMA Sports India Pvt Ltd</span></span></li>
          <li><span class="a-list-item"><span class="a-text-bold">Country of Origin :</span> <span>India</span></span></li>
          <li><span class="a-list-item"><span class="a-text-bold">Item model number :</span> <span>39437102</span></span></li>
          <li><span class="a-list-item"><span class="a-text-bold">Net Quantity :</span> <span>1 Pair</span></span></li>
        </ul>
      </div>
    `;
    const exclude = new Set([canonicalImageAssetKey('https://m.media-amazon.com/images/I/LISTINGHERO._SY695_.jpg')]);
    const records6 = urlRetrieverService.parseDomReviewImagesWithMetadata(amazonSixHtml, exclude, 'Amazon India');
    assert.strictEqual(records6.length, 6);
    assert.ok(records6.every((r) => !r.image_url.includes('LISTINGHERO')));

    const details = urlRetrieverService.parseDomProductDetails(amazonSixHtml, 'www.amazon.in');
    assert.strictEqual(details.specs?.['Manufacturer'], 'PUMA Sports India Pvt Ltd');
    assert.strictEqual(details.specs?.['Country of Origin'], 'India');
    assert.strictEqual(details.specs?.['Item model number'], '39437102');
    assert.strictEqual(details.specs?.['Net Quantity'], '1 Pair');

    const fkBgHtml = `
      <div class="_2nMSwS">
        <div style="background-image:url(https://rukminim2.flixcart.com/blobio/128/128/FKBUYER1.jpg)"></div>
        <div style="background-image:url(https://rukminim2.flixcart.com/blobio/128/128/FKBUYER2.jpg)"></div>
      </div>
    `;
    const fkRecs = urlRetrieverService.parseDomReviewImagesWithMetadata(fkBgHtml, new Set(), 'Flipkart');
    assert.strictEqual(fkRecs.length, 2);
  });

  it('7. DecoupledTrustEngine emits honest processing_status transitions without altering neutral deltas', () => {
    const completedRes = decoupledTrustEngine.evaluateFiveDimensions({
      productTitle: 'Puma Smash Shoes',
      brand: 'PUMA',
      observedPrice: 2019,
      mrp: 4499,
      hasVisionProvided: true,
      hasVisionForensics: true,
      cvAnalysisScore: 94,
      cvImagesProcessed: 6,
      visionFallbackApplied: false,
      hasOcrExtracted: true,
      ocrFieldsExtractedCount: 2,
      ocrComplianceStatus: 'TEXT_EXTRACTED_SUCCESSFULLY',
      ocrHasBoundingBoxes: true,
    });
    const cvComp = completedRes.score_breakdown.contributions.find((c) => c.key === 'vision');
    const ocrComp = completedRes.score_breakdown.contributions.find((c) => c.key === 'ocr');
    assert.strictEqual(cvComp?.processing_status, 'COMPLETED');
    assert.strictEqual(cvComp?.delta, 0);
    assert.strictEqual(ocrComp?.processing_status, 'COMPLETED');
    assert.strictEqual(ocrComp?.delta, 0);

    const partialAndFailedRes = decoupledTrustEngine.evaluateFiveDimensions({
      productTitle: 'Sample Shoe',
      brand: 'PUMA',
      hasVisionProvided: true,
      visionFallbackApplied: true,
      cvAnalysisScore: 55,
      ocrComplianceStatus: 'INSUFFICIENT_PACKAGING_TEXT',
      ocrHasBoundingBoxes: true,
      ocrFieldsExtractedCount: 0,
    });
    assert.strictEqual(partialAndFailedRes.score_breakdown.contributions.find((c) => c.key === 'vision')?.processing_status, 'PARTIAL');
    assert.strictEqual(partialAndFailedRes.score_breakdown.contributions.find((c) => c.key === 'ocr')?.processing_status, 'PARTIAL');

    const failedRes = decoupledTrustEngine.evaluateFiveDimensions({
      productTitle: 'Failed Image Case',
      brand: 'PUMA',
      hasVisionProvided: false,
      visionFailed: true,
      ocrComplianceStatus: 'OCR_FAILED',
      ocrFailed: true,
    });
    assert.strictEqual(failedRes.score_breakdown.contributions.find((c) => c.key === 'vision')?.processing_status, 'FAILED');
    assert.strictEqual(failedRes.score_breakdown.contributions.find((c) => c.key === 'ocr')?.processing_status, 'FAILED');
  });

  it('8. Extracts 6 distinct buyer photos from Amazon cm_cr_image_carousel data-mediatype="IMAGE" & data-lazyimagesource skipping video', () => {
    const html = `
      <div id="reviewsMedley">
        <button data-csa-c-slot-id="cm_cr_image_carousel_R1_IMG1_0" data-mediatype="IMAGE" data-url="https://m.media-amazon.com/images/I/BUYERA1.jpg"></button>
        <button data-csa-c-slot-id="cm_cr_image_carousel_R2_IMG2_1" data-mediatype="IMAGE" data-url="https://m.media-amazon.com/images/I/BUYERA2.jpg"></button>
        <button data-csa-c-slot-id="cm_cr_image_carousel_R3_VID_2" data-mediatype="VIDEO" data-url="https://m.media-amazon.com/images/I/VIDEOTHUMB.jpg"></button>
        <div data-lazyimagesource="https://m.media-amazon.com/images/I/BUYERA3.jpg"><img src="https://images-na.ssl-images-amazon.com/images/G/01/x-locale/common/transparent-pixel._V192234675_.gif" /></div>
        <button data-csa-c-slot-id="cm_cr_image_carousel_R4_IMG4_3" data-mediatype="IMAGE" data-url="https://m.media-amazon.com/images/I/BUYERA4.jpg"></button>
        <button data-csa-c-slot-id="cm_cr_image_carousel_R5_IMG5_4" data-mediatype="IMAGE" data-url="https://m.media-amazon.com/images/I/BUYERA5.jpg"></button>
        <button data-csa-c-slot-id="cm_cr_image_carousel_R6_IMG6_5" data-mediatype="IMAGE" data-url="https://m.media-amazon.com/images/I/BUYERA6.jpg"></button>
        <button data-csa-c-slot-id="cm_cr_image_carousel_R7_LIST_6" data-mediatype="IMAGE" data-url="https://m.media-amazon.com/images/I/LISTING1.jpg"></button>
      </div>
    `;
    const exclude = new Set([canonicalImageAssetKey('https://m.media-amazon.com/images/I/LISTING1._SY695_.jpg')]);
    const records = urlRetrieverService.parseDomReviewImagesWithMetadata(html, exclude, 'Amazon India');
    assert.strictEqual(records.length, 6);
    assert.ok(records.every((r) => !r.image_url.includes('VIDEOTHUMB') && !r.image_url.includes('LISTING1')));
  });

  it('9. Seller Governance assigns honest verification_status and never penalizes missing seller fields', () => {
    const cocoblu = sellerTrustService.evaluateSeller({
      title: 'US Polo Shoes',
      brand: 'U.S. POLO ASSN.',
      category: 'Footwear',
      observed_price: 2000,
      mrp: 4000,
      currency: 'INR',
      discount_percent: 50,
      availability: 'IN_STOCK',
      seller_name: 'Cocoblu Retail',
      fulfillment_type: 'Fulfilled by Amazon (FBA Warehouse)',
      specs: {},
      gallery_images: [],
      marketplace: 'Amazon India',
      raw_url: 'https://www.amazon.in/dp/B0TEST',
      extraction_provenance: 'LIVE_STRUCTURED_PAGE',
      extraction_confidence: 0.9,
      retrieval_timestamp: new Date().toISOString(),
    }, 'https://www.amazon.in/dp/B0TEST');
    assert.strictEqual(cocoblu.verification_status, 'VERIFIED');
    assert.strictEqual(cocoblu.seller_tier, 'AUTHORIZED_PLATFORM_FLAGSHIP');
    assert.ok(cocoblu.governance_signals.some((g) => g.includes('U52609DL2021PLC387641')));

    const partialFba = sellerTrustService.evaluateSeller({
      title: 'Generic Sneaker',
      brand: 'Unlisted',
      category: 'Footwear',
      observed_price: 999,
      mrp: null,
      currency: 'INR',
      discount_percent: null,
      availability: 'IN_STOCK',
      seller_name: 'Sunrise Traders',
      fulfillment_type: 'Fulfilled by Amazon (FBA Warehouse)',
      specs: {},
      gallery_images: [],
      marketplace: 'Amazon India',
      raw_url: 'https://www.amazon.in/dp/B0TEST2',
      extraction_provenance: 'LIVE_STRUCTURED_PAGE',
      extraction_confidence: 0.9,
      retrieval_timestamp: new Date().toISOString(),
    });
    assert.strictEqual(partialFba.verification_status, 'PARTIALLY_VERIFIED');
    assert.strictEqual(partialFba.seller_trust_score, 50);
    assert.ok(partialFba.missing_information.length >= 1);

    const missingSeller = sellerTrustService.evaluateSeller({
      title: 'Sneaker',
      brand: 'Generic',
      category: 'Footwear',
      observed_price: 999,
      mrp: null,
      currency: 'INR',
      discount_percent: null,
      availability: 'UNKNOWN',
      seller_name: null,
      fulfillment_type: null,
      specs: {},
      gallery_images: [],
      marketplace: 'Amazon India',
      raw_url: 'https://www.amazon.in/dp/B0TEST3',
      extraction_provenance: 'MARKETPLACE_SLUG_DERIVED',
      extraction_confidence: 0.7,
      retrieval_timestamp: new Date().toISOString(),
    });
    assert.strictEqual(missingSeller.verification_status, 'INSUFFICIENT_EVIDENCE');
    assert.strictEqual(missingSeller.seller_trust_score, 50);
  });

  it('10. parseDomProductDetails cleans #productDescription without HTML tag bleed and keeps Toe Style distinct from model', () => {
    const html = `
      <div id="productDescription" class="a-section a-spacing-small">
        <p>Lightweight breathable knit mesh running shoe with cushioned EVA midsole for everyday comfort.</p>
      </div>
      <table id="productDetails_techSpec_section_1">
        <tr><th>Toe Style</th><td>Round Toe</td></tr>
        <tr><th>Model number</th><td>39437107</td></tr>
        <tr><th>Unit Count</th><td>1.0 Count</td></tr>
      </table>
    `;
    const details = urlRetrieverService.parseDomProductDetails(html, 'www.amazon.in');
    assert.ok(details.description?.startsWith('Lightweight breathable knit mesh'));
    assert.ok(!details.description?.includes('id="productDescription"'));
    assert.strictEqual(details.specs?.['Model number'], '39437107');
    assert.strictEqual(details.specs?.['Unit Count'], '1.0 Count');
  });

  it('11. Three-product multimodal comparison evaluates all 3 offerings and prevents extreme discount outliers from beating established safe options', async () => {
    const res = await comparisonService.evaluateCriteriaComparison({
      selected_criteria: ['overall'],
      products: [
        {
          product_title: 'Buy PUMA Smashic Comfort Casual Sneakers at Amazon.in',
          brand: 'Puma',
          category: 'Footwear / Shoes',
          marketplace: 'Amazon India',
          observed_price_inr: 2019,
          mrp_inr: 4499,
          claimed_star_rating: 4.3,
          ratings_count: 1450,
          specifications: { Brand: 'Puma', Material: 'Synthetic', Closure: 'Lace-Up', Sole: 'Rubber' },
          reviews: ['Very comfortable sole and genuine stitching, worth the price.'],
          images: [],
        },
        {
          product_title: 'Buy BRUTON Trendy Casual Shoes Running Shoes at Amazon.in',
          brand: 'BRUTON',
          category: 'Footwear / Shoes',
          marketplace: 'Amazon India',
          observed_price_inr: 306,
          mrp_inr: 1299,
          claimed_star_rating: 3.4,
          ratings_count: 42,
          specifications: { Brand: 'BRUTON' },
          reviews: ['Glue marks visible after two days, feels thin.'],
          images: [],
        },
        {
          product_title: 'Buy U.S. Polo Assn. Men Sports Shoes at Amazon.in',
          brand: 'U.S. Polo Assn.',
          category: 'Footwear / Shoes',
          marketplace: 'Amazon India',
          observed_price_inr: 3959,
          mrp_inr: 6599,
          claimed_star_rating: 4.2,
          ratings_count: 680,
          specifications: { Brand: 'U.S. Polo Assn.', Material: 'Mesh', Sole: 'EVA' },
          reviews: ['Good grip and clean finish.'],
          images: [],
        },
      ],
    });

    assert.strictEqual(res.products.length, 3);
    assert.strictEqual(res.overall_summary.better_product, 'Product A');
    const scores = (res.overall_summary as any).per_product_scores as Array<any>;
    assert.strictEqual(scores.length, 3);
    assert.ok(scores[0].overall_score > scores[1].overall_score, 'PUMA must outscore ₹306 76%-off BRUTON');
    assert.ok(scores[2].overall_score > scores[1].overall_score, 'U.S. Polo Assn. must outscore ₹306 76%-off BRUTON');
    assert.ok(Boolean(scores[1].price_anomaly_note), 'BRUTON ₹306 (76% off) must carry a pricing anomaly warning');
  });
});
