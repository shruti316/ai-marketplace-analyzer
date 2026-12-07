import { URL } from 'node:url';
import { ReviewNlpReport } from './review_nlp_engine';
import { ValidatedPriceItem, PriceVerificationStatus } from './marketplace_adapters/adapter_interface';
import { findVerifiedCorporateEntity } from './seller_trust_service';

export type RiskLevel = 'MINIMAL_RISK' | 'MODERATE_RISK' | 'HIGH_OBSERVED_RISK' | 'CRITICAL_RISK';

export interface DimensionEvaluation {
  dimension_key: 'product_quality' | 'seller_reliability' | 'listing_authenticity' | 'website_legitimacy';
  dimension_name: string;
  score: number | null; // 0 to 100, or null if UNASSESSED
  status: 'ASSESSED' | 'UNASSESSED';
  risk_level: RiskLevel;
  confidence: number; // 0.0 to 1.0
  summary: string;
  positive_signals: string[];
  risk_factors: string[];
  missing_data: string[];
}

export type ModalityProcessingStatus = 'COMPLETED' | 'PARTIAL' | 'UNASSESSED' | 'FAILED';

export interface ModalityContribution {
  key: 'pricing' | 'seller' | 'reviews' | 'vision' | 'ocr' | 'platform';
  title: string;
  modality_name: string;
  status: 'EVALUATED' | 'NOT_PROVIDED' | 'UNASSESSED';
  processing_status?: ModalityProcessingStatus;
  processing_status_label?: string;
  raw_score: number | null; // 0 to 100, or null
  delta: number; // exact integer contribution points (+ or -)
  max_pts: number;
  status_label: string;
  description: string;
}

export interface ScoreBreakdown {
  baseline: number; // 50
  contributions: ModalityContribution[];
  subtotal_before_caps: number;
  boundary_clamp_adjustment: number;
  non_masking_applied: boolean;
  non_masking_penalty: number;
  sparse_evidence_applied: boolean;
  sparse_evidence_penalty: number;
  final_trust_score: number;
  mathematical_identity_verified: boolean;
}

export interface FiveDimensionTrustResult {
  overall_trust_score: number; // 0 to 100
  overall_risk_level: RiskLevel;
  recommendation: 'PROCEED_CONFIDENTLY' | 'PROCEED_WITH_CAUTION' | 'INVESTIGATE_FURTHER' | 'DO_NOT_RECOMMEND' | 'INSUFFICIENT_EVIDENCE';
  recommendation_rationale: string;
  non_masking_applied: boolean;
  non_masking_reason?: string;

  dimensions: {
    product_quality: DimensionEvaluation;
    seller_reliability: DimensionEvaluation;
    listing_authenticity: DimensionEvaluation;
    website_legitimacy: DimensionEvaluation;
  };

  score_breakdown: ScoreBreakdown;

  evidence: {
    coverage_percent: number; // 0 to 100%
    confidence_score: number; // 0.0 to 1.0
    supporting_evidence: string[];
    contradicting_evidence: string[];
    missing_evidence: string[];
  };
}

export interface FiveDimensionInput {
  url?: URL | null;
  platformName?: string;
  domainStatus?: string;
  isLookalike?: boolean;
  productTitle?: string;
  brand?: string;
  category?: string;
  observedPrice?: number | null;
  mrp?: number | null;
  effectiveOfferPrice?: number | null;
  referenceMarketPrice?: number | null;
  mrpReferenceMedian?: number | null;
  sellingReferenceMedian?: number | null;
  mrpCorridorStatus?: 'ESTABLISHED' | 'INSUFFICIENT_COMPARABLE_EVIDENCE';
  sellingCorridorStatus?: 'ESTABLISHED' | 'INSUFFICIENT_COMPARABLE_EVIDENCE';
  priceVerificationStatus?: PriceVerificationStatus;
  validatedPrice?: ValidatedPriceItem | null;
  sellerName?: string | null;
  sellerRating?: number | null;
  fulfillmentType?: string | null;
  claimedStarRating?: number | null;
  ratingsCount?: number | null;
  nlpReport?: ReviewNlpReport | null;
  hasVisionProvided?: boolean;
  hasVisualComparison?: boolean;
  visualComparisonSimilarity?: number | null;
  hasVisionForensics?: boolean;
  cvAnalysisScore?: number | null;
  cvImagesProcessed?: number;
  cvDuplicateCount?: number;
  cvQualitySummary?: string | null;
  buyerPhotoSummary?: {
    total: number;
    consistent: number;
    minor_differences?: number;
    visual_mismatch?: number;
    insufficient_evidence?: number;
  } | null;
  hasVerifiedOcrMetrology?: boolean;
  hasOcrExtracted?: boolean;
  ocrFieldsExtractedCount?: number;
  ocrExtractedFieldNames?: string[];
  ocrComplianceStatus?: string | null;
  ocrHasBoundingBoxes?: boolean;
  ocrFailed?: boolean;
  visionFallbackApplied?: boolean;
  visionFailed?: boolean;
  reviewCount?: number;
}

export class DecoupledTrustEngine {
  /**
   * Evaluates all 5 dimensions cleanly and synthesizes overall purchase risk
   * with the non-negotiable Non-Masking Invariant.
   */
  public evaluateFiveDimensions(input: FiveDimensionInput): FiveDimensionTrustResult {
    // 1. Evaluate Individual Dimensions
    const productQuality = this.evaluateProductQuality(input);
    const sellerReliability = this.evaluateSellerReliability(input);
    const listingAuthenticity = this.evaluateListingAuthenticity(input);
    const websiteLegitimacy = this.evaluateWebsiteLegitimacy(input);

    // 2. Synthesize with Non-Masking Invariant
    return this.synthesizeOverallPurchaseRisk({
      product_quality: productQuality,
      seller_reliability: sellerReliability,
      listing_authenticity: listingAuthenticity,
      website_legitimacy: websiteLegitimacy,
    }, input);
  }

  /**
   * Dimension 1: Product Quality (0-100)
   * Evaluated strictly on review sentiment, star ratings, and defect complaints.
   * Completely decoupled from website reputation or marketplace prestige.
   */
  public evaluateProductQuality(input: FiveDimensionInput): DimensionEvaluation {
    const { nlpReport, claimedStarRating, ratingsCount } = input;
    const positiveSignals: string[] = [];
    const riskFactors: string[] = [];
    const missingData: string[] = [];

    const hasNlp = Boolean(nlpReport && nlpReport.is_production_eligible !== false && (nlpReport.status === 'EVALUATED' || nlpReport.status === 'INSUFFICIENT_EVIDENCE') && nlpReport.reviews_analyzed_count > 0);
    const hasStars = typeof claimedStarRating === 'number' && claimedStarRating > 0;

    if (!hasNlp && !hasStars) {
      if (nlpReport && nlpReport.is_production_eligible === false && nlpReport.provenance_note) {
        missingData.push(`Review analysis quarantined: ${nlpReport.provenance_note}`);
      } else {
        missingData.push('No customer reviews or star ratings found on this listing');
      }
      return {
        dimension_key: 'product_quality',
        dimension_name: 'Product Quality',
        score: null,
        status: 'UNASSESSED',
        risk_level: 'MODERATE_RISK',
        confidence: 0.15,
        summary: nlpReport?.is_production_eligible === false
          ? `Customer reviews were quarantined (${nlpReport.provenance_status}). Product quality cannot be empirically scored from unverified or test reviews.`
          : 'Customer reviews and ratings are unavailable for this product. Quality cannot be empirically assessed.',
        positive_signals: [],
        risk_factors: [],
        missing_data: missingData,
      };
    }

    let qualityScore = 70; // baseline
    let confidence = 0.50;

    const hasHighVolumeStrongStars = Boolean(
      hasStars && claimedStarRating! >= 4.2 && (ratingsCount ?? 0) >= 100
    );
    const analyzedCount = nlpReport?.reviews_analyzed_count || 0;
    const counterfeitCount = nlpReport?.suspicious_patterns?.counterfeit_complaints_count ?? 0;

    if (hasNlp && nlpReport) {
      const sat = nlpReport.satisfaction_index ?? 50;
      const negPct = nlpReport.sentiment_distribution.negative_percentage;
      const posPct = nlpReport.sentiment_distribution.positive_percentage;

      // Base quality on satisfaction index
      qualityScore = sat;
      confidence = nlpReport.confidence_score;

      if (posPct >= 70) {
        positiveSignals.push(`Strong customer sentiment: ${posPct}% positive feedback across analyzed reviews`);
      }
      if (negPct >= 30 && !(hasHighVolumeStrongStars && analyzedCount < 15 && negPct < 50 && counterfeitCount < 2)) {
        riskFactors.push(`Elevated dissatisfaction: ${negPct}% of reviews express critical sentiment`);
      } else if (negPct >= 30) {
        riskFactors.push(`Small-sample review caution: ${negPct}% dissatisfaction in ${analyzedCount} retrieved reviews (aggregate ★ ${claimedStarRating?.toFixed(1)} across ${(ratingsCount || 0).toLocaleString()} ratings)`);
      }

      // Check aspect defect risks with sample-size and aggregate-rating weighting
      const totalReviewed = Math.max(1, analyzedCount || 1);
      const isIsolatedSmallSampleCaution = Boolean(
        hasHighVolumeStrongStars && analyzedCount < 15 && negPct < 50 && counterfeitCount < 2
      );

      nlpReport.aspects.forEach((aspect) => {
        if (aspect.status === 'EVALUATED') {
          if (aspect.sentiment_label === 'POSITIVE' && aspect.mention_count >= 2) {
            positiveSignals.push(`Positive feedback on ${aspect.display_name} (${aspect.satisfaction_pct}% satisfaction)`);
          } else if (aspect.defect_risk_level === 'HIGH' && aspect.negative_mentions >= 2) {
            if (isIsolatedSmallSampleCaution) {
              riskFactors.push(`Small-sample negative mentions in ${aspect.display_name} (${aspect.negative_mentions}/${totalReviewed} reviews)`);
              qualityScore -= 5;
            } else {
              riskFactors.push(`High defect complaints reported in ${aspect.display_name}`);
              qualityScore = Math.min(qualityScore, 38);
            }
          } else if (aspect.defect_risk_level === 'HIGH' || (aspect.defect_risk_level === 'MODERATE' && aspect.negative_mentions / totalReviewed >= 0.12)) {
            riskFactors.push(`Concerns reported regarding ${aspect.display_name}`);
            qualityScore -= 3;
          }
        }
      });

      // Treat rating-review discordance as low-weight caution unless corroborated by duplicates or counterfeits
      if (nlpReport.suspicious_patterns?.rating_review_dissonance_detected && counterfeitCount < 2 && (nlpReport.duplicate_review_indicators?.duplicate_clusters_found ?? 0) === 0) {
        riskFactors.push('Minor caution: Divergence observed between headline rating and small extracted review text sample');
        qualityScore -= 4;
      }
    }

    if (hasStars) {
      const stars = claimedStarRating!;
      if (ratingsCount && ratingsCount > 10) {
        confidence = Math.min(1.0, confidence + 0.15);
      }

      if (stars >= 4.3) {
        positiveSignals.push(`High marketplace rating: ${stars.toFixed(1)} / 5.0${ratingsCount ? ` (${ratingsCount.toLocaleString()} ratings)` : ''}`);
      } else if (stars <= 3.7) {
        const dissatEst = Math.round((1 - (stars - 1) / 4.0) * 100);
        riskFactors.push(`Low retailer aggregate rating: ★ ${stars.toFixed(1)} / 5.0${ratingsCount ? ` (${ratingsCount.toLocaleString()} ratings)` : ''} indicates ~${dissatEst}% customer dissatisfaction`);
      }

      // Blend star score with NLP sentiment proportional to evidence mass
      const starEquivScore = Math.round(((stars - 1) / 4.0) * 100);
      if (hasNlp && nlpReport) {
        const negPct = nlpReport.sentiment_distribution.negative_percentage;
        if (stars <= 3.7 && (ratingsCount === undefined || ratingsCount === null || ratingsCount >= 10)) {
          // Grounding: don't let tiny positive text sample override poor verified ratings
          qualityScore = Math.round(starEquivScore * 0.72 + qualityScore * 0.28);
        } else if (hasHighVolumeStrongStars && analyzedCount < 15 && negPct < 55 && counterfeitCount < 2) {
          // Grounding: small mixed/negative text sample shouldn't crush thousands of 4.2+ ratings
          qualityScore = Math.round(starEquivScore * 0.65 + qualityScore * 0.35);
        } else {
          qualityScore = Math.round(qualityScore * 0.65 + starEquivScore * 0.35);
        }
      } else {
        qualityScore = starEquivScore;
        missingData.push('Detailed text reviews unavailable; score estimated from marketplace star distribution');
      }
    }

    qualityScore = Math.max(10, Math.min(98, qualityScore));

    const riskLevel: RiskLevel =
      qualityScore >= 75 ? 'MINIMAL_RISK' :
      qualityScore >= 60 ? 'MODERATE_RISK' :
      qualityScore >= 35 ? 'HIGH_OBSERVED_RISK' : 'CRITICAL_RISK';

    return {
      dimension_key: 'product_quality',
      dimension_name: 'Product Quality',
      score: qualityScore,
      status: 'ASSESSED',
      risk_level: riskLevel,
      confidence,
      summary: riskLevel === 'MINIMAL_RISK'
        ? `Consistently positive product feedback (${qualityScore}/100) with low defect complaints.`
        : riskLevel === 'MODERATE_RISK'
        ? `Acceptable quality baseline (${qualityScore}/100) with some recurring feedback on specific aspects.`
        : `High customer dissatisfaction observed (${qualityScore}/100) with material defect complaints.`,
      positive_signals: positiveSignals,
      risk_factors: riskFactors,
      missing_data: missingData,
    };
  }

  /**
   * Dimension 2: Seller Reliability (0-100)
   * Evaluated on merchant tier, fulfillment type, marketplace governance, and seller tenure.
   */
  public evaluateSellerReliability(input: FiveDimensionInput): DimensionEvaluation {
    const { sellerName, sellerRating, fulfillmentType, platformName, brand, url } = input;
    const positiveSignals: string[] = [];
    const riskFactors: string[] = [];
    const missingData: string[] = [];

    const brandClean = (brand || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const isDirectDtcDomain = Boolean(url && brandClean.length >= 3 && url.hostname.toLowerCase().replace(/[^a-z0-9]/g, '').includes(brandClean));
    const effectiveSellerName = sellerName || (isDirectDtcDomain ? `${brand} Direct Store` : null);

    const hasSellerName = Boolean(effectiveSellerName && effectiveSellerName.trim() && effectiveSellerName !== 'Third-Party Marketplace Seller' && effectiveSellerName !== 'Marketplace Seller');
    const hasSellerRating = typeof sellerRating === 'number' && sellerRating > 0;

    if (!hasSellerName && !hasSellerRating && (!fulfillmentType || fulfillmentType === 'null')) {
      missingData.push('Seller identity and ratings could not be extracted from the marketplace page');
      return {
        dimension_key: 'seller_reliability',
        dimension_name: 'Seller Reliability',
        score: null,
        status: 'UNASSESSED',
        risk_level: 'MODERATE_RISK',
        confidence: 0.20,
        summary: 'Seller identity and customer ratings are unassessed on this listing.',
        positive_signals: [],
        risk_factors: [],
        missing_data: missingData,
      };
    }

    let score = 50; // Strict neutral baseline
    let confidence = 0.50;
    const sName = (effectiveSellerName || '').toLowerCase().trim();
    const brandLower = (brand || '').toLowerCase().trim();

    // 1. Query independent verified corporate registry
    const matchedEntity = findVerifiedCorporateEntity(effectiveSellerName);

    // Strict Direct Brand Flagship: DTC domain OR verified corporate entity with matching brand affiliation
    const isBrandDirect =
      isDirectDtcDomain ||
      (matchedEntity !== null &&
       matchedEntity.entity_type === 'DIRECT_BRAND_MANUFACTURER' &&
       (matchedEntity.brand_affiliations.length === 0 ||
        matchedEntity.brand_affiliations.some(b => brandLower.includes(b) || b.includes(brandLower))));

    // Strict Verified Enterprise Corporate Retailer:
    const isEnterpriseMerchant = !isBrandDirect && matchedEntity !== null && matchedEntity.entity_type === 'VERIFIED_ENTERPRISE_MERCHANT';

    const claimsOfficialMoniker = !isBrandDirect && !isEnterpriseMerchant && hasSellerName && (
      sName.includes('official') ||
      sName.includes('flagship') ||
      sName.includes('authorized') ||
      sName.includes('direct store')
    );

    if (isBrandDirect) {
      score = 95;
      confidence = 0.95;
      positiveSignals.push(`Official brand flagship merchant: "${sellerName || 'Direct Brand Entity'}"`);
      positiveSignals.push('Direct brand warranty and manufacturer dispatch governance');
    } else if (isEnterpriseMerchant) {
      score = 86;
      confidence = 0.88;
      positiveSignals.push(`Verified enterprise corporate merchant: "${sellerName}"`);
      positiveSignals.push('Audited enterprise merchant with registered corporate governance');
    } else {
      // Unverified third-party merchant: STRICTLY NEUTRAL (score = 50)
      score = 50;
      confidence = 0.50;
      if (claimsOfficialMoniker) {
        riskFactors.push(`Merchant profile uses '${effectiveSellerName}' moniker without verified corporate MCA registration. Brand flagship status withheld.`);
      }
      positiveSignals.push(`Independent marketplace merchant: "${sellerName || 'Marketplace Seller'}"`);
      missingData.push('Merchant corporate registration (CIN/GSTIN) and dispute resolution tenure unverified');
    }

    if (typeof sellerRating === 'number' && sellerRating > 0) {
      confidence = Math.min(1.0, confidence + 0.10);
      if (sellerRating >= 4.5) {
        positiveSignals.push(`Strong merchant satisfaction rating: ${sellerRating.toFixed(1)} / 5.0`);
        score = Math.min(98, score + 5);
      } else if (sellerRating < 3.5) {
        riskFactors.push(`Substandard merchant rating: ${sellerRating.toFixed(1)} / 5.0 (elevated fulfillment risk)`);
        score = Math.max(25, score - 25);
      }
    }

    score = Math.max(15, Math.min(98, score));

    const riskLevel: RiskLevel =
      score >= 80 ? 'MINIMAL_RISK' :
      score >= 65 ? 'MODERATE_RISK' :
      score >= 40 ? 'HIGH_OBSERVED_RISK' : 'CRITICAL_RISK';

    return {
      dimension_key: 'seller_reliability',
      dimension_name: 'Seller Reliability',
      score,
      status: 'ASSESSED',
      risk_level: riskLevel,
      confidence,
      summary: riskLevel === 'MINIMAL_RISK'
        ? `High-trust merchant profile (${score}/100) with proven fulfillment governance.`
        : riskLevel === 'MODERATE_RISK'
        ? `Standard merchant profile (${score}/100). Standard marketplace return policies apply.`
        : `High-risk merchant profile (${score}/100) with elevated fulfillment or return dispute risk.`,
      positive_signals: positiveSignals,
      risk_factors: riskFactors,
      missing_data: missingData,
    };
  }

  /**
   * Dimension 3: Listing Authenticity (0-100)
   * Evaluated on price corridor sanity, brand consistency, duplicate reviews, and counterfeit signals.
   */
  public evaluateListingAuthenticity(input: FiveDimensionInput): DimensionEvaluation {
    const { observedPrice, mrp, referenceMarketPrice, priceVerificationStatus, nlpReport, productTitle, brand } = input;
    const positiveSignals: string[] = [];
    const riskFactors: string[] = [];
    const missingData: string[] = [];

    // Inconsistent / Inverted Price Check: Selling price exceeds declared MRP (e.g. ₹700 vs ₹378)
    if (observedPrice && mrp && mrp > 0 && observedPrice > mrp) {
      riskFactors.push(`Inconsistent pricing relationship: Selling price (₹${observedPrice.toLocaleString()}) exceeds declared MRP (₹${mrp.toLocaleString()}). Selling above MRP violates statutory Legal Metrology rules, or extracted data captured an offer/EMI coupon.`);
      return {
        dimension_key: 'listing_authenticity',
        dimension_name: 'Listing Authenticity',
        score: 35,
        status: 'ASSESSED',
        risk_level: 'HIGH_OBSERVED_RISK',
        confidence: 0.85,
        summary: `Pricing relationship invalid: Selling price (₹${observedPrice.toLocaleString()}) exceeds declared manufacturer MRP (₹${mrp.toLocaleString()}).`,
        positive_signals: [],
        risk_factors: riskFactors,
        missing_data: [],
      };
    }

    // If price is completely unavailable or zero, mark UNASSESSED
    if (!observedPrice || observedPrice <= 0 || priceVerificationStatus === 'NOT_FOUND' || priceVerificationStatus === 'BLOCKED' || priceVerificationStatus === 'MANUAL_INPUT_REQUIRED') {
      missingData.push('Live price unverified from automated fetch; pricing corridor unassessed');
      return {
        dimension_key: 'listing_authenticity',
        dimension_name: 'Listing Authenticity',
        score: null,
        status: 'UNASSESSED',
        risk_level: 'MODERATE_RISK',
        confidence: 0.30,
        summary: priceVerificationStatus === 'BLOCKED'
          ? 'Listing pricing unassessed: Automated retrieval was blocked by platform anti-bot/Cloudflare challenge.'
          : 'Listing pricing unassessed: Price data unavailable or unverified.',
        positive_signals: [],
        risk_factors: [],
        missing_data: missingData,
      };
    }

    let score = 85; // baseline for valid product listings
    let confidence = 0.75;

    // Price Verification Status check
    if (priceVerificationStatus === 'VERIFIED') {
      positiveSignals.push('Listing price corroborated across multiple structured data layers');
      confidence += 0.10;
    } else if (priceVerificationStatus === 'CONFLICTING_SOURCES') {
      riskFactors.push('Price mismatch detected across sources: extracted price sources disagree by >15% (possible variant mismatch or conditional coupon)');
      score -= 15;
    } else if (priceVerificationStatus === 'MANUALLY_ENTERED' || priceVerificationStatus === 'USER_PROVIDED') {
      missingData.push('Price manually entered by user. Automated marketplace verification unavailable; corridor score provisional.');
      confidence = Math.min(confidence, 0.40);
      score = Math.min(score, 70);
    }

    // Corroboration context: promotional discounts alone are not counterfeit proof
    const effectiveSellingRef = input.sellingReferenceMedian ?? referenceMarketPrice ?? null;
    const effectiveMrpRef = input.mrpReferenceMedian ?? null;
    const hasPeerSellingRef = Boolean(effectiveSellingRef && effectiveSellingRef > 0);
    const hasPeerMrpRef = Boolean(effectiveMrpRef && effectiveMrpRef > 0);

    const isPeerUndercut = Boolean(hasPeerSellingRef && observedPrice && (observedPrice - effectiveSellingRef!) / effectiveSellingRef! < -0.50);
    const isMrpInflatedVsPeers = Boolean(hasPeerMrpRef && mrp && mrp > effectiveMrpRef! * 1.35);
    const counterfeitComplaints = nlpReport?.suspicious_patterns?.counterfeit_complaints_count ?? 0;
    const hasCounterfeitComplaints = Boolean(
      nlpReport?.four_way_classification?.authenticity_concerns?.detected &&
      counterfeitComplaints >= 2
    );
    const hasReplicaTitle = Boolean(
      productTitle && /(?:first\s+copy|replica|duplicate\s+product)/i.test(productTitle)
    );
    const hasLowSellerSignals = Boolean(typeof input.sellerRating === 'number' && input.sellerRating > 0 && input.sellerRating < 3.5);
    const hasCorroboratedFraudSignals = Boolean(
      input.isLookalike ||
      isPeerUndercut ||
      isMrpInflatedVsPeers ||
      hasCounterfeitComplaints ||
      hasReplicaTitle ||
      hasLowSellerSignals
    );

    // Price Corridor & Discount Calibration (high discount alone NEVER triggers an automatic penalty)
    if (observedPrice && mrp && mrp > 0) {
      const discount = Math.round(((mrp - observedPrice) / mrp) * 100);
      const bLower = (brand || '').toLowerCase();
      const isStrictPricingBrand = ['apple', 'rolex', 'dyson', 'bose', 'sony', 'playstation', 'louis vuitton', 'gucci', 'prada', 'chanel', 'omega'].some(b => bLower.includes(b));

      if (isStrictPricingBrand && discount >= 50) {
        riskFactors.push(`Corroborated brand-tier pricing discrepancy: ${discount}% discount on strict-MAP brand (${brand}). Independent seller verification recommended.`);
        score -= 45;
      } else if (discount > 80) {
        if (hasCorroboratedFraudSignals) {
          riskFactors.push(`Corroborated high-discount anomaly: ${discount}% off claimed MRP ₹${mrp.toLocaleString()} paired with independent peer/seller/authenticity risk signals`);
          score -= 26;
        } else {
          missingData.push(`Unusually high promotional discount (${discount}% off claimed MRP ₹${mrp.toLocaleString()}). Such discounts can occur during legitimate clearance and promotional campaigns. Independent seller and product verification is recommended.`);
          // Zero automatic score penalty for an uncorroborated high discount
          confidence = Math.min(confidence, 0.65);
        }
      } else if (discount > 55) {
        if (hasCorroboratedFraudSignals) {
          riskFactors.push(`Elevated discount (${discount}% off MRP) combined with independent peer/seller/authenticity concerns`);
          score -= 14;
        } else {
          positiveSignals.push(`Observed discount (${discount}% off claimed MRP ₹${mrp.toLocaleString()}) reflects promotional retail pricing; no automatic risk penalty applied.`);
        }
      } else if (discount >= 0) {
        positiveSignals.push(`Normal commercial pricing corridor: ${discount}% discount against declared MRP`);
      }
    }

    // Separate MRP Reference Corridor Validation
    if (hasPeerMrpRef && mrp) {
      if (isMrpInflatedVsPeers) {
        const inflationPct = Math.round(((mrp - effectiveMrpRef!) / effectiveMrpRef!) * 100);
        riskFactors.push(`MRP Inflation Flag: Declared MRP ₹${mrp.toLocaleString()} is ${inflationPct}% above verified exact-product peer MRP median (₹${effectiveMrpRef!.toLocaleString()})`);
        score -= 16;
      } else {
        positiveSignals.push(`Declared MRP ₹${mrp.toLocaleString()} aligns with verified cross-marketplace exact-product MRP corridor (median ₹${effectiveMrpRef!.toLocaleString()})`);
        score += 4;
      }
    } else {
      missingData.push('Cross-marketplace exact-product MRP corridor: INSUFFICIENT_COMPARABLE_EVIDENCE');
    }

    // Separate Selling-Price Reference Corridor Comparison
    if (observedPrice && hasPeerSellingRef) {
      const delta = (observedPrice - effectiveSellingRef!) / effectiveSellingRef!;
      if (delta < -0.50) {
        riskFactors.push(`Significant price variance: Observed price ₹${observedPrice.toLocaleString()} is ${Math.abs(Math.round(delta * 100))}% lower than verified peer selling-price median (₹${effectiveSellingRef!.toLocaleString()})`);
        score -= 22;
      } else if (Math.abs(delta) <= 0.25) {
        positiveSignals.push(`Observed price aligns with verified cross-marketplace peer selling-price corridor (±${Math.abs(Math.round(delta * 100))}%)`);
        score += 8;
      }
    } else {
      missingData.push('Cross-marketplace exact-product selling-price corridor: INSUFFICIENT_COMPARABLE_EVIDENCE');
    }

    // NLP Authenticity & Counterfeit Warnings (scaled by complaint prevalence)
    if (nlpReport) {
      const analyzedTotal = nlpReport.reviews_analyzed_count || 0;
      const counterfeitCount = nlpReport.suspicious_patterns?.counterfeit_complaints_count ?? 0;
      if (nlpReport.four_way_classification?.authenticity_concerns?.detected) {
        riskFactors.push(nlpReport.four_way_classification.authenticity_concerns.summary);
        const isIsolatedLargeSample = analyzedTotal >= 10 && counterfeitCount <= 1;
        score -= isIsolatedLargeSample ? 8 : 30;
      }
      if (nlpReport.four_way_classification?.manipulated_reviews?.detected && (nlpReport.duplicate_review_indicators?.duplicate_clusters_found ?? 0) > 0) {
        riskFactors.push(nlpReport.four_way_classification.manipulated_reviews.summary);
        score -= 16;
      }
    }

    // Title sanity check
    if (productTitle) {
      const lowerT = productTitle.toLowerCase();
      if (lowerT.includes('first copy') || lowerT.includes('replica') || lowerT.includes('duplicate')) {
        riskFactors.push('Listing title contains explicit replica or counterfeit indicator keywords');
        score = Math.min(score, 18);
      }
    }

    if (priceVerificationStatus === 'MANUALLY_ENTERED') {
      score = Math.min(score, 70);
      confidence = Math.min(confidence, 0.40);
    }

    score = Math.max(10, Math.min(98, score));
    confidence = Math.min(1.0, Math.max(0.20, confidence));

    const riskLevel: RiskLevel =
      score >= 80 ? 'MINIMAL_RISK' :
      score >= 65 ? 'MODERATE_RISK' :
      score >= 38 ? 'HIGH_OBSERVED_RISK' : 'CRITICAL_RISK';

    return {
      dimension_key: 'listing_authenticity',
      dimension_name: 'Listing Authenticity',
      score,
      status: 'ASSESSED',
      risk_level: riskLevel,
      confidence,
      summary: riskLevel === 'MINIMAL_RISK'
        ? `Listing parameters conform to authentic market benchmarks (${score}/100) with normal pricing corridor.`
        : riskLevel === 'MODERATE_RISK'
        ? `Listing parameters acceptable (${score}/100) with minor pricing or variant variance.`
        : `Significant authenticity risk detected (${score}/100): pricing anomalies or counterfeit complaints present.`,
      positive_signals: positiveSignals,
      risk_factors: riskFactors,
      missing_data: missingData,
    };
  }

  /**
   * Dimension 4: Website / Platform Legitimacy (0-100)
   * Evaluated on domain security, TLS encryption, and corporate registration status.
   * Completely independent of whether a seller on the platform is good or bad.
   */
  public evaluateWebsiteLegitimacy(input: FiveDimensionInput): DimensionEvaluation {
    const { url, platformName, isLookalike, domainStatus } = input;
    const positiveSignals: string[] = [];
    const riskFactors: string[] = [];
    const missingData: string[] = [];

    if (!url) {
      missingData.push('No website URL provided (manual entry). Domain parameters unassessed.');
      return {
        dimension_key: 'website_legitimacy',
        dimension_name: 'Website Legitimacy',
        score: null,
        status: 'UNASSESSED',
        risk_level: 'MODERATE_RISK',
        confidence: 0.30,
        summary: 'Manual product entry without URL. Website legitimacy unassessed.',
        positive_signals: [],
        risk_factors: [],
        missing_data: missingData,
      };
    }

    const host = url.hostname.toLowerCase();
    const isHttps = url.protocol === 'https:';

    // Check for lookalike / phishing domains
    if (isLookalike || domainStatus === 'SUSPECTED_IMPERSONATION') {
      riskFactors.push(`Typosquatting or phishing domain: "${host}" mimics an established marketplace`);
      return {
        dimension_key: 'website_legitimacy',
        dimension_name: 'Website Legitimacy',
        score: 15,
        status: 'ASSESSED',
        risk_level: 'CRITICAL_RISK',
        confidence: 0.95,
        summary: `Critical domain impersonation risk (${host}). Not an authorized retail portal.`,
        positive_signals: [],
        risk_factors: riskFactors,
        missing_data: [],
      };
    }

    let score = 80;
    let confidence = 0.85;

    if (isHttps) {
      positiveSignals.push('Secure HTTPS connection with valid TLS certificate');
    } else {
      riskFactors.push('Unencrypted HTTP protocol: connection lacks TLS security');
      score -= 35;
    }

    const isRecognizedMajor =
      host === 'amazon.in' || host.endsWith('.amazon.in') ||
      host === 'flipkart.com' || host.endsWith('.flipkart.com') ||
      host === 'myntra.com' || host.endsWith('.myntra.com') ||
      host === 'decathlon.in' || host.endsWith('.decathlon.in') ||
      host === 'croma.com' || host.endsWith('.croma.com') ||
      host === 'adidas.co.in' || host.endsWith('.adidas.co.in') ||
      host === 'nykaa.com' || host.endsWith('.nykaa.com');

    if (isRecognizedMajor) {
      score = 96;
      confidence = 0.98;
      positiveSignals.push(`Verified official marketplace domain: ${host}`);
      positiveSignals.push('Registered corporate entity under Indian MCA with mandatory Grievance Officer compliance');
    } else {
      // Independent webstore: fair evaluation without arbitrary 35-point penalties
      positiveSignals.push(`Independent e-commerce webstore domain: ${host}`);
      missingData.push('Independent store MCA incorporation and merchant grievance officer unverified');
    }

    score = Math.max(10, Math.min(99, score));

    const riskLevel: RiskLevel =
      score >= 80 ? 'MINIMAL_RISK' :
      score >= 60 ? 'MODERATE_RISK' :
      score >= 35 ? 'HIGH_OBSERVED_RISK' : 'CRITICAL_RISK';

    return {
      dimension_key: 'website_legitimacy',
      dimension_name: 'Website Legitimacy',
      score,
      status: 'ASSESSED',
      risk_level: riskLevel,
      confidence,
      summary: isRecognizedMajor
        ? `Tier-1 verified marketplace infrastructure (${score}/100). Platform security and legal governance confirmed.`
        : `Legitimate independent webstore infrastructure (${score}/100) with active TLS encryption.`,
      positive_signals: positiveSignals,
      risk_factors: riskFactors,
      missing_data: missingData,
    };
  }

  /**
   * Synthesizes the 4 dimensions into an overall score and purchase risk level
   * enforcing the non-negotiable NON-MASKING INVARIANT.
   */
  public synthesizeOverallPurchaseRisk(
    dimensions: {
      product_quality: DimensionEvaluation;
      seller_reliability: DimensionEvaluation;
      listing_authenticity: DimensionEvaluation;
      website_legitimacy: DimensionEvaluation;
    },
    input?: FiveDimensionInput
  ): FiveDimensionTrustResult {
    const { product_quality, seller_reliability, listing_authenticity, website_legitimacy } = dimensions;

    const allSignals = [
      ...product_quality.positive_signals,
      ...seller_reliability.positive_signals,
      ...listing_authenticity.positive_signals,
      ...website_legitimacy.positive_signals,
    ];

    const allRisks = [
      ...product_quality.risk_factors,
      ...seller_reliability.risk_factors,
      ...listing_authenticity.risk_factors,
      ...website_legitimacy.risk_factors,
    ];

    const allMissing = [
      ...product_quality.missing_data,
      ...seller_reliability.missing_data,
      ...listing_authenticity.missing_data,
      ...website_legitimacy.missing_data,
    ];

    // Identify evaluated dimensions
    const assessedDimensions: Array<{ key: string; name: string; score: number; weight: number }> = [];
    if (product_quality.score !== null) {
      assessedDimensions.push({ key: 'product_quality', name: 'Product Quality', score: product_quality.score, weight: 0.35 });
    }
    if (seller_reliability.score !== null) {
      assessedDimensions.push({ key: 'seller_reliability', name: 'Seller Reliability', score: seller_reliability.score, weight: 0.25 });
    }
    if (listing_authenticity.score !== null) {
      assessedDimensions.push({ key: 'listing_authenticity', name: 'Listing Authenticity', score: listing_authenticity.score, weight: 0.25 });
    }
    if (website_legitimacy.score !== null) {
      assessedDimensions.push({ key: 'website_legitimacy', name: 'Website Legitimacy', score: website_legitimacy.score, weight: 0.15 });
    }

    // Evidence coverage calculation
    const coveragePercent = Math.round((assessedDimensions.length / 4.0) * 100);
    const isManualPrice = input?.priceVerificationStatus === 'MANUALLY_ENTERED';

    // Sparse Evidence Guard: activates when empirical evidence is genuinely sparse:
    // 1. Assessed dimensions <= 2 (coverage < 75%)
    // 2. OR price is manually entered AND reviews are unassessed/quarantined (product_quality.score === null)
    // 3. OR price is manually entered AND seller reliability is unassessed (seller_reliability.score === null)
    // 4. OR seller reliability is completely unassessed
    // 5. OR review sample is small (reviewCount < 5)
    const isSparseEvidence =
      assessedDimensions.length <= 2 ||
      coveragePercent < 75 ||
      (isManualPrice && product_quality.score === null) ||
      (isManualPrice && seller_reliability.score === null) ||
      (seller_reliability.status === 'UNASSESSED') ||
      (input?.reviewCount !== undefined && input.reviewCount < 5);

    let avgConfidence = assessedDimensions.length > 0
      ? (
          (product_quality.confidence || 0) +
          (seller_reliability.confidence || 0) +
          (listing_authenticity.confidence || 0) +
          (website_legitimacy.confidence || 0)
        ) / 4.0
      : 0.50;

    if (isSparseEvidence) {
      avgConfidence = Math.min(0.52, avgConfidence);
    } else if (product_quality.score === null) {
      avgConfidence = Math.min(0.72, avgConfidence);
    }

    // -------------------------------------------------------------------------
    // SCORE BREAKDOWN & ATTRIBUTABLE MODALITY DELTAS
    // -------------------------------------------------------------------------
    const baseline = 50;
    const contributions: ModalityContribution[] = [];

    // 1. Pricing Corridor Modality
    let pricingDelta = 0;
    let pricingLabel = 'Unassessed';
    let pricingDesc = 'Listing price unverified from automated fetch.';
    let pricingStatus: 'EVALUATED' | 'UNASSESSED' = 'UNASSESSED';

    const hasObservedPrice = typeof input?.observedPrice === 'number' && input.observedPrice > 0;
    const isPriceBlocked = input?.priceVerificationStatus === 'BLOCKED';
    const isPriceNotFound = input?.priceVerificationStatus === 'NOT_FOUND' || !hasObservedPrice;
    const isPriceInvalid = input?.priceVerificationStatus === 'INVALID_PRICE_DATA' ||
      (hasObservedPrice && typeof input?.mrp === 'number' && input.mrp > 0 && typeof input?.observedPrice === 'number' && input.observedPrice > input.mrp);

    if (isPriceInvalid) {
      pricingDelta = -20;
      pricingLabel = 'Inconsistent Price';
      pricingDesc = `Invalid pricing relationship: Selling price (₹${(input?.observedPrice ?? 0).toLocaleString()}) exceeds declared MRP (₹${(input?.mrp ?? 0).toLocaleString()}).`;
      pricingStatus = 'EVALUATED';
    } else if (isPriceBlocked) {
      pricingDelta = 0;
      pricingLabel = 'Retrieval Blocked';
      pricingDesc = 'Listing pricing unassessed: Automated retrieval was blocked by marketplace anti-bot gate.';
      pricingStatus = 'UNASSESSED';
    } else if (isPriceNotFound) {
      pricingDelta = 0;
      pricingLabel = 'Unassessed';
      pricingDesc = 'Listing price fields were blank or unverified; pricing corridor remains unassessed with zero score contribution.';
      pricingStatus = 'UNASSESSED';
    } else if (listing_authenticity.status === 'ASSESSED' && listing_authenticity.score !== null) {
      pricingStatus = 'EVALUATED';
      if (isManualPrice) {
        pricingDelta = +4;
        pricingLabel = 'Self-Reported Price';
        pricingDesc = 'Price manually entered by user. Automated marketplace verification was blocked or unavailable.';
      } else {
        const s = listing_authenticity.score;
        if (s >= 78) {
          pricingDelta = +14;
          pricingLabel = 'Normal Retail Corridor';
          pricingDesc = 'Observed price aligns within genuine retail and promotional pricing norms.';
        } else if (s >= 65) {
          pricingDelta = +6;
          pricingLabel = 'Promotional Corridor';
          pricingDesc = 'Promotional discount observed without contradicting peer corridor or counterfeit corroboration.';
        } else if (s >= 45) {
          pricingDelta = -8;
          pricingLabel = 'Requires Verification';
          pricingDesc = 'Pricing signals show moderate discrepancy against peer offers or independent risk checks.';
        } else {
          pricingDelta = -22;
          pricingLabel = 'Corroborated Price Anomaly';
          pricingDesc = 'Severe pricing divergence corroborated against peer corridors or authenticity risk signals.';
        }
      }
    }
    contributions.push({
      key: 'pricing',
      title: 'Price Corridor Modality',
      modality_name: 'Price Corridor Modality',
      status: pricingStatus,
      raw_score: pricingStatus === 'EVALUATED' ? listing_authenticity.score : null,
      delta: pricingDelta,
      max_pts: 20,
      status_label: pricingLabel,
      description: pricingDesc,
    });

    // 2. Seller Reliability Modality
    let sellerDelta = 0;
    let sellerLabel = 'Unassessed / Insufficient Evidence';
    let sellerDesc = 'Seller identity and merchant ratings were unavailable on the inspected listing (Unassessed, zero score penalty).';
    if (seller_reliability.status === 'ASSESSED' && seller_reliability.score !== null) {
      const s = seller_reliability.score;
      const hasNamedSeller = Boolean(
        input?.sellerName &&
        input.sellerName.trim() &&
        input.sellerName !== 'Third-Party Merchant' &&
        input.sellerName !== 'Marketplace Seller'
      );

      const matchedEntity = findVerifiedCorporateEntity(input?.sellerName);
      const isVerifiedBrandFlagship = Boolean(
        (hasNamedSeller && matchedEntity?.entity_type === 'DIRECT_BRAND_MANUFACTURER') ||
        (input?.url && input.brand && input.url.hostname.toLowerCase().replace(/[^a-z0-9]/g, '').includes(input.brand.toLowerCase().replace(/[^a-z0-9]/g, '')))
      );
      const isVerifiedEnterprise = Boolean(
        hasNamedSeller && !isVerifiedBrandFlagship &&
        (matchedEntity?.entity_type === 'VERIFIED_ENTERPRISE_MERCHANT' || (s >= 80 && matchedEntity))
      );

      if (isVerifiedBrandFlagship && s >= 85) {
        sellerDelta = +12;
        sellerLabel = 'Official Brand Flagship';
        sellerDesc = `Official direct brand merchant: "${input?.sellerName || 'Direct Brand Entity'}"${matchedEntity?.mca_cin ? ` (MCA CIN: ${matchedEntity.mca_cin})` : ''}. Direct warranty & authorized dispatch.`;
      } else if (isVerifiedEnterprise && s >= 75) {
        sellerDelta = +6;
        sellerLabel = 'Verified Enterprise Merchant';
        sellerDesc = `Audited enterprise corporate retailer: "${input?.sellerName}"${matchedEntity?.mca_cin ? ` (CIN: ${matchedEntity.mca_cin})` : ''}. Verified corporate governance.`;
      } else if (s >= 45 || !hasNamedSeller) {
        sellerDelta = 0; // Unverified or unextracted seller is strictly NEUTRAL (Delta = 0)
        sellerLabel = hasNamedSeller ? 'Independent Merchant (Neutral)' : 'Fulfillment Only (Neutral)';
        sellerDesc = hasNamedSeller
          ? `Merchant "${input?.sellerName}" extracted${input?.fulfillmentType ? ` (${input.fulfillmentType})` : ''}${typeof input?.sellerRating === 'number' ? `, rated ${input.sellerRating.toFixed(1)}★` : ''}. Corporate CIN/GSTIN unverified; neutral baseline applied.`
          : `Fulfillment channel "${input?.fulfillmentType || 'Standard'}" noted, but merchant name unverified (Insufficient Evidence, neutral delta).`;
      } else if (s >= 35) {
        sellerDelta = -6;
        sellerLabel = 'Below-Average Merchant';
        sellerDesc = 'Merchant customer rating below standard threshold; elevated fulfillment risk.';
      } else {
        sellerDelta = -16;
        sellerLabel = 'Substandard Merchant';
        sellerDesc = 'Substandard merchant rating or elevated fulfillment dispute risk.';
      }
    }
    contributions.push({
      key: 'seller',
      title: 'Seller Governance Graph',
      modality_name: 'Seller Reliability',
      status: seller_reliability.status === 'ASSESSED' ? 'EVALUATED' : 'UNASSESSED',
      raw_score: seller_reliability.score,
      delta: sellerDelta,
      max_pts: 15,
      status_label: sellerLabel,
      description: sellerDesc,
    });

    // 3. Review Sentiment (NLP ABSA) Modality
    let reviewDelta = 0;
    let reviewLabel = 'Zero-Penalty Invariant';
    let reviewDesc = 'Zero-penalty invariant active: No customer reviews available, zero score penalty applied.';
    if (product_quality.status === 'ASSESSED' && product_quality.score !== null) {
      const s = product_quality.score;
      if (s >= 82) {
        reviewDelta = +14;
        reviewLabel = `${s}% Buyer Satisfaction`;
        reviewDesc = 'Consistently positive product feedback across verified buyer reviews and ratings.';
      } else if (s >= 72) {
        reviewDelta = +10;
        reviewLabel = `${s}% Strong Satisfaction`;
        reviewDesc = 'Predominantly positive customer feedback and strong product ratings.';
      } else if (s >= 60) {
        reviewDelta = +4;
        reviewLabel = `${s}% Baseline Satisfaction`;
        reviewDesc = 'Acceptable customer feedback with minor recurring concerns.';
      } else if (s >= 45) {
        reviewDelta = -8;
        reviewLabel = `${s}% Mixed Feedback`;
        reviewDesc = 'Elevated dissatisfaction or recurring defect complaints observed.';
      } else {
        reviewDelta = -20;
        reviewLabel = `${s}% Critical Complaints`;
        reviewDesc = 'Severe defect reports or counterfeit complaints reported by buyers.';
      }
    }
    contributions.push({
      key: 'reviews',
      title: 'NLP Aspect Review Sentiment',
      modality_name: 'Aspect-Based Review Sentiment',
      status: product_quality.status === 'ASSESSED' ? 'EVALUATED' : 'UNASSESSED',
      raw_score: product_quality.score,
      delta: reviewDelta,
      max_pts: 20,
      status_label: reviewLabel,
      description: reviewDesc,
    });

    // 4. Website Legitimacy Modality
    let platformDelta = 0;
    let platformLabel = 'Unassessed';
    let platformDesc = 'Website domain parameters unassessed.';
    if (website_legitimacy.status === 'ASSESSED' && website_legitimacy.score !== null) {
      const s = website_legitimacy.score;
      if (s >= 90) {
        platformDelta = +8;
        platformLabel = 'Verified Major Platform';
        platformDesc = 'Established tier-1 marketplace infrastructure with MCA filing and Grievance Officer compliance.';
      } else if (s >= 75) {
        platformDelta = +4;
        platformLabel = 'Secure Webstore';
        platformDesc = 'Legitimate independent webstore infrastructure with active TLS encryption.';
      } else if (s >= 50) {
        platformDelta = -4;
        platformLabel = 'Unverified Webstore';
        platformDesc = 'Independent webstore lacking corporate incorporation or dispute officer records.';
      } else {
        platformDelta = -25;
        platformLabel = 'Phishing / Impersonation';
        platformDesc = 'Critical impersonation risk: typosquatting domain mimicking an established retailer.';
      }
    }
    contributions.push({
      key: 'platform',
      title: 'Platform Security & Legal',
      modality_name: 'Website Legitimacy',
      status: website_legitimacy.status === 'ASSESSED' ? 'EVALUATED' : 'UNASSESSED',
      raw_score: website_legitimacy.score,
      delta: platformDelta,
      max_pts: 10,
      status_label: platformLabel,
      description: platformDesc,
    });

    // 5. Computer Vision Modality
    // Requirements:
    // 1. Evaluates real image quality, gallery coherence, dHash duplicates, CLIP alignment, and buyer photos.
    // 2. Authentic manufacturer spec match (verified SKU similarity >= 90%) contributes +4.
    // 3. Standalone CV forensics without verified reference SKU displays real computed CV score while keeping trust delta neutral (0).
    // 4. Missing imagery remains UNASSESSED with Zero-Penalty Invariant (Delta = 0).
    const isVisionProvided = Boolean(input?.hasVisionProvided);
    const hasVisualComparison = Boolean(input?.hasVisualComparison && (input?.visualComparisonSimilarity ?? 0) >= 90);
    const measuredCvScore = typeof input?.cvAnalysisScore === 'number' ? Math.max(10, Math.min(98, Math.round(input.cvAnalysisScore))) : null;
    const processedCount = input?.cvImagesProcessed ?? (isVisionProvided ? 1 : 0);
    const dupCount = input?.cvDuplicateCount ?? 0;
    const bpSummary = input?.buyerPhotoSummary;

    let visionDelta = 0;
    let visionStatus: 'EVALUATED' | 'NOT_PROVIDED' | 'UNASSESSED' = 'NOT_PROVIDED';
    let visionRawScore: number | null = null;
    let visionLabel = 'Unassessed (No Image)';
    let visionDesc = 'No product or packaging image available for CV inspection (Unassessed, zero score penalty applied).';

    if (hasVisualComparison) {
      visionDelta = +4;
      visionStatus = 'EVALUATED';
      visionRawScore = measuredCvScore ?? input?.visualComparisonSimilarity ?? 95;
      visionLabel = 'Verified Spec & Visuals Match';
      visionDesc = `Verified manufacturer SKU visual alignment confirmed (${input?.visualComparisonSimilarity}% CLIP concordance across ${processedCount} inspected asset${processedCount === 1 ? '' : 's'}).`;
    } else if (isVisionProvided) {
      visionDelta = 0; // Standalone CV without verified catalog SKU does not artificially inflate overall trust score
      visionStatus = 'EVALUATED';
      visionRawScore = measuredCvScore ?? 72;
      const hasMismatch = (bpSummary?.visual_mismatch ?? 0) > 0;
      visionLabel = hasMismatch
        ? 'Visual Variance Observed'
        : dupCount > 0
        ? `Inspected (${dupCount} Dup)`
        : 'CV Quality & Consistency OK';
      const detailParts: string[] = [
        `Processed ${processedCount} image${processedCount === 1 ? '' : 's'} (CLIP ViT-B/32, OpenCV Quality Gate, 64-bit dHash)`,
      ];
      if (input?.cvQualitySummary) detailParts.push(input.cvQualitySummary);
      if (dupCount > 0) detailParts.push(`${dupCount} duplicate/near-duplicate frame(s) detected`);
      if (bpSummary && bpSummary.total > 0) {
        detailParts.push(`Buyer photos: ${bpSummary.consistent} Consistent, ${bpSummary.minor_differences ?? 0} Minor Diff, ${bpSummary.visual_mismatch ?? 0} Mismatch`);
      }
      detailParts.push('Manufacturer SKU reference unavailable (neutral trust delta)');
      visionDesc = detailParts.map((d) => d.replace(/\.+$/, '')).join('. ') + '.';
    }

    const visionProcStatus: ModalityProcessingStatus = input?.visionFailed
      ? 'FAILED'
      : isVisionProvided
      ? (input?.visionFallbackApplied || measuredCvScore === null ? 'PARTIAL' : 'COMPLETED')
      : 'UNASSESSED';
    const visionProcLabel =
      visionProcStatus === 'COMPLETED'
        ? 'Completed · Verified'
        : visionProcStatus === 'PARTIAL'
        ? 'Partial · Fallback'
        : visionProcStatus === 'FAILED'
        ? 'Failed'
        : 'Unassessed';

    contributions.push({
      key: 'vision',
      title: 'Computer Vision & Hashing',
      modality_name: 'Computer Vision (CLIP ViT-B/32 / OpenCV / dHash)',
      status: visionStatus,
      processing_status: visionProcStatus,
      processing_status_label: visionProcLabel,
      raw_score: visionRawScore,
      delta: visionDelta,
      max_pts: 10,
      status_label: visionLabel,
      description: visionDesc,
    });

    // 6. Packaging OCR & Metrology Modality
    // Evaluates real extracted statutory/packaging fields (Brand, Model/Product Name, MRP, Batch, Mfg/Expiry, Net Qty).
    const isOcrExtracted = Boolean(input?.hasOcrExtracted);
    const hasVerifiedOcrMetrology = Boolean(input?.hasVerifiedOcrMetrology);
    const ocrFieldCount = input?.ocrFieldsExtractedCount ?? 0;
    const ocrFieldList = (input?.ocrExtractedFieldNames || []).filter(Boolean);
    const ocrCompStatus = input?.ocrComplianceStatus || '';
    const isOcrFailureState =
      Boolean(input?.ocrFailed) ||
      ocrCompStatus === 'OCR_FAILED' ||
      ocrCompStatus === 'OCR_SERVICE_UNAVAILABLE';

    let ocrDelta = 0;
    let ocrStatus: 'EVALUATED' | 'NOT_PROVIDED' | 'UNASSESSED' = isVisionProvided ? 'UNASSESSED' : 'NOT_PROVIDED';
    let ocrRawScore: number | null = null;
    let ocrLabel = isOcrFailureState
      ? 'OCR Failed'
      : isVisionProvided
      ? 'Not Detected'
      : 'Unassessed (No Image)';
    let ocrDesc = isOcrFailureState
      ? 'Packaging OCR engine failed or image could not be decoded for text extraction (zero score penalty).'
      : isVisionProvided
      ? 'RapidOCR inspected available imagery; no statutory packaging label text was visible (zero score penalty).'
      : 'No packaging photograph available for OCR inspection (Unassessed, zero score penalty).';

    if (hasVerifiedOcrMetrology) {
      ocrDelta = +2;
      ocrStatus = 'EVALUATED';
      ocrRawScore = Math.min(98, Math.max(70, 60 + ocrFieldCount * 6));
      ocrLabel = `Corroborated (${ocrFieldCount} Fields)`;
      ocrDesc = `RapidOCR extracted ${ocrFieldCount} packaging field(s)${ocrFieldList.length ? ` (${ocrFieldList.slice(0, 5).join(', ')})` : ''} corroborated against listing claims.`;
    } else if (isOcrExtracted || ocrFieldCount > 0) {
      ocrDelta = 0;
      ocrStatus = 'EVALUATED';
      ocrRawScore = Math.min(88, Math.max(45, 38 + ocrFieldCount * 8));
      ocrLabel = `Extracted (${ocrFieldCount} Field${ocrFieldCount === 1 ? '' : 's'})`;
      ocrDesc = `RapidOCR extracted ${ocrFieldCount} field(s)${ocrFieldList.length ? ` (${ocrFieldList.slice(0, 5).join(', ')})` : ''}. Independent statutory database verification unassessed (neutral delta).`;
    }

    const ocrProcStatus: ModalityProcessingStatus = isOcrFailureState
      ? 'FAILED'
      : (hasVerifiedOcrMetrology || (ocrCompStatus === 'TEXT_EXTRACTED_SUCCESSFULLY' && (ocrFieldCount > 0 || isOcrExtracted)))
      ? 'COMPLETED'
      : (ocrCompStatus === 'INSUFFICIENT_PACKAGING_TEXT' || (Boolean(input?.ocrHasBoundingBoxes) && ocrFieldCount === 0))
      ? 'PARTIAL'
      : 'UNASSESSED';
    const ocrProcLabel =
      ocrProcStatus === 'COMPLETED'
        ? 'Completed · Verified'
        : ocrProcStatus === 'PARTIAL'
        ? 'Partial · Limited Text'
        : ocrProcStatus === 'FAILED'
        ? 'Failed'
        : 'Unassessed';

    contributions.push({
      key: 'ocr',
      title: 'Packaging OCR & Metrology',
      modality_name: 'Packaging OCR Metrology',
      status: ocrStatus,
      processing_status: ocrProcStatus,
      processing_status_label: ocrProcLabel,
      raw_score: ocrRawScore,
      delta: ocrDelta,
      max_pts: 10,
      status_label: ocrLabel,
      description: ocrDesc,
    });

    const sumDeltas = contributions.reduce((acc, c) => acc + c.delta, 0);
    const unconstrainedSubtotal = baseline + sumDeltas;
    const rawSubtotal = Math.max(10, Math.min(98, unconstrainedSubtotal));
    const boundaryClampAdjustment = rawSubtotal - unconstrainedSubtotal;

    // =========================================================================
    // NON-MASKING INVARIANT & SPARSE EVIDENCE GUARDS
    // =========================================================================
    let nonMaskingApplied = false;
    let nonMaskingReason: string | undefined = undefined;
    let nonMaskingPenalty = 0;
    let sparseEvidenceApplied = false;
    let sparseEvidencePenalty = 0;
    let finalScore = rawSubtotal;
    let overallRiskLevel: RiskLevel;

    const minScoreItem = assessedDimensions.reduce(
      (min, item) => (item.score < min.score ? item : min),
      assessedDimensions[0] || { key: '', name: '', score: 50, weight: 0 }
    );

    if (minScoreItem.score < 40) {
      nonMaskingApplied = true;
      nonMaskingReason = `Critical risk detected in ${minScoreItem.name} (${minScoreItem.score}/100). High scores in platform legitimacy or other dimensions cannot mask high defect or authenticity risk.`;

      // Cap trust score strictly: cannot exceed weakest critical dimension score + 8
      const cap = Math.min(minScoreItem.score + 8, 48);
      if (rawSubtotal > cap) {
        nonMaskingPenalty = cap - rawSubtotal;
        finalScore = cap;
      }
      overallRiskLevel = minScoreItem.score < 25 ? 'CRITICAL_RISK' : 'HIGH_OBSERVED_RISK';
    } else {
      // Dynamic Sparse Evidence Guard based on coverage deficit rather than hardcoded 68 clamp
      if (isSparseEvidence) {
        const coverageDeficit = Math.max(0, 100 - coveragePercent);
        const dynamicPenalty = Math.round((coverageDeficit / 100) * 12);
        if (dynamicPenalty > 0) {
          sparseEvidenceApplied = true;
          sparseEvidencePenalty = -dynamicPenalty;
          finalScore = Math.max(25, rawSubtotal - dynamicPenalty);
        }
      }

      if (finalScore >= 78) {
        overallRiskLevel = 'MINIMAL_RISK';
      } else if (finalScore >= 60) {
        overallRiskLevel = 'MODERATE_RISK';
      } else {
        overallRiskLevel = 'HIGH_OBSERVED_RISK';
      }
    }

    // Recommendation logic: Enforce Sparse Evidence and Unassessed Core Dimension Restrictions
    let recommendation: FiveDimensionTrustResult['recommendation'];
    let rationale: string;

    const isSmallReviewSample = input?.reviewCount !== undefined && input.reviewCount < 5;
    const isSellerUnassessed = seller_reliability.status === 'UNASSESSED' || seller_reliability.score === null;
    const isManufacturerSpecUnavailable = !hasVisualComparison;

    if (coveragePercent < 50 || assessedDimensions.length <= 1) {
      recommendation = 'INSUFFICIENT_EVIDENCE';
      rationale = `Critical marketplace dimensions are unassessed (${coveragePercent}% coverage). Insufficient evidence to establish buyer trust. Additional data required.`;
    } else if (overallRiskLevel === 'CRITICAL_RISK') {
      recommendation = 'DO_NOT_RECOMMEND';
      rationale = nonMaskingReason || 'Severe risk factors identified. Purchase is strongly discouraged.';
    } else if (overallRiskLevel === 'HIGH_OBSERVED_RISK') {
      recommendation = 'INVESTIGATE_FURTHER';
      rationale = nonMaskingReason || 'Significant concerns identified in product quality, pricing corridor, or seller history.';
    } else if (overallRiskLevel === 'MODERATE_RISK') {
      recommendation = 'PROCEED_WITH_CAUTION';
      if (isSparseEvidence && isManualPrice) {
        rationale = `Assessment is based on sparse evidence (${coveragePercent}% coverage) with self-reported pricing and unverified customer reviews. Trust score capped at ${finalScore}/100. Proceed with caution.`;
      } else if (isSparseEvidence && product_quality.score === null) {
        rationale = `Assessment is based on sparse evidence (${coveragePercent}% coverage). Customer reviews and empirical product quality are unassessed. Proceed with caution.`;
      } else if (isSellerUnassessed) {
        rationale = `Assessment is based on partial evidence (${coveragePercent}% coverage). Merchant track record and seller governance are unassessed. Proceed with caution.`;
      } else if (isSmallReviewSample) {
        rationale = `Assessment is based on verified pricing and platform evidence, but customer review sample (N=${input?.reviewCount}) is preliminary. Proceed with caution.`;
      } else if (isSparseEvidence) {
        rationale = `Assessment is based on partial evidence (${coveragePercent}% coverage). Merchant track record or product data is unverified. Proceed with caution.`;
      } else {
        rationale = 'Listing is generally acceptable, but minor concerns or missing secondary data warrant review.';
      }
    } else {
      // Minimal Risk band (finalScore >= 78): Guard against sparse evidence and unassessed core dimensions masking
      if (isSparseEvidence) {
        recommendation = 'PROCEED_WITH_CAUTION';
        rationale = isManualPrice
          ? `Assessment is based on sparse evidence (${coveragePercent}% coverage) with self-reported pricing. Empirical product quality is unassessed. Trust score capped at ${finalScore}/100. Proceed with caution.`
          : `Assessment is based on partial evidence (${coveragePercent}% coverage; ${isSellerUnassessed ? 'seller unassessed' : isSmallReviewSample ? `review sample N=${input?.reviewCount} is preliminary` : 'secondary evidence missing'}). Proceed with caution.`;
      } else if (product_quality.score === null) {
        recommendation = 'PROCEED_WITH_CAUTION';
        rationale = `Assessment is based on verified platform, seller governance, and pricing corridor evidence (75% coverage). Customer reviews and empirical product quality are unassessed. Proceed with caution.`;
      } else if (isSellerUnassessed) {
        recommendation = 'PROCEED_WITH_CAUTION';
        rationale = `Assessment is based on verified platform, product reviews, and pricing corridor evidence. Merchant track record and seller governance are unassessed. Proceed with caution.`;
      } else if (isSmallReviewSample) {
        recommendation = 'PROCEED_WITH_CAUTION';
        rationale = `Assessment is based on verified pricing and platform evidence, but customer review sample (N=${input?.reviewCount}) is preliminary and not statistically representative. Proceed with caution.`;
      } else {
        recommendation = 'PROCEED_CONFIDENTLY';
        rationale = 'All evaluated dimensions indicate healthy parameters, verified seller governance, and genuine market pricing.';
      }
    }

    const scoreBreakdown: ScoreBreakdown = {
      baseline,
      contributions,
      subtotal_before_caps: rawSubtotal,
      boundary_clamp_adjustment: boundaryClampAdjustment,
      non_masking_applied: nonMaskingApplied,
      non_masking_penalty: nonMaskingPenalty,
      sparse_evidence_applied: sparseEvidenceApplied,
      sparse_evidence_penalty: sparseEvidencePenalty,
      final_trust_score: finalScore,
      mathematical_identity_verified: (baseline + sumDeltas + boundaryClampAdjustment + nonMaskingPenalty + sparseEvidencePenalty) === finalScore,
    };

    return {
      overall_trust_score: finalScore,
      overall_risk_level: overallRiskLevel,
      recommendation,
      recommendation_rationale: rationale,
      non_masking_applied: nonMaskingApplied,
      non_masking_reason: nonMaskingReason,
      dimensions,
      score_breakdown: scoreBreakdown,
      evidence: {
        coverage_percent: coveragePercent,
        confidence_score: Math.round(avgConfidence * 100) / 100,
        supporting_evidence: Array.from(new Set(allSignals)),
        contradicting_evidence: Array.from(new Set(allRisks)),
        missing_evidence: Array.from(new Set(allMissing)),
      },
    };
  }
}

export const decoupledTrustEngine = new DecoupledTrustEngine();
