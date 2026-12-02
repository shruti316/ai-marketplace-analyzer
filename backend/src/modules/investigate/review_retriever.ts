import crypto from 'node:crypto';
import { ReviewItem, ReviewSourceType } from './review_nlp_engine';
import { ExtractedProductData } from './marketplace_adapters';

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
  unique_reviews_count: number;
  reviews_quarantined: number;
  duplicate_reviews_count: number;
  reviews_analyzed: number;
  retrieval_provenance: string;
  eligible_review_items: ReviewItem[];
  quarantined_review_items: ReviewItem[];
  provenance_note: string;
  published_ratings_count: number | null;
  published_written_reviews_count: number | null;
  claimed_star_rating: number | null;
}

export class ReviewRetrieverService {
  /**
   * Computes a SHA-256 fingerprint from normalized review text (preserving Unicode scripts such as Hindi/Devanagari).
   */
  public computeReviewHash(text: string): string {
    const normalized = (text || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
    return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
  }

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
    const liveExtractedHashes = new Set<string>();
    let discoveredCount = 0;
    let retrievalProvenance = 'NO_REVIEWS_AVAILABLE';

    // 1. Check direct reviews extracted from live page JSON-LD / HTML state / DOM / public marketplace API
    if (extractedData?.reviews && Array.isArray(extractedData.reviews) && extractedData.reviews.length > 0) {
      for (const r of extractedData.reviews) {
        const text = r.review_text || (r as any).text;
        if (typeof text === 'string' && text.trim().length > 0) {
          const cleanText = text.trim();
          liveExtractedHashes.add(this.computeReviewHash(cleanText));
          rawCandidateReviews.push({
            review_text: cleanText,
            review_title: r.review_title || (r as any).title || undefined,
            rating: typeof r.rating === 'number' ? r.rating : undefined,
            reviewer_name: r.reviewer_name || (r as any).author,
            date: r.date,
            verified_purchase: r.verified_purchase ?? false,
            source_type: 'LIVE_SCRAPED',
            source_marketplace: r.source_marketplace || marketplace,
            source_url: r.source_url || url,
            product_model: (r as any).product_model || skuOrModel || undefined,
            variant_id: (r as any).variant_id,
            variant_label: (r as any).variant_label,
            retrieval_method: (r as any).source === 'browser_extension' ? 'DOM_CLIENT_EXTRACTION' : 'AUTOMATED_SCRAPE',
            retrieval_timestamp: new Date().toISOString(),
            validation_status: 'UNVERIFIED',
          } as ReviewItem);
        }
      }
      if (rawCandidateReviews.length > 0) {
        retrievalProvenance = extractedData.review_retrieval_provenance ||
          ((extractedData as any).extraction_provenance === 'LIVE_STRUCTURED_PAGE'
            ? 'LIVE_PAGE_STRUCTURED_DATA'
            : 'VERIFIED_MARKETPLACE_DOM');
      }
    }

    // 2. Check explicitly provided input reviews (e.g. extension payload / manual paste / test fixture / client upload)
    if (inputReviews) {
      const manualItems: any[] = Array.isArray(inputReviews)
        ? inputReviews
        : (typeof inputReviews === 'string' && inputReviews.trim().length > 0 ? [inputReviews] : []);

      for (const item of manualItems) {
        if (typeof item === 'string' && item.trim().length > 0) {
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
        } else if (typeof item === 'object' && item !== null) {
          const text = item.review_text || item.text;
          if (typeof text === 'string' && text.trim().length > 0) {
            const cleanText = text.trim();
            const isBrowserExt = item.source === 'browser_extension' || item.retrieval_method === 'DOM_CLIENT_EXTRACTION';
            const resolvedSourceType: ReviewSourceType = isBrowserExt ? 'LIVE_SCRAPED' : (item.source_type || 'MANUAL_USER_IMPORT');
            // Avoid double-counting identical LIVE_SCRAPED reviews already fetched by urlRetrieverService
            // during the same pipeline run (e.g., workspace forwarding Auto-Fill preview reviews).
            if (resolvedSourceType === 'LIVE_SCRAPED' && !isBrowserExt && liveExtractedHashes.has(this.computeReviewHash(cleanText))) {
              continue;
            }
            rawCandidateReviews.push({
              review_text: cleanText,
              review_title: item.review_title || item.title || undefined,
              rating: typeof item.rating === 'number' ? item.rating : undefined,
              reviewer_name: item.reviewer_name || item.author,
              date: item.date,
              verified_purchase: item.verified_purchase ?? true,
              source_type: resolvedSourceType,
              source_marketplace: item.source_marketplace || marketplace,
              source_url: item.source_url || url,
              product_model: item.product_model || skuOrModel || undefined,
              retrieval_method: isBrowserExt ? 'DOM_CLIENT_EXTRACTION' : (item.retrieval_method || 'MANUAL_IMPORT'),
              retrieval_timestamp: item.retrieval_timestamp || new Date().toISOString(),
              validation_status: item.validation_status || 'UNVERIFIED',
            });
            if (isBrowserExt && retrievalProvenance === 'NO_REVIEWS_AVAILABLE') {
              retrievalProvenance = 'VERIFIED_MARKETPLACE_DOM';
            }
          }
        }
      }
      if (rawCandidateReviews.length > 0 && retrievalProvenance === 'NO_REVIEWS_AVAILABLE') {
        retrievalProvenance = 'USER_CLIENT_SUBMISSION';
      }
    }

    // 3. Strict Real-Source Invariant: Never inject historical catalog/annotation reviews into live listing investigations.
    // If live scraping or user input yielded 0 reviews, honestly maintain 0 reviews.

    const effectiveRatingsCount = ratingsCount || extractedData?.ratings_count || null;
    const effectiveWrittenCount = extractedData?.written_reviews_count ?? null;
    const effectiveStarRating = claimedStarRating || extractedData?.claimed_star_rating || null;
    discoveredCount = Math.max(
      rawCandidateReviews.length,
      extractedData?.reviews_discovered_count || 0
    );

    // If zero reviews were discovered or retrieved
    if (rawCandidateReviews.length === 0) {
      const isBlocked = extractedData?.price_verification_status === 'BLOCKED' ||
        extractedData?.review_retrieval_status === 'BLOCKED' ||
        (extractedData as any)?.price_diagnostics?.status === 'BLOCKED';

      const status: ReviewLifecycleStatus = isBlocked
        ? 'BLOCKED'
        : (effectiveRatingsCount && effectiveRatingsCount > 0 ? 'PARTIAL' : 'NO_REVIEWS_FOUND');

      const provenanceNote = isBlocked
        ? (extractedData?.review_retrieval_note || 'Direct customer review access was blocked by marketplace access restrictions (anti-bot gate). Text reviews unavailable.')
        : (extractedData?.review_retrieval_note || (effectiveRatingsCount
          ? `Listing displays ★ ${effectiveStarRating ? effectiveStarRating.toFixed(1) : 'Rating'} / 5.0 across ${effectiveRatingsCount.toLocaleString()} customer ratings, but written review comments were not available in public server HTML.`
          : 'No customer reviews or star ratings were provided or discoverable on this product listing.'));

      return {
        status,
        reviews_discovered: discoveredCount,
        reviews_retrieved: 0,
        reviews_validated: 0,
        reviews_eligible: 0,
        unique_reviews_count: 0,
        reviews_quarantined: 0,
        duplicate_reviews_count: 0,
        reviews_analyzed: 0,
        retrieval_provenance: extractedData?.review_retrieval_provenance || retrievalProvenance,
        eligible_review_items: [],
        quarantined_review_items: [],
        provenance_note: provenanceNote,
        published_ratings_count: effectiveRatingsCount,
        published_written_reviews_count: effectiveWrittenCount,
        claimed_star_rating: effectiveStarRating,
      };
    }

    // 4. Validate, Deduplicate and Quarantine reviews (Provenance & Model Correspondence Audit)
    const eligibleReviews: ReviewItem[] = [];
    const quarantinedReviews: ReviewItem[] = [];
    const seenHashes = new Set<string>();
    let duplicateCount = 0;

    const targetModelClean = skuOrModel ? skuOrModel.trim().toUpperCase() : null;

    for (const item of rawCandidateReviews) {
      const textClean = (item.review_text || '').trim();
      const hash = this.computeReviewHash(textClean);
      item.review_hash = hash;

      // Rule 1: Exclude synthetic benchmarks or test fixtures
      if (item.source_type === 'TEST_FIXTURE' || item.validation_status === 'TEST_DATA') {
        item.validation_status = 'TEST_DATA';
        quarantinedReviews.push(item);
        continue;
      }

      // Rule 2: Low-entropy filter (< 4 characters)
      if (textClean.length < 4) {
        item.validation_status = 'LOW_ENTROPY_QUARANTINED';
        quarantinedReviews.push(item);
        continue;
      }

      // Rule 3: Generic navigation boilerplate filter
      const lower = textClean.toLowerCase();
      if (/^(read more|verified purchase|certified buyer|helpful \(\d+\)|report abuse|view all|click here|write a review)$/i.test(lower)) {
        item.validation_status = 'LOW_ENTROPY_QUARANTINED';
        quarantinedReviews.push(item);
        continue;
      }

      // Rule 4: Deduplication filter
      if (seenHashes.has(hash)) {
        item.validation_status = 'DUPLICATE_QUARANTINED';
        duplicateCount++;
        quarantinedReviews.push(item);
        continue;
      }
      seenHashes.add(hash);

      // Rule 5: Exclude cross-marketplace model mismatches ONLY for cross-marketplace imported reviews
      if (item.source_type === 'CROSS_MARKETPLACE_CORRESPONDENCE' && targetModelClean && item.product_model) {
        const itemModelClean = item.product_model.trim().toUpperCase();
        if (itemModelClean !== targetModelClean && !itemModelClean.includes(targetModelClean) && !targetModelClean.includes(itemModelClean)) {
          item.validation_status = 'MODEL_MISMATCH';
          quarantinedReviews.push(item);
          continue;
        }
      }

      // Rule 6: Eligible authentic review
      item.validation_status = 'VERIFIED_CORRESPONDENCE';
      eligibleReviews.push(item);
    }

    const status: ReviewLifecycleStatus = eligibleReviews.length > 0 ? 'COMPLETED' : 'NO_REVIEWS_FOUND';
    const provenanceNote = eligibleReviews.length > 0
      ? `${eligibleReviews.length} verified review(s) successfully retrieved and eligible for NLP aspect sentiment evaluation.${
          quarantinedReviews.length > 0 ? ` (${quarantinedReviews.length} quarantined: ${duplicateCount} duplicate(s)).` : ''
        }`
      : quarantinedReviews.length > 0
      ? `All ${quarantinedReviews.length} retrieved review(s) were quarantined (${duplicateCount} duplicates, ${
          quarantinedReviews.length - duplicateCount
        } low-entropy/mismatch).`
      : 'No eligible customer reviews available.';

    return {
      status,
      reviews_discovered: Math.max(discoveredCount, rawCandidateReviews.length),
      reviews_retrieved: rawCandidateReviews.length,
      reviews_validated: eligibleReviews.length + quarantinedReviews.length,
      reviews_eligible: eligibleReviews.length,
      unique_reviews_count: eligibleReviews.length,
      reviews_quarantined: quarantinedReviews.length,
      duplicate_reviews_count: duplicateCount,
      reviews_analyzed: eligibleReviews.length,
      retrieval_provenance: retrievalProvenance,
      eligible_review_items: eligibleReviews,
      quarantined_review_items: quarantinedReviews,
      provenance_note: provenanceNote,
      published_ratings_count: effectiveRatingsCount,
      published_written_reviews_count: effectiveWrittenCount,
      claimed_star_rating: effectiveStarRating,
    };
  }
}

export const reviewRetrieverService = new ReviewRetrieverService();
