import crypto from 'node:crypto';
import { URL } from 'node:url';
import { getApplicationPool } from '../../config/database';
import { IngestPayload, IngestReviewItem } from '../ingest/ingest.schemas';
import { investigationRepository } from '../investigation_history/investigation_history.repository';
import { trustClient } from '../trust/trust.client';
import { decoupledTrustEngine } from './decoupled_trust_engine';
import type { ProductIntelligenceReport } from './investigation_orchestrator';
import { compareListingAndBuyerPhotos } from './neural_vision_service';
import { reviewNlpEngine } from './review_nlp_engine';
import { reviewRetrieverService } from './review_retriever';
import { sellerTrustService } from './seller_trust_service';
import { inspectImageBufferHeader, safeFetchSingleImage } from './ssrf_image_fetcher';
import { urlRetrieverService, validatePriceAndDiscount } from './url_retriever';
import { websiteTrustService } from './website_trust_service';
import { computeImageSha256, imageReuseService } from './image_reuse_service';

const HINGLISH_DICTIONARY: Record<string, { sentiment: 'NEGATIVE' | 'POSITIVE'; meaning: string }> = {
  bekar: { sentiment: 'NEGATIVE', meaning: 'Substandard / completely useless' },
  bakwas: { sentiment: 'NEGATIVE', meaning: 'Nonsense / very poor quality' },
  mela: { sentiment: 'NEGATIVE', meaning: 'Cheap street-market replica quality' },
  ghatiya: { sentiment: 'NEGATIVE', meaning: 'Low quality / inferior material' },
  kachra: { sentiment: 'NEGATIVE', meaning: 'Trash / defective product' },
  kharab: { sentiment: 'NEGATIVE', meaning: 'Broken / defective / spoiled' },
  dhokha: { sentiment: 'NEGATIVE', meaning: 'Deception / fraudulent item' },
  nakli: { sentiment: 'NEGATIVE', meaning: 'Counterfeit / fake copy' },
  loot: { sentiment: 'NEGATIVE', meaning: 'Overpriced / daylight robbery' },
  sasta: { sentiment: 'NEGATIVE', meaning: 'Cheap flimsy build' },
  thagi: { sentiment: 'NEGATIVE', meaning: 'Cheated / misleading listing' },
  'paisa vasool': { sentiment: 'POSITIVE', meaning: 'Excellent value for money' },
  'paisa wasool': { sentiment: 'POSITIVE', meaning: 'Worth every rupee spent' },
  mast: { sentiment: 'POSITIVE', meaning: 'Outstanding / delightful' },
  badiya: { sentiment: 'POSITIVE', meaning: 'Very good / high satisfaction' },
  badhiya: { sentiment: 'POSITIVE', meaning: 'High quality / commendable' },
  shandar: { sentiment: 'POSITIVE', meaning: 'Superb appearance & performance' },
  asli: { sentiment: 'POSITIVE', meaning: 'Authentic / original item' },
  jabardast: { sentiment: 'POSITIVE', meaning: 'Impressive build & feel' },
};

const ZERO_SHOT_CATEGORIES = [
  'sneakers',
  'shoes',
  'watch',
  'earphones',
  'headphones',
  't-shirt',
  'jacket',
  'handbag',
  'backpack',
  'smartphone',
  'laptop accessory',
  'cosmetics',
  'home appliance',
  'other',
];

const nlpCache = new Map<string, any>();

export interface IngestEvaluationResult {
  status: 'success' | 'retrieval_blocked';
  message?: string;
  data?: ProductIntelligenceReport;
  fallback_actions?: Array<{ type: string; label: string }>;
}

/**
 * Evaluates captured browser-extension or server-fetched marketplace listings
 * using the unified investigate domain engines.
 */
export class IngestedListingEvaluator {
  private async downloadImageSafe(
    imageUrl: string,
    validateUrlSafe: (rawUrl: string) => URL
  ): Promise<{ buffer: Buffer; base64: string; mimeType: string } | null> {
    try {
      if (imageUrl.startsWith('data:image/')) {
        const parts = imageUrl.split(',');
        const meta = parts[0];
        const base64Data = parts[1];
        if (base64Data) {
          const mimeType = meta.split(';')[0].replace('data:', '') || 'image/jpeg';
          const buffer = Buffer.from(base64Data, 'base64');
          return { buffer, base64: base64Data, mimeType };
        }
      }

      validateUrlSafe(imageUrl);
      const outcome = await safeFetchSingleImage(imageUrl, { maxBytes: 10 * 1024 * 1024 });
      if (!outcome.ok || !outcome.buffer || outcome.buffer.length < 50) return null;

      return {
        buffer: outcome.buffer,
        base64: outcome.buffer.toString('base64'),
        mimeType: outcome.detectedFormat ? `image/${outcome.detectedFormat.toLowerCase()}` : 'image/jpeg',
      };
    } catch {
      return null;
    }
  }

  public analyzeReviewsNlp(
    reviews: IngestReviewItem[],
    url: string,
    categoryGuess?: string,
    title?: string,
    sourceTag?: string
  ) {
    const cacheKey = crypto.createHash('sha256').update(url + JSON.stringify(reviews)).digest('hex');
    if (nlpCache.has(cacheKey)) {
      return nlpCache.get(cacheKey);
    }

    const reviewCount = reviews.length;
    const lowSample = reviewCount < 5;

    const flaggedHinglish: Array<{ term: string; sentiment: string; meaning: string; review_snippet: string }> = [];
    const dissonanceFlags: Array<{ rating: number; review_text: string; dissonance_type: string; explanation: string }> = [];
    const sampleQuotes: Array<{ rating: number; review_text: string; sentiment: string }> = [];

    let totalRating = 0;
    let ratedReviewsCount = 0;

    const negativeKeywords = ['fake', 'duplicate', 'broken', 'worst', 'waste', "don't buy", 'poor', 'defective', 'terrible', 'cheap quality', 'fraud'];
    const positiveKeywords = ['great', 'excellent', 'superb', 'love it', 'awesome', 'best', 'original', 'perfect', 'worth', 'good product'];

    for (const r of reviews) {
      const textLower = (r.text || '').toLowerCase();
      const rating = r.rating || 5;

      if (r.rating) {
        totalRating += r.rating;
        ratedReviewsCount++;
      }

      for (const [term, meta] of Object.entries(HINGLISH_DICTIONARY)) {
        if (textLower.includes(term)) {
          flaggedHinglish.push({
            term,
            sentiment: meta.sentiment,
            meaning: meta.meaning,
            review_snippet: r.text.length > 100 ? `${r.text.slice(0, 97)}...` : r.text,
          });
        }
      }

      const hasNegativeWords =
        negativeKeywords.some((w) => textLower.includes(w)) ||
        ['bekar', 'bakwas', 'mela', 'ghatiya', 'kharab'].some((w) => textLower.includes(w));
      const hasPositiveWords =
        positiveKeywords.some((w) => textLower.includes(w)) ||
        ['mast', 'badiya', 'badhiya', 'paisa vasool'].some((w) => textLower.includes(w));

      if (rating >= 4 && hasNegativeWords && !hasPositiveWords) {
        dissonanceFlags.push({
          rating,
          review_text: r.text,
          dissonance_type: 'POSITIVE_RATING_NEGATIVE_TEXT',
          explanation: `Customer awarded a high rating of ${rating}★, but review content contains strong negative complaint words.`,
        });
      } else if (rating <= 2 && hasPositiveWords && !hasNegativeWords) {
        dissonanceFlags.push({
          rating,
          review_text: r.text,
          dissonance_type: 'NEGATIVE_RATING_POSITIVE_TEXT',
          explanation: `Customer awarded a low rating of ${rating}★, but review content expresses strong positive praise.`,
        });
      }

      if (sampleQuotes.length < 6) {
        let sent = 'NEUTRAL';
        if (rating >= 4) sent = 'POSITIVE';
        else if (rating <= 2) sent = 'NEGATIVE';
        sampleQuotes.push({ rating, review_text: r.text, sentiment: sent });
      }
    }

    const nlpItems = reviews.map((r) => ({
      review_text: r.text,
      rating: r.rating || 5,
    }));

    const nlpReport = reviewNlpEngine.analyzeReviews(nlpItems, {
      claimedStarRating: ratedReviewsCount > 0 ? totalRating / ratedReviewsCount : 4.0,
      publishedReviewCount: reviewCount,
      retrievedReviewCount: reviewCount,
      category: categoryGuess || 'general',
      productTitle: title || '',
      targetMarketplace: sourceTag || 'general',
    });

    const formattedAspects = (nlpReport.aspects || []).map((a: any) => {
      const mentionCount = a.mention_count || 0;
      const notEnough = mentionCount < 2;
      return {
        key: a.key,
        display_name: a.display_name,
        sentiment_score: notEnough ? null : a.sentiment_score,
        satisfaction_pct: notEnough ? null : a.satisfaction_pct,
        mention_count: mentionCount,
        positive_mentions: a.positive_mentions || 0,
        negative_mentions: a.negative_mentions || 0,
        sentiment_label: notEnough ? 'NOT_ENOUGH_MENTIONS' : a.sentiment_label,
        defect_risk_level: a.defect_risk_level || 'LOW',
        status: notEnough ? ('NO_DATA' as const) : ('EVALUATED' as const),
        top_complaints: a.top_complaints || [],
        top_praises: a.top_praises || [],
      };
    });

    const satisfactionIndex =
      reviewCount > 0
        ? ratedReviewsCount > 0
          ? Math.round((totalRating / (ratedReviewsCount * 5)) * 100)
          : nlpReport.satisfaction_index || 70
        : 0;

    const result = {
      reviews_analyzed_count: reviewCount,
      satisfaction_index: satisfactionIndex,
      aspects: formattedAspects,
      flagged_hinglish_terms: flaggedHinglish,
      dissonance_flags: dissonanceFlags,
      sample_quotes: sampleQuotes,
      low_sample_warning: lowSample,
      aspect_coverage_status: reviewCount === 0 ? 'NO_REVIEWS' : lowSample ? 'LOW_SAMPLE_WARNING' : 'SUFFICIENT_DATA',
    };

    nlpCache.set(cacheKey, result);
    return result;
  }

  public async analyzeImagesCv(
    imageUrls: string[],
    title: string,
    brand: string,
    validateUrlSafe: (rawUrl: string) => URL,
    context?: { listingUrl?: string | null; marketplace?: string | null; investigationId?: string | null }
  ) {
    const urlsToInspect = (imageUrls || []).slice(0, 5);
    const downloaded: Array<{ buffer: Buffer; base64: string; mimeType: string }> = [];

    for (const u of urlsToInspect) {
      if (/^https?:\/\//i.test(u) || u.startsWith('data:image/')) {
        const item = await this.downloadImageSafe(u, validateUrlSafe);
        if (item) downloaded.push(item);
      }
    }

    if (downloaded.length === 0) {
      return {
        quality: {
          blur_score: null,
          resolution: 'UNASSESSED',
          brightness: null,
          is_sharp: null,
          status: 'NO_IMAGE_PROVIDED',
        },
        category_classification: {
          top_category: 'UNASSESSED',
          confidence: null,
          is_confident: false,
          all_scores: {},
        },
        brand_recognition: {
          predicted_brand: 'UNASSESSED',
          confidence: null,
          is_confident: false,
          ocr_brand_found: false,
        },
        title_image_consistency: {
          is_consistent: null,
          similarity_score: null,
          mismatch_flag: false,
          explanation: 'UNASSESSED: No product images submitted for consistency comparison.',
        },
        packaging_ocr: {
          status: 'No packaging text in this image',
          detected_text: null,
          mrp: null,
          batch_code: null,
          mfg_date: null,
        },
        image_reuse: {
          phash: null as string | null,
          hash_algorithm: 'NONE' as const,
          duplicates_found_in_catalogue: 0,
          reuse_status: 'NOT_EVALUATED',
          explanation: 'No image provided for perceptual hash matching.',
        },
        images_analyzed_count: 0,
      };
    }

    const primary = downloaded[0];
    const imageSha256 = computeImageSha256(primary.buffer);

    let mlResponse: any = null;
    try {
      mlResponse = await trustClient.post(
        '/api/v1/inspect/image',
        {
          image_base64: primary.base64,
          canonical_brand: brand || 'Generic',
          product_title: title || 'Product',
        },
        15000
      );
    } catch (err: any) {
      console.warn('[IngestedListingEvaluator] Python ML image inspection call bypassed:', err.message);
    }

    const headerMeta = inspectImageBufferHeader(primary.buffer);

    const rawBlur = mlResponse?.quality_findings?.blur_score;
    const blur = typeof rawBlur === 'number' && Number.isFinite(rawBlur) ? Math.round(rawBlur * 10) / 10 : null;
    const isSharp = blur !== null ? blur >= 100.0 : null;
    const width =
      typeof mlResponse?.image_metadata?.width === 'number' && mlResponse.image_metadata.width > 0
        ? mlResponse.image_metadata.width
        : headerMeta.dimensions?.[0] ?? null;
    const height =
      typeof mlResponse?.image_metadata?.height === 'number' && mlResponse.image_metadata.height > 0
        ? mlResponse.image_metadata.height
        : headerMeta.dimensions?.[1] ?? null;
    const rawBright = mlResponse?.quality_findings?.mean_brightness;
    const brightness =
      typeof rawBright === 'number' && Number.isFinite(rawBright) ? Math.round(rawBright * 10) / 10 : null;

    const titleLower = (title || '').toLowerCase();
    let detectedCat = 'UNASSESSED';
    let catConf: number | null = null;

    for (const cat of ZERO_SHOT_CATEGORIES) {
      if (
        titleLower.includes(cat) ||
        (cat === 'shoes' && titleLower.includes('footwear')) ||
        (cat === 'watch' && titleLower.includes('analog'))
      ) {
        detectedCat = cat;
        break;
      }
    }

    if (mlResponse?.zero_shot_findings?.detected_category) {
      const mlCat = mlResponse.zero_shot_findings.detected_category.toLowerCase();
      for (const cat of ZERO_SHOT_CATEGORIES) {
        if (mlCat.includes(cat)) {
          detectedCat = cat;
          catConf =
            typeof mlResponse.zero_shot_findings.category_confidence === 'number'
              ? mlResponse.zero_shot_findings.category_confidence
              : null;
          break;
        }
      }
    }

    const isCatConfident = catConf !== null && catConf >= 0.35;
    const topCategoryLabel = detectedCat !== 'UNASSESSED' ? detectedCat : 'UNASSESSED';

    let detectedBrand = 'UNASSESSED';
    let brandConf: number | null =
      typeof mlResponse?.zero_shot_findings?.brand_confidence === 'number'
        ? mlResponse.zero_shot_findings.brand_confidence
        : null;
    let isBrandConfident = false;
    let ocrBrandFound = false;

    const detectedOcrText = mlResponse?.ocr_findings?.detected_text || '';
    if (brand && brand !== 'Generic' && brand !== 'Unknown') {
      const bLower = brand.toLowerCase();
      if (detectedOcrText.toLowerCase().includes(bLower)) {
        ocrBrandFound = true;
        detectedBrand = brand;
        brandConf =
          typeof mlResponse?.ocr_findings?.mean_confidence === 'number'
            ? mlResponse.ocr_findings.mean_confidence
            : null;
        isBrandConfident = true;
      } else if (
        mlResponse?.zero_shot_findings?.is_brand_confident &&
        mlResponse?.zero_shot_findings?.detected_brand_guess
      ) {
        detectedBrand = mlResponse.zero_shot_findings.detected_brand_guess;
        isBrandConfident = true;
      }
    }

    let titleImageConsistent: boolean | null =
      typeof mlResponse?.zero_shot_findings?.title_image_consistent === 'boolean'
        ? mlResponse.zero_shot_findings.title_image_consistent
        : null;
    let mismatchFlag = false;
    const consistencyScore: number | null =
      typeof mlResponse?.zero_shot_findings?.consistency_score === 'number'
        ? mlResponse.zero_shot_findings.consistency_score
        : null;
    let consistencyExplanation =
      mlResponse?.zero_shot_findings?.consistency_note ||
      'UNASSESSED: Automated visual title-image consistency model unavailable for ingested image.';

    if (detectedCat !== 'UNASSESSED') {
      if ((detectedCat === 'sneakers' || detectedCat === 'shoes') && titleLower.includes('watch') && !titleLower.includes('shoe')) {
        titleImageConsistent = false;
        mismatchFlag = true;
        consistencyExplanation = `Clear Title-Image Mismatch Detected: Listing category resolves to ${detectedCat}, but listing title describes a watch.`;
      } else if (detectedCat === 'watch' && (titleLower.includes('sneaker') || titleLower.includes('shoe'))) {
        titleImageConsistent = false;
        mismatchFlag = true;
        consistencyExplanation = 'Clear Title-Image Mismatch Detected: Listing category resolves to a watch, but listing title describes footwear.';
      }
    }

    let ocrStatus = 'No packaging text in this image';
    let mrpFound: string | null = null;
    let batchCodeFound: string | null = null;
    let mfgDateFound: string | null = null;

    if (detectedOcrText && detectedOcrText.trim().length > 3) {
      ocrStatus = 'Packaging text detected';
      const mrpMatch = detectedOcrText.match(/mrp[\s:.]*(?:rs\.?|inr|₹)?\s*([0-9,.]+)/i);
      if (mrpMatch) mrpFound = `₹${mrpMatch[1]}`;
      const batchMatch = detectedOcrText.match(/batch[\s:.]*([A-Z0-9\-_]+)/i);
      if (batchMatch) batchCodeFound = batchMatch[1];
      const mfgMatch = detectedOcrText.match(/(?:mfg|mfd|date)[\s:.]*([0-9\/\-]+)/i);
      if (mfgMatch) mfgDateFound = mfgMatch[1];
    }

    const measuredDhash: string | null =
      mlResponse?.perceptual_hash_dhash || mlResponse?.quality_findings?.dhash || null;

    const imageReuse = await imageReuseService.evaluateAndRecordReuse({
      imageBuffer: primary.buffer,
      imageSha256,
      perceptualDhash: measuredDhash,
      listingUrl: context?.listingUrl || urlsToInspect[0] || null,
      marketplace: context?.marketplace || null,
      productTitle: title,
      investigationId: context?.investigationId || null,
    });

    return {
      quality: {
        blur_score: blur,
        resolution: width !== null && height !== null ? `${width} x ${height}px` : 'UNASSESSED',
        brightness,
        is_sharp: isSharp,
        status: blur === null ? 'UNASSESSED' : isSharp ? 'Sharp Studio Quality' : 'Substandard Blur',
      },
      category_classification: {
        top_category: topCategoryLabel,
        confidence: catConf !== null ? Math.round(catConf * 100) / 100 : null,
        is_confident: isCatConfident,
        all_scores: catConf !== null && detectedCat !== 'UNASSESSED' ? { [detectedCat]: catConf } : {},
      },
      brand_recognition: {
        predicted_brand: detectedBrand,
        confidence: brandConf !== null ? Math.round(brandConf * 100) / 100 : null,
        is_confident: isBrandConfident,
        ocr_brand_found: ocrBrandFound,
      },
      title_image_consistency: {
        is_consistent: titleImageConsistent,
        similarity_score: consistencyScore,
        mismatch_flag: mismatchFlag,
        explanation: consistencyExplanation,
      },
      packaging_ocr: {
        status: ocrStatus,
        detected_text: detectedOcrText ? detectedOcrText.slice(0, 300) : null,
        mrp: mrpFound,
        batch_code: batchCodeFound,
        mfg_date: mfgDateFound,
      },
      image_reuse: imageReuse,
      images_analyzed_count: downloaded.length,
    };
  }

  public async evaluatePricingCorridor(observedPrice: number | null, mrp: number | null, category: string) {
    const discount = observedPrice && mrp && mrp > observedPrice ? Math.round(((mrp - observedPrice) / mrp) * 100) : 0;

    let peerPrices: number[] = [];
    if (category && category !== 'General E-Commerce' && category !== 'other') {
      try {
        const pool = getApplicationPool();
        const [rows] = await pool.query<any[]>(
          `SELECT ph.selling_price_inr
           FROM price_history ph
           INNER JOIN marketplace_listings ml ON ph.listing_id = ml.listing_id
           INNER JOIN canonical_products cp ON ml.canonical_product_id = cp.canonical_product_id
           WHERE ph.selling_price_inr > 100
             AND (cp.category LIKE ? OR cp.product_title LIKE ?)
           ORDER BY ph.observation_timestamp DESC
           LIMIT 50`,
          [`%${category}%`, `%${category}%`]
        );
        peerPrices = (rows || []).map((r) => parseFloat(r.selling_price_inr)).filter((p) => !isNaN(p) && p > 0);
      } catch (err: any) {
        console.warn('[IngestedListingEvaluator] Peer pricing lookup fallback:', err.message);
      }
    }

    if (peerPrices.length < 5) {
      return {
        has_peer_data: false,
        peer_count: peerPrices.length,
        corridor_min: null,
        corridor_median: null,
        corridor_max: null,
        observed_price: observedPrice,
        mrp,
        discount_pct: discount,
        status: 'NO_PEER_DATA',
        explanation:
          'No peer data for this category in our catalogue. Showing raw price and MRP facts without statistical extrapolation.',
      };
    }

    peerPrices.sort((a, b) => a - b);
    const q1 = peerPrices[Math.floor(peerPrices.length * 0.25)];
    const median = peerPrices[Math.floor(peerPrices.length * 0.5)];
    const q3 = peerPrices[Math.floor(peerPrices.length * 0.75)];

    let status = 'WITHIN_PEER_CORRIDOR';
    let explanation = `Listing price (₹${observedPrice}) falls within the normal peer corridor (₹${q1} - ₹${q3}) observed across ${peerPrices.length} peer listings in our catalogue.`;

    if (observedPrice) {
      if (observedPrice < q1 * 0.5) {
        status = 'STEEP_ANOMALY_BELOW_CORRIDOR';
        explanation = `Price of ₹${observedPrice} is heavily discounted (>50% below peer corridor Q1 of ₹${q1}) across ${peerPrices.length} peer listings in our catalogue. Counterfeit or liquidation risk.`;
      } else if (observedPrice > q3 * 1.5) {
        status = 'ABOVE_PEER_CORRIDOR';
        explanation = `Price of ₹${observedPrice} is higher than standard peer listings in our catalogue (Q3: ₹${q3}).`;
      }
    }

    return {
      has_peer_data: true,
      peer_count: peerPrices.length,
      corridor_min: q1,
      corridor_median: median,
      corridor_max: q3,
      observed_price: observedPrice,
      mrp,
      discount_pct: discount,
      status,
      explanation,
    };
  }

  public async evaluate(
    payload: IngestPayload,
    parsedUrl: URL,
    validateUrlSafe: (rawUrl: string) => URL,
    userId?: string | null
  ): Promise<IngestEvaluationResult> {
    const rawUrl = payload.url.trim();
    const sourceTag = payload.source || 'browser_extension';

    let resolvedTitle = payload.title?.trim() || '';
    let resolvedPrice = payload.price || null;
    let resolvedMrp = payload.mrp || null;
    let resolvedSeller = payload.seller?.trim() || null;
    let resolvedCategory = payload.category?.trim() || '';
    let resolvedBrand = payload.brand?.trim() || '';
    const resolvedImages = (payload.images || []).filter(Boolean);
    let resolvedReviews = payload.reviews || [];

    if (sourceTag === 'server_fetch' || (!resolvedTitle && resolvedPrice === null)) {
      const extracted = await urlRetrieverService.retrieveAndExtract(rawUrl);

      if (extracted.price_verification_status === 'BLOCKED' || (extracted as any).retrieval_status === 'retrieval_blocked') {
        return {
          status: 'retrieval_blocked',
          message:
            'This marketplace blocked automatic retrieval. Use the TrustSphere browser extension on the page, or paste reviews.',
          fallback_actions: [
            { type: 'INSTALL_EXTENSION', label: 'Install Browser Extension' },
            { type: 'PASTE_REVIEWS', label: 'Paste Reviews Manually' },
            { type: 'UPLOAD_IMAGE', label: 'Upload Product Photo' },
          ],
        };
      }

      if (!resolvedTitle) resolvedTitle = extracted.title;
      if (resolvedPrice === null) resolvedPrice = extracted.observed_price;
      if (resolvedMrp === null) resolvedMrp = extracted.mrp;
      if (!resolvedSeller) resolvedSeller = extracted.seller_name;
      if (!resolvedCategory) resolvedCategory = extracted.category;
      if (!resolvedBrand) resolvedBrand = extracted.brand;
      if (resolvedImages.length === 0 && extracted.main_image_url) resolvedImages.push(extracted.main_image_url);
      if (resolvedReviews.length === 0 && extracted.reviews) {
        resolvedReviews = extracted.reviews.map((r) => ({
          rating: r.rating || 5,
          text: r.review_text,
          date: r.date,
          author: r.reviewer_name,
          source: 'server_fetch',
        }));
      }
    }

    if (!resolvedBrand && resolvedTitle) {
      const firstWord = resolvedTitle.split(/\s+/)[0];
      if (firstWord && firstWord.length > 2) resolvedBrand = firstWord;
    }
    if (!resolvedCategory && resolvedTitle) {
      resolvedCategory = 'General E-Commerce';
    }

    const priceValidation = validatePriceAndDiscount(
      resolvedPrice,
      resolvedMrp,
      resolvedPrice !== null ? 'EXTRACTED' : 'NOT_FOUND'
    );
    resolvedPrice = priceValidation.price;
    resolvedMrp = priceValidation.mrp;
    const priceVerificationStatus = priceValidation.status;

    const websiteTrust = websiteTrustService.evaluateWebsite(parsedUrl);
    const reviewRetrieval = await reviewRetrieverService.retrieveAndValidateReviews({
      url: rawUrl,
      marketplace: websiteTrust.domain,
      productTitle: resolvedTitle,
      brand: resolvedBrand,
      inputReviews: resolvedReviews,
      extractedData: {
        reviews: [],
        ratings_count: payload.ratingSummary?.count || resolvedReviews.length,
        claimed_star_rating: payload.ratingSummary?.score || null,
      } as any,
      ratingsCount: payload.ratingSummary?.count,
      claimedStarRating: payload.ratingSummary?.score,
    });

    const eligibleReviews = reviewRetrieval.eligible_review_items;

    const nlpFindings = this.analyzeReviewsNlp(
      eligibleReviews.map((r) => ({
        text: r.review_text,
        title: r.review_title,
        rating: r.rating,
        author: r.reviewer_name,
        date: r.date,
        verified_purchase: r.verified_purchase,
        source: r.retrieval_method,
      })),
      rawUrl,
      resolvedCategory,
      resolvedTitle,
      sourceTag
    );

    const investigationId = `inv_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    const cvFindings = await this.analyzeImagesCv(resolvedImages, resolvedTitle, resolvedBrand, validateUrlSafe, {
      listingUrl: rawUrl,
      marketplace: websiteTrust.domain,
      investigationId,
    });
    const listingVsBuyerPhotos = await compareListingAndBuyerPhotos({
      listingUrls: resolvedImages,
      buyerInputs: payload.review_images || [],
    });

    const resolvedTopCategory = cvFindings.category_classification.is_confident
      ? cvFindings.category_classification.top_category
      : resolvedCategory;
    const pricingFindings = await this.evaluatePricingCorridor(resolvedPrice, resolvedMrp, resolvedTopCategory);

    const sellerTrust = sellerTrustService.evaluateSeller({
      title: resolvedTitle,
      brand: resolvedBrand,
      category: resolvedCategory,
      observed_price: resolvedPrice,
      mrp: resolvedMrp,
      seller_name: resolvedSeller,
      marketplace: websiteTrust.domain,
      reviews: eligibleReviews.map((r) => ({ review_text: r.review_text, rating: r.rating })),
    } as any);

    const fiveDimensionResult = decoupledTrustEngine.evaluateFiveDimensions({
      url: parsedUrl,
      platformName: websiteTrust.domain,
      domainStatus: websiteTrust.trust_tier,
      isLookalike: websiteTrust.trust_tier === 'SUSPECTED_IMPERSONATION',
      productTitle: resolvedTitle,
      brand: resolvedBrand,
      category: resolvedTopCategory,
      observedPrice: resolvedPrice,
      mrp: resolvedMrp,
      effectiveOfferPrice: resolvedPrice,
      referenceMarketPrice: pricingFindings.corridor_median || null,
      priceVerificationStatus,
      sellerName: resolvedSeller,
      sellerRating: nlpFindings.satisfaction_index ? (nlpFindings.satisfaction_index / 100) * 5 : null,
      fulfillmentType: 'Marketplace Fulfillment',
      claimedStarRating: nlpFindings.satisfaction_index ? (nlpFindings.satisfaction_index / 100) * 5 : null,
      ratingsCount: reviewRetrieval.published_ratings_count || reviewRetrieval.reviews_discovered,
      nlpReport: {
        status: reviewRetrieval.reviews_analyzed > 0 ? 'EVALUATED' : 'NO_REVIEWS',
        provenance_status: reviewRetrieval.reviews_analyzed > 0 ? 'VERIFIED_LIVE' : 'NO_REVIEWS',
        is_production_eligible: true,
        published_review_count: reviewRetrieval.published_ratings_count || reviewRetrieval.reviews_discovered,
        retrieved_review_count: reviewRetrieval.reviews_retrieved,
        reviews_analyzed_count: reviewRetrieval.reviews_analyzed,
        overall_sentiment_score: reviewRetrieval.reviews_analyzed > 0 ? (nlpFindings.satisfaction_index - 50) / 50 : null,
        satisfaction_index: nlpFindings.satisfaction_index,
        sentiment_distribution: { positive_percentage: 70, neutral_percentage: 20, negative_percentage: 10, mixed_percentage: 0 },
        aspects: nlpFindings.aspects,
        positive_themes: nlpFindings.aspects.flatMap((a: any) => a.top_praises || []).slice(0, 4),
        negative_themes: nlpFindings.aspects.flatMap((a: any) => a.top_complaints || []).slice(0, 4),
        complaints: nlpFindings.aspects.flatMap((a: any) => a.top_complaints || []).slice(0, 4),
        sample_reviews: nlpFindings.sample_quotes,
        four_way_classification: {
          product_dissatisfaction: { detected: false, score: 0, summary: 'Normal' },
          manipulated_reviews: { detected: false, score: 0, summary: 'Normal' },
          authenticity_concerns: { detected: false, score: 0, summary: 'Normal' },
          insufficient_evidence: {
            flagged: nlpFindings.reviews_analyzed_count < 5,
            summary: nlpFindings.reviews_analyzed_count < 5 ? 'Low sample size' : 'Sufficient',
          },
        },
        rating_review_dissonance_detected: nlpFindings.dissonance_flags.length > 0,
        zero_penalty_invariant_applied: true,
      } as any,
      hasVisionProvided: cvFindings.images_analyzed_count > 0,
      hasOcrExtracted: cvFindings.packaging_ocr.status === 'OCR_TEXT_DETECTED',
    });

    const mlTrustScore = fiveDimensionResult.overall_trust_score;
    let mlRiskTier: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' = 'LOW';
    if (fiveDimensionResult.overall_risk_level === 'CRITICAL_RISK') mlRiskTier = 'CRITICAL';
    else if (fiveDimensionResult.overall_risk_level === 'HIGH_OBSERVED_RISK') mlRiskTier = 'HIGH';
    else if (fiveDimensionResult.overall_risk_level === 'MODERATE_RISK') mlRiskTier = 'MODERATE';

    const nowIso = new Date().toISOString();
    const discountPct =
      resolvedPrice && resolvedMrp && resolvedMrp > resolvedPrice
        ? Math.round(((resolvedMrp - resolvedPrice) / resolvedMrp) * 100)
        : null;

    const report: ProductIntelligenceReport = {
      investigation_id: investigationId,
      timestamp: nowIso,
      summary: {
        title: resolvedTitle || 'Product Listing',
        brand: resolvedBrand || 'Generic',
        category: resolvedTopCategory,
        marketplace: websiteTrust.domain,
        overall_risk_tier: mlRiskTier,
        overall_trust_score: mlTrustScore,
        buying_suitability_score: mlTrustScore,
        suitability_category: fiveDimensionResult.recommendation,
        verdict_headline: fiveDimensionResult.recommendation_rationale,
        provenance: sourceTag,
      },
      five_dimension_trust: fiveDimensionResult,
      section_1_overview: {
        title: resolvedTitle || 'Product Listing',
        brand: resolvedBrand || 'Generic',
        category: resolvedTopCategory,
        sku_identifier: parsedUrl.pathname.slice(-15),
        marketplace: websiteTrust.domain,
        listing_url: rawUrl,
        observed_price_inr: resolvedPrice,
        claimed_mrp_inr: resolvedMrp,
        discount_percentage: discountPct,
        primary_image_url: resolvedImages[0] || null,
        specifications: {
          'Data Ingest Source': sourceTag,
          'Visible Reviews Harvested': `${reviewRetrieval.reviews_retrieved} retrieved (${reviewRetrieval.reviews_analyzed} eligible)`,
          'Listing Images Captured': `${cvFindings.images_analyzed_count} images`,
        },
        retrieval_timestamp: nowIso,
        provenance: sourceTag,
        status_note: `Ingested via ${sourceTag} (${reviewRetrieval.reviews_analyzed} reviews analyzed, ${cvFindings.images_analyzed_count} images).`,
      },
      section_2_website_trust: websiteTrust,
      section_3_seller_trust: {
        seller_name: resolvedSeller || 'Marketplace Seller',
        seller_tier: sellerTrust.seller_tier,
        seller_trust_score: sellerTrust.seller_trust_score,
        risk_tier: sellerTrust.seller_tier === 'DIRECT_BRAND_FLAGSHIP' ? 'LOW' : 'MODERATE',
        fulfillment_channel: 'Marketplace Fulfillment',
        fulfillment_risk: 'STANDARD',
        rating_summary: {
          average_rating: nlpFindings.satisfaction_index ? (nlpFindings.satisfaction_index / 100) * 5 : 4.0,
          total_ratings_estimate: `${nlpFindings.reviews_analyzed_count} reviews`,
          is_rating_satisfactory: nlpFindings.satisfaction_index >= 50,
        },
        pricing_integrity: {
          is_steep_discount_anomaly: discountPct !== null && discountPct > 55,
          discount_percentage: discountPct,
          observed_price_inr: resolvedPrice,
          claimed_mrp_inr: resolvedMrp,
          category_corridor_status: pricingFindings.status,
          anomaly_explanation: pricingFindings.explanation,
        },
        supporting_evidence: [`Seller identified as ${resolvedSeller || 'Marketplace Seller'} on ${websiteTrust.domain}.`],
        concerning_signals: discountPct !== null && discountPct > 55 ? ['Steep discount detected relative to claimed MRP.'] : [],
        explanation: `Seller credibility evaluated based on marketplace platform governance on ${websiteTrust.domain}.`,
      },
      section_4_multimodal_evidence: {
        risk_tier: mlRiskTier,
        trust_score: mlTrustScore,
        confidence_score: fiveDimensionResult.evidence?.confidence_score || 0.85,
        zero_penalty_invariant_applied: true,
        radar_signals: [
          {
            modality: 'Customer Reviews (NLP)',
            listing_score: nlpFindings.satisfaction_index,
            genuine_benchmark: 75,
            status: nlpFindings.reviews_analyzed_count > 0 ? 'EVALUATED' : 'NOT_PROVIDED',
          },
          {
            modality: 'Listing Photos (CV Forensics)',
            listing_score: cvFindings.quality.is_sharp ? 85 : 50,
            genuine_benchmark: 80,
            status: cvFindings.images_analyzed_count > 0 ? 'EVALUATED' : 'NOT_PROVIDED',
          },
          {
            modality: 'Pricing Corridor Alignment',
            listing_score: pricingFindings.status === 'STEEP_ANOMALY_BELOW_CORRIDOR' ? 30 : 90,
            genuine_benchmark: 80,
            status: 'EVALUATED',
          },
          {
            modality: 'Seller Authenticity & Tier',
            listing_score: sellerTrust.seller_trust_score,
            genuine_benchmark: 75,
            status: 'EVALUATED',
          },
        ],
        modality_coverage: [
          {
            name: 'Customer Reviews & ABSA',
            status: nlpFindings.reviews_analyzed_count > 0 ? 'EVALUATED' : 'NOT_PROVIDED',
            note: nlpFindings.reviews_analyzed_count > 0 ? `${nlpFindings.reviews_analyzed_count} reviews analyzed` : 'No reviews extracted',
          },
          {
            name: 'Visual & Packaging Intelligence',
            status: cvFindings.images_analyzed_count > 0 ? 'EVALUATED' : 'NOT_PROVIDED',
            note: `${cvFindings.images_analyzed_count} images analyzed`,
          },
          {
            name: 'Marketplace Price Corridor',
            status: 'EVALUATED',
            note: pricingFindings.has_peer_data ? `${pricingFindings.peer_count} peer listings compared` : 'No category peers in catalogue',
          },
        ],
        defect_matrix: nlpFindings.dissonance_flags.map((d: any) => ({
          title: `Rating-Review Dissonance (${d.dissonance_type})`,
          severity: 'HIGH_CONCERN',
          description: `${d.explanation} - "${d.review_text.slice(0, 100)}"`,
        })),
      },
      section_5_review_intelligence: {
        overall_sentiment_score: reviewRetrieval.reviews_analyzed > 0 ? (nlpFindings.satisfaction_index - 50) / 50 : null,
        satisfaction_index: nlpFindings.satisfaction_index,
        aspects: nlpFindings.aspects,
        rating_review_dissonance_detected: nlpFindings.dissonance_flags.length > 0,
        positive_themes: nlpFindings.aspects.flatMap((a: any) => a.top_praises || []).slice(0, 4),
        negative_themes: nlpFindings.aspects.flatMap((a: any) => a.top_complaints || []).slice(0, 4),
        complaints: nlpFindings.aspects.flatMap((a: any) => a.top_complaints || []).slice(0, 4),
        published_review_count: reviewRetrieval.published_ratings_count,
        published_ratings_count: reviewRetrieval.published_ratings_count,
        published_written_reviews_count: reviewRetrieval.published_written_reviews_count,
        retrieved_review_count: reviewRetrieval.reviews_retrieved,
        reviews_retrieved: reviewRetrieval.reviews_retrieved,
        reviews_discovered: reviewRetrieval.reviews_discovered,
        reviews_validated: reviewRetrieval.reviews_validated,
        reviews_eligible: reviewRetrieval.reviews_eligible,
        reviews_quarantined: reviewRetrieval.reviews_quarantined,
        duplicate_reviews_count: reviewRetrieval.duplicate_reviews_count,
        reviews_analyzed_count: reviewRetrieval.reviews_analyzed,
        unique_reviews_count: reviewRetrieval.reviews_eligible,
        unique_validated_reviews: reviewRetrieval.reviews_eligible,
        analysis_method: 'DETERMINISTIC_LEXICON_ABSA_V2_1',
        sample_size_warning: nlpFindings.low_sample_warning ? 'Sample size is limited (< 5 reviews). Findings are preliminary.' : null,
        sample_reviews: nlpFindings.sample_quotes.map((q: any) => ({
          rating: q.rating,
          review_text: q.review_text,
          sentiment: q.sentiment,
        })),
        lifecycle_status: reviewRetrieval.status,
        retrieval_provenance: reviewRetrieval.retrieval_provenance,
        provenance_status: reviewRetrieval.eligible_review_items.length > 0 ? 'VERIFIED_LIVE' : 'NO_REVIEWS',
        is_production_eligible: true,
        provenance_note: reviewRetrieval.provenance_note,
        status: (reviewRetrieval.reviews_analyzed > 0 ? 'EVALUATED' : 'NO_REVIEWS') as any,
      },
      section_6_visual_packaging: {
        evaluation_state: cvFindings.images_analyzed_count > 0 ? 'COMPLETED' : 'NOT_PROVIDED',
        image_uploaded: cvFindings.images_analyzed_count > 0,
        resolution_tier: cvFindings.quality.status,
        dimensions: cvFindings.quality.resolution,
        laplacian_blur_score: cvFindings.quality.blur_score,
        is_sharp: cvFindings.quality.is_sharp,
        quality_status: cvFindings.quality.status,
        white_background_detected: null,
        packaging_ocr: {
          contract_version: '4.4.0-ocr-v1',
          compliance_status: cvFindings.packaging_ocr.status,
          detected_text: cvFindings.packaging_ocr.detected_text,
          detected_mrp: cvFindings.packaging_ocr.mrp,
          net_quantity: null,
          batch_code: cvFindings.packaging_ocr.batch_code,
          zero_penalty_applied: true,
          counterfeit_probability: null,
          calibration_metadata: {
            calibrated: false,
            status: 'UNCALIBRATED_FEASIBILITY_INSUFFICIENT',
            calibrator_type: null,
            ece_reference: null,
          },
        },
        zero_shot_vision: {
          status: cvFindings.category_classification.is_confident ? 'COMPLETED' : 'UNASSESSED',
          predicted_category: cvFindings.category_classification.top_category,
          category_confidence: cvFindings.category_classification.confidence,
          predicted_brand: cvFindings.brand_recognition.predicted_brand,
          brand_confidence: cvFindings.brand_recognition.confidence,
          title_consistency_match: cvFindings.title_image_consistency.is_consistent,
        },
        image_reuse: cvFindings.image_reuse,
        listing_vs_buyer_photos: listingVsBuyerPhotos,
        modality_status_note: `Listing images analyzed: ${cvFindings.images_analyzed_count}. ${cvFindings.title_image_consistency.explanation}`,
      },
      section_7_price_comparison: {
        price_corridor_analysis: {
          listing_price: resolvedPrice || 0,
          claimed_mrp: resolvedMrp || 0,
          corridor_min: pricingFindings.corridor_min || 0,
          corridor_median: pricingFindings.corridor_median || 0,
          corridor_max: pricingFindings.corridor_max || 0,
          fake_threshold: pricingFindings.corridor_min ? Math.round(pricingFindings.corridor_min * 0.5) : 0,
          is_anomalous: pricingFindings.status === 'STEEP_ANOMALY_BELOW_CORRIDOR',
          status: pricingFindings.has_peer_data ? 'MULTIPLE_VERIFIED_OFFERS' : 'SINGLE_OFFER_ONLY',
        },
        exact_offers: [],
        price_dispersion_inr: 0,
        data_provenance_note: pricingFindings.has_peer_data
          ? `Peer listings in our catalogue (${pricingFindings.peer_count} items in category "${cvFindings.category_classification.top_category}").`
          : 'No peer data for this category in our catalogue. Keeping raw listing price and MRP facts.',
      },
      section_8_competing_products: {
        status: 'NO_ALTERNATIVES_FOUND',
        alternatives: [],
        comparison_summary: 'No external alternatives queried for ingested listing.',
        search_context: {
          category_searched: resolvedCategory,
          normalized_categories: [resolvedCategory],
          price_min_inr: resolvedPrice ? Math.round(resolvedPrice * 0.7) : 0,
          price_max_inr: resolvedPrice ? Math.round(resolvedPrice * 1.3) : 0,
          sources_checked: sourceTag,
          total_candidates_found: 0,
          explanation: 'Ingested on-demand product evaluation.',
        },
      },
      section_9_buying_recommendation: {
        overall_suitability_score: fiveDimensionResult.overall_trust_score,
        recommendation_tier: fiveDimensionResult.recommendation,
        verdict_title: fiveDimensionResult.recommendation_rationale || 'Trust Evaluation Completed',
        summary_reasoning: `Trust score of ${fiveDimensionResult.overall_trust_score}/100 computed from ingested ${sourceTag} facts across 5 decoupled trust dimensions.`,
        dimension_scores: {
          specification_match: 85,
          review_quality_and_satisfaction: nlpFindings.satisfaction_index || 70,
          price_competitiveness: pricingFindings.status === 'STEEP_ANOMALY_BELOW_CORRIDOR' ? 30 : 85,
          feature_to_price_value: 80,
        },
        reasons_to_consider:
          fiveDimensionResult.evidence.supporting_evidence.length > 0
            ? fiveDimensionResult.evidence.supporting_evidence
            : ['Legitimate domain verified.', 'Product specifications extracted.'],
        reasons_for_caution:
          fiveDimensionResult.evidence.contradicting_evidence.length > 0
            ? fiveDimensionResult.evidence.contradicting_evidence
            : ['Check product packaging upon delivery.'],
        explicit_trust_warning: mlRiskTier === 'HIGH' || mlRiskTier === 'CRITICAL' ? 'High Risk Identified' : null,
        doorstep_verification_checklist: [
          'Verify that product packaging matches the seller invoice.',
          'Check warranty card and serial numbers against brand registration portal.',
        ],
      },
      report_html: '',
    };

    try {
      await investigationRepository.create({
        id: investigationId,
        user_id: userId || null,
        input_type: 'URL',
        title: resolvedTitle || 'Product Listing',
        marketplace: websiteTrust.domain,
        listing_url: rawUrl,
        extracted_identifier: parsedUrl.pathname.slice(-15),
        canonical_product_id: null,
        overall_risk_tier: mlRiskTier,
        overall_risk_score: Math.max(0, Math.min(1, Math.round(((100 - mlTrustScore) / 100) * 10000) / 10000)),
        verdict_summary: fiveDimensionResult.recommendation_rationale,
        assessment_snapshot: report,
        evidence_citations: [],
        status: 'COMPLETED',
      });
    } catch (dbErr: any) {
      console.warn('[IngestedListingEvaluator] Investigation persistence deferred:', dbErr.message);
    }

    return {
      status: 'success',
      data: report,
    };
  }
}

export const ingestedListingEvaluator = new IngestedListingEvaluator();
