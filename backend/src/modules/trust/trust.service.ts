import fs from 'node:fs';
import path from 'node:path';
import { trustClient } from './trust.client';
import { hfGradioClient } from './hf_gradio.client';
import { trustRepository, TrustAssessmentRow } from './trust.repository';
import { catalogRepository } from '../catalog/catalog.repository';
import { NotFoundError, ServiceUnavailableError } from '../../middleware/errorHandler';

const FROZEN_ABLATIONS_V1_0 = {
  Full_Multimodal_Gated_Model: {
    mean_roc_auc: 0.9718,
    mean_pr_auc: 0.6603,
    raw_brier_score: 0.0739,
    calibrated_brier_score: 0.0244,
    mean_brier_score: 0.0244,
    features_count: 13,
  },
  Pricing_Only: {
    mean_roc_auc: 0.6828,
    mean_pr_auc: 0.1657,
    raw_brier_score: 0.1629,
    calibrated_brier_score: 0.041,
    mean_brier_score: 0.041,
    features_count: 3,
  },
  Review_NLP_Only: {
    mean_roc_auc: 0.5074,
    mean_pr_auc: 0.0571,
    raw_brier_score: 0.2355,
    calibrated_brier_score: 0.0429,
    mean_brier_score: 0.0429,
    features_count: 4,
  },
  Vision_Only: {
    mean_roc_auc: 0.7656,
    mean_pr_auc: 0.1887,
    raw_brier_score: 0.173,
    calibrated_brier_score: 0.0369,
    mean_brier_score: 0.0369,
    features_count: 2,
  },
  CLIP_Only: {
    mean_roc_auc: 0.6268,
    mean_pr_auc: 0.0848,
    raw_brier_score: 0.2134,
    calibrated_brier_score: 0.0428,
    mean_brier_score: 0.0428,
    features_count: 2,
  },
  Graph_Only: {
    mean_roc_auc: 0.9755,
    mean_pr_auc: 0.717,
    raw_brier_score: 0.0709,
    calibrated_brier_score: 0.0188,
    mean_brier_score: 0.0188,
    features_count: 2,
  },
  Ablation_Drop_Pricing: {
    mean_roc_auc: 0.9708,
    mean_pr_auc: 0.6687,
    raw_brier_score: 0.0749,
    calibrated_brier_score: 0.0227,
    mean_brier_score: 0.0227,
    features_count: 10,
  },
  Ablation_Drop_Review: {
    mean_roc_auc: 0.9761,
    mean_pr_auc: 0.7415,
    raw_brier_score: 0.0649,
    calibrated_brier_score: 0.0213,
    mean_brier_score: 0.0213,
    features_count: 9,
  },
  Ablation_Drop_Vision: {
    mean_roc_auc: 0.9575,
    mean_pr_auc: 0.5413,
    raw_brier_score: 0.0915,
    calibrated_brier_score: 0.0282,
    mean_brier_score: 0.0282,
    features_count: 11,
  },
  Ablation_Drop_Graph: {
    mean_roc_auc: 0.8574,
    mean_pr_auc: 0.3137,
    raw_brier_score: 0.1226,
    calibrated_brier_score: 0.0369,
    mean_brier_score: 0.0369,
    features_count: 11,
  },
};

const FROZEN_ABLATIONS_V1_1 = {
  Full_Multimodal_V1_1: { mean_roc_auc: 0.9993, mean_pr_auc: 0.9909, raw_brier_score: 0.0024, calibrated_brier_score: 0.0019, features_count: 16 },
  Ablation_Drop_Pricing: { mean_roc_auc: 0.9957, mean_pr_auc: 0.9441, raw_brier_score: 0.0055, calibrated_brier_score: 0.0071, features_count: 13 },
  Ablation_Drop_Review: { mean_roc_auc: 0.9935, mean_pr_auc: 0.9845, raw_brier_score: 0.0027, calibrated_brier_score: 0.0025, features_count: 12 },
  Ablation_Drop_Vision: { mean_roc_auc: 0.9831, mean_pr_auc: 0.7964, raw_brier_score: 0.02, calibrated_brier_score: 0.0166, features_count: 12 },
  Ablation_Drop_CLIP: { mean_roc_auc: 0.9994, mean_pr_auc: 0.9907, raw_brier_score: 0.0026, calibrated_brier_score: 0.0021, features_count: 13 },
  Ablation_Drop_Graph: { mean_roc_auc: 0.9993, mean_pr_auc: 0.989, raw_brier_score: 0.0029, calibrated_brier_score: 0.0017, features_count: 14 },
  Unimodal_Graph_Only: { mean_roc_auc: 0.9838, mean_pr_auc: 0.8799, raw_brier_score: 0.0112, calibrated_brier_score: 0.0122, features_count: 2 },
  Unimodal_Vision_Only: { mean_roc_auc: 0.9747, mean_pr_auc: 0.8947, raw_brier_score: 0.0049, calibrated_brier_score: 0.0049, features_count: 4 },
  Unimodal_Pricing_Only: { mean_roc_auc: 0.7073, mean_pr_auc: 0.2202, raw_brier_score: 0.0371, calibrated_brier_score: 0.045, features_count: 3 },
  Unimodal_Review_Only: { mean_roc_auc: 0.5109, mean_pr_auc: 0.0507, raw_brier_score: 0.0417, calibrated_brier_score: 0.0437, features_count: 4 },
  Unimodal_CLIP_Only: { mean_roc_auc: 0.696, mean_pr_auc: 0.1273, raw_brier_score: 0.0397, calibrated_brier_score: 0.0488, features_count: 3 },
};

export class TrustService {
  /**
   * Retrieves product trust assessment.
   * Prioritizes live Hugging Face Gradio ML service with fallback to live Python engine and MySQL historical snapshot.
   */
  async getProductTrustAssessment(productId: string, preferCached = false): Promise<unknown> {
    const product = await catalogRepository.findProductById(productId);

    if (!product) {
      throw new NotFoundError(`Product not found with ID "${productId}"`, 'PRODUCT_NOT_FOUND');
    }

    if (preferCached && product) {
      const cached = await trustRepository.findLatestByProductId(productId);
      if (cached) {
        return {
          source: 'MYSQL_SNAPSHOT',
          assessment: this.formatDbAssessment(cached)
        };
      }
    }

    // 1. Attempt Live Hugging Face ZeroGPU Gradio ML Service
    try {
      const hfResult = await hfGradioClient.assessMarketplaceTrust(productId, 'v1.0');
      return {
        source: 'LIVE_HUGGINGFACE_ZEROGPU',
        assessment: hfResult
      };
    } catch (hfErr) {
      // Gracefully continue to secondary engine or database fallback
    }

    // 2. Secondary: Live Internal Python Engine
    try {
      const liveResult = await trustClient.assessProduct(productId);
      return {
        source: 'LIVE_PYTHON_ENGINE',
        assessment: liveResult
      };
    } catch (err) {
      // 3. Tertiary: Graceful fallback to MySQL snapshot
      const cached = await trustRepository.findLatestByProductId(productId);
      if (cached) {
        return {
          source: 'MYSQL_FALLBACK_SNAPSHOT',
          warning: 'Live inference engines currently unreachable; serving verified historical assessment snapshot.',
          assessment: this.formatDbAssessment(cached)
        };
      }
      throw err;
    }
  }

  /**
   * Evaluates product using frozen learned multimodal model (v1.0 or v1.1).
   * Invariant: Elevates policy anomaly classification, not confirmed fraud.
   */
  async getProductLearnedMultimodal(productId: string, version: 'v1.0' | 'v1.1' = 'v1.0'): Promise<unknown> {
    const product = await catalogRepository.findProductById(productId);

    // 1. Attempt Live Hugging Face ZeroGPU Gradio ML Service
    try {
      const hfResult = await hfGradioClient.assessMarketplaceTrust(productId, version);
      return {
        source: 'LIVE_HUGGINGFACE_ZEROGPU',
        assessment: hfResult
      };
    } catch (hfErr) {
      // Gracefully continue to secondary engine or database fallback
    }

    if (!product) {
      throw new NotFoundError(`Product not found with ID "${productId}"`, 'PRODUCT_NOT_FOUND');
    }

    // 2. Secondary: Internal Python Engine
    try {
      return await trustClient.assessProductLearnedMultimodal(productId, version);
    } catch (err) {
      // 3. Tertiary: MySQL Historical Snapshot Fallback
      const cached = await trustRepository.findLatestByProductId(productId);
      if (cached) {
        return {
          source: 'MYSQL_FALLBACK_SNAPSHOT',
          warning: 'Live multimodal inference engines currently unreachable; serving verified historical assessment snapshot.',
          assessment: this.formatDbAssessment(cached)
        };
      }
      throw err;
    }
  }

  /**
   * Retrieves atomic multimodal evidence indicators for a canonical product.
   * Invariant: OCR remains an evidence-only engine, not a fusion modality.
   */
  async getProductEvidence(productId: string): Promise<unknown> {
    const product = await catalogRepository.findProductById(productId);
    if (!product) {
      throw new NotFoundError(`Product not found with ID "${productId}"`, 'PRODUCT_NOT_FOUND');
    }

    return trustClient.getProductEvidence(productId);
  }

  /**
   * Generates explainable trust intelligence report in JSON or Markdown.
   */
  async getProductReport(productId: string, format = 'json'): Promise<unknown> {
    const product = await catalogRepository.findProductById(productId);
    if (!product) {
      throw new NotFoundError(`Product not found with ID "${productId}"`, 'PRODUCT_NOT_FOUND');
    }

    return trustClient.getProductReport(productId, format);
  }

  /**
   * Evaluates seller governance and merchant resolution risk.
   */
  async getSellerTrustAssessment(sellerId: string): Promise<unknown> {
    const seller = await catalogRepository.findSellerById(sellerId);
    if (!seller) {
      throw new NotFoundError(`Seller not found with ID "${sellerId}"`, 'SELLER_NOT_FOUND');
    }

    return trustClient.assessSeller(sellerId);
  }

  /**
   * Evaluates marketplace listing offer anomaly.
   */
  async getListingTrustAssessment(listingId: string): Promise<unknown> {
    const listing = await catalogRepository.findListingById(listingId);
    if (!listing) {
      throw new NotFoundError(`Marketplace listing not found with ID "${listingId}"`, 'LISTING_NOT_FOUND');
    }

    return trustClient.assessListing(listingId);
  }

  /**
   * Retrieves modality ablation evaluation metrics for frozen models.
   * Uses live Python service if running, otherwise serves the audited frozen artifact metrics.
   */
  async getModalityAblations(version = 'v1.0'): Promise<unknown> {
    try {
      return await trustClient.getModalityAblations(version);
    } catch {
      const relPath =
        version === 'v1.1'
          ? 'models/v1_1/modality_ablations_v1_1.json'
          : 'models/modality_ablations.json';
      const candidates = [
        path.resolve(process.cwd(), relPath),
        path.resolve(process.cwd(), '..', relPath),
        path.resolve(__dirname, '../../../../', relPath),
      ];
      for (const filePath of candidates) {
        if (fs.existsSync(filePath)) {
          try {
            return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
          } catch {
            // fall through to verified frozen snapshot
          }
        }
      }
      return version === 'v1.1' ? FROZEN_ABLATIONS_V1_1 : FROZEN_ABLATIONS_V1_0;
    }
  }

  /**
   * Formats a raw database row into an API-friendly response structure.
   */
  private formatDbAssessment(row: TrustAssessmentRow) {
    return {
      id: row.id,
      canonical_product_id: row.canonical_product_id,
      model_version: row.model_version,
      predicted_risk_tier: row.predicted_risk_tier,
      continuous_anomaly_score: Number(row.continuous_anomaly_score),
      calibrated_anomaly_score: Number(row.calibrated_anomaly_score),
      confidence_interval: {
        lower: Number(row.ci_lower),
        upper: Number(row.ci_upper)
      },
      active_modalities_count: row.active_modalities_count,
      modalities_active: {
        pricing: Boolean(row.has_pricing_modality),
        review: Boolean(row.has_review_modality),
        image: Boolean(row.has_image_modality),
        clip: Boolean(row.has_clip_modality),
        graph: Boolean(row.has_graph_modality)
      },
      zero_penalty_invariant_applied: Boolean(row.zero_penalty_invariant_applied),
      multitask_risks: {
        review_risk: Number(row.multi_task_review_risk),
        image_risk: Number(row.multi_task_image_risk),
        price_risk: Number(row.multi_task_price_risk),
        discordance_risk: Number(row.multi_task_discordance_risk)
      },
      modality_contributions: typeof row.modality_contributions_json === 'string'
        ? JSON.parse(row.modality_contributions_json)
        : row.modality_contributions_json,
      recommendation_summary: row.recommendation_summary,
      assessed_at: row.assessed_at
    };
  }
}

export const trustService = new TrustService();
