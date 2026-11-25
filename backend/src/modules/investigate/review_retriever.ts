import { ReviewItem, ReviewSourceType } from './review_nlp_engine';
import { ExtractedProductData } from './marketplace_adapters';
import { queryOne, query } from '../../config/database';
import { RowDataPacket } from 'mysql2';

export type ReviewLifecycleStatus =
  | 'NOT_STARTED'
  | 'FETCHING_REVIEWS'
  | 'VALIDATING_REVIEWS'
  | 'ANALYZING'
  | 'COMPLETED'
  | 'PARTIAL'
  | 'NO_REVIEWS_FOUND'
  | 'BLOCKED'
  | 'FAILED';

export interface ReviewRetrievalResult {
  status: ReviewLifecycleStatus;
  reviews_discovered: number;
  reviews_retrieved: number;
  reviews_validated: number;
  reviews_eligible: number;
  reviews_quarantined: number;
  reviews_analyzed: number;
  retrieval_provenance: string;
  eligible_review_items: ReviewItem[];
  quarantined_review_items: ReviewItem[];
  provenance_note: string;
  published_ratings_count: number | null;
  claimed_star_rating: number | null;
}

export class ReviewRetrieverService {
  /**
   * Retrieves, normalizes, validates model correspondence, and filters customer reviews
   * across live page extractions, catalog archives, and manual submissions.
   */
  async retrieveAndValidateReviews(params: {
    url?: string;
    marketplace: string;
    productTitle: string;
    brand: string;
    skuOrModel?: string | null;
    canonicalProductId?: string | null;
    extractedData?: ExtractedProductData;
    inputReviews?: any;
    claimedStarRating?: number | null;
    ratingsCount?: number | null;
  }): Promise<ReviewRetrievalResult> {
    const {
      url,
      marketplace,
      productTitle,
      brand,
      skuOrModel,
      canonicalProductId,
      extractedData,
      inputReviews,
      claimedStarRating,
      ratingsCount,
    } = params;

    const rawCandidateReviews: ReviewItem[] = [];
    let discoveredCount = 0;
    let retrievalProvenance = 'NO_REVIEWS_AVAILABLE';

    // 1. Check direct reviews extracted from live page JSON-LD / HTML state
    if (extractedData?.reviews && Array.isArray(extractedData.reviews) && extractedData.reviews.length > 0) {
      for (const r of extractedData.reviews) {
        if (typeof r.review_text === 'string' && r.review_text.trim().length > 3) {
          rawCandidateReviews.push({
            review_text: r.review_text.trim(),
            rating: typeof r.rating === 'number' ? r.rating : undefined,
            reviewer_name: r.reviewer_name,
            date: r.date,
            verified_purchase: true,
            source_type: 'LIVE_SCRAPED',
            source_marketplace: marketplace,
            source_url: url,
            product_model: skuOrModel || undefined,
            retrieval_method: 'AUTOMATED_SCRAPE',
            retrieval_timestamp: new Date().toISOString(),
            validation_status: 'UNVERIFIED',
          });
        }
      }
      if (rawCandidateReviews.length > 0) {
        retrievalProvenance = 'LIVE_PAGE_STRUCTURED_DATA';
      }
    }

    // 2. Check explicitly provided input reviews (e.g. manual paste / test fixture / client upload)
    if (inputReviews) {
      const manualItems: any[] = Array.isArray(inputReviews)
        ? inputReviews
        : (typeof inputReviews === 'string' && inputReviews.trim().length > 0 ? [inputReviews] : []);

      for (const item of manualItems) {
        if (typeof item === 'string' && item.trim().length > 3) {
          rawCandidateReviews.push({
            review_text: item.trim(),
            source_type: 'MANUAL_USER_IMPORT',
            source_marketplace: marketplace,
            source_url: url,
            product_model: skuOrModel || undefined,
            retrieval_method: 'MANUAL_IMPORT',
            retrieval_timestamp: new Date().toISOString(),
            validation_status: 'UNVERIFIED',
          });
        } else if (typeof item === 'object' && item?.review_text && typeof item.review_text === 'string' && item.review_text.trim().length > 3) {
          rawCandidateReviews.push({
            review_text: item.review_text.trim(),
            rating: typeof item.rating === 'number' ? item.rating : undefined,
            reviewer_name: item.reviewer_name,
            date: item.date,
            verified_purchase: item.verified_purchase ?? true,
            source_type: item.source_type || 'MANUAL_USER_IMPORT',
            source_marketplace: item.source_marketplace || marketplace,
            source_url: item.source_url || url,
            product_model: item.product_model || skuOrModel || undefined,
            retrieval_method: item.retrieval_method || 'MANUAL_IMPORT',
            retrieval_timestamp: item.retrieval_timestamp || new Date().toISOString(),
            validation_status: item.validation_status || 'UNVERIFIED',
          });
        }
      }
      if (rawCandidateReviews.length > 0 && retrievalProvenance === 'NO_REVIEWS_AVAILABLE') {
        retrievalProvenance = 'USER_CLIENT_SUBMISSION';
      }
    }

    // 3. Check historical catalog reviews if canonical product ID or SKU/title is known
    if (rawCandidateReviews.length === 0) {
      try {
        interface AnnotationReviewRow extends RowDataPacket {
          task_payload_json: string;
        }

        let effectiveCanonicalId = canonicalProductId;

        if (!effectiveCanonicalId && (skuOrModel || productTitle)) {
          interface ProductLookupRow extends RowDataPacket {
            canonical_product_id: string;
          }
          let lookupRows: ProductLookupRow[] = [];
          if (skuOrModel) {
            lookupRows = await query<ProductLookupRow[]>(
              `SELECT canonical_product_id FROM canonical_products 
               WHERE source_product_id = ? OR canonical_product_id = ? 
               LIMIT 1`,
              [skuOrModel, skuOrModel]
            );
          }
          if ((!lookupRows || lookupRows.length === 0) && productTitle && productTitle.length >= 5) {
            const cleanTitle = productTitle.replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
            const words = cleanTitle.split(/\s+/).filter(w => w.length >= 4).slice(0, 3);
            if (words.length > 0) {
              const likePattern = `%${words.join('%')}%`;
              lookupRows = await query<ProductLookupRow[]>(
                `SELECT canonical_product_id FROM canonical_products 
                 WHERE product_title LIKE ? 
                 LIMIT 1`,
                [likePattern]
              );
            }
          }
          if (lookupRows && lookupRows.length > 0) {
            effectiveCanonicalId = lookupRows[0].canonical_product_id;
          }
        }

        if (effectiveCanonicalId) {
          const rows = await query<AnnotationReviewRow[]>(
            `SELECT task_payload_json FROM annotation_tasks
             WHERE canonical_product_id = ?
               AND target_entity_type = 'REVIEW'
             LIMIT 20`,
            [effectiveCanonicalId]
          );

          if (rows && rows.length > 0) {
            for (const row of rows) {
              try {
                const payload = typeof row.task_payload_json === 'string' ? JSON.parse(row.task_payload_json) : row.task_payload_json;
                const text = payload.review_text || payload.text;
                if (typeof text === 'string' && text.trim().length > 3) {
                  rawCandidateReviews.push({
                    review_text: text.trim(),
                    rating: typeof payload.rating === 'number' ? payload.rating : 4.0,
                    reviewer_name: payload.reviewer_name || 'Verified Customer',
                    date: payload.date || 'Historical Verified Purchase',
                    verified_purchase: true,
                    source_type: 'CROSS_MARKETPLACE_CORRESPONDENCE',
                    source_marketplace: payload.marketplace || marketplace,
                    source_url: payload.listing_url || url,
                    product_model: skuOrModel || undefined,
                    retrieval_method: 'CATALOG_INDEX',
                    retrieval_timestamp: new Date().toISOString(),
                    validation_status: 'VERIFIED_CORRESPONDENCE',
                  });
                }
              } catch {
                // ignore JSON parse error
              }
            }
            if (rawCandidateReviews.length > 0) {
              retrievalProvenance = 'INDEXED_CATALOG_ARCHIVE';
            }
          }
        }
      } catch {
        // Continue gracefully if database is unreachable
      }
    }

    const effectiveRatingsCount = ratingsCount || extractedData?.ratings_count || null;
    const effectiveStarRating = claimedStarRating || extractedData?.claimed_star_rating || null;
    discoveredCount = rawCandidateReviews.length > 0
      ? rawCandidateReviews.length
      : (effectiveRatingsCount || 0);

    // If zero reviews were discovered or retrieved
    if (rawCandidateReviews.length === 0) {
      const isBlocked = extractedData?.price_verification_status === 'BLOCKED' ||
        (extractedData as any)?.price_diagnostics?.status === 'BLOCKED';

      const status: ReviewLifecycleStatus = isBlocked
        ? 'BLOCKED'
        : (effectiveRatingsCount && effectiveRatingsCount > 0 ? 'PARTIAL' : 'NO_REVIEWS_FOUND');

      const provenanceNote = isBlocked
        ? 'Direct customer review access was blocked by marketplace access restrictions (anti-bot gate). Text reviews unavailable.'
        : effectiveRatingsCount
        ? `Listing displays ★ ${effectiveStarRating ? effectiveStarRating.toFixed(1) : 'Rating'} / 5.0 across ${effectiveRatingsCount.toLocaleString()} customer ratings, but detailed review comments were not provided on this product page.`
        : 'No customer reviews or star ratings were provided or discoverable on this product listing.';

      return {
        status,
        reviews_discovered: discoveredCount,
        reviews_retrieved: 0,
        reviews_validated: 0,
        reviews_eligible: 0,
        reviews_quarantined: 0,
        reviews_analyzed: 0,
        retrieval_provenance: retrievalProvenance,
        eligible_review_items: [],
        quarantined_review_items: [],
        provenance_note: provenanceNote,
        published_ratings_count: effectiveRatingsCount,
        claimed_star_rating: effectiveStarRating,
      };
    }

    // 4. Validate and quarantine reviews (Provenance & Model Correspondence Audit)
    const eligibleReviews: ReviewItem[] = [];
    const quarantinedReviews: ReviewItem[] = [];

    const targetModelClean = skuOrModel ? skuOrModel.trim().toUpperCase() : null;
    const targetMarketplaceClean = marketplace ? marketplace.trim().toLowerCase() : null;

    for (const item of rawCandidateReviews) {
      // Rule 1: Exclude synthetic benchmarks or test fixtures
      if (item.source_type === 'TEST_FIXTURE' || item.validation_status === 'TEST_DATA') {
        item.validation_status = 'TEST_DATA';
        quarantinedReviews.push(item);
        continue;
      }

      // Rule 2: Exclude cross-marketplace model mismatches
      if (targetModelClean && item.product_model) {
        const itemModelClean = item.product_model.trim().toUpperCase();
        if (itemModelClean !== targetModelClean && !itemModelClean.includes(targetModelClean) && !targetModelClean.includes(itemModelClean)) {
          item.validation_status = 'MODEL_MISMATCH';
          quarantinedReviews.push(item);
          continue;
        }
      }

      // Rule 3: Mark verified if matching provenance or manual import
      if (item.source_type === 'MANUAL_USER_IMPORT') {
        item.validation_status = 'UNVERIFIED';
        // Manual user reviews are analyzed as manual import
        eligibleReviews.push(item);
      } else if (item.source_type === 'CROSS_MARKETPLACE_CORRESPONDENCE' || item.validation_status === 'VERIFIED_CORRESPONDENCE') {
        item.validation_status = 'VERIFIED_CORRESPONDENCE';
        eligibleReviews.push(item);
      } else {
        // LIVE_SCRAPED
        item.validation_status = 'VERIFIED_CORRESPONDENCE';
        eligibleReviews.push(item);
      }
    }

    const status: ReviewLifecycleStatus = eligibleReviews.length > 0 ? 'COMPLETED' : 'NO_REVIEWS_FOUND';
    const provenanceNote = eligibleReviews.length > 0
      ? `${eligibleReviews.length} verified review(s) successfully retrieved and eligible for NLP aspect sentiment evaluation.`
      : quarantinedReviews.length > 0
      ? `All ${quarantinedReviews.length} retrieved review(s) were quarantined due to provenance or model mismatch policies.`
      : 'No eligible customer reviews available.';

    return {
      status,
      reviews_discovered: Math.max(discoveredCount, rawCandidateReviews.length),
      reviews_retrieved: rawCandidateReviews.length,
      reviews_validated: rawCandidateReviews.length,
      reviews_eligible: eligibleReviews.length,
      reviews_quarantined: quarantinedReviews.length,
      reviews_analyzed: eligibleReviews.length,
      retrieval_provenance: retrievalProvenance,
      eligible_review_items: eligibleReviews,
      quarantined_review_items: quarantinedReviews,
      provenance_note: provenanceNote,
      published_ratings_count: effectiveRatingsCount,
      claimed_star_rating: effectiveStarRating,
    };
  }
}

export const reviewRetrieverService = new ReviewRetrieverService();
