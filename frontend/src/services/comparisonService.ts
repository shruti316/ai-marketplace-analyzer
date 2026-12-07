import { apiClient } from './apiClient';

export interface ComparisonItem {
  id: string | number;
  comparison_id: string;
  canonical_product_id: string;
  product_title?: string;
  brand_name?: string;
  platform_name?: string;
  category?: string;
  subcategory?: string;
  observed_price_inr: number | null;
  mrp_inr?: number | null;
  predicted_risk_tier: string;
  continuous_anomaly_score: number | null;
  active_modalities_count?: number;
  seller_display_name?: string;
  seller_rating?: number | null;
  extracted_attributes_json?: Record<string, any>;
  has_image?: number | boolean;
  has_review?: number | boolean;
  has_price?: number | boolean;
  is_recommended?: boolean | number;
  tradeoff_notes?: string | null;
  display_order?: number;
  evidence_density_rank?: number;
  risk_rank?: number;
  created_at?: string;
}

export interface ComparisonRecord {
  id: string;
  user_id: string | null;
  title?: string;
  comparison_title?: string;
  product_count?: number;
  price_dispersion_inr: number | null;
  max_risk_tier: string;
  recommended_product_id?: string | null;
  recommendation_rationale?: string | null;
  created_at: string;
  updated_at?: string;
  items?: ComparisonItem[];
}

export interface CreateComparisonPayload {
  title?: string;
  canonical_product_ids: string[];
  custom_products?: Array<{
    canonical_product_id: string;
    product_title?: string;
    brand?: string;
    category?: string;
    observed_price_inr?: number;
    mrp_inr?: number;
    marketplace?: string;
    main_image_url?: string;
    url?: string;
    seller_name?: string | null;
    fulfillment_type?: string | null;
    seller_rating?: number | null;
    claimed_star_rating?: number | null;
    ratings_count?: number | null;
    specifications?: Record<string, string>;
    reviews?: string[];
    images?: string[];
    multimodal_score?: number;
  }>;
}

export interface VisualComparisonSide {
  title: string;
  marketplace: string;
  price_inr: number | null;
  photo_count: number;
  photos: string[];
  sharpness_score: number | null;
}

export interface VisualComparisonResult {
  status: 'ASSESSED' | 'UNASSESSED' | string;
  brand_product: VisualComparisonSide;
  marketplace_product: VisualComparisonSide;
  clip_similarity_pct: number | null;
  foreground_color_diff: number | null;
  color_status: 'ASSESSED' | 'UNASSESSED' | string;
  verdict: 'Consistent' | 'Minor Differences' | 'Visual Mismatch' | 'Insufficient Evidence' | 'CONSISTENT' | 'DIFFERENT' | 'CANNOT TELL' | 'UNASSESSED' | string;
  reason: string;
  price_difference_inr: number | null;
  thresholds_status?: string;
  zero_penalty_applied: boolean;
}

export type ComparisonCriterion =
  | 'price'
  | 'quality'
  | 'specifications'
  | 'brand_authenticity'
  | 'computer_vision'
  | 'packaging_ocr'
  | 'seller_reliability'
  | 'overall';

export interface CriteriaComparisonProductInput {
  id?: string;
  url?: string;
  product_title?: string;
  brand?: string;
  category?: string;
  marketplace?: string;
  observed_price_inr?: number | null;
  mrp_inr?: number | null;
  seller_name?: string | null;
  fulfillment_type?: string | null;
  seller_rating?: number | null;
  claimed_star_rating?: number | null;
  ratings_count?: number | null;
  specifications?: Record<string, string>;
  images?: string[];
  reviews?: string[];
}

export interface CriteriaEvaluationEntry {
  criterion: ComparisonCriterion | string;
  label: string;
  status: 'EVALUATED' | 'PARTIAL' | 'CANNOT_EVALUATE' | string;
  better_product: string;
  better_index: number | null;
  evidence_summary: string;
  missing_evidence: string[];
  per_product_details: Array<Record<string, any> & { label: string; summary: string }>;
  spec_rows?: Array<{ attribute: string; values: string[] }>;
  ocr_rows?: Array<{ field: string; values: string[] }>;
  visual_comparison?: VisualComparisonResult | null;
}

export interface CriteriaComparisonResult {
  selected_criteria: ComparisonCriterion[];
  evaluated_bases: ComparisonCriterion[];
  products: Array<{
    index: number;
    label: string;
    title: string;
    brand: string | null;
    category: string | null;
    marketplace: string;
    url: string | null;
    price_inr: number | null;
    mrp_inr: number | null;
    discount_pct: number | null;
    seller_name: string | null;
    fulfillment_type: string | null;
    claimed_star_rating: number | null;
    ratings_count: number | null;
    specifications_count: number;
    photos: string[];
  }>;
  criteria_results: CriteriaEvaluationEntry[];
  overall_summary: {
    better_product: string;
    better_index: number | null;
    evaluated_count: number;
    cannot_evaluate_count: number;
    unevaluated_labels: string[];
    per_product_scores?: Array<{
      index: number;
      label: string;
      overall_score: number;
      price_score: number;
      brand_score: number;
      seller_score: number;
      review_score: number;
      cv_score: number;
      spec_score: number;
      risk_tier: string;
      price_anomaly_note: string | null;
      criteria_wins: number;
    }>;
    rationale: string;
  };
  visual_comparison: VisualComparisonResult | null;
}

export const comparisonService = {
  /**
   * Generates a new cross-platform product comparison matrix.
   */
  async createComparison(payload: CreateComparisonPayload): Promise<ComparisonRecord> {
    const response = await apiClient.post<any>('/api/v1/comparisons', payload);
    const data = response.data?.data;
    return (data?.comparison || data) as ComparisonRecord;
  },

  /**
   * Retrieves saved comparisons for the current user.
   */
  async getComparisons(page = 1, limit = 10): Promise<{ items: ComparisonRecord[]; pagination: { total: number; page: number; limit: number; totalPages: number } }> {
    const response = await apiClient.get<any>(
      '/api/v1/comparisons',
      { params: { page, limit } }
    );
    const data = response.data?.data;
    return data;
  },

  /**
   * Retrieves full comparison record with all compared product items.
   */
  async getComparisonById(id: string): Promise<ComparisonRecord> {
    const response = await apiClient.get<any>(`/api/v1/comparisons/${id}`);
    const data = response.data?.data;
    return (data?.comparison || data) as ComparisonRecord;
  },

  /**
   * Deletes a comparison record.
   */
  async deleteComparison(id: string): Promise<void> {
    await apiClient.delete(`/api/v1/comparisons/${id}`);
  },

  /**
   * Compares Brand-site product vs Marketplace product visually (CLIP similarity, foreground colour delta, sharpness, photo count, price).
   */
  async compareVisual(payload: {
    brand_product: {
      url?: string;
      title?: string;
      marketplace?: string;
      price_inr?: number | null;
      images?: string[];
    };
    marketplace_product: {
      url?: string;
      title?: string;
      marketplace?: string;
      price_inr?: number | null;
      images?: string[];
    };
  }): Promise<VisualComparisonResult> {
    const response = await apiClient.post<any>('/api/v1/comparisons/visual-compare', payload);
    const data = response.data?.data;
    return (data?.visual_comparison || data) as VisualComparisonResult;
  },

  /**
   * Evaluates selected comparison criteria across product URLs/payloads without inventing missing evidence or winners.
   */
  async evaluateCriteria(payload: {
    selected_criteria: ComparisonCriterion[];
    products: CriteriaComparisonProductInput[];
  }): Promise<CriteriaComparisonResult> {
    const response = await apiClient.post<any>('/api/v1/comparisons/evaluate-criteria', payload);
    const data = response.data?.data;
    return (data?.criteria_comparison || data) as CriteriaComparisonResult;
  },
};
