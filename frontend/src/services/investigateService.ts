import { apiClient } from './apiClient';
import { ApiResponse } from '../types/catalog';

export interface StructuredAspectItem {
  key: string;
  display_name: string;
  sentiment_score: number | null;
  satisfaction_pct: number | null;
  mention_count: number;
  positive_mentions: number;
  negative_mentions: number;
  sentiment_label: string;
  defect_risk_level: string;
  status: 'EVALUATED' | 'NO_DATA';
  top_complaints: string[];
  top_praises: string[];
}

export interface RadarSignalItem {
  modality: string;
  listing_score: number | null;
  genuine_benchmark: number;
  status: 'EVALUATED' | 'NOT_PROVIDED' | 'NOT_EVALUATED' | 'PROCESSING_FAILED';
}

export interface ModalityCoverageItem {
  name: string;
  status: 'EVALUATED' | 'NOT_PROVIDED' | 'NOT_EVALUATED' | 'PROCESSING_FAILED';
  note: string;
}

export interface WebsiteTrustAssessment {
  domain: string;
  is_https: boolean;
  trust_tier: string;
  trust_score: number;
  organization_identity: string;
  registered_entity: string;
  grievance_officer_available: boolean;
  return_policy_status: string;
  payment_security_indicator: string;
  supporting_evidence: string[];
  concerning_signals: string[];
  unavailable_checks: string[];
  explanation: string;
}

export interface ExactMarketplaceOffer {
  marketplace: string;
  seller_name: string;
  price_inr: number;
  mrp_inr: number;
  discount_percent: number;
  listing_url: string;
  in_stock: boolean;
  is_cheapest: boolean;
  retrieval_provenance: string;
  retrieval_timestamp: string;
}

export interface CompetingProductAlternative {
  product_id: string;
  title: string;
  brand: string;
  category: string;
  product_type?: string;
  hierarchy_level?: string;
  hierarchy_label?: string;
  observed_price_inr: number;
  mrp_inr: number;
  marketplace: string;
  trust_score_estimate: number;
  key_advantage: string;
  trade_off: string;
  retrieval_provenance: string;
}

export type RiskLevel = 'MINIMAL_RISK' | 'MODERATE_RISK' | 'HIGH_OBSERVED_RISK' | 'CRITICAL_RISK';

export interface DimensionEvaluation {
  dimension_key: 'product_quality' | 'seller_reliability' | 'listing_authenticity' | 'website_legitimacy';
  dimension_name: string;
  score: number | null;
  status: 'ASSESSED' | 'UNASSESSED';
  risk_level: RiskLevel;
  confidence: number;
  summary: string;
  positive_signals: string[];
  risk_factors: string[];
  missing_data: string[];
}

export interface ModalityContribution {
  key: 'pricing' | 'seller' | 'reviews' | 'vision' | 'ocr' | 'platform';
  title: string;
  modality_name: string;
  status: 'EVALUATED' | 'NOT_PROVIDED' | 'UNASSESSED';
  processing_status?: 'COMPLETED' | 'PARTIAL' | 'UNASSESSED' | 'FAILED';
  processing_status_label?: string;
  raw_score: number | null;
  delta: number;
  max_pts: number;
  status_label: string;
  description: string;
}

export interface ScoreBreakdown {
  baseline: number;
  contributions: ModalityContribution[];
  subtotal_before_caps: number;
  boundary_clamp_adjustment?: number;
  non_masking_applied: boolean;
  non_masking_penalty: number;
  sparse_evidence_applied: boolean;
  sparse_evidence_penalty: number;
  final_trust_score: number;
  mathematical_identity_verified: boolean;
}

export interface FiveDimensionTrustResult {
  overall_trust_score: number;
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
  score_breakdown?: ScoreBreakdown;
  evidence: {
    coverage_percent: number;
    confidence_score: number;
    supporting_evidence: string[];
    contradicting_evidence: string[];
    missing_evidence: string[];
  };
}

export interface ImageComparisonPair {
  target_index: number;
  target_image_url?: string | null;
  target_source?: string | null;
  rating?: number | null;
  review_snippet?: string | null;
  verified_purchase?: boolean | null;
  best_listing_index: number | null;
  best_listing_image_url?: string | null;
  best_listing_blur_score?: number | null;
  clip_similarity: number | null;
  structural_similarity?: number | null;
  palette_color_diff?: number | null;
  foreground_color_diff: number | null;
  foreground_chroma_diff?: number | null;
  foreground_reliable: boolean;
  color_status: 'ASSESSED' | 'UNASSESSED' | string;
  target_blur_score?: number | null;
  verdict: 'Consistent' | 'Minor Differences' | 'Visual Mismatch' | 'Insufficient Evidence' | 'CONSISTENT' | 'DIFFERENT' | 'CANNOT TELL' | string;
  reason: string;
}

export interface ListingVsBuyerPhotosResult {
  status: 'ASSESSED' | 'UNASSESSED' | string;
  pairs: ImageComparisonPair[];
  summary: {
    total: number;
    consistent: number;
    minor_differences?: number;
    visual_mismatch?: number;
    insufficient_evidence?: number;
    different: number;
    cannot_tell: number;
  };
  listing_images?: Array<{ image_url: string; source?: string; sha256?: string }>;
  buyer_images?: Array<{
    image_url: string;
    source?: string;
    rating?: number | null;
    review_snippet?: string | null;
    verified_purchase?: boolean | null;
    verdict?: string;
    reason?: string;
    sha256?: string;
  }>;
  listing_images_retrieved_count?: number;
  buyer_images_retrieved_count?: number;
  failed_listing_urls_count?: number;
  failed_buyer_urls_count?: number;
  skipped_duplicate_or_listing_count?: number;
  thresholds_status: string;
  zero_penalty_applied: boolean;
  note?: string;
}

export interface ProductIntelligenceReport {
  investigation_id: string;
  timestamp: string;
  summary: {
    title: string;
    brand: string;
    category: string;
    marketplace: string;
    overall_risk_tier: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
    overall_trust_score: number;
    buying_suitability_score: number;
    suitability_category: string;
    verdict_headline: string;
    provenance: string;
  };
  five_dimension_trust?: FiveDimensionTrustResult;
  section_1_overview: {
    title: string;
    brand: string;
    category: string;
    sku_identifier: string;
    marketplace: string;
    listing_url: string;
    observed_price_inr: number | null;
    claimed_mrp_inr: number | null;
    discount_percentage: number | null;
    effective_offer_price_inr?: number | null;
    reference_market_price?: any | null;
    price_evidence?: any[];
    primary_image_url: string | null;
    canonical_url?: string;
    slug_identity_conflict?: string;
    description?: string | null;
    model_number?: string | null;
    net_quantity?: string | null;
    manufacturer?: string | null;
    country_of_origin?: string | null;
    specifications: Record<string, string>;
    retrieval_timestamp: string;
    provenance: string;
    status_note: string;
  };
  section_2_website_trust: WebsiteTrustAssessment;
  section_3_seller_trust: {
    seller_name: string | null;
    seller_tier: string;
    verification_status?: 'VERIFIED' | 'PARTIALLY_VERIFIED' | 'UNVERIFIED' | 'INSUFFICIENT_EVIDENCE' | 'FAILED';
    seller_trust_score: number;
    risk_tier: string;
    fulfillment_channel: string | null;
    fulfillment_risk: string;
    rating_summary: {
      average_rating: number | null;
      total_ratings_estimate: string;
      is_rating_satisfactory: boolean;
    };
    pricing_integrity: {
      is_steep_discount_anomaly: boolean;
      discount_percentage: number | null;
      observed_price_inr: number | null;
      claimed_mrp_inr: number | null;
      category_corridor_status: string;
      anomaly_explanation: string;
    };
    governance_signals?: string[];
    missing_information?: string[];
    supporting_evidence: string[];
    concerning_signals: string[];
    explanation: string;
  };
  section_4_multimodal_evidence: {
    risk_tier: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
    trust_score: number;
    confidence_score: number;
    zero_penalty_invariant_applied: boolean;
    radar_signals: RadarSignalItem[];
    modality_coverage: ModalityCoverageItem[];
    defect_matrix: Array<{
      title: string;
      severity: string;
      description: string;
    }>;
  };
  section_5_review_intelligence: {
    overall_sentiment_score: number | null;
    satisfaction_index: number | null;
    aspects: StructuredAspectItem[];
    rating_review_dissonance_detected: boolean;
    positive_themes: string[];
    negative_themes: string[];
    complaints: string[];
    published_review_count?: number | null;
    published_ratings_count?: number | null;
    published_written_reviews_count?: number | null;
    claimed_star_rating?: number | null;
    retrieved_review_count?: number;
    reviews_retrieved?: number;
    reviews_analyzed_count: number;
    unique_reviews_count?: number;
    unique_validated_reviews?: number;
    sample_size_warning?: string | null;
    reviews_discovered?: number;
    reviews_validated?: number;
    reviews_eligible?: number;
    reviews_quarantined?: number;
    duplicate_reviews_count?: number;
    lifecycle_status?: 'NOT_STARTED' | 'FETCHING_REVIEWS' | 'VALIDATING_REVIEWS' | 'ANALYZING' | 'COMPLETED' | 'PARTIAL' | 'NO_REVIEWS_FOUND' | 'BLOCKED' | 'QUARANTINED' | 'FAILED';
    retrieval_provenance?: string;
    analysis_method?: string;
    neural_model_status?: {
      model: string;
      weights_present: boolean;
      supervised_heads_trained: boolean;
      active_in_production: boolean;
      note: string;
    };
    limitations?: string[];
    duplicate_review_indicators?: {
      duplicate_clusters_found: number;
      duplicate_reviews_count: number;
      is_suspicious_clustering: boolean;
    };
    suspicious_patterns?: {
      rating_review_dissonance_detected: boolean;
      dissonant_reviews_count: number;
      generic_reviews_count: number;
      counterfeit_complaints_count: number;
      detailed_observations: string[];
    };
    provenance_status?: string;
    is_production_eligible?: boolean;
    provenance_note?: string;
    sentiment_distribution?: {
      positive_percentage: number;
      neutral_percentage: number;
      negative_percentage: number;
      mixed_percentage: number;
    };
    sample_reviews: Array<{
      rating?: number;
      review_title?: string;
      review_text: string;
      reviewer_name?: string;
      date?: string;
      verified_purchase?: boolean;
      variant_label?: string;
      sentiment?: string;
    }>;
    status: 'EVALUATED' | 'NO_REVIEWS' | 'TEST_DATA_EXCLUDED' | 'UNVERIFIED_EXCLUDED' | 'NO_REVIEWS_FOUND' | 'BLOCKED' | 'PARTIAL';
  };
  section_6_visual_packaging: {
    evaluation_state: 'NOT_PROVIDED' | 'NOT_EVALUATED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
    image_uploaded: boolean;
    resolution_tier: string;
    dimensions: string;
    laplacian_blur_score: number | null;
    is_sharp: boolean | null;
    quality_status: string;
    white_background_detected: boolean | null;
    packaging_ocr: {
      compliance_status: string;
      detected_text: string | null;
      detected_mrp: string | null;
      brand_name?: string | null;
      product_name?: string | null;
      net_quantity: string | null;
      batch_code: string | null;
      mfg_date?: string | null;
      expiry_date?: string | null;
      sku_or_model?: string | null;
      barcode_findings?: BarcodeFindings | null;
    };
    zero_shot_vision: {
      status: string;
      predicted_category: string | null;
      category_confidence: number | null;
      predicted_brand: string | null;
      predicted_model?: string | null;
      brand_confidence: number | null;
      matched_reference_brand?: string | null;
      matched_reference_model?: string | null;
      visual_similarity_score?: number | null;
      identity_verification_status?: string;
      title_consistency_match: boolean | null;
    };
    modality_status_note: string;
    images_processed_count?: number;
    gallery_coherence_score?: number | null;
    duplicate_images_count?: number;
    near_duplicate_images_count?: number;
    cv_analysis_score?: number | null;
    listing_image_sources?: Array<{
      image_url: string | null;
      source: string;
      width?: number | null;
      height?: number | null;
      blur_score?: number | null;
      gate_status?: string | null;
      dhash?: string | null;
    }>;
    input_provenance_summary?: {
      url_images_count: number;
      uploaded_images_count: number;
      buyer_images_count: number;
    };
    image_comparison?: {
      listing_image_url: string | null;
      reference_image_url: string | null;
      reference_image_available?: boolean;
      reference_source?: string | null;
      reference_source_url?: string | null;
      reference_authority?: string | null;
      reference_image_hash?: string | null;
      reference_product_identity?: string | null;
      matched_reference_brand?: string | null;
      matched_reference_model?: string | null;
      predicted_brand?: string | null;
      predicted_model?: string | null;
      predicted_category?: string | null;
      identity_verification_status?: string;
      visual_similarity_score: number | null;
      visual_match_verdict: string;
      logo_alignment_pct: number | null;
      material_finish_pct: number | null;
      packaging_conformity_pct: number | null;
      concordance_notes: string[];
      catalog_spec_id?: string;
      perceptual_hash_dhash?: string;
    };
    neural_vision_provenance?: {
      model_type: string;
      model_version: string;
      execution_time_ms: number;
      inference_status: string;
      fallback_applied: boolean;
      fallback_reason?: string;
      reference_sku: string | null;
      reference_image_sha256: string | null;
      cosine_similarity_score: number | null;
      confidence_type?: string;
      heuristic_decision_confidence?: number;
      calibration_status?: string;
      model_confidence: number;
      counterfeit_probability: number | null;
      evidence_provenance: string;
      verdict?: string;
    };
    listing_vs_buyer_photos?: ListingVsBuyerPhotosResult | null;
  };
  section_7_price_comparison: {
    price_corridor_analysis: {
      listing_price: number;
      claimed_mrp: number;
      corridor_min: number;
      corridor_median: number;
      corridor_max: number;
      fake_threshold: number;
      is_anomalous: boolean;
      status: 'MULTIPLE_VERIFIED_OFFERS' | 'SINGLE_OFFER_ONLY';
    };
    exact_offers: ExactMarketplaceOffer[];
    cheapest_offer?: ExactMarketplaceOffer;
    price_dispersion_inr: number;
    data_provenance_note: string;
  };
  section_8_competing_products: {
    status: 'ALTERNATIVES_FOUND' | 'NO_ALTERNATIVES_FOUND';
    alternatives: CompetingProductAlternative[];
    comparison_summary: string;
    search_context: {
      category_searched: string;
      normalized_categories: string[];
      price_min_inr: number;
      price_max_inr: number;
      sources_checked: string;
      total_candidates_found: number;
      explanation: string;
    };
  };
  section_9_buying_recommendation: {
    overall_suitability_score: number;
    recommendation_tier: string;
    verdict_title: string;
    summary_reasoning: string;
    dimension_scores: {
      specification_match: number;
      review_quality_and_satisfaction: number;
      price_competitiveness: number;
      feature_to_price_value: number;
    };
    reasons_to_consider: string[];
    reasons_for_caution: string[];
    explicit_trust_warning: string | null;
    doorstep_verification_checklist: string[];
  };
  report_html: string;
}

export interface PipelineInvestigationPayload {
  url?: string;
  image_base64?: string;
  buyer_review_images?: string[];
  product_title?: string;
  brand?: string;
  category?: string;
  observed_price_inr?: number;
  mrp_inr?: number;
  marketplace?: string;
  seller_name?: string;
  fulfillment_type?: string;
  specifications?: Record<string, string>;
  reviews?: string[];
}

export interface UrlResolutionResult {
  catalogue_match: boolean;
  is_live_scraped: boolean;
  recognized_platform: string | null;
  extracted_identifier: string | null;
  canonical_product_id?: string;
  product?: {
    canonical_product_id: string;
    title: string;
    brand_id: string;
    category: string;
    platform_id: string;
    platform_name: string;
    observed_price_inr: number | null;
    mrp_inr: number | null;
    listing_url: string;
  };
  links?: {
    trust_assessment: string;
    evidence: string;
    report: string;
  };
  message?: string;
}

export interface ImageQualityGate {
  gate_status: 'PASS' | 'WARN' | 'FAIL' | 'UNASSESSED' | string;
  blur_score_fixed_800: number | null;
  blur_eval_width: number | null;
  blur_status: 'PASS' | 'WARN' | 'FAIL' | 'UNASSESSED' | string;
  glare_pct: number | null;
  glare_hotspot_count: number | null;
  glare_status: 'PASS' | 'WARN' | 'FAIL' | 'UNASSESSED' | string;
  resolution_min_side_px: number | null;
  resolution_status: 'PASS' | 'WARN' | 'FAIL' | 'UNASSESSED' | string;
  issues: string[];
  retake_advice: string[];
  thresholds_status?: string;
}

export interface ImageQualityFindings {
  status?: 'ASSESSED' | 'UNASSESSED' | string;
  blur_score: number | null;
  is_sharp?: boolean | null;
  mean_brightness: number | null;
  contrast_std: number | null;
  background_luminance?: number | null;
  resolution_tier: string;
  quality_status?: string;
  is_suitable_for_inference?: boolean;
  is_white_background: boolean | null;
  transparency_detected?: boolean;
  quality_gate?: ImageQualityGate | null;
}

export interface OcrBoundingLine {
  line_id?: string;
  text: string;
  confidence: number;
  bbox: [number, number, number, number];
  polygon?: number[][];
  norm_bbox?: [number, number, number, number];
  norm_polygon?: number[][];
  script_detected?: string;
}

export interface ListingPackagingConflicts {
  mrp_status: 'MATCH' | 'MISMATCH_LOWER_PACK_MRP' | 'MISMATCH_HIGHER_PACK_MRP' | 'AMBIGUOUS_OCR_MRP' | 'UNVERIFIABLE';
  mrp_matches_listing_claimed_mrp: boolean | null;
  observed_price_exceeds_printed_mrp: boolean | null;
  mrp_high_confidence?: boolean;
  mrp_read_confidence?: number | null;
  net_quantity_status: 'MATCH' | 'MISMATCH' | 'UNVERIFIABLE';
  brand_relation_status: 'DIRECT_NAME_MATCH' | 'MARKETER_ENTITY_PRESENT_UNVERIFIED' | 'UNVERIFIABLE';
  manufacturer_matches_listing_brand: boolean | null;
  expiry_status: 'WITHIN_SHELF_LIFE' | 'EXPIRED_ON_PACK_DATE' | 'UNVERIFIABLE';
  field_statuses?: {
    mrp: 'ASSESSED' | 'UNASSESSED';
    selling_vs_mrp: 'ASSESSED' | 'UNASSESSED';
    net_quantity: 'ASSESSED' | 'UNASSESSED';
    brand: 'ASSESSED' | 'UNASSESSED';
    expiry: 'ASSESSED' | 'UNASSESSED';
  };
  zero_penalty_applied?: boolean;
  conflicts_count: number;
  summary_notes: string[];
}

export interface ImageOcrFindings {
  status?: 'ASSESSED' | 'UNASSESSED' | string;
  engine_status?: string;
  detected_text: string | null;
  word_count: number | null;
  mean_confidence?: number | null;
  extracted_mrp: number | null;
  extracted_brand?: string | null;
  extracted_product_name?: string | null;
  extracted_model_number?: string | null;
  extracted_net_quantity: string | null;
  extracted_batch_code: string | null;
  extracted_mfg_date?: string | null;
  extracted_expiry_date?: string | null;
  extracted_manufacturer?: string | null;
  compliance_status?: string;
  brand_alignment_status: string;
  brand_confidence?: number | null;
  words?: Array<{ text: string; confidence?: number }>;
  image_dimensions?: [number, number] | null;
  lines?: OcrBoundingLine[];
  statutory_fields?: Record<string, any> | null;
  listing_conflicts?: ListingPackagingConflicts | null;
}

export interface BarcodeFindingItem {
  code: string;
  symbology: string;
  is_qr: boolean;
  ean13_checksum_valid: boolean | null;
  checksum_valid: boolean | null;
  polygon?: number[][];
  bbox?: [number, number, number, number] | null;
  norm_bbox?: [number, number, number, number] | null;
}

export interface BarcodeFindings {
  status: 'DETECTED' | 'NONE_DETECTED' | 'UNASSESSED' | string;
  counts: {
    total: number;
    barcodes: number;
    qr_codes: number;
    ean13_valid: number;
    ean13_invalid: number;
  };
  items: BarcodeFindingItem[];
  image_dimensions?: [number, number] | null;
  real_photo_validation_status?: string;
  zero_penalty_applied: boolean;
  reason?: string;
}

export interface ImageInspectionResult {
  request_id: string;
  source?: string;
  processing_status: 'COMPLETED' | 'SUCCESS' | 'PARTIAL' | 'UNASSESSED' | 'DEGRADED_OCR_UNAVAILABLE' | string;
  image_metadata: {
    format?: string | null;
    width: number | null;
    height: number | null;
    aspect_ratio: number | null;
    channels?: number | null;
    size_bytes?: number | null;
  };
  quality_findings: ImageQualityFindings;
  ocr_findings: ImageOcrFindings;
  barcode_findings?: BarcodeFindings | null;
  zero_shot_findings?: Record<string, any>;
  clip_alignment?: Record<string, any>;
  evidence_records?: Array<{
    evidence_id: string;
    evidence_type: string;
    modality: string;
    status: string;
    claim: string;
    metrics: Record<string, unknown>;
    is_anomaly: boolean;
  }>;
  warnings?: string[];
  zero_penalty_applied?: boolean;
  counterfeit_probability?: number | null;
  processing_metadata?: {
    latency_ms: number;
    cv_engine_version?: string;
    timestamp: number;
  };
}

export interface AdhocInferenceResult {
  product_title: string;
  available_modalities_count: number;
  overall_risk_tier: string;
  flags: string[];
  zero_penalty_invariant_applied: boolean;
  timestamp: number;
}

export interface AssistantChatResult {
  request_id: string;
  query: string;
  canonical_product_id?: string;
  message: {
    role: 'assistant' | 'user';
    content: string;
  };
  evidence_citations: string[];
  grounded_context: {
    canonical_product_id?: string;
    overall_risk_tier: string;
    core_modalities_count: number;
    negative_evidence_count: number;
    positive_evidence_count: number;
    is_grounded: boolean;
  };
  provider_info: {
    provider: string;
    model: string;
    status: string;
  };
  timestamp: number;
}

export interface InvestigationRecord {
  id: string;
  user_id: string | null;
  input_type: 'URL' | 'IMAGE' | 'ADHOC' | 'CATALOG';
  title: string;
  marketplace: string | null;
  listing_url: string | null;
  extracted_identifier: string | null;
  canonical_product_id: string | null;
  overall_risk_tier: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  overall_risk_score: number;
  verdict_summary: string | null;
  assessment_snapshot: Record<string, any>;
  evidence_citations?: any | null;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  created_at: string;
  updated_at: string;
}

export interface PaginatedInvestigations {
  items: InvestigationRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface SaveInvestigationPayload {
  id?: string;
  input_type: 'URL' | 'IMAGE' | 'ADHOC' | 'CATALOG';
  title: string;
  marketplace?: string | null;
  listing_url?: string | null;
  extracted_identifier?: string | null;
  canonical_product_id?: string | null;
  overall_risk_tier: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  overall_risk_score: number;
  verdict_summary?: string | null;
  assessment_snapshot: Record<string, any>;
  evidence_citations?: any;
  status?: 'PENDING' | 'COMPLETED' | 'FAILED';
}

export const investigateService = {
  /**
   * Runs the automated end-to-end multimodal 9-section shopping intelligence pipeline.
   */
  async runPipeline(payload: PipelineInvestigationPayload): Promise<ProductIntelligenceReport> {
    const response = await apiClient.post<{ status: string; data: ProductIntelligenceReport }>(
      '/api/v1/investigate/pipeline',
      payload
    );
    return response.data.data;
  },

  /**
   * Evaluates and parses marketplace URL with SSRF defense and catalog resolution.
   */
  async resolveMarketplaceUrl(url: string): Promise<UrlResolutionResult> {
    const response = await apiClient.post<ApiResponse<UrlResolutionResult>>(
      '/api/v1/investigate/url',
      { url }
    );
    return response.data.data;
  },

  /**
   * Forwards image to Python CV and OCR engine for packaging inspection.
   */
  async inspectImage(
    imageBase64: string,
    canonicalBrand?: string,
    productTitle?: string,
    options?: {
      listingMrp?: number;
      observedPrice?: number;
      listingNetQuantity?: string;
    }
  ): Promise<ImageInspectionResult> {
    const response = await apiClient.post<ApiResponse<ImageInspectionResult>>(
      '/api/v1/investigate/image',
      {
        image_base64: imageBase64,
        canonical_brand: canonicalBrand,
        product_title: productTitle,
        ...(typeof options?.listingMrp === 'number' ? { listing_mrp: options.listingMrp } : {}),
        ...(typeof options?.observedPrice === 'number' ? { observed_price: options.observedPrice } : {}),
        ...(options?.listingNetQuantity ? { listing_net_quantity: options.listingNetQuantity } : {}),
      }
    );
    return response.data.data;
  },

  /**
   * Evaluates ad-hoc product details through the Python ML inference engine.
   */
  async inferAdhoc(data: {
    product_title: string;
    observed_price_inr?: number;
    mrp_inr?: number;
    brand?: string;
    category?: string;
  }): Promise<AdhocInferenceResult> {
    const response = await apiClient.post<ApiResponse<AdhocInferenceResult>>(
      '/api/v1/investigate/adhoc',
      data
    );
    return response.data.data;
  },

  /**
   * Queries the grounded conversational AI assistant with full investigation & product context.
   */
  async chatAssistant(
    query: string,
    canonicalProductId?: string,
    conversationHistory?: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>,
    options?: {
      investigationId?: string;
      reportContext?: Record<string, any>;
    }
  ): Promise<AssistantChatResult> {
    const response = await apiClient.post<ApiResponse<AssistantChatResult>>(
      '/api/v1/assistant/chat',
      {
        query,
        canonical_product_id: canonicalProductId,
        investigation_id: options?.investigationId,
        report_context: options?.reportContext,
        conversation_history: conversationHistory,
      }
    );
    return response.data.data;
  },

  /**
   * Persists an investigation snapshot to user's history in MySQL.
   */
  async saveInvestigation(payload: SaveInvestigationPayload): Promise<InvestigationRecord> {
    const response = await apiClient.post<{ success: boolean; data: InvestigationRecord }>(
      '/api/v1/investigations',
      payload
    );
    return response.data.data;
  },

  /**
   * Retrieves paginated list of user's past investigations.
   */
  async getInvestigations(params?: {
    page?: number;
    limit?: number;
    risk_tier?: string;
    input_type?: string;
    search?: string;
  }): Promise<PaginatedInvestigations> {
    const response = await apiClient.get<PaginatedInvestigations & { success: boolean }>(
      '/api/v1/investigations',
      { params }
    );
    return {
      items: response.data.items,
      total: response.data.total,
      page: response.data.page,
      limit: response.data.limit,
      totalPages: response.data.totalPages,
    };
  },

  /**
   * Retrieves full snapshot of a specific historical investigation.
   */
  async getInvestigationById(id: string): Promise<InvestigationRecord> {
    const response = await apiClient.get<{ success: boolean; data: InvestigationRecord }>(
      `/api/v1/investigations/${id}`
    );
    return response.data.data;
  },

  /**
   * Compares up to 6 listing photos against up to 6 buyer review / uploaded photos cleanly.
   */
  async compareBuyerPhotos(payload: {
    listing_url?: string;
    listing_images?: string[];
    buyer_review_images: string[];
    buyer_variant_known?: boolean;
  }): Promise<ListingVsBuyerPhotosResult> {
    const response = await apiClient.post<ApiResponse<ListingVsBuyerPhotosResult>>(
      '/api/v1/investigate/compare-buyer-photos',
      payload
    );
    return response.data.data;
  },

  /**
   * Deletes a saved investigation record.
   */
  async deleteInvestigation(id: string): Promise<void> {
    await apiClient.delete(`/api/v1/investigations/${id}`);
  },
};
