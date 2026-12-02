import { describe, it, after } from 'node:test';
import assert from 'node:assert';
import { reviewRetrieverService } from '../src/modules/investigate/review_retriever';
import { urlRetrieverService } from '../src/modules/investigate/url_retriever';
import { ingestService } from '../src/modules/ingest/ingest.service';
import { reviewNlpEngine } from '../src/modules/investigate/review_nlp_engine';
import { closeApplicationPool } from '../src/config/database';
import { investigationRepository } from '../src/modules/investigation_history/investigation_history.repository';

describe('Real Marketplace Review Extraction & Provenance Audit Suite', () => {
  after(async () => {
    await closeApplicationPool();
  });

  it('1. Deduplication: exact duplicate reviews must be quarantined and not inflate analyzed count', async () => {
    const candidateReviews = [
      { text: 'Great running shoes, very comfortable sole and lightweight build.', rating: 5, author: 'Rohan' },
      { text: 'Great running shoes, very comfortable sole and lightweight build.', rating: 5, author: 'Rohan (Duplicate)' },
      { text: 'Average quality. Sole wore out in two months of light walking.', rating: 2, author: 'Priya' },
      { text: 'Paisa vasool! Original product delivered in sealed box.', rating: 5, author: 'Amit' },
      { text: 'Paisa vasool! Original product delivered in sealed box.', rating: 5, author: 'Amit (Duplicate)' },
    ];

    const result = await reviewRetrieverService.retrieveAndValidateReviews({
      marketplace: 'amazon.in',
      productTitle: 'Red Tape Men Casual Shoes',
      brand: 'Red Tape',
      inputReviews: candidateReviews,
    });

    assert.strictEqual(result.reviews_retrieved, 5, 'Retrieved must reflect raw input count');
    assert.strictEqual(result.duplicate_reviews_count, 2, 'Must detect exactly 2 duplicate reviews');
    assert.strictEqual(result.reviews_eligible, 3, 'Eligible count must equal unique reviews');
    assert.strictEqual(result.reviews_quarantined, 2, 'Quarantined count must equal 2 duplicates');
    assert.strictEqual(result.reviews_analyzed, 3, 'Analyzed count must strictly equal eligible count');
    assert.strictEqual(result.reviews_analyzed <= result.reviews_retrieved, true, 'Analyzed count must never exceed retrieved count');

    const duplicateItems = result.quarantined_review_items.filter(q => q.validation_status === 'DUPLICATE_QUARANTINED');
    assert.strictEqual(duplicateItems.length, 2, 'Quarantined items must have DUPLICATE_QUARANTINED status');
  });

  it('2. Low-Entropy & Boilerplate Quarantine: fragments < 4 chars and navigation tokens must be quarantined', async () => {
    const candidateReviews = [
      { text: 'OK', rating: 3, author: 'Anon1' }, // < 4 chars
      { text: 'Read more', rating: 4, author: 'Anon2' }, // Navigation boilerplate
      { text: 'Certified Buyer', rating: 5, author: 'Anon3' }, // Navigation badge
      { text: 'Helpful (0)', rating: 1, author: 'Anon4' }, // Navigation token
      { text: 'Excellent build quality, original brand packaging with serial number verified.', rating: 5, author: 'Sunil' },
      { text: 'Bakwas product. Completely fake duplicate copy, stitching ripped in 3 days.', rating: 1, author: 'Vikram' },
    ];

    const result = await reviewRetrieverService.retrieveAndValidateReviews({
      marketplace: 'flipkart.com',
      productTitle: 'Sneakers',
      brand: 'Puma',
      inputReviews: candidateReviews,
    });

    assert.strictEqual(result.reviews_retrieved, 6);
    assert.strictEqual(result.reviews_eligible, 2, 'Only the two genuine textual reviews should be eligible');
    assert.strictEqual(result.reviews_quarantined, 4, 'Four low-entropy/boilerplate fragments must be quarantined');

    const lowEntropyItems = result.quarantined_review_items.filter(q => q.validation_status === 'LOW_ENTROPY_QUARANTINED');
    assert.strictEqual(lowEntropyItems.length, 4);
  });

  it('3. DOM Parsing - Amazon India: extracts review title, body, author, rating, verified purchase', () => {
    const amazonHtml = `
      <div data-hook="review" id="customer_review-R1">
        <span class="a-profile-name">Rahul Sharma</span>
        <i class="a-icon-star a-star-5"><span class="a-icon-alt">5.0 out of 5 stars</span></i>
        <a data-hook="review-title"><span>Worth every penny!</span></a>
        <span data-hook="review-date">Reviewed in India on 12 October 2025</span>
        <span data-hook="avp-badge">Verified Purchase</span>
        <div data-hook="review-collapsed"><span class="review-text-content"><span>The fit is perfect and material feels premium. Definitely authentic.</span></span></div>
      </div>
      <div data-hook="review" id="customer_review-R2">
        <span class="a-profile-name">Deepak K</span>
        <i class="a-icon-star a-star-1"><span class="a-icon-alt">1.0 out of 5 stars</span></i>
        <a data-hook="review-title"><span>Duplicate item delivered</span></a>
        <span data-hook="review-date">Reviewed in India on 18 November 2025</span>
        <div data-hook="review-collapsed"><span class="review-text-content"><span>Received duplicate copy. Logo was misaligned and stitching defective.</span></span></div>
      </div>
    `;

    const parsed = urlRetrieverService.parseDomReviews(amazonHtml, 'Amazon India');
    assert.strictEqual(parsed.length, 2);
    assert.strictEqual(parsed[0].reviewer_name, 'Rahul Sharma');
    assert.strictEqual(parsed[0].rating, 5);
    assert.strictEqual(parsed[0].review_title, 'Worth every penny!');
    assert.strictEqual(parsed[0].verified_purchase, true);
    assert.ok(parsed[0].review_text.includes('fit is perfect'));

    assert.strictEqual(parsed[1].reviewer_name, 'Deepak K');
    assert.strictEqual(parsed[1].rating, 1);
    assert.strictEqual(parsed[1].review_title, 'Duplicate item delivered');
    assert.ok(parsed[1].review_text.includes('Received duplicate copy'));
  });

  it('4. DOM Parsing - Flipkart: extracts review title, body, author, rating, certified buyer', () => {
    const flipkartHtml = `
      <div class="_2wzgFH">
        <div class="row">
          <div class="_3LWZlK">5<img class="_1wB99o"></div>
          <p class="_2-N8zT">Must buy!</p>
        </div>
        <div class="t-ZTKy">
          <div class="ZmyHeo"><div><div>Super comfortable running shoes. Light weight and good cushioning.</div></div></div>
        </div>
        <div class="row _2mcDuH">
          <p class="_2sc7ZR">Karan Singh</p>
          <p class="_2sc7ZR">Certified Buyer, Pune</p>
        </div>
      </div>
      <div class="_2wzgFH">
        <div class="row">
          <div class="_3LWZlK">2<img class="_1wB99o"></div>
          <p class="_2-N8zT">Disappointed</p>
        </div>
        <div class="t-ZTKy">
          <div class="ZmyHeo"><div><div>Sole peeled off after one rain shower. Ghatiya build.</div></div></div>
        </div>
        <div class="row _2mcDuH">
          <p class="_2sc7ZR">Manish Verma</p>
        </div>
      </div>
    `;

    const parsed = urlRetrieverService.parseDomReviews(flipkartHtml, 'Flipkart');
    assert.strictEqual(parsed.length, 2);
    assert.strictEqual(parsed[0].rating, 5);
    assert.strictEqual(parsed[0].review_title, 'Must buy!');
    assert.ok(parsed[0].review_text.includes('Super comfortable'));
    assert.strictEqual(parsed[0].reviewer_name, 'Karan Singh');
    assert.strictEqual(parsed[0].verified_purchase, true);

    assert.strictEqual(parsed[1].rating, 2);
    assert.strictEqual(parsed[1].review_title, 'Disappointed');
    assert.ok(parsed[1].review_text.includes('Sole peeled off'));
    assert.strictEqual(parsed[1].reviewer_name, 'Manish Verma');
  });

  it('5. DOM Parsing - AJIO: extracts customer review text, title, author, rating', () => {
    const ajioHtml = `
      <div class="reviewBlock">
        <div class="star">5</div>
        <div class="review-title">High Quality Apparel</div>
        <div class="review-description">Pure cotton fabric, fits true to size. Looks elegant and classy.</div>
        <div class="reviewer-name">Ananya Sen</div>
      </div>
      <div class="reviewBlock">
        <div class="star">1</div>
        <div class="review-title">Wrong size and damaged</div>
        <div class="review-description">Color faded after first gentle wash. Bilkul bekar quality.</div>
        <div class="reviewer-name">Ritu M</div>
      </div>
    `;

    const parsed = urlRetrieverService.parseDomReviews(ajioHtml, 'AJIO');
    assert.strictEqual(parsed.length, 2);
    assert.strictEqual(parsed[0].rating, 5);
    assert.strictEqual(parsed[0].review_title, 'High Quality Apparel');
    assert.strictEqual(parsed[0].reviewer_name, 'Ananya Sen');
    assert.ok(parsed[0].review_text.includes('Pure cotton fabric'));

    assert.strictEqual(parsed[1].rating, 1);
    assert.strictEqual(parsed[1].review_title, 'Wrong size and damaged');
    assert.strictEqual(parsed[1].reviewer_name, 'Ritu M');
    assert.ok(parsed[1].review_text.includes('Color faded'));
  });

  it('6. DOM Parsing - Croma: extracts cp-review-item text, title, author, rating', () => {
    const cromaHtml = `
      <div class="cp-review-item">
        <div class="rating-star">4</div>
        <div class="review-title">Solid sound and battery</div>
        <div class="review-desc">Battery life easily lasts 30 hours. ANC is very effective on flights.</div>
        <div class="user-name">Vivek Nair</div>
      </div>
      <div class="cp-review-item">
        <div class="rating-star">2</div>
        <div class="review-title">Bluetooth pairing drops</div>
        <div class="review-desc">Constantly disconnects from my laptop. Poor customer support from service center.</div>
        <div class="user-name">Arun Kumar</div>
      </div>
    `;

    const parsed = urlRetrieverService.parseDomReviews(cromaHtml, 'Croma');
    assert.strictEqual(parsed.length, 2);
    assert.strictEqual(parsed[0].rating, 4);
    assert.strictEqual(parsed[0].review_title, 'Solid sound and battery');
    assert.strictEqual(parsed[0].reviewer_name, 'Vivek Nair');
    assert.ok(parsed[0].review_text.includes('Battery life easily lasts 30 hours'));

    assert.strictEqual(parsed[1].rating, 2);
    assert.strictEqual(parsed[1].review_title, 'Bluetooth pairing drops');
    assert.strictEqual(parsed[1].reviewer_name, 'Arun Kumar');
    assert.ok(parsed[1].review_text.includes('Constantly disconnects'));
  });

  it('7. DOM Parsing - Decathlon: extracts BazaarVoice review text, title, author, rating', () => {
    const decathlonHtml = `
      <div class="review__item">
        <div class="bv-rating-ratio">5.0</div>
        <div class="bv-content-title">Durable trekking shoes</div>
        <div class="bv-author">Naveen Trekkers</div>
        <div class="bv-content-datetime">15 Oct 2025</div>
        <div class="bv-content-summary-body-text">Used on Kedarkantha trek in snow. Kept feet dry and warm with excellent grip.</div>
      </div>
      <div class="review__item">
        <div class="bv-rating-ratio">1.0</div>
        <div class="bv-content-title">Sole tore after 2 days</div>
        <div class="bv-author">Kunal G</div>
        <div class="bv-content-datetime">02 Nov 2025</div>
        <div class="bv-content-summary-body-text">Front rubber guard came off during basic trail walk. Defective batch.</div>
      </div>
    `;

    const parsed = urlRetrieverService.parseDomReviews(decathlonHtml, 'Decathlon');
    assert.strictEqual(parsed.length, 2);
    assert.strictEqual(parsed[0].rating, 5);
    assert.strictEqual(parsed[0].review_title, 'Durable trekking shoes');
    assert.strictEqual(parsed[0].reviewer_name, 'Naveen Trekkers');
    assert.ok(parsed[0].review_text.includes('Used on Kedarkantha trek'));

    assert.strictEqual(parsed[1].rating, 1);
    assert.strictEqual(parsed[1].review_title, 'Sole tore after 2 days');
    assert.strictEqual(parsed[1].reviewer_name, 'Kunal G');
    assert.ok(parsed[1].review_text.includes('Front rubber guard came off'));
  });

  it('8. NLP ABSA: processes genuine Hinglish idiom & detects dissonance with validated reviews', async () => {
    const candidateReviews = [
      { text: 'Paisa vasool earphones! Mast build quality and super comfortable.', rating: 5, author: 'Prakash' },
      { text: '5-star rating awarded, but worst quality ever! Bekar duplicate product, fake tags.', rating: 5, author: 'DeceptiveReviewer' },
      { text: 'Battery lasts full day. Quick charging works as advertised.', rating: 4, author: 'Sameer' },
      { text: 'Wire came apart in 2 days. Cheap ghatiya material.', rating: 1, author: 'Neha' },
    ];

    const validated = await reviewRetrieverService.retrieveAndValidateReviews({
      marketplace: 'amazon.in',
      productTitle: 'Bluetooth Earphones',
      brand: 'boAt',
      inputReviews: candidateReviews,
    });

    assert.strictEqual(validated.reviews_eligible, 4);

    const nlpReport = reviewNlpEngine.analyzeReviews(validated.eligible_review_items, {
      productTitle: 'Bluetooth Earphones',
      targetMarketplace: 'amazon.in',
      category: 'electronics',
    });

    assert.strictEqual(nlpReport.reviews_analyzed_count, 4);
    assert.strictEqual(nlpReport.unique_reviews_count, 4);

    // Verify dissonance flag
    assert.strictEqual(nlpReport.suspicious_patterns.rating_review_dissonance_detected, true, 'Must detect 5-star rating with fake/worst complaint');
    assert.strictEqual(nlpReport.suspicious_patterns.dissonant_reviews_count, 1);

    // Verify ABSA aspects evaluated
    assert.ok(nlpReport.aspects.length >= 5, 'Aspect dimensions must be evaluated');
    const qualityAspect = nlpReport.aspects.find(a => a.key === 'build_quality');
    assert.ok(qualityAspect, 'Build quality aspect must exist');
    assert.ok(qualityAspect.mention_count > 0, 'Mentions must be counted');
  });

  it('9. End-to-End Ingestion via IngestService: reviews flow through validation, deduplication and persistence', async () => {
    const payload = {
      url: 'https://www.flipkart.com/puma-running-shoes/p/itmf87320498?pid=SHOE12345',
      source: 'browser_extension' as const,
      title: 'Puma Velocity Nitro Men Running Shoes',
      price: 4999,
      mrp: 9999,
      seller: 'Omni Retail (Authorized Seller)',
      category: 'Footwear',
      brand: 'Puma',
      images: ['https://images.example.com/puma-front.jpg'],
      ratingSummary: { score: 4.4, count: 50 },
      reviews: [
        { text: 'Original Puma shoes! Foam cushioning is responsive and soft.', rating: 5, author: 'Gaurav', title: 'Top tier' },
        { text: 'Original Puma shoes! Foam cushioning is responsive and soft.', rating: 5, author: 'Gaurav (Repeat)', title: 'Top tier' }, // duplicate
        { text: 'OK', rating: 3, author: 'Bot' }, // low entropy
        { text: 'Comfortable fit, fits true to UK size 9.', rating: 4, author: 'Tanmay' },
        { text: 'Ghatiya grip in wet grass. Slipped multiple times.', rating: 2, author: 'Karan' },
      ],
    };

    const res = await ingestService.ingest(payload);
    assert.strictEqual(res.status, 'success');
    assert.ok(res.data);

    const s5 = res.data.section_5_review_intelligence;
    assert.strictEqual(s5.reviews_retrieved || s5.retrieved_review_count, 5, 'Must report 5 retrieved reviews');
    assert.strictEqual(s5.duplicate_reviews_count, 1, 'Must report 1 duplicate review quarantined');
    assert.strictEqual(s5.reviews_quarantined, 2, 'Must report 2 quarantined (1 duplicate + 1 low entropy)');
    assert.strictEqual(s5.reviews_eligible, 3, 'Must report 3 eligible reviews');
    assert.strictEqual(s5.reviews_analyzed_count, 3, 'Analyzed count must strictly equal 3');
    assert.strictEqual(s5.unique_reviews_count, 3, 'Unique reviews count must strictly equal 3');
    assert.strictEqual(s5.lifecycle_status, 'COMPLETED');

    // Verify MySQL persistence
    const inv = await investigationRepository.findById(res.data.investigation_id);
    assert.ok(inv, 'Investigation record must be found in database');
    const snapshot = inv.assessment_snapshot;
    assert.ok(snapshot.section_5_review_intelligence);
    assert.strictEqual(snapshot.section_5_review_intelligence.reviews_analyzed_count, 3);
    assert.strictEqual(snapshot.section_5_review_intelligence.duplicate_reviews_count, 1);
    assert.strictEqual(snapshot.section_5_review_intelligence.reviews_quarantined, 2);
  });

  it('10. Zero-Fabrication Invariant: when marketplace access is blocked, record BLOCKED with transparent note', async () => {
    const result = await reviewRetrieverService.retrieveAndValidateReviews({
      marketplace: 'amazon.in',
      productTitle: 'Restricted Item',
      brand: 'Generic',
      extractedData: {
        price_verification_status: 'BLOCKED',
        price_diagnostics: { status: 'BLOCKED', extracted_source: 'HTTP_503', note: 'Amazon Robot Check Challenge' },
      } as any,
    });

    assert.strictEqual(result.status, 'BLOCKED');
    assert.strictEqual(result.reviews_retrieved, 0);
    assert.strictEqual(result.reviews_analyzed, 0);
    assert.ok(result.provenance_note.includes('anti-bot gate') || result.provenance_note.includes('blocked'));
  });

  it('11. Multilingual Hindi/Hinglish & Unicode SHA-256 Deduplication + Count Ordering Invariant', async () => {
    const hindiHash1 = reviewRetrieverService.computeReviewHash('यह जूता बिल्कुल नकली है, बहुत खराब क्वालिटी।');
    const hindiHash2 = reviewRetrieverService.computeReviewHash('सोल बहुत आरामदायक है और डिजाइन शानदार है।');
    assert.notStrictEqual(hindiHash1, hindiHash2, 'Distinct Hindi Devanagari reviews must produce distinct SHA-256 hashes');

    const candidateReviews = [
      { text: 'यह जूता बहुत आरामदायक है और सोल अच्छा है।', rating: 5, author: 'रमेश' },
      { text: 'यह जूता बहुत आरामदायक है और सोल अच्छा है।', rating: 5, author: 'रमेश_copy' },
      { text: 'Paisa vasool shoes, delivery on time and box intact.', rating: 5, author: 'Vikash' },
      { text: 'Ghatiya stitching aur bilkul nakli maal bheja hai.', rating: 1, author: 'Suman' },
    ];

    const retrieved = await reviewRetrieverService.retrieveAndValidateReviews({
      marketplace: 'Decathlon India',
      productTitle: 'Running Shoes',
      brand: 'DECATHLON',
      inputReviews: candidateReviews,
      claimedStarRating: 4.7,
      ratingsCount: 4760,
    });

    assert.strictEqual(retrieved.reviews_retrieved, 4);
    assert.strictEqual(retrieved.unique_reviews_count, 3);
    assert.strictEqual(retrieved.reviews_quarantined, 1);
    assert.strictEqual(retrieved.reviews_analyzed, 3);
    assert.ok(retrieved.reviews_analyzed <= retrieved.reviews_eligible && retrieved.reviews_eligible <= retrieved.reviews_retrieved);

    const nlp = reviewNlpEngine.analyzeReviews(retrieved.eligible_review_items, {
      category: 'Footwear',
      productTitle: 'Running Shoes',
      claimedStarRating: 4.7,
      ratingsCount: 4760,
    });
    assert.strictEqual(nlp.analysis_method, 'DETERMINISTIC_LEXICON_ABSA_V2_1');
    assert.strictEqual(nlp.neural_model_status?.supervised_heads_trained, false);
    assert.strictEqual(nlp.neural_model_status?.active_in_production, false);
    assert.ok(nlp.suspicious_patterns.counterfeit_complaints_count >= 1, 'Must detect Hinglish fake complaint');
    assert.ok(nlp.aspects.some(a => a.key === 'packaging_delivery' && a.mention_count > 0), 'Footwear ABSA must evaluate Delivery & Packaging');
  });

  it('12. Rating Count vs Written Review Count Separation & Myntra __myx Parsing', async () => {
    const partialOnly = await reviewRetrieverService.retrieveAndValidateReviews({
      marketplace: 'Amazon India',
      productTitle: 'Test Running Shoes',
      brand: 'Nike',
      claimedStarRating: 4.4,
      ratingsCount: 18000,
    });
    assert.strictEqual(partialOnly.status, 'PARTIAL');
    assert.strictEqual(partialOnly.published_ratings_count, 18000);
    assert.strictEqual(partialOnly.reviews_discovered, 0, 'Rating count 18000 must not be misrepresented as discovered written reviews');
    assert.strictEqual(partialOnly.reviews_retrieved, 0);
    assert.strictEqual(partialOnly.reviews_analyzed, 0);

    const myntraHtml = `<script>window.__myx = ${JSON.stringify({
      pdpData: {
        id: 2484487,
        name: 'Roadster Men Sneakers',
        brand: { name: 'Roadster' },
        price: { discounted: 1299, mrp: 2499 },
        ratings: {
          averageRating: 4.3,
          totalCount: 920,
          reviewInfo: {
            topReviews: [
              { review: 'Comfortable shoes for daily walking and great value.', userRating: 5, userName: 'Arjun', updatedAt: '2026-10-12' },
              { review: 'Size fits tight near toe area after long wear.', userRating: 2, userName: 'Kiran', updatedAt: '2026-10-15' },
            ],
          },
        },
      },
    })}</script>`;
    const embedded = urlRetrieverService.parseEmbeddedState(myntraHtml);
    assert.strictEqual(embedded.brand, 'Roadster');
    assert.strictEqual(embedded.price, 1299);
    assert.strictEqual(embedded.mrp, 2499);
    assert.strictEqual(embedded.rating, 4.3);
    assert.strictEqual(embedded.ratings_count, 920);
    assert.strictEqual(embedded.reviews?.length, 2);
  });

  it('13. Sentence boundaries and post-negation do not flip "not good. not good" into positive sentiment', () => {
    const neg = reviewNlpEngine.analyzeSentenceSentiment('not good. not good anduncomfortable');
    assert.ok(neg.score < -0.15, `Expected negative score for repeated "not good", got ${neg.score}`);

    const hinglishPostNeg = reviewNlpEngine.analyzeSentenceSentiment('fitting sahi nahi hai, paisa vasool nahi');
    assert.ok(hinglishPostNeg.score < -0.15, `Expected negative score for Hindi post-negation, got ${hinglishPostNeg.score}`);

    const reviewReport = reviewNlpEngine.analyzeReviews([
      { review_text: 'not good. not good anduncomfortable', review_title: 'Not satisfied', source_type: 'LIVE_SCRAPED', rating: 2 },
    ], { category: 'Footwear', productTitle: 'Women Running Shoes' });
    assert.ok((reviewReport.overall_sentiment_score ?? 0) < -0.15, `Expected negative overall sentiment score, got ${reviewReport.overall_sentiment_score}`);
    assert.strictEqual(reviewReport.sentiment_distribution.negative_percentage, 100);

    const hindiCounterfeitReport = reviewNlpEngine.analyzeReviews([
      { review_text: 'सोल 2 हफ्ते में खराब हो गया, पैसा बर्बाद और नकली लग रहा है।', source_type: 'MANUAL_USER_IMPORT' },
    ], { category: 'Footwear', productTitle: 'Women Running Shoes' });
    assert.strictEqual(hindiCounterfeitReport.suspicious_patterns.counterfeit_complaints_count, 1, 'Hindi counterfeit keyword नकली must be detected with Devanagari vowel signs preserved');
    assert.ok((hindiCounterfeitReport.overall_sentiment_score ?? 0) < -0.30);
  });
});
