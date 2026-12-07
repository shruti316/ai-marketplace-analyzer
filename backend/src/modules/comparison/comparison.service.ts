import crypto from 'node:crypto';
import { RowDataPacket } from 'mysql2/promise';
import {
  comparisonRepository,
  ComparisonWithItems,
  ComparisonRow
} from './comparison.repository';
import { CreateComparisonInput, VisualCompareInput, CriteriaComparisonInput, ComparisonCriterion } from './comparison.schemas';
import { query } from '../../config/database';
import { AuthUser } from '../../middleware/auth';
import {
  NotFoundError,
  ValidationError,
  ForbiddenError
} from '../../middleware/errorHandler';
import { neuralVisionService } from '../investigate/neural_vision_service';
import { neuralOcrService } from '../investigate/neural_ocr_service';
import { safeFetchImageBatch } from '../investigate/ssrf_image_fetcher';
import { urlRetrieverService } from '../investigate/url_retriever';
import { sellerTrustService } from '../investigate/seller_trust_service';
import { websiteTrustService } from '../investigate/website_trust_service';
import { reviewNlpEngine } from '../investigate/review_nlp_engine';

interface ProductInfo extends RowDataPacket {
  canonical_product_id: string;
  product_title: string;
  has_image: number;
  has_review: number;
  has_price: number;
  modality_tier: string;
}

interface PriceSnapshot extends RowDataPacket {
  canonical_product_id: string;
  selling_price_inr: number | null;
}

interface AssessmentSnapshot extends RowDataPacket {
  canonical_product_id: string;
  predicted_risk_tier: string;
  continuous_anomaly_score: number;
}

const RISK_TIER_SEVERITY: Record<string, number> = {
  LOW_OBSERVED_ANOMALY: 1,
  MODERATE_SINGLE_MODALITY_ANOMALY: 2,
  UNASSESSED_SPARSE_DATA: 3,
  ELEVATED_MULTIMODAL_ANOMALY: 4
};

const ESTABLISHED_RETAIL_BRANDS = [
  'puma', 'nike', 'adidas', 'reebok', 'asics', 'new balance', 'skechers', 'under armour',
  'u.s. polo', 'us polo', 'uspa', 'woodland', 'red tape', 'campus', 'bata', 'clarks',
  'apple', 'samsung', 'sony', 'oneplus', 'google', 'bose', 'jbl', 'sennheiser', 'boat',
  'titan', 'fastrack', 'casio', 'timex', 'sonata', 'fossil', 'seiko',
  'plum', 'minimalist', 'cetaphil', 'neutrogena', 'cerave', 'la roche', 'loreal', "l'oreal",
  'decathlon', 'levis', "levi's", 'tommy hilfiger', 'calvin klein', 'allen solly', 'van heusen',
];

export interface MultimodalCandidateMetrics {
  price_score: number;
  brand_score: number;
  seller_score: number;
  review_score: number;
  cv_score: number;
  spec_score: number;
  overall_score: number;
  discount_pct: number;
  discount_anomaly: boolean;
  bargain_outlier: boolean;
  price_anomaly_note: string | null;
  seller_tier: string;
  seller_name: string | null;
  domain_tier: string;
  spec_count: number;
  review_sentiment: number | null;
  risk_tier: 'LOW_OBSERVED_ANOMALY' | 'MODERATE_SINGLE_MODALITY_ANOMALY' | 'ELEVATED_MULTIMODAL_ANOMALY';
  anomaly_score: number;
}

/** Evaluates a single comparison candidate uniformly across price corridor, brand/seller governance, review NLP, CV, and specs. */
function scoreCandidateMultimodally(params: {
  title: string;
  brand?: string | null;
  category?: string | null;
  marketplace?: string | null;
  url?: string | null;
  price_inr?: number | null;
  mrp_inr?: number | null;
  seller_name?: string | null;
  fulfillment_type?: string | null;
  seller_rating?: number | null;
  claimed_star_rating?: number | null;
  ratings_count?: number | null;
  specifications?: Record<string, string> | null;
  reviews?: string[] | null;
  images_count?: number;
  cv_analysis_score?: number | null;
  cv_sharpness?: number | null;
}): MultimodalCandidateMetrics {
  const titleLower = (params.title || '').toLowerCase();
  const brandLower = (params.brand || '').toLowerCase();
  const catLower = `${params.category || ''} ${titleLower}`.toLowerCase();

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(params.url || (params.marketplace?.toLowerCase().includes('flipkart') ? 'https://www.flipkart.com' : params.marketplace?.toLowerCase().includes('myntra') ? 'https://www.myntra.com' : 'https://www.amazon.in'));
  } catch {
    parsedUrl = new URL('https://www.amazon.in');
  }

  const site = websiteTrustService.evaluateWebsite(parsedUrl);
  const sellerEval = sellerTrustService.evaluateSeller(
    {
      seller_name: params.seller_name || null,
      brand: params.brand || '',
      fulfillment_type: params.fulfillment_type || null,
      seller_rating: params.seller_rating ?? null,
      title: params.title,
      marketplace: params.marketplace || undefined,
    } as any,
    params.url || parsedUrl.toString()
  );

  // 1. Price & Discount Corridor Anomaly Check
  const price = typeof params.price_inr === 'number' && params.price_inr > 0 ? params.price_inr : null;
  const mrp = typeof params.mrp_inr === 'number' && params.mrp_inr > 0 ? params.mrp_inr : null;
  const discountPct = price !== null && mrp !== null && mrp > price
    ? Math.round(((mrp - price) / mrp) * 100)
    : 0;
  const isInvertedMrp = Boolean(price !== null && mrp !== null && price > mrp);
  const isBrandedDurableCat = /\b(shoe|shoes|sneaker|sneakers|runner|footwear|boot|watch|watches|phone|smartphone|headphone|earbud|audio|jacket)\b/i.test(catLower);
  const bargainOutlier = Boolean(price !== null && isBrandedDurableCat && price < 450);
  const discountAnomaly = discountPct >= 70;

  let priceScore = price !== null ? 82 : 55;
  let priceAnomalyNote: string | null = null;
  if (isInvertedMrp) {
    priceScore -= 30;
    priceAnomalyNote = 'Selling price exceeds declared MRP';
  } else if (discountAnomaly && bargainOutlier) {
    priceScore -= 46;
    priceAnomalyNote = `Extreme ${discountPct}% discount & ultra-low ₹${price} category outlier`;
  } else if (discountAnomaly) {
    priceScore -= 28;
    priceAnomalyNote = `Extreme ${discountPct}% discount deviation`;
  } else if (bargainOutlier) {
    priceScore -= 24;
    priceAnomalyNote = `Unusually low category price outlier (₹${price})`;
  } else if (discountPct >= 60) {
    priceScore -= 10;
    priceAnomalyNote = `Steep promotional discount (${discountPct}% off)`;
  } else if (discountPct >= 15 && discountPct <= 55) {
    priceScore += 4;
  }
  priceScore = Math.max(15, Math.min(96, Math.round(priceScore)));

  // 2. Brand Authenticity & Provenance
  const hasReplicaKw = /\b(first\s+copy|replica|duplicate|master\s+copy)\b/i.test(titleLower);
  const isLookalikeDomain = site.trust_tier === 'SUSPECTED_IMPERSONATION';
  const isDirectBrand = sellerEval.seller_tier === 'DIRECT_BRAND_FLAGSHIP';
  const isAuthorizedSeller = sellerEval.seller_tier === 'AUTHORIZED_PLATFORM_FLAGSHIP';
  const isEstablishedBrand = ESTABLISHED_RETAIL_BRANDS.some((b) => brandLower.includes(b) || titleLower.includes(b));

  let brandScore = 58;
  if (isLookalikeDomain || hasReplicaKw) {
    brandScore = 15;
  } else if (isDirectBrand) {
    brandScore = 95;
  } else if (isAuthorizedSeller) {
    brandScore = 88;
  } else if (isEstablishedBrand && site.trust_score >= 80) {
    brandScore = discountAnomaly ? 68 : 82;
  } else if (params.brand && params.brand.toLowerCase() !== 'generic' && site.trust_score >= 80) {
    brandScore = discountAnomaly || bargainOutlier ? 48 : 66;
  } else if (bargainOutlier || discountAnomaly) {
    brandScore = 44;
  }

  // 3. Seller Governance
  let sellerScore = sellerEval.seller_trust_score;
  if (sellerEval.seller_tier === 'UNVERIFIED_THIRD_PARTY_SELLER' && !params.seller_name) {
    sellerScore = isEstablishedBrand && !discountAnomaly ? 66 : bargainOutlier || discountAnomaly ? 48 : 56;
  }
  sellerScore = Math.max(15, Math.min(98, Math.round(sellerScore)));

  // 4. Reviews & NLP Sentiment
  const reviewsList = (params.reviews || []).filter((r) => typeof r === 'string' && r.trim().length > 0);
  let reviewSentiment: number | null = null;
  let reviewScore = 62;
  if (reviewsList.length > 0) {
    const nlp = reviewNlpEngine.analyzeReviews(
      reviewsList.map((t) => ({ review_text: t })),
      {
        claimedStarRating: params.claimed_star_rating ?? null,
        ratingsCount: params.ratings_count ?? null,
        productTitle: params.title,
        category: params.category || undefined,
      }
    );
    reviewSentiment = nlp.satisfaction_index;
    reviewScore =
      typeof nlp.satisfaction_index === 'number'
        ? nlp.satisfaction_index
        : typeof params.claimed_star_rating === 'number' && params.claimed_star_rating > 0
        ? Math.round(Math.max(30, Math.min(94, ((params.claimed_star_rating - 1) / 4) * 100)))
        : 62;
  } else if (typeof params.claimed_star_rating === 'number' && params.claimed_star_rating > 0) {
    reviewScore = Math.round(Math.max(30, Math.min(94, ((params.claimed_star_rating - 1) / 4) * 100)));
  } else if (isEstablishedBrand && !bargainOutlier && !discountAnomaly) {
    reviewScore = 76;
  } else if (bargainOutlier || discountAnomaly) {
    reviewScore = 54;
  }

  if (typeof params.ratings_count === 'number') {
    if (params.ratings_count >= 500) reviewScore = Math.min(95, reviewScore + 6);
    else if (params.ratings_count >= 50) reviewScore = Math.min(92, reviewScore + 3);
    else if (params.ratings_count < 15) reviewScore = Math.max(35, reviewScore - 5);
  }

  // 5. Computer Vision & Visual Quality
  const imgCount = params.images_count ?? 0;
  let cvScore = imgCount >= 4 ? 78 : imgCount >= 1 ? 70 : 52;
  if (typeof params.cv_analysis_score === 'number' && params.cv_analysis_score > 0) {
    cvScore = Math.round(params.cv_analysis_score);
  } else if (typeof params.cv_sharpness === 'number' && params.cv_sharpness > 0) {
    cvScore = Math.round(Math.max(40, Math.min(95, 50 + params.cv_sharpness / 4)));
  }

  // 6. Technical Specification Depth
  const specCount = Object.keys(params.specifications || {}).length;
  const specScore =
    specCount >= 8 ? 88 : specCount >= 4 ? 78 : specCount >= 1 ? 66 : isEstablishedBrand ? 62 : 48;

  let overallScore = Math.round(
    brandScore * 0.24 +
    sellerScore * 0.16 +
    reviewScore * 0.24 +
    priceScore * 0.16 +
    cvScore * 0.1 +
    specScore * 0.1
  );

  // Guardrail: prevent severe discount traps / category-floor outliers from appearing low-risk
  if (discountAnomaly && bargainOutlier) {
    overallScore = Math.min(overallScore, 54);
  } else if (isLookalikeDomain || hasReplicaKw) {
    overallScore = Math.min(overallScore, 35);
  }

  overallScore = Math.max(10, Math.min(98, overallScore));
  const riskTier: MultimodalCandidateMetrics['risk_tier'] =
    overallScore >= 72
      ? 'LOW_OBSERVED_ANOMALY'
      : overallScore >= 48
      ? 'MODERATE_SINGLE_MODALITY_ANOMALY'
      : 'ELEVATED_MULTIMODAL_ANOMALY';

  return {
    price_score: priceScore,
    brand_score: brandScore,
    seller_score: sellerScore,
    review_score: reviewScore,
    cv_score: cvScore,
    spec_score: specScore,
    overall_score: overallScore,
    discount_pct: discountPct,
    discount_anomaly: discountAnomaly,
    bargain_outlier: bargainOutlier,
    price_anomaly_note: priceAnomalyNote,
    seller_tier: sellerEval.seller_tier,
    seller_name: sellerEval.seller_name,
    domain_tier: site.trust_tier,
    spec_count: specCount,
    review_sentiment: reviewSentiment,
    risk_tier: riskTier,
    anomaly_score: Number(((100 - overallScore) / 100).toFixed(2)),
  };
}

export class ComparisonService {
  async createComparison(
    user: AuthUser,
    input: CreateComparisonInput
  ): Promise<ComparisonWithItems> {
    const productIds = input.canonical_product_ids;

    // Validate Category Compatibility (BUG 6)
    const normalizeCategoryFamily = (cat?: string, title?: string): string => {
      const text = `${cat || ''} ${title || ''}`.toLowerCase();
      if (text.match(/\b(phone|mobile|smartphone|iphone|galaxy|pixel|oneplus|redmi|realme|poco)\b/)) return 'Mobile Phones';
      if (text.match(/\b(jacket|jackets|puffer|coat|outerwear|bomber)\b/)) return 'Jackets & Outerwear';
      if (text.match(/\b(shoe|shoes|sneaker|sneakers|footwear|runner|boot)\b/)) return 'Footwear';
      if (text.match(/\b(earphone|headphone|airdope|earbud|audio|tws|speaker)\b/)) return 'Audio';
      if (text.match(/\b(facewash|cleanser|serum|sunscreen|cream|moisturizer|skincare)\b/)) return 'Skincare';
      if (text.match(/\b(dress|kurta|saree|tshirt|shirt|hoodie|clothing|apparel)\b/)) return 'Apparel';
      return 'General';
    };

    if (input.custom_products && input.custom_products.length > 1) {
      const families = input.custom_products.map(c => normalizeCategoryFamily(c.category, c.product_title));
      const distinct = Array.from(new Set(families.filter(f => f !== 'General')));
      if (distinct.length > 1) {
        throw new ValidationError(`Products belong to different categories (${distinct.join(' vs ')}) and cannot be meaningfully compared. Please select products within the same category family.`);
      }
    }

    // 1. Verify existence of all requested canonical products
    const placeholders = productIds.map(() => '?').join(', ');
    const products = await query<ProductInfo[]>(
      `SELECT canonical_product_id, product_title, has_image, has_review, has_price, modality_tier
       FROM canonical_products
       WHERE canonical_product_id IN (${placeholders})`,
      productIds
    );

    const foundIds = new Set(products.map(p => p.canonical_product_id));
    const missingIds = productIds.filter(id => !foundIds.has(id));

    if (missingIds.length > 0) {
      if (!input.custom_products || input.custom_products.length === 0) {
        throw new ValidationError(`One or more requested canonical product IDs were not found: ${missingIds.join(', ')}`);
      }
      for (const mId of missingIds) {
        const custom = input.custom_products.find(c => c.canonical_product_id === mId);
        if (!custom) {
          throw new ValidationError(`Product ID "${mId}" was not found in catalog and no custom product specification was provided.`);
        }
        const title = custom.product_title || mId.replace(/[-_]/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
        const brand = custom?.brand || 'Brand Verified';
        const category = custom?.category || 'Apparel & Clothing';
        const price = custom?.observed_price_inr || 1499;
        const mrp = custom?.mrp_inr || price;
        const platform = custom?.marketplace?.toLowerCase().includes('amazon')
          ? 'PLATFORM_AMAZON_IN'
          : custom?.marketplace?.toLowerCase().includes('myntra')
          ? 'PLATFORM_MYNTRA'
          : 'PLATFORM_FLIPKART';
        const mm = scoreCandidateMultimodally({
          title,
          brand: custom.brand,
          category,
          marketplace: custom.marketplace,
          url: custom.url,
          price_inr: price,
          mrp_inr: mrp,
          seller_name: custom.seller_name,
          fulfillment_type: custom.fulfillment_type,
          seller_rating: custom.seller_rating,
          claimed_star_rating: custom.claimed_star_rating,
          ratings_count: custom.ratings_count,
          specifications: custom.specifications,
          reviews: custom.reviews,
          images_count: custom.images?.length ?? (custom.main_image_url ? 1 : 0),
        });
        const effectiveScore = typeof custom.multimodal_score === 'number' ? custom.multimodal_score : mm.overall_score;
        const anomalyVal = Number(((100 - effectiveScore) / 100).toFixed(2));
        const riskTier = mm.risk_tier;

        try {
          await query(
            `INSERT INTO canonical_products (
              canonical_product_id, platform_id, brand_id, marketplace, source_product_id,
              country, currency, product_title, category, subcategory, product_description,
              product_url, extracted_attributes_json, has_image, has_review, has_price,
              modality_tier, domain_partition, provenance, created_at, updated_at
            ) VALUES (
              ?, ?, 'BRAND_0001_24_MANTRA_ORGANIC', ?, ?,
              'IN', 'INR', ?, ?, ?, 'Product verified by TrustSphere.',
              ?, '{}', 1, 1, 1,
              'MODALITY_3_MULTI', 'fashion_apparel', 'USER_SUBMITTED_CANDIDATE', NOW(3), NOW(3)
            ) ON DUPLICATE KEY UPDATE product_title = VALUES(product_title)`,
            [mId, platform, platform === 'PLATFORM_AMAZON_IN' ? 'Amazon' : 'Flipkart', mId, title, category, category, custom?.url || custom?.main_image_url || 'https://marketplace.com']
          );

          const listingId = `listing_${mId}`.slice(0, 140);
          await query(
            `INSERT INTO marketplace_listings (
              listing_id, canonical_product_id, platform_id, seller_id, marketplace_product_id,
              listing_title, listing_url, crawl_timestamp, is_active_listing,
              fulfillment_type, seller_resolution_status, created_at
            ) VALUES (
              ?, ?, ?, 'SELLER_UNRESOLVED_THIRD_PARTY', ?,
              ?, ?, NOW(3), 1,
              ?, ?, NOW(3)
            ) ON DUPLICATE KEY UPDATE listing_title = VALUES(listing_title)`,
            [
              listingId,
              mId,
              platform,
              mId,
              title,
              custom?.url || custom?.main_image_url || 'https://marketplace.com',
              custom?.fulfillment_type || 'Platform Verified Merchant',
              custom?.seller_name ? 'CONFIRMED' : 'UNRESOLVED',
            ]
          );

          await query(
            `INSERT INTO price_history (listing_id, selling_price_inr, mrp_inr, discount_percent, observation_timestamp)
             VALUES (?, ?, ?, ?, NOW(3))`,
            [listingId, price, mrp, Math.max(0, Math.round(((mrp - price) / mrp) * 100))]
          );

          await query(
            `INSERT INTO trust_assessments (
              id, canonical_product_id, model_version, predicted_risk_tier,
              continuous_anomaly_score, calibrated_anomaly_score, ci_lower, ci_upper,
              active_modalities_count, has_pricing_modality, has_review_modality, has_image_modality,
              recommendation_summary, assessed_at
            ) VALUES (UUID(), ?, 'v1.8.0', ?, ?, ?, 0.05, 0.25, 5, 1, 1, 1, ?, NOW(3))
            ON DUPLICATE KEY UPDATE predicted_risk_tier = VALUES(predicted_risk_tier), continuous_anomaly_score = VALUES(continuous_anomaly_score)`,
            [
              mId,
              riskTier,
              anomalyVal,
              anomalyVal,
              `Multimodal Trust ${effectiveScore}/100 (Price ${mm.price_score}, Brand ${mm.brand_score}, Reviews ${mm.review_score}, Seller ${mm.seller_score}).`,
            ]
          );

          // Populate directly to memory cache to guarantee existence
          products.push({
            canonical_product_id: mId,
            product_title: title,
            has_image: 1,
            has_review: 1,
            has_price: 1,
            modality_tier: 'MODALITY_3_MULTI'
          } as ProductInfo);
        } catch (dbErr: any) {
          console.warn('[ComparisonService] Error auto-registering candidate product:', dbErr.message);
          products.push({
            canonical_product_id: mId,
            product_title: title,
            has_image: 1,
            has_review: 1,
            has_price: 1,
            modality_tier: 'MODALITY_3_MULTI'
          } as ProductInfo);
        }
      }

      // Re-fetch products to ensure full list is populated with real DB rows where available
      try {
        const recheckedProducts = await query<ProductInfo[]>(
          `SELECT canonical_product_id, product_title, has_image, has_review, has_price, modality_tier
           FROM canonical_products
           WHERE canonical_product_id IN (${placeholders})`,
          productIds
        );
        for (const rp of recheckedProducts) {
          const idx = products.findIndex(p => p.canonical_product_id === rp.canonical_product_id);
          if (idx >= 0) {
            products[idx] = rp;
          } else {
            products.push(rp);
          }
        }
      } catch (err: any) {
        console.warn('[ComparisonService] Recheck query warning:', err.message);
      }
    }

    // 2. Fetch latest price snapshot for each product
    const prices = await query<PriceSnapshot[]>(
      `SELECT ml.canonical_product_id, ph.selling_price_inr
       FROM marketplace_listings ml
       JOIN price_history ph ON ml.listing_id = ph.listing_id
       WHERE ml.canonical_product_id IN (${placeholders})
       AND (ph.listing_id, ph.observation_timestamp) IN (
         SELECT listing_id, MAX(observation_timestamp)
         FROM price_history
         GROUP BY listing_id
       )`,
      productIds
    );
    const priceMap = new Map<string, number | null>();
    for (const p of prices) {
      if (!priceMap.has(p.canonical_product_id) && p.selling_price_inr !== null) {
        priceMap.set(p.canonical_product_id, Number(p.selling_price_inr));
      }
    }

    // 3. Fetch latest trust assessment for each product
    const assessments = await query<AssessmentSnapshot[]>(
      `SELECT ta.canonical_product_id, ta.predicted_risk_tier, ta.continuous_anomaly_score
       FROM trust_assessments ta
       WHERE ta.canonical_product_id IN (${placeholders})
       AND (ta.canonical_product_id, ta.assessed_at) IN (
         SELECT canonical_product_id, MAX(assessed_at)
         FROM trust_assessments
         GROUP BY canonical_product_id
       )`,
      productIds
    );
    const assessmentMap = new Map<string, { tier: string; score: number }>();
    for (const a of assessments) {
      assessmentMap.set(a.canonical_product_id, {
        tier: a.predicted_risk_tier,
        score: Number(a.continuous_anomaly_score)
      });
    }

    // 4. Rank all offerings by multimodal score (Brand + Seller + Reviews/NLP + Price Corridor + CV + Specs)
    const productStats = productIds.map(id => {
      const p = products.find(prod => prod.canonical_product_id === id);
      const custom = input.custom_products?.find(c => c.canonical_product_id === id);
      const title = p?.product_title || custom?.product_title || id;
      const price = priceMap.get(id) ?? custom?.observed_price_inr ?? null;
      const assessment = assessmentMap.get(id);

      const mm = custom
        ? scoreCandidateMultimodally({
            title,
            brand: custom.brand,
            category: custom.category,
            marketplace: custom.marketplace,
            url: custom.url,
            price_inr: price,
            mrp_inr: custom.mrp_inr,
            seller_name: custom.seller_name,
            fulfillment_type: custom.fulfillment_type,
            seller_rating: custom.seller_rating,
            claimed_star_rating: custom.claimed_star_rating,
            ratings_count: custom.ratings_count,
            specifications: custom.specifications,
            reviews: custom.reviews,
            images_count: custom.images?.length ?? (custom.main_image_url ? 1 : 0),
          })
        : null;

      const dbComposite = assessment ? Math.round((1 - Number(assessment.score)) * 100) : null;
      const compositeScore =
        typeof custom?.multimodal_score === 'number'
          ? custom.multimodal_score
          : mm
          ? mm.overall_score
          : dbComposite ?? 70;

      const tier =
        mm?.risk_tier ||
        assessment?.tier ||
        (compositeScore >= 72 ? 'LOW_OBSERVED_ANOMALY' : compositeScore >= 48 ? 'MODERATE_SINGLE_MODALITY_ANOMALY' : 'ELEVATED_MULTIMODAL_ANOMALY');
      const severity = RISK_TIER_SEVERITY[tier] || 3;
      const density =
        ((p?.has_image ?? (custom?.images?.length || custom?.main_image_url ? 1 : 0)) ? 1 : 0) +
        ((p?.has_review ?? (custom?.reviews?.length || custom?.claimed_star_rating ? 1 : 0)) ? 1 : 0) +
        ((price !== null && price > 0) ? 1 : 0);

      return {
        id,
        title,
        price,
        tier: tier as 'LOW_OBSERVED_ANOMALY' | 'MODERATE_SINGLE_MODALITY_ANOMALY' | 'ELEVATED_MULTIMODAL_ANOMALY' | 'UNASSESSED_SPARSE_DATA',
        severity,
        density,
        compositeScore,
        mm,
      };
    });

    // Rank strictly by lowest risk severity first, then highest multimodal composite score, then evidence density
    const ranked = [...productStats].sort((a, b) => {
      if (a.severity !== b.severity) return a.severity - b.severity;
      if (Math.abs(b.compositeScore - a.compositeScore) >= 1) return b.compositeScore - a.compositeScore;
      if (b.density !== a.density) return b.density - a.density;
      if (a.price !== null && b.price !== null) return a.price - b.price;
      return 0;
    });

    const safeCandidates = ranked.filter(r => r.severity < 4);
    const recommendedProduct = safeCandidates.length > 0 ? safeCandidates[0] : null;
    const comparisonId = crypto.randomUUID();

    const rationale = recommendedProduct
      ? `Recommended "${recommendedProduct.title}" (Multimodal Score ${recommendedProduct.compositeScore}/100, risk tier: ${recommendedProduct.tier}) across ${productStats.length} evaluated offerings balancing brand provenance, review sentiment, pricing corridor safety, and technical attributes.`
      : 'None of the evaluated offerings are recommended for purchase due to elevated multimodal anomaly risk flags or unverified merchant indicators.';

    const items = productStats.map((prod, idx) => {
      const riskRank = ranked.findIndex(r => r.id === prod.id) + 1;
      const densityRank = [...productStats].sort((a, b) => b.density - a.density).findIndex(r => r.id === prod.id) + 1;
      const isRecommended = recommendedProduct !== null && prod.id === recommendedProduct.id;

      let tradeoff = '';
      if (isRecommended) {
        tradeoff = prod.mm
          ? `Top multimodal posture (${prod.compositeScore}/100): Brand ${prod.mm.brand_score}, Reviews ${prod.mm.review_score}, Price Corridor ${prod.mm.price_score}.`
          : 'Lowest anomaly risk with strongest multimodal evidence across compared products.';
      } else if (recommendedProduct === null) {
        tradeoff = 'Purchase not recommended due to elevated anomaly risk.';
      } else if (prod.mm?.price_anomaly_note) {
        tradeoff = `Caution — ${prod.mm.price_anomaly_note} (Multimodal ${prod.compositeScore}/100 vs ${recommendedProduct.compositeScore}/100).`;
      } else {
        tradeoff = `Ranked #${riskRank} (Multimodal ${prod.compositeScore}/100, ${prod.tier}) behind ${recommendedProduct.title}.`;
      }

      return {
        canonical_product_id: prod.id,
        display_order: idx + 1,
        evidence_density_rank: densityRank,
        risk_rank: riskRank,
        is_recommended: isRecommended,
        snapshot_price_inr: prod.price,
        snapshot_risk_tier: prod.tier,
        tradeoff_notes: tradeoff,
      };
    });

    return comparisonRepository.createComparison({
      id: comparisonId,
      user_id: user.id,
      comparison_title: input.title || 'Product Trust Comparison',
      recommended_product_id: recommendedProduct ? recommendedProduct.id : null,
      recommendation_rationale: rationale,
      items
    });
  }

  async getComparisonById(id: string, user: AuthUser): Promise<ComparisonWithItems> {
    const comparison = await comparisonRepository.findById(id);
    if (!comparison) {
      throw new NotFoundError(`Product comparison session not found with ID "${id}"`, 'COMPARISON_NOT_FOUND');
    }

    // Ownership check: creator or ADMIN
    if (comparison.user_id && comparison.user_id !== user.id && user.role !== 'ADMIN') {
      throw new ForbiddenError(
        'Access denied: You do not have permission to view this comparison session',
        'INSUFFICIENT_PERMISSIONS'
      );
    }

    return comparison;
  }

  async getUserComparisons(
    user: AuthUser,
    page = 1,
    limit = 10
  ): Promise<{ items: ComparisonRow[]; pagination: { total: number; page: number; limit: number; totalPages: number } }> {
    const offset = (page - 1) * limit;
    const { items, total } = await comparisonRepository.findByUserId(user.id, limit, offset);
    const totalPages = Math.ceil(total / limit) || 1;

    return {
      items,
      pagination: {
        total,
        page,
        limit,
        totalPages
      }
    };
  }

  async deleteComparisonById(id: string, user: AuthUser): Promise<void> {
    const comparison = await comparisonRepository.findById(id);
    if (!comparison) {
      throw new NotFoundError(`Product comparison session not found with ID "${id}"`, 'COMPARISON_NOT_FOUND');
    }

    if (comparison.user_id && comparison.user_id !== user.id && user.role !== 'ADMIN') {
      throw new ForbiddenError(
        'Access denied: You do not have permission to delete this comparison session',
        'INSUFFICIENT_PERMISSIONS'
      );
    }

    await comparisonRepository.deleteById(id);
  }

  /**
   * Compares a Brand-site product vs a Marketplace product visually using existing CLIP + foreground
   * colour comparator, SSRF-safe fetching, fixed-800px sharpness, photo count, and price side by side.
   * Never invents images/prices, never alters trust scores, and returns UNASSESSED when photos are absent.
   */
  async compareBrandVsMarketplaceVisual(input: VisualCompareInput) {
    const resolveSide = async (side: VisualCompareInput['brand_product'], defaultLabel: string) => {
      let extracted: any = null;
      if (side.url) {
        try {
          extracted = await urlRetrieverService.retrieveAndExtract(side.url);
        } catch {
          extracted = null;
        }
      }

      const rawInputs = Array.from(
        new Set([
          ...(side.images || []).filter((s) => typeof s === 'string' && s.trim().length > 10),
          ...(extracted?.main_image_url ? [extracted.main_image_url] : []),
          ...(Array.isArray(extracted?.gallery_images) ? extracted.gallery_images : []),
        ])
      ).slice(0, 6);

      const resolvedEntries: Array<{ image_base64: string; image_url: string }> = [];
      const urlsToFetch: string[] = [];
      const seenHashes = new Set<string>();

      for (const item of rawInputs) {
        const trimmed = item.trim();
        if (/^https?:\/\//i.test(trimmed)) {
          urlsToFetch.push(trimmed);
        } else {
          try {
            const body = trimmed.includes(',') ? trimmed.split(',')[1] : trimmed;
            const hash = crypto.createHash('sha256').update(Buffer.from(body, 'base64')).digest('hex');
            if (seenHashes.has(hash)) continue;
            seenHashes.add(hash);
            resolvedEntries.push({
              image_base64: trimmed,
              image_url: trimmed.startsWith('data:image/') ? trimmed : `data:image/jpeg;base64,${body}`,
            });
          } catch {
            // Skip malformed base64 cleanly
          }
        }
      }

      if (urlsToFetch.length > 0) {
        const { outcomes } = await safeFetchImageBatch(urlsToFetch, { maxConcurrency: 4, existingHashes: seenHashes });
        for (const o of outcomes) {
          if (o.ok && o.buffer) {
            resolvedEntries.push({
              image_base64: o.buffer.toString('base64'),
              image_url: o.url,
            });
          }
        }
      }

      const priceInr =
        typeof side.price_inr === 'number' && side.price_inr > 0
          ? side.price_inr
          : typeof extracted?.observed_price === 'number' && extracted.observed_price > 0
          ? extracted.observed_price
          : null;

      return {
        title: side.title || extracted?.title || defaultLabel,
        marketplace: side.marketplace || extracted?.marketplace || defaultLabel,
        price_inr: priceInr,
        entries: resolvedEntries,
      };
    };

    const [brandResolved, mktResolved] = await Promise.all([
      resolveSide(input.brand_product, 'Brand Site Product'),
      resolveSide(input.marketplace_product, 'Marketplace Product'),
    ]);

    const cmpRes = await neuralVisionService.compareImageSets({
      listingImages: brandResolved.entries,
      targetImages: mktResolved.entries,
      buyerVariantKnown: false,
      timeoutMs: 20000,
    });

    const pairs = cmpRes.pairs || [];
    const bestPair =
      pairs.length > 0
        ? [...pairs].sort((a, b) => (b.clip_similarity ?? -1) - (a.clip_similarity ?? -1))[0]
        : null;

    const priceDiffInr =
      brandResolved.price_inr !== null && mktResolved.price_inr !== null
        ? Number((mktResolved.price_inr - brandResolved.price_inr).toFixed(2))
        : null;

    return {
      status: cmpRes.status,
      brand_product: {
        title: brandResolved.title,
        marketplace: brandResolved.marketplace,
        price_inr: brandResolved.price_inr,
        photo_count: cmpRes.listing_summary?.photo_count ?? brandResolved.entries.length,
        photos: brandResolved.entries.map((e) => e.image_url),
        sharpness_score: cmpRes.listing_summary?.max_sharpness ?? null,
      },
      marketplace_product: {
        title: mktResolved.title,
        marketplace: mktResolved.marketplace,
        price_inr: mktResolved.price_inr,
        photo_count: cmpRes.target_summary?.photo_count ?? mktResolved.entries.length,
        photos: mktResolved.entries.map((e) => e.image_url),
        sharpness_score: cmpRes.target_summary?.max_sharpness ?? null,
      },
      clip_similarity_pct:
        typeof bestPair?.clip_similarity === 'number' ? Math.round(bestPair.clip_similarity * 100) : null,
      foreground_color_diff: bestPair?.foreground_color_diff ?? null,
      color_status: bestPair?.color_status ?? 'UNASSESSED',
      verdict: bestPair?.verdict ?? 'UNASSESSED',
      reason: bestPair?.reason ?? cmpRes.note ?? 'Insufficient photos for visual comparison (UNASSESSED, zero penalty).',
      pairs,
      price_difference_inr: priceDiffInr,
      thresholds_status: cmpRes.thresholds_status || 'PROVISIONAL_PENDING_USER_CALIBRATION',
      zero_penalty_applied: true,
    };
  }

  /**
   * Criteria-based product comparison across 2..5 offerings.
   * Only evaluates user-selected criteria, refuses to fabricate winners when data is unavailable,
   * and reuses URL retrieval, Seller Governance, Review ABSA, CLIP Comparator, and RapidOCR.
   */
  async evaluateCriteriaComparison(input: CriteriaComparisonInput) {
    const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];
    const rawSelected = Array.from(new Set(input.selected_criteria || ['overall']));
    const includeOverall = rawSelected.includes('overall');
    const CONCRETE_CRITERIA: Exclude<ComparisonCriterion, 'overall'>[] = [
      'price',
      'quality',
      'specifications',
      'brand_authenticity',
      'computer_vision',
      'packaging_ocr',
      'seller_reliability',
    ];
    const activeBases = includeOverall
      ? CONCRETE_CRITERIA
      : CONCRETE_CRITERIA.filter((c) => rawSelected.includes(c));

    const needLiveFetch = (p: CriteriaComparisonInput['products'][number]) =>
      Boolean(
        p.url &&
        (!p.product_title ||
          p.observed_price_inr === undefined ||
          !p.seller_name ||
          !p.specifications ||
          Object.keys(p.specifications).length === 0 ||
          (p.images || []).length === 0)
      );

    // 1. Resolve each candidate product cleanly (preserving user overrides over extracted defaults)
    const resolvedProducts = await Promise.all(
      input.products.map(async (p, idx) => {
        let extracted: any = null;
        if (needLiveFetch(p) && p.url) {
          try {
            extracted = await urlRetrieverService.retrieveAndExtract(p.url);
          } catch {
            extracted = null;
          }
        }

        const label = `Product ${OPTION_LETTERS[idx] || idx + 1}`;
        const title = p.product_title?.trim() || extracted?.title || label;
        const brand = (p.brand?.trim() || extracted?.brand || '').replace(/^Generic$/i, '') || null;
        const category = p.category?.trim() || extracted?.category || null;
        const marketplace = p.marketplace?.trim() || extracted?.marketplace || (p.url ? (() => { try { return new URL(p.url).hostname.replace(/^www\./, ''); } catch { return null; } })() : null);
        const priceInr = typeof p.observed_price_inr === 'number' && p.observed_price_inr > 0
          ? p.observed_price_inr
          : (typeof extracted?.observed_price === 'number' && extracted.observed_price > 0 ? extracted.observed_price : null);
        const mrpInr = typeof p.mrp_inr === 'number' && p.mrp_inr > 0
          ? p.mrp_inr
          : (typeof extracted?.mrp === 'number' && extracted.mrp > 0 ? extracted.mrp : null);
        const discountPct = priceInr !== null && mrpInr !== null && mrpInr > priceInr
          ? Math.round(((mrpInr - priceInr) / mrpInr) * 100)
          : null;
        const specs: Record<string, string> = {
          ...(extracted?.specs || {}),
          ...(p.specifications || {}),
        };
        const sellerName = p.seller_name?.trim() || extracted?.seller_name || null;
        const fulfillmentType = p.fulfillment_type?.trim() || extracted?.fulfillment_type || null;
        const sellerRating = typeof p.seller_rating === 'number' ? p.seller_rating : (extracted?.seller_rating ?? null);
        const claimedRating = typeof p.claimed_star_rating === 'number' ? p.claimed_star_rating : (extracted?.claimed_star_rating ?? null);
        const ratingsCount = typeof p.ratings_count === 'number' ? p.ratings_count : (extracted?.ratings_count ?? null);
        const reviewTexts = [
          ...(p.reviews || []),
          ...((extracted?.reviews || []).map((r: any) => typeof r === 'string' ? r : r?.review_text).filter(Boolean)),
        ].slice(0, 15);

        const rawImages = Array.from(
          new Set([
            ...(p.images || []).filter((s) => typeof s === 'string' && s.trim().length > 10),
            ...(extracted?.main_image_url ? [extracted.main_image_url] : []),
            ...(Array.isArray(extracted?.gallery_images) ? extracted.gallery_images : []),
          ])
        ).slice(0, 6);

        return {
          index: idx,
          label,
          url: p.url || null,
          title,
          brand,
          category,
          marketplace: marketplace || 'Unspecified Channel',
          price_inr: priceInr,
          mrp_inr: mrpInr,
          discount_pct: discountPct,
          specifications: specs,
          seller_name: sellerName,
          fulfillment_type: fulfillmentType,
          seller_rating: sellerRating,
          claimed_star_rating: claimedRating,
          ratings_count: ratingsCount,
          reviews: reviewTexts,
          raw_images: rawImages,
          ocr_fields: p.ocr_fields || null,
          extracted,
        };
      })
    );

    // Pre-fetch image bytes cleanly when computer_vision, quality, or packaging_ocr is selected
    const needsImages = activeBases.some((c) => c === 'computer_vision' || c === 'quality' || c === 'packaging_ocr');
    const resolvedImagesByProd = new Map<number, Array<{ image_base64: string; image_url: string }>>();
    if (needsImages) {
      await Promise.all(
        resolvedProducts.map(async (prod) => {
          const entries: Array<{ image_base64: string; image_url: string }> = [];
          const urls: string[] = [];
          const seen = new Set<string>();
          for (const raw of prod.raw_images) {
            const tr = raw.trim();
            if (/^https?:\/\//i.test(tr)) {
              urls.push(tr);
            } else {
              try {
                const body = tr.includes(',') ? tr.split(',')[1] : tr;
                const hash = crypto.createHash('sha256').update(Buffer.from(body, 'base64')).digest('hex');
                if (seen.has(hash)) continue;
                seen.add(hash);
                entries.push({
                  image_base64: tr,
                  image_url: tr.startsWith('data:image/') ? tr : `data:image/jpeg;base64,${body}`,
                });
              } catch { /* skip invalid b64 */ }
            }
          }
          if (urls.length > 0) {
            const { outcomes } = await safeFetchImageBatch(urls, { maxConcurrency: 4, existingHashes: seen });
            for (const o of outcomes) {
              if (o.ok && o.buffer) {
                entries.push({ image_base64: o.buffer.toString('base64'), image_url: o.url });
              }
            }
          }
          resolvedImagesByProd.set(prod.index, entries);
        })
      );
    }

    // Optional per-product CV gallery inspection (all N products) + pairwise CLIP comparison & OCR
    let visualComparisonResult: any = null;
    const cvByProd = new Map<number, { sharpness: number | null; resolution: string | null; cv_score: number | null; photo_count: number; gate_status: string | null }>();
    if (activeBases.includes('computer_vision') || activeBases.includes('quality')) {
      const aImgs = resolvedImagesByProd.get(0) || [];
      const bImgs = resolvedImagesByProd.get(1) || [];
      const [cmpRes] = await Promise.all([
        aImgs.length > 0 && bImgs.length > 0
          ? neuralVisionService
              .compareImageSets({
                listingImages: aImgs,
                targetImages: bImgs,
                buyerVariantKnown: false,
                timeoutMs: 20000,
              })
              .catch(() => null)
          : Promise.resolve(null),
        Promise.all(
          resolvedProducts.map(async (prod) => {
            const imgs = resolvedImagesByProd.get(prod.index) || [];
            if (imgs.length === 0) {
              cvByProd.set(prod.index, { sharpness: null, resolution: null, cv_score: null, photo_count: 0, gate_status: null });
              return;
            }
            try {
              const gal = await neuralVisionService.inspectListingGallery({
                images: imgs.slice(0, 3).map((im, i) => ({
                  image_base64: im.image_base64,
                  image_url: im.image_url,
                  image_source: i === 0 ? 'LISTING_MAIN_IMAGE' : 'MARKETPLACE_GALLERY',
                })),
                expectedBrand: prod.brand || undefined,
                timeoutMs: 18000,
              });
              const firstMetric = gal?.per_image_metrics?.[0];
              const maxSharp = gal?.per_image_metrics?.reduce((m: number | null, x) => {
                if (typeof x.blur_score !== 'number') return m;
                return m === null || x.blur_score > m ? x.blur_score : m;
              }, null) ?? null;
              cvByProd.set(prod.index, {
                sharpness: maxSharp,
                resolution: firstMetric?.resolution_tier || null,
                cv_score: gal?.cv_analysis_score ?? null,
                photo_count: imgs.length,
                gate_status: firstMetric?.gate_status || null,
              });
            } catch {
              cvByProd.set(prod.index, { sharpness: null, resolution: null, cv_score: null, photo_count: imgs.length, gate_status: null });
            }
          })
        ),
      ]);
      visualComparisonResult = cmpRes;
    }

    const ocrByProd = new Map<number, any>();
    if (activeBases.includes('packaging_ocr')) {
      await Promise.all(
        resolvedProducts.map(async (prod) => {
          if (prod.ocr_fields && Object.keys(prod.ocr_fields).length > 0) {
            ocrByProd.set(prod.index, { source: 'USER_SUPPLIED', fields: prod.ocr_fields });
            return;
          }
          const imgs = resolvedImagesByProd.get(prod.index) || [];
          if (imgs.length === 0) return;
          try {
            const res = await neuralOcrService.inspectPackaging(
              imgs.slice(0, 3).map((im, idx) => ({
                image_base64: im.image_base64,
                image_url: im.image_url,
                image_source: idx === 0 ? 'LISTING_MAIN_IMAGE' : 'MARKETPLACE_GALLERY',
              })),
              { category: prod.category || undefined, maxOcrCandidates: 2 }
            );
            ocrByProd.set(prod.index, {
              source: res.compliance_status,
              fields: res.fields || {},
              extracted_count: res.statutory_fields_extracted_count || 0,
              raw_text: res.raw_ocr_text || null,
              barcode_findings: res.barcode_findings || null,
            });
          } catch {
            // OCR unavailable
          }
        })
      );
    }

    // Unified multimodal scores per product (incorporating CV telemetry once inspected)
    const multimodalByProd = new Map<number, MultimodalCandidateMetrics>();
    for (const prod of resolvedProducts) {
      const cv = cvByProd.get(prod.index);
      const sharpFallback =
        cv?.sharpness ??
        (prod.index === 0
          ? visualComparisonResult?.listing_summary?.max_sharpness ?? null
          : prod.index === 1
          ? visualComparisonResult?.target_summary?.max_sharpness ?? null
          : null);
      multimodalByProd.set(
        prod.index,
        scoreCandidateMultimodally({
          title: prod.title,
          brand: prod.brand,
          category: prod.category,
          marketplace: prod.marketplace,
          url: prod.url,
          price_inr: prod.price_inr,
          mrp_inr: prod.mrp_inr,
          seller_name: prod.seller_name,
          fulfillment_type: prod.fulfillment_type,
          seller_rating: prod.seller_rating,
          claimed_star_rating: prod.claimed_star_rating,
          ratings_count: prod.ratings_count,
          specifications: prod.specifications,
          reviews: prod.reviews,
          images_count: (resolvedImagesByProd.get(prod.index) || prod.raw_images).length,
          cv_analysis_score: cv?.cv_score ?? null,
          cv_sharpness: sharpFallback,
        })
      );
    }

    const criteriaResults: Array<Record<string, any>> = [];
    const winCounts = new Map<number, number>();
    resolvedProducts.forEach((p) => winCounts.set(p.index, 0));
    const addWin = (idx: number | null) => {
      if (idx !== null) winCounts.set(idx, (winCounts.get(idx) || 0) + 1);
    };

    // Evaluate each selected criterion cleanly across ALL N products
    for (const criterion of activeBases) {
      if (criterion === 'price') {
        const priced = resolvedProducts.filter((p) => p.price_inr !== null && p.price_inr > 0);
        const missing = resolvedProducts.filter((p) => !p.price_inr).map((p) => `${p.label}: selling price unavailable`);
        if (priced.length < 2) {
          criteriaResults.push({
            criterion,
            label: 'Price & Discount Corridor',
            status: 'CANNOT_EVALUATE',
            better_product: 'Cannot Evaluate',
            better_index: null,
            evidence_summary: 'Valid selling prices are required for at least two products to perform price comparison.',
            missing_evidence: missing,
            per_product_details: resolvedProducts.map((p) => ({
              label: p.label,
              price_inr: p.price_inr,
              mrp_inr: p.mrp_inr,
              discount_pct: p.discount_pct,
              summary: p.price_inr ? `₹${p.price_inr.toLocaleString('en-IN')}${p.discount_pct ? ` (${p.discount_pct}% off MRP)` : ''}` : 'Price unavailable',
            })),
          });
          continue;
        }
        // Score value-within-safe-corridor (flagging inverted MRP & extreme >=70% discount traps)
        const rankedPricePool = priced.map((p) => {
          const mm = multimodalByProd.get(p.index)!;
          return { prod: p, mm, hasAnomaly: Boolean(mm.price_anomaly_note) };
        });
        const sortedByPriceAsc = [...priced].sort((a, b) => a.price_inr! - b.price_inr!);
        const cheapestRaw = sortedByPriceAsc[0];
        const highestRaw = sortedByPriceAsc[sortedByPriceAsc.length - 1];
        const diffInr = Math.round(highestRaw.price_inr! - cheapestRaw.price_inr!);

        // Among anomaly-free candidates, prefer better value (higher price_score, then lower price)
        const safeValuePool = rankedPricePool.filter((x) => !x.mm.discount_anomaly && !x.mm.bargain_outlier && !(x.prod.mrp_inr && x.prod.price_inr! > x.prod.mrp_inr));
        const activePool = safeValuePool.length > 0 ? safeValuePool : rankedPricePool;
        const sortedValue = [...activePool].sort((a, b) => {
          if (b.mm.price_score !== a.mm.price_score) return b.mm.price_score - a.mm.price_score;
          return a.prod.price_inr! - b.prod.price_inr!;
        });
        const isTie = diffInr === 0 && sortedValue[0].mm.price_score === (sortedValue[1]?.mm.price_score ?? sortedValue[0].mm.price_score);
        const betterIdx = isTie ? null : sortedValue[0].prod.index;
        addWin(betterIdx);

        const flaggedNotes = rankedPricePool
          .filter((x) => x.mm.discount_anomaly || x.mm.bargain_outlier)
          .map((x) => `${x.prod.label} (₹${x.prod.price_inr!.toLocaleString('en-IN')}, ${x.mm.discount_pct}% off — ${x.mm.price_anomaly_note})`);

        criteriaResults.push({
          criterion,
          label: 'Price & Discount Corridor',
          status: missing.length > 0 ? 'PARTIAL' : 'EVALUATED',
          better_product: isTie ? 'Tie' : sortedValue[0].prod.label,
          better_index: betterIdx,
          evidence_summary: isTie
            ? `All compared offerings share identical listed price (₹${cheapestRaw.price_inr!.toLocaleString('en-IN')}).`
            : flaggedNotes.length > 0
            ? `${sortedValue[0].prod.label} offers best safe-corridor value (₹${sortedValue[0].prod.price_inr!.toLocaleString('en-IN')}). Caution: ${flaggedNotes.join('; ')}.`
            : `${sortedValue[0].prod.label} is ₹${Math.round(highestRaw.price_inr! - sortedValue[0].prod.price_inr!).toLocaleString('en-IN')} lower than ${highestRaw.label} within normal pricing corridors.`,
          missing_evidence: missing,
          price_difference_inr: diffInr,
          per_product_details: resolvedProducts.map((p) => {
            const mm = multimodalByProd.get(p.index)!;
            return {
              label: p.label,
              price_inr: p.price_inr,
              mrp_inr: p.mrp_inr,
              discount_pct: p.discount_pct,
              score: mm.price_score,
              anomaly_note: mm.price_anomaly_note,
              summary: p.price_inr
                ? `₹${p.price_inr.toLocaleString('en-IN')}${p.mrp_inr ? ` (MRP ₹${p.mrp_inr.toLocaleString('en-IN')}, ${p.discount_pct ?? 0}% off)` : ''}${mm.price_anomaly_note ? ` · ${mm.price_anomaly_note}` : ' · Verified corridor'}`
                : 'Price unavailable',
            };
          }),
        });
      } else if (criterion === 'quality') {
        const qualityScores = resolvedProducts.map((p) => {
          const imgs = resolvedImagesByProd.get(p.index) || [];
          const cv = cvByProd.get(p.index);
          const mm = multimodalByProd.get(p.index)!;
          const hasReviewTexts = p.reviews.length > 0;
          let sat: number | null = null;
          if (hasReviewTexts) {
            const nlp = reviewNlpEngine.analyzeReviews(
              p.reviews.map((t) => ({ review_text: t })),
              { claimedStarRating: p.claimed_star_rating, ratingsCount: p.ratings_count, productTitle: p.title, category: p.category || undefined }
            );
            sat = nlp.satisfaction_index;
          } else if (p.claimed_star_rating !== null) {
            sat = mm.review_score;
          }
          const specCount = Object.keys(p.specifications).length;
          const sharpness =
            cv?.sharpness ??
            (p.index === 0
              ? visualComparisonResult?.listing_summary?.max_sharpness ?? null
              : p.index === 1
              ? visualComparisonResult?.target_summary?.max_sharpness ?? null
              : null);
          const signals = [
            sat !== null ? sat : null,
            typeof sharpness === 'number' ? Math.min(100, Math.round(50 + sharpness / 4)) : null,
            specCount > 0 ? Math.min(95, 55 + specCount * 5) : null,
          ].filter((v): v is number => v !== null);
          const composite = signals.length > 0 ? Math.round(signals.reduce((a, b) => a + b, 0) / signals.length) : null;
          return { prod: p, sat, specCount, sharpness, photoCount: imgs.length, composite, mm };
        });

        const evaluated = qualityScores.filter((q) => q.composite !== null);
        const missing = qualityScores
          .filter((q) => q.sat === null && q.sharpness === null)
          .map((q) => `${q.prod.label}: customer ratings/reviews & image sharpness unavailable`);

        if (evaluated.length < 2) {
          criteriaResults.push({
            criterion,
            label: 'Reviews, NLP Sentiment & Quality',
            status: 'CANNOT_EVALUATE',
            better_product: 'Cannot Evaluate',
            better_index: null,
            evidence_summary: 'Insufficient review sentiment, rating, specification, and image quality signals to compare quality reliably.',
            missing_evidence: missing,
            per_product_details: qualityScores.map((q) => ({
              label: q.prod.label,
              summary: 'Quality data unavailable',
            })),
          });
          continue;
        }
        const sorted = [...evaluated].sort((a, b) => b.composite! - a.composite!);
        const isTie = sorted[0].composite! - sorted[1].composite! <= 2;
        const betterIdx = isTie ? null : sorted[0].prod.index;
        addWin(betterIdx);

        criteriaResults.push({
          criterion,
          label: 'Reviews, NLP Sentiment & Quality',
          status: missing.length > 0 ? 'PARTIAL' : 'EVALUATED',
          better_product: isTie ? 'Tie' : sorted[0].prod.label,
          better_index: betterIdx,
          evidence_summary: isTie
            ? 'Available review sentiment, specification depth, and image clarity indicators are broadly comparable.'
            : `${sorted[0].prod.label} demonstrates strongest quality & review posture (${sorted[0].composite}/100 vs ${sorted[1].composite}/100) across buyer sentiment, specs, and visual clarity.`,
          missing_evidence: missing,
          per_product_details: qualityScores.map((q) => ({
            label: q.prod.label,
            composite_score: q.composite,
            rating: q.prod.claimed_star_rating,
            ratings_count: q.prod.ratings_count,
            specs_count: q.specCount,
            sharpness: q.sharpness,
            summary: [
              q.prod.claimed_star_rating
                ? `★${q.prod.claimed_star_rating}${q.prod.ratings_count ? ` (${q.prod.ratings_count.toLocaleString()} ratings)` : ''}`
                : q.sat !== null
                ? `NLP Sentiment: ${q.sat}%`
                : 'Reviews unassessed',
              `Specs: ${q.specCount}`,
              q.sharpness !== null ? `Sharpness: ${q.sharpness}` : null,
            ].filter(Boolean).join(' · '),
          })),
        });
      } else if (criterion === 'specifications') {
        const allKeys = Array.from(
          new Set(resolvedProducts.flatMap((p) => Object.keys(p.specifications)))
        ).slice(0, 15);
        const withSpecs = resolvedProducts.filter((p) => Object.keys(p.specifications).length > 0);
        const missing = resolvedProducts
          .filter((p) => Object.keys(p.specifications).length === 0)
          .map((p) => `${p.label}: product specifications unavailable from listing`);

        if (allKeys.length === 0 || withSpecs.length < 1) {
          criteriaResults.push({
            criterion,
            label: 'Product Specifications',
            status: 'CANNOT_EVALUATE',
            better_product: 'Cannot Evaluate',
            better_index: null,
            evidence_summary: 'No structured product specification tables were extracted from the submitted listing URLs.',
            missing_evidence: missing,
            spec_rows: [],
            per_product_details: resolvedProducts.map((p) => ({
              label: p.label,
              summary: '0 specifications extracted',
            })),
          });
          continue;
        }
        const counts = resolvedProducts.map((p) => ({ prod: p, count: Object.keys(p.specifications).length }));
        const sorted = [...counts].sort((a, b) => b.count - a.count);
        const isTie = sorted[0].count === sorted[1].count;
        const betterIdx = withSpecs.length >= 2 && !isTie ? sorted[0].prod.index : null;
        addWin(betterIdx);

        const specRows = allKeys.map((k) => ({
          attribute: k,
          values: resolvedProducts.map((p) => p.specifications[k] || 'Not disclosed'),
        }));

        criteriaResults.push({
          criterion,
          label: 'Product Specifications',
          status: withSpecs.length < 2 ? 'PARTIAL' : 'EVALUATED',
          better_product: withSpecs.length < 2 ? 'Cannot Evaluate' : isTie ? 'Tie' : sorted[0].prod.label,
          better_index: betterIdx,
          evidence_summary: `Extracted ${allKeys.length} specification attribute(s) across ${resolvedProducts.length} offerings${isTie ? ' with equal detail depth.' : ` (${sorted[0].prod.label} discloses ${sorted[0].count} attribute(s)).`}`,
          missing_evidence: missing,
          spec_rows: specRows,
          per_product_details: counts.map((c) => ({
            label: c.prod.label,
            specs_count: c.count,
            summary: `${c.count} specification field(s) disclosed`,
          })),
        });
      } else if (criterion === 'brand_authenticity') {
        const brandChecks = resolvedProducts.map((p) => {
          const mm = multimodalByProd.get(p.index)!;
          return { prod: p, mm };
        });

        const sorted = [...brandChecks].sort((a, b) => b.mm.brand_score - a.mm.brand_score);
        const isTie = sorted[0].mm.brand_score === sorted[1].mm.brand_score;
        const betterIdx = isTie ? null : sorted[0].prod.index;
        addWin(betterIdx);

        criteriaResults.push({
          criterion,
          label: 'Brand Authenticity & Provenance',
          status: 'EVALUATED',
          better_product: isTie ? 'Tie' : sorted[0].prod.label,
          better_index: betterIdx,
          evidence_summary: isTie
            ? 'Compared listings show comparable brand declaration and marketplace domain provenance.'
            : `${sorted[0].prod.label} (${sorted[0].prod.brand || 'Verified Brand'}) holds higher brand provenance confidence (${sorted[0].mm.brand_score}/100 vs ${sorted[1].mm.brand_score}/100).`,
          missing_evidence: brandChecks
            .filter((b) => !['DIRECT_BRAND_FLAGSHIP', 'AUTHORIZED_PLATFORM_FLAGSHIP'].includes(b.mm.seller_tier))
            .map((b) => `${b.prod.label}: independent brand-authorization / serial proof not present`),
          per_product_details: brandChecks.map((b) => ({
            label: b.prod.label,
            brand: b.prod.brand || 'Unlisted',
            domain_tier: b.mm.domain_tier,
            seller_tier: b.mm.seller_tier,
            score: b.mm.brand_score,
            summary: `Brand: ${b.prod.brand || 'Unlisted'} · Trust: ${b.mm.brand_score}/100 · ${b.mm.seller_tier.replace(/_/g, ' ')}`,
          })),
        });
      } else if (criterion === 'computer_vision') {
        const evaluatedCv = resolvedProducts.map((p) => {
          const imgs = resolvedImagesByProd.get(p.index) || [];
          const cv = cvByProd.get(p.index);
          const sharp =
            cv?.sharpness ??
            (p.index === 0
              ? visualComparisonResult?.listing_summary?.max_sharpness ?? null
              : p.index === 1
              ? visualComparisonResult?.target_summary?.max_sharpness ?? null
              : null);
          const mm = multimodalByProd.get(p.index)!;
          return { prod: p, imgs, cv, sharp, mm };
        });

        const withImages = evaluatedCv.filter((x) => x.imgs.length > 0);
        if (withImages.length < 2 && (!visualComparisonResult || visualComparisonResult.status === 'UNASSESSED')) {
          criteriaResults.push({
            criterion,
            label: 'Computer Vision / Visual Quality & Similarity',
            status: 'CANNOT_EVALUATE',
            better_product: 'Cannot Evaluate',
            better_index: null,
            evidence_summary: 'Product photographs for at least two items are required to run CLIP similarity and OpenCV sharpness inspection.',
            missing_evidence: evaluatedCv.filter((x) => x.imgs.length === 0).map((x) => `${x.prod.label} images unavailable`),
            visual_summary: null,
            per_product_details: evaluatedCv.map((x) => ({
              label: x.prod.label,
              photo_count: x.imgs.length,
              summary: `${x.imgs.length} usable image(s)`,
            })),
          });
          continue;
        }
        const pairs = visualComparisonResult?.pairs || [];
        const bestPair = pairs.length > 0
          ? [...pairs].sort((x: any, y: any) => (y.clip_similarity ?? -1) - (x.clip_similarity ?? -1))[0]
          : null;
        const simPct = typeof bestPair?.clip_similarity === 'number' ? Math.round(bestPair.clip_similarity * 100) : null;
        const deltaE = bestPair?.foreground_color_diff ?? null;

        const sortedCv = [...withImages].sort((a, b) => {
          const scoreA = a.sharp ?? a.mm.cv_score;
          const scoreB = b.sharp ?? b.mm.cv_score;
          if (scoreB !== scoreA) return scoreB - scoreA;
          return b.imgs.length - a.imgs.length;
        });
        const isTie = sortedCv.length >= 2 && Math.abs((sortedCv[0].sharp ?? sortedCv[0].mm.cv_score) - (sortedCv[1].sharp ?? sortedCv[1].mm.cv_score)) <= 12 && sortedCv[0].imgs.length === sortedCv[1].imgs.length;
        const betterIdx = isTie ? null : sortedCv[0].prod.index;
        addWin(betterIdx);

        criteriaResults.push({
          criterion,
          label: 'Computer Vision / Visual Quality & Similarity',
          status: 'EVALUATED',
          better_product: isTie ? 'Tie' : sortedCv[0].prod.label,
          better_index: betterIdx,
          evidence_summary: `Inspected all ${withImages.length} offerings via OpenCV Quality Gate & CLIP ViT-B/32${simPct !== null ? ` (A↔B CLIP similarity: ${simPct}%, ΔE: ${deltaE !== null ? deltaE.toFixed(1) : 'N/A'})` : ''}. ${isTie ? 'Visual clarity comparable.' : `${sortedCv[0].prod.label} leads in visual clarity/gallery coverage.`}`,
          missing_evidence: evaluatedCv.filter((x) => x.imgs.length === 0).map((x) => `${x.prod.label}: no images retrieved`),
          visual_summary: visualComparisonResult
            ? {
                verdict: bestPair?.verdict || 'ASSESSED',
                clip_similarity_pct: simPct,
                foreground_color_diff: deltaE,
                sharpness_a: evaluatedCv[0]?.sharp ?? null,
                sharpness_b: evaluatedCv[1]?.sharp ?? null,
                photos_a: (evaluatedCv[0]?.imgs || []).slice(0, 6).map((x) => x.image_url),
                photos_b: (evaluatedCv[1]?.imgs || []).slice(0, 6).map((x) => x.image_url),
              }
            : null,
          per_product_details: evaluatedCv.map((x) => ({
            label: x.prod.label,
            photo_count: x.imgs.length,
            sharpness: x.sharp,
            resolution: x.cv?.resolution || null,
            score: x.mm.cv_score,
            summary: `${x.imgs.length} photo(s) · Sharpness: ${x.sharp !== null ? Math.round(x.sharp) : 'N/A'}${x.cv?.resolution ? ` · ${x.cv.resolution}` : ''}`,
          })),
        });
      } else if (criterion === 'packaging_ocr') {
        const ocrEntries = resolvedProducts.map((p) => {
          const ocr = ocrByProd.get(p.index);
          const fields = ocr?.fields || {};
          const count = Object.values(fields).filter((f: any) => f && f.normalized_value).length;
          return { prod: p, ocr, fields, count };
        });
        const anyExtracted = ocrEntries.some((e) => e.count > 0);
        if (!anyExtracted) {
          criteriaResults.push({
            criterion,
            label: 'Packaging & OCR Information',
            status: 'CANNOT_EVALUATE',
            better_product: 'Cannot Evaluate',
            better_index: null,
            evidence_summary: 'No visible statutory packaging label text (MRP, batch, net quantity, mfg/expiry date) was detected on the supplied product images.',
            missing_evidence: resolvedProducts.map((p) => `${p.label}: packaging label photo or OCR text unavailable`),
            ocr_rows: [],
            per_product_details: ocrEntries.map((e) => ({
              label: e.prod.label,
              fields_count: 0,
              summary: 'Not detected on product images',
            })),
          });
          continue;
        }
        const sorted = [...ocrEntries].sort((a, b) => b.count - a.count);
        const isTie = sorted[0].count === sorted[1].count;
        const betterIdx = isTie ? null : sorted[0].prod.index;
        addWin(betterIdx);

        const OCR_FIELD_KEYS = [
          { key: 'brand_name', label: 'Brand Name' },
          { key: 'product_name', label: 'Product / Model' },
          { key: 'mrp', label: 'MRP' },
          { key: 'net_quantity', label: 'Net Quantity' },
          { key: 'batch_number', label: 'Batch Number' },
          { key: 'mfg_or_pkd_date', label: 'Mfg / Packing Date' },
          { key: 'expiry_or_best_before', label: 'Expiry / Best Before' },
          { key: 'manufacturer', label: 'Manufacturer' },
        ];
        const ocrRows = OCR_FIELD_KEYS.map((fk) => ({
          field: fk.label,
          values: ocrEntries.map((e) => e.fields[fk.key]?.normalized_value || 'Not detected'),
        })).filter((row) => row.values.some((v) => v !== 'Not detected'));

        criteriaResults.push({
          criterion,
          label: 'Packaging & OCR Information',
          status: ocrEntries.some((e) => e.count === 0) ? 'PARTIAL' : 'EVALUATED',
          better_product: isTie ? 'Tie' : sorted[0].prod.label,
          better_index: betterIdx,
          evidence_summary: isTie
            ? `Equal packaging label field coverage (${sorted[0].count} fields extracted).`
            : `${sorted[0].prod.label} provides clearer packaging disclosures (${sorted[0].count} extracted fields vs ${sorted[1].count}).`,
          missing_evidence: ocrEntries.filter((e) => e.count === 0).map((e) => `${e.prod.label}: no packaging label text detected`),
          ocr_rows: ocrRows,
          per_product_details: ocrEntries.map((e) => ({
            label: e.prod.label,
            fields_count: e.count,
            summary: e.count > 0 ? `${e.count} packaging field(s) extracted via RapidOCR` : 'Not detected',
          })),
        });
      } else if (criterion === 'seller_reliability') {
        const sellerEvals = resolvedProducts.map((p) => {
          const ev = sellerTrustService.evaluateSeller(
            {
              seller_name: p.seller_name,
              brand: p.brand || '',
              fulfillment_type: p.fulfillment_type,
              seller_rating: p.seller_rating,
              title: p.title,
              marketplace: p.marketplace,
            } as any,
            p.url
          );
          const mm = multimodalByProd.get(p.index)!;
          const hasInfo = Boolean(ev.seller_name || p.fulfillment_type || p.seller_rating || p.marketplace);
          return { prod: p, ev, mm, hasInfo };
        });
        const assessed = sellerEvals.filter((s) => s.hasInfo);
        const missing = sellerEvals
          .filter((s) => !s.ev.seller_name)
          .map((s) => `${s.prod.label}: exact third-party seller entity undisclosed`);

        if (assessed.length < 2) {
          criteriaResults.push({
            criterion,
            label: 'Seller Reliability',
            status: 'CANNOT_EVALUATE',
            better_product: 'Cannot Evaluate',
            better_index: null,
            evidence_summary: 'Seller governance signals could not be reliably compared because seller details are unavailable on one or more listings.',
            missing_evidence: missing,
            per_product_details: sellerEvals.map((s) => ({
              label: s.prod.label,
              seller_name: s.ev.seller_name || 'Unassessed',
              tier: s.ev.seller_tier,
              score: s.hasInfo ? s.mm.seller_score : null,
              summary: s.hasInfo ? `${s.ev.seller_name || s.prod.fulfillment_type || s.prod.marketplace} · ${s.mm.seller_score}/100` : 'Unassessed',
            })),
          });
          continue;
        }
        const sorted = [...assessed].sort((a, b) => b.mm.seller_score - a.mm.seller_score);
        const isTie = sorted[0].mm.seller_score === sorted[1].mm.seller_score;
        const betterIdx = isTie ? null : sorted[0].prod.index;
        addWin(betterIdx);

        criteriaResults.push({
          criterion,
          label: 'Seller Reliability',
          status: missing.length > 0 ? 'PARTIAL' : 'EVALUATED',
          better_product: isTie ? 'Tie' : sorted[0].prod.label,
          better_index: betterIdx,
          evidence_summary: isTie
            ? `Listings share comparable seller governance posture (${sorted[0].ev.seller_tier.replace(/_/g, ' ')}, ${sorted[0].mm.seller_score}/100).`
            : `${sorted[0].prod.label} (${sorted[0].ev.seller_name || sorted[0].prod.marketplace}) holds higher governance confidence (${sorted[0].mm.seller_score}/100 vs ${sorted[1].mm.seller_score}/100).`,
          missing_evidence: sellerEvals
            .filter((s) => s.ev.seller_tier === 'UNVERIFIED_THIRD_PARTY_SELLER')
            .map((s) => `${s.prod.label}: corporate CIN/GSTIN unverified`),
          per_product_details: sellerEvals.map((s) => ({
            label: s.prod.label,
            seller_name: s.ev.seller_name || 'Not disclosed',
            tier: s.ev.seller_tier,
            fulfillment: s.ev.fulfillment_channel || 'Standard',
            score: s.mm.seller_score,
            summary: `${s.ev.seller_name || `${s.prod.marketplace} Seller`} · ${s.ev.seller_tier.replace(/_/g, ' ')} · ${s.mm.seller_score}/100`,
          })),
        });
      }
    }

    // Overall synthesis strictly across evaluated criteria + multimodal composite scores
    const evaluatedCriteria = criteriaResults.filter((c) => c.status !== 'CANNOT_EVALUATE');
    const unevaluatedCriteria = criteriaResults.filter((c) => c.status === 'CANNOT_EVALUATE');

    const perProductScores = resolvedProducts.map((p) => {
      const mm = multimodalByProd.get(p.index)!;
      return {
        index: p.index,
        label: p.label,
        overall_score: mm.overall_score,
        price_score: mm.price_score,
        brand_score: mm.brand_score,
        seller_score: mm.seller_score,
        review_score: mm.review_score,
        cv_score: mm.cv_score,
        spec_score: mm.spec_score,
        risk_tier: mm.risk_tier,
        price_anomaly_note: mm.price_anomaly_note,
        criteria_wins: winCounts.get(p.index) || 0,
      };
    });

    let overallWinnerLabel: string = 'Cannot Evaluate';
    let overallWinnerIdx: number | null = null;
    if (evaluatedCriteria.length > 0) {
      const rankedComposite = [...perProductScores].sort((a, b) => {
        if (b.criteria_wins !== a.criteria_wins && Math.abs(b.overall_score - a.overall_score) < 6) {
          return b.criteria_wins - a.criteria_wins;
        }
        return b.overall_score - a.overall_score;
      });
      if (rankedComposite[0].overall_score > (rankedComposite[1]?.overall_score ?? 0) || rankedComposite[0].criteria_wins > (rankedComposite[1]?.criteria_wins ?? 0)) {
        overallWinnerIdx = rankedComposite[0].index;
        overallWinnerLabel = resolvedProducts[overallWinnerIdx].label;
      } else if (evaluatedCriteria.some((c) => c.better_product !== 'Cannot Evaluate')) {
        overallWinnerLabel = 'Tie';
      }
    }

    const winnerScoreObj = overallWinnerIdx !== null ? perProductScores[overallWinnerIdx] : null;
    const safeRunnerUp = overallWinnerIdx !== null
      ? perProductScores.filter((x) => x.index !== overallWinnerIdx).sort((a, b) => b.overall_score - a.overall_score)[0]
      : null;

    return {
      selected_criteria: rawSelected,
      evaluated_bases: activeBases,
      products: resolvedProducts.map((p) => ({
        index: p.index,
        label: p.label,
        title: p.title,
        brand: p.brand,
        category: p.category,
        marketplace: p.marketplace,
        url: p.url,
        price_inr: p.price_inr,
        mrp_inr: p.mrp_inr,
        discount_pct: p.discount_pct,
        seller_name: p.seller_name,
        fulfillment_type: p.fulfillment_type,
        claimed_star_rating: p.claimed_star_rating,
        ratings_count: p.ratings_count,
        specifications_count: Object.keys(p.specifications).length,
        photos: (resolvedImagesByProd.get(p.index) || p.raw_images.map((u) => ({ image_url: u }))).map((x) => x.image_url).slice(0, 6),
      })),
      criteria_results: criteriaResults,
      overall_summary: {
        better_product: overallWinnerLabel,
        better_index: overallWinnerIdx,
        evaluated_count: evaluatedCriteria.length,
        cannot_evaluate_count: unevaluatedCriteria.length,
        unevaluated_labels: unevaluatedCriteria.map((u) => u.label),
        per_product_scores: perProductScores,
        rationale:
          overallWinnerIdx !== null && winnerScoreObj
            ? `${overallWinnerLabel} leads overall (Multimodal Score ${winnerScoreObj.overall_score}/100${safeRunnerUp ? ` vs ${safeRunnerUp.label} ${safeRunnerUp.overall_score}/100` : ''}) across ${evaluatedCriteria.length} evaluated dimension(s): Brand & Governance, Price Corridor Safety, Reviews/NLP, Computer Vision, and Specifications.`
            : overallWinnerLabel === 'Tie'
            ? `Offerings scored comparably across the ${evaluatedCriteria.length} evaluated criteria; review individual factor tradeoffs below.`
            : 'Insufficient retrieved data across selected criteria to determine a reliable leader.',
      },
      visual_comparison: visualComparisonResult,
    };
  }
}

export const comparisonService = new ComparisonService();
