/**
 * Grounded AI Assistant Evidence Synthesizer
 *
 * Extracts real signals from saved investigations, live report contexts,
 * or indexed MySQL catalog records, and synthesizes direct, concise,
 * evidence-backed answers for arbitrary custom user questions.
 */

export interface GroundedAspectItem {
  display_name: string;
  positive_mentions: number;
  negative_mentions: number;
  defect_risk_level?: string;
  sentiment_score?: number | null;
}

export interface GroundedContributionItem {
  title: string;
  status: string;
  delta: number;
  raw_score?: number | null;
  status_label?: string;
  description?: string;
}

export interface GroundedExactOffer {
  marketplace: string;
  seller_name?: string;
  price_inr: number;
  mrp_inr?: number;
  discount_percent?: number;
  retrieval_provenance?: string;
}

export interface GroundedReportEvidence {
  source: 'investigation_snapshot' | 'report_context' | 'catalog_record' | 'history_only';
  investigation_id: string | null;
  canonical_product_id: string | null;
  title: string;
  brand: string | null;
  category: string | null;
  marketplace: string | null;
  sku_identifier: string | null;
  listing_url: string | null;
  provenance: string | null;

  overall_trust_score: number | null;
  buying_suitability_score: number | null;
  overall_risk_tier: string | null;
  verdict_headline: string | null;
  recommendation: string | null;
  recommendation_rationale: string | null;
  non_masking_applied: boolean;
  non_masking_reason: string | null;
  sparse_evidence_applied: boolean;
  score_baseline: number | null;
  contributions: GroundedContributionItem[];
  dimensions: Array<{
    key: string;
    name: string;
    score: number | null;
    status: string;
    risk_level?: string;
    summary?: string;
    positive_signals: string[];
    risk_factors: string[];
    missing_data: string[];
  }>;

  observed_price_inr: number | null;
  claimed_mrp_inr: number | null;
  discount_percentage: number | null;
  price_verification_status: string | null;
  category_corridor_status: string | null;
  pricing_explanation: string | null;
  mrp_corridor: {
    status: string;
    min_inr: number | null;
    median_inr: number | null;
    max_inr: number | null;
    offers_count: number;
  } | null;
  selling_corridor: {
    status: string;
    min_inr: number | null;
    median_inr: number | null;
    max_inr: number | null;
    offers_count: number;
  } | null;
  exact_offers: GroundedExactOffer[];
  competing_alternatives: Array<{ title: string; marketplace: string; observed_price_inr: number }>;

  seller_name: string | null;
  seller_tier: string | null;
  seller_trust_score: number | null;
  fulfillment_channel: string | null;
  seller_explanation: string | null;
  domain_status: string | null;

  reviews_status: string | null;
  claimed_star_rating: number | null;
  published_ratings_count: number | null;
  reviews_analyzed_count: number;
  overall_sentiment_score: number | null;
  positive_pct: number | null;
  neutral_pct: number | null;
  negative_pct: number | null;
  rating_review_dissonance_detected: boolean;
  duplicate_clusters_found: number;
  aspects: GroundedAspectItem[];
  complaints: string[];
  review_limitations: string[];
  neural_model_note: string | null;

  clip_status: string | null;
  clip_verdict: string | null;
  clip_similarity_score: number | null;
  clip_predicted_brand: string | null;
  clip_predicted_model: string | null;
  clip_model_type: string | null;
  ocr_status: string | null;
  ocr_detected_text: string | null;
  ocr_detected_mrp: string | null;
  ocr_net_quantity: string | null;
  ocr_batch_code: string | null;

  reasons_to_consider: string[];
  reasons_for_caution: string[];
  doorstep_checklist: string[];
  missing_evidence: string[];
  specifications: Record<string, string>;
}

export interface GroundedAssistantReply {
  request_id: string;
  query: string;
  canonical_product_id: string | null;
  message: {
    role: 'assistant';
    content: string;
  };
  evidence_citations: string[];
  grounded_context: {
    status: string;
    source: string;
    investigation_id: string | null;
    grounded_dimensions: string[];
    invariants_enforced: string[];
  };
  provider_info: {
    provider: string;
    model: string;
    status: string;
  };
  timestamp: number;
}

function asNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function asString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

function formatInr(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount)) return 'unlisted';
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function buildGroundedEvidenceFromSnapshot(
  snapshot: Record<string, any>,
  meta?: {
    investigation_id?: string | null;
    canonical_product_id?: string | null;
    source?: GroundedReportEvidence['source'];
  }
): GroundedReportEvidence {
  const s1 = snapshot.section_1_overview || {};
  const s2 = snapshot.section_2_website_trust || {};
  const s3 = snapshot.section_3_seller_trust || {};
  const s4 = snapshot.section_4_multimodal_evidence || {};
  const s5 = snapshot.section_5_review_intelligence || {};
  const s6 = snapshot.section_6_visual_packaging || {};
  const s7 = snapshot.section_7_price_comparison || {};
  const s8 = snapshot.section_8_competing_products || {};
  const s9 = snapshot.section_9_buying_recommendation || {};
  const summary = snapshot.summary || {};
  const fiveDim = snapshot.five_dimension_trust || {};
  const breakdown = fiveDim.score_breakdown || {};
  const pricingIntegrity = s3.pricing_integrity || {};
  const corridorAnalysis = s7.price_corridor_analysis || {};
  const visionZeroShot = s6.zero_shot_vision || {};
  const visionComparison = s6.image_comparison || {};
  const visionProv = s6.neural_vision_provenance || {};
  const ocr = s6.packaging_ocr || {};
  const dimsObj = fiveDim.dimensions || {};

  const dimensions = Object.values(dimsObj)
    .filter((d: any) => d && typeof d === 'object')
    .map((d: any) => ({
      key: String(d.dimension_key || ''),
      name: String(d.dimension_name || d.dimension_key || 'Dimension'),
      score: asNumber(d.score),
      status: String(d.status || 'UNASSESSED'),
      risk_level: asString(d.risk_level) || undefined,
      summary: asString(d.summary) || undefined,
      positive_signals: asStringArray(d.positive_signals),
      risk_factors: asStringArray(d.risk_factors),
      missing_data: asStringArray(d.missing_data),
    }));

  const contributions: GroundedContributionItem[] = Array.isArray(breakdown.contributions)
    ? breakdown.contributions.map((c: any) => ({
        title: String(c.title || c.modality_name || c.key || 'Modality'),
        status: String(c.status || 'UNASSESSED'),
        delta: Number(c.delta || 0),
        raw_score: asNumber(c.raw_score),
        status_label: asString(c.status_label) || undefined,
        description: asString(c.description) || undefined,
      }))
    : [];

  const exactOffers: GroundedExactOffer[] = Array.isArray(s7.exact_offers)
    ? s7.exact_offers
        .filter((o: any) => o && asNumber(o.price_inr) !== null)
        .map((o: any) => ({
          marketplace: String(o.marketplace || 'Marketplace'),
          seller_name: asString(o.seller_name) || undefined,
          price_inr: Number(o.price_inr),
          mrp_inr: asNumber(o.mrp_inr) ?? undefined,
          discount_percent: asNumber(o.discount_percent) ?? undefined,
          retrieval_provenance: asString(o.retrieval_provenance) || undefined,
        }))
    : [];

  const mrpCorridorSrc = s7.mrp_corridor || corridorAnalysis.mrp_corridor || null;
  const sellingCorridorSrc = s7.selling_price_corridor || (
    asNumber(corridorAnalysis.corridor_min) !== null && exactOffers.length > 1
      ? {
          status: corridorAnalysis.status === 'MULTIPLE_VERIFIED_OFFERS' ? 'ESTABLISHED' : 'INSUFFICIENT_COMPARABLE_EVIDENCE',
          min_inr: corridorAnalysis.corridor_min,
          median_inr: corridorAnalysis.corridor_median,
          max_inr: corridorAnalysis.corridor_max,
          offers_count: exactOffers.length,
        }
      : null
  );

  const missingEvidenceSet = new Set<string>(asStringArray(fiveDim.evidence?.missing_evidence));
  if (asNumber(s1.observed_price_inr) === null) missingEvidenceSet.add('Verified listing selling price');
  if (asNumber(s1.claimed_mrp_inr) === null) missingEvidenceSet.add('Declared MRP');
  if ((s5.reviews_analyzed_count || 0) === 0) missingEvidenceSet.add('Analyzable written customer reviews');
  if (!ocr.detected_text) missingEvidenceSet.add('Statutory packaging OCR text');
  if (!visionComparison.visual_similarity_score && !visionProv.cosine_similarity_score) {
    missingEvidenceSet.add('Verified CLIP reference visual match');
  }
  if (!mrpCorridorSrc || mrpCorridorSrc.status === 'INSUFFICIENT_COMPARABLE_EVIDENCE') {
    missingEvidenceSet.add('Cross-marketplace exact-SKU MRP benchmark');
  }

  return {
    source: meta?.source || 'investigation_snapshot',
    investigation_id: meta?.investigation_id || asString(snapshot.investigation_id),
    canonical_product_id: meta?.canonical_product_id || asString(snapshot.canonical_product_id) || asString(summary.canonical_product_id),
    title: asString(summary.title) || asString(s1.title) || 'Investigated Marketplace Listing',
    brand: asString(summary.brand) || asString(s1.brand),
    category: asString(summary.category) || asString(s1.category),
    marketplace: asString(summary.marketplace) || asString(s1.marketplace),
    sku_identifier: asString(s1.sku_identifier),
    listing_url: asString(s1.listing_url),
    provenance: asString(summary.provenance) || asString(s1.provenance),

    overall_trust_score: asNumber(fiveDim.overall_trust_score) ?? asNumber(summary.overall_trust_score) ?? asNumber(s4.trust_score),
    buying_suitability_score: asNumber(summary.buying_suitability_score) ?? asNumber(s9.overall_suitability_score),
    overall_risk_tier: asString(summary.overall_risk_tier) || asString(fiveDim.overall_risk_level) || asString(s4.risk_tier),
    verdict_headline: asString(summary.verdict_headline) || asString(s9.verdict_title),
    recommendation: asString(fiveDim.recommendation) || asString(s9.recommendation_tier),
    recommendation_rationale: asString(fiveDim.recommendation_rationale) || asString(s9.summary_reasoning),
    non_masking_applied: Boolean(fiveDim.non_masking_applied || breakdown.non_masking_applied),
    non_masking_reason: asString(fiveDim.non_masking_reason),
    sparse_evidence_applied: Boolean(breakdown.sparse_evidence_applied),
    score_baseline: asNumber(breakdown.baseline),
    contributions,
    dimensions,

    observed_price_inr: asNumber(s1.observed_price_inr) ?? asNumber(pricingIntegrity.observed_price_inr),
    claimed_mrp_inr: asNumber(s1.claimed_mrp_inr) ?? asNumber(pricingIntegrity.claimed_mrp_inr),
    discount_percentage: asNumber(s1.discount_percentage) ?? asNumber(pricingIntegrity.discount_percentage),
    price_verification_status: asString(s1.price_verification_status),
    category_corridor_status: asString(pricingIntegrity.category_corridor_status) || asString(corridorAnalysis.status),
    pricing_explanation: asString(pricingIntegrity.anomaly_explanation) || asString(s7.data_provenance_note),
    mrp_corridor: mrpCorridorSrc
      ? {
          status: String(mrpCorridorSrc.status || 'INSUFFICIENT_COMPARABLE_EVIDENCE'),
          min_inr: asNumber(mrpCorridorSrc.min_inr),
          median_inr: asNumber(mrpCorridorSrc.median_inr),
          max_inr: asNumber(mrpCorridorSrc.max_inr),
          offers_count: Number(mrpCorridorSrc.offers_count || 0),
        }
      : null,
    selling_corridor: sellingCorridorSrc
      ? {
          status: String(sellingCorridorSrc.status || 'INSUFFICIENT_COMPARABLE_EVIDENCE'),
          min_inr: asNumber(sellingCorridorSrc.min_inr),
          median_inr: asNumber(sellingCorridorSrc.median_inr),
          max_inr: asNumber(sellingCorridorSrc.max_inr),
          offers_count: Number(sellingCorridorSrc.offers_count || 0),
        }
      : null,
    exact_offers: exactOffers,
    competing_alternatives: Array.isArray(s8.alternatives)
      ? s8.alternatives.slice(0, 3).map((a: any) => ({
          title: String(a.title || ''),
          marketplace: String(a.marketplace || ''),
          observed_price_inr: Number(a.observed_price_inr || 0),
        }))
      : [],

    seller_name: asString(s3.seller_name),
    seller_tier: asString(s3.seller_tier),
    seller_trust_score: asNumber(s3.seller_trust_score),
    fulfillment_channel: asString(s3.fulfillment_channel),
    seller_explanation: asString(s3.explanation),
    domain_status: asString(s2.trust_tier) || asString(s2.domain_status),

    reviews_status: asString(s5.status) || asString(s5.lifecycle_status),
    claimed_star_rating: asNumber(s5.claimed_star_rating) ?? asNumber(s3.rating_summary?.average_rating),
    published_ratings_count: asNumber(s5.published_ratings_count) ?? asNumber(s5.published_review_count),
    reviews_analyzed_count: Number(s5.reviews_analyzed_count || 0),
    overall_sentiment_score: asNumber(s5.overall_sentiment_score),
    positive_pct: asNumber(s5.sentiment_distribution?.positive_percentage),
    neutral_pct: asNumber(s5.sentiment_distribution?.neutral_percentage),
    negative_pct: asNumber(s5.sentiment_distribution?.negative_percentage),
    rating_review_dissonance_detected: Boolean(
      s5.rating_review_dissonance_detected || s5.suspicious_patterns?.rating_review_dissonance_detected
    ),
    duplicate_clusters_found: Number(s5.duplicate_review_indicators?.duplicate_clusters_found || 0),
    aspects: Array.isArray(s5.aspects)
      ? s5.aspects.map((a: any) => ({
          display_name: String(a.display_name || a.aspect || 'Aspect'),
          positive_mentions: Number(a.positive_mentions || 0),
          negative_mentions: Number(a.negative_mentions || 0),
          defect_risk_level: asString(a.defect_risk_level) || undefined,
          sentiment_score: asNumber(a.sentiment_score),
        }))
      : [],
    complaints: asStringArray(s5.complaints),
    review_limitations: asStringArray(s5.limitations),
    neural_model_note: asString(s5.neural_model_status?.note),

    clip_status: asString(visionProv.inference_status) || asString(visionZeroShot.status) || asString(s6.evaluation_state),
    clip_verdict: asString(visionComparison.visual_match_verdict) || asString(visionProv.verdict) || asString(s6.modality_status_note),
    clip_similarity_score: asNumber(visionComparison.visual_similarity_score) ?? asNumber(visionProv.cosine_similarity_score),
    clip_predicted_brand: asString(visionZeroShot.predicted_brand) || asString(visionComparison.predicted_brand),
    clip_predicted_model: asString(visionZeroShot.predicted_model) || asString(visionComparison.predicted_model),
    clip_model_type: asString(visionProv.model_type),
    ocr_status: asString(ocr.compliance_status),
    ocr_detected_text: asString(ocr.detected_text),
    ocr_detected_mrp: asString(ocr.detected_mrp),
    ocr_net_quantity: asString(ocr.net_quantity),
    ocr_batch_code: asString(ocr.batch_code),

    reasons_to_consider: asStringArray(s9.reasons_to_consider),
    reasons_for_caution: asStringArray(s9.reasons_for_caution),
    doorstep_checklist: asStringArray(s9.doorstep_verification_checklist),
    missing_evidence: Array.from(missingEvidenceSet),
    specifications: (s1.specifications && typeof s1.specifications === 'object') ? s1.specifications : {},
  };
}

export function buildGroundedEvidenceFromSystemHistory(
  conversationHistory?: Array<{ role: string; content: string }>
): GroundedReportEvidence | null {
  if (!Array.isArray(conversationHistory)) return null;
  const sysText = conversationHistory
    .filter((m) => m.role === 'system' && typeof m.content === 'string')
    .map((m) => m.content)
    .join('\n');
  if (!sysText.trim()) return null;

  const extractField = (prefix: string): string | null => {
    const match = sysText.match(new RegExp(`^${prefix}:\\s*(.+)$`, 'im'));
    return match ? match[1].trim() : null;
  };
  const extractInr = (val: string | null): number | null => {
    if (!val || /unlisted|unknown|n\/a/i.test(val)) return null;
    const digits = val.replace(/[^0-9.]/g, '');
    return digits ? Number(digits) : null;
  };

  const title = extractField('title') || 'Investigated Marketplace Listing';
  const scoreRaw = extractField('trust score');
  const scoreMatch = scoreRaw?.match(/(\d+)/);

  return {
    source: 'history_only',
    investigation_id: null,
    canonical_product_id: null,
    title,
    brand: extractField('brand'),
    category: extractField('category'),
    marketplace: extractField('marketplace'),
    sku_identifier: null,
    listing_url: null,
    provenance: 'SESSION_SYSTEM_CONTEXT',
    overall_trust_score: scoreMatch ? Number(scoreMatch[1]) : null,
    buying_suitability_score: null,
    overall_risk_tier: extractField('risk label'),
    verdict_headline: extractField('top findings'),
    recommendation: extractField('risk label'),
    recommendation_rationale: extractField('top findings'),
    non_masking_applied: false,
    non_masking_reason: null,
    sparse_evidence_applied: false,
    score_baseline: null,
    contributions: [],
    dimensions: [],
    observed_price_inr: extractInr(extractField('observed price')),
    claimed_mrp_inr: extractInr(extractField('claimed mrp')),
    discount_percentage: null,
    price_verification_status: null,
    category_corridor_status: null,
    pricing_explanation: null,
    mrp_corridor: null,
    selling_corridor: null,
    exact_offers: [],
    competing_alternatives: [],
    seller_name: extractField('seller'),
    seller_tier: null,
    seller_trust_score: null,
    fulfillment_channel: null,
    seller_explanation: null,
    domain_status: null,
    reviews_status: null,
    claimed_star_rating: null,
    published_ratings_count: null,
    reviews_analyzed_count: 0,
    overall_sentiment_score: null,
    positive_pct: null,
    neutral_pct: null,
    negative_pct: null,
    rating_review_dissonance_detected: false,
    duplicate_clusters_found: 0,
    aspects: [],
    complaints: [],
    review_limitations: [],
    neural_model_note: null,
    clip_status: null,
    clip_verdict: null,
    clip_similarity_score: null,
    clip_predicted_brand: null,
    clip_predicted_model: null,
    clip_model_type: null,
    ocr_status: null,
    ocr_detected_text: null,
    ocr_detected_mrp: null,
    ocr_net_quantity: null,
    ocr_batch_code: null,
    reasons_to_consider: [],
    reasons_for_caution: [],
    doorstep_checklist: [],
    missing_evidence: ['Detailed per-modality ledger unavailable in summary-only context'],
    specifications: {},
  };
}

function summarizePriceSection(ev: GroundedReportEvidence, citations: string[]): string {
  citations.push('Pricing & Cross-Marketplace Corridor Analysis');
  const priceText = ev.observed_price_inr !== null ? formatInr(ev.observed_price_inr) : 'not verified/unlisted';
  const mrpText = ev.claimed_mrp_inr !== null ? formatInr(ev.claimed_mrp_inr) : 'not listed';
  const discText = ev.discount_percentage !== null ? ` (${ev.discount_percentage}% below claimed MRP)` : '';
  const parts: string[] = [`• **Observed Price & MRP:** Listed at ${priceText} against MRP ${mrpText}${discText}.`];

  if (ev.mrp_corridor && ev.mrp_corridor.status === 'ESTABLISHED' && ev.mrp_corridor.median_inr !== null) {
    parts.push(
      `• **MRP Reference Corridor:** Verified exact-product MRP across ${ev.mrp_corridor.offers_count} offer(s) sits between ${formatInr(ev.mrp_corridor.min_inr)} and ${formatInr(ev.mrp_corridor.max_inr)} (median ${formatInr(ev.mrp_corridor.median_inr)}).`
    );
  } else {
    parts.push('• **MRP Reference Corridor:** `INSUFFICIENT_COMPARABLE_EVIDENCE` — no verified identical-variant cross-marketplace MRP baseline was established, so discount size alone is not treated as counterfeit proof.');
  }

  if (ev.exact_offers.length > 1) {
    const others = ev.exact_offers
      .slice(0, 3)
      .map((o) => `${o.marketplace}: ${formatInr(o.price_inr)}${o.mrp_inr ? ` (MRP ${formatInr(o.mrp_inr)})` : ''}`)
      .join('; ');
    parts.push(`• **Exact-Product Offers (${ev.exact_offers.length}):** ${others}.`);
  } else if (ev.pricing_explanation) {
    parts.push(`• **Pricing Note:** ${ev.pricing_explanation}`);
  }
  return parts.join('\n');
}

function summarizeSellerSection(ev: GroundedReportEvidence, citations: string[]): string {
  citations.push('Dimension 2: Seller Reliability & Website Legitimacy');
  const sellerLabel = ev.seller_name || 'Not disclosed in extracted HTML';
  const tierLabel = ev.seller_tier || 'UNVERIFIED / STANDARD';
  const scoreLabel = ev.seller_trust_score !== null ? `${ev.seller_trust_score}/100` : 'Unassessed';
  const fulfillment = ev.fulfillment_channel || 'Not specified';
  const parts = [
    `• **Seller & Fulfillment:** ${sellerLabel} (Tier: ${tierLabel}, Seller Score: ${scoreLabel}, Fulfillment: ${fulfillment}) on ${ev.marketplace || 'the inspected platform'}.`,
  ];
  if (ev.domain_status) {
    parts.push(`• **Domain / Platform Legitimacy:** ${ev.domain_status}.`);
  }
  if (ev.seller_explanation) {
    parts.push(`• **Seller Finding:** ${ev.seller_explanation}`);
  }
  return parts.join('\n');
}

function summarizeReviewsSection(ev: GroundedReportEvidence, citations: string[]): string {
  citations.push('Dimension 1: Review NLP & ABSA Intelligence');
  if (ev.reviews_analyzed_count === 0) {
    const ratingInfo = ev.claimed_star_rating !== null
      ? `The page displays ${ev.claimed_star_rating}/5 stars${ev.published_ratings_count ? ` across ${ev.published_ratings_count.toLocaleString('en-IN')} aggregate ratings` : ''}, `
      : '';
    return `• **Reviews Unassessed (Zero-Penalty Invariant):** ${ratingInfo}no analyzable written reviews were retrieved (${ev.reviews_status || 'UNASSESSED'}), so TrustSphere neither fabricates complaints nor penalizes missing review text.`;
  }

  const parts: string[] = [];
  const ratingStr = ev.claimed_star_rating !== null
    ? `${ev.claimed_star_rating}/5★ (${ev.published_ratings_count ? `${ev.published_ratings_count.toLocaleString('en-IN')} total ratings, ` : ''}${ev.reviews_analyzed_count} written reviews analyzed)`
    : `${ev.reviews_analyzed_count} written reviews analyzed`;
  const distStr = ev.positive_pct !== null
    ? ` — ${ev.positive_pct}% positive, ${ev.neutral_pct ?? 0}% neutral, ${ev.negative_pct ?? 0}% negative`
    : '';
  parts.push(`• **Review Sample & Sentiment:** ${ratingStr}${distStr}.`);

  if (ev.aspects.length > 0) {
    const topAspects = ev.aspects
      .slice(0, 4)
      .map((a) => `${a.display_name} (+${a.positive_mentions}/-${a.negative_mentions}${a.defect_risk_level && a.defect_risk_level !== 'LOW' ? `, ${a.defect_risk_level} risk` : ''})`)
      .join('; ');
    parts.push(`• **Key Aspects (ABSA):** ${topAspects}.`);
  }

  if (ev.rating_review_dissonance_detected) {
    const smallSampleNote = ev.reviews_analyzed_count < 10
      ? ' Because the extracted written review sample is small, this is weighted cautiously rather than treated as automatic fraud.'
      : '';
    parts.push(`• **Rating vs. Review Comparison:** Divergence flagged between the headline star rating and the written review tone.${smallSampleNote}`);
  }
  if (ev.duplicate_clusters_found > 0) {
    parts.push(`• **Duplicate Clusters:** ${ev.duplicate_clusters_found} near-duplicate cluster(s) detected by TF-IDF cosine similarity.`);
  }
  if (ev.complaints.length > 0) {
    parts.push(`• **Observed Negative Themes:** ${ev.complaints.slice(0, 2).join('; ')}.`);
  }
  return parts.join('\n');
}

function summarizeVisualAndOcrSection(ev: GroundedReportEvidence, citations: string[]): string {
  citations.push('Modality 5 & 6: CLIP Reference CV & Packaging OCR');
  const parts: string[] = [];

  if (ev.clip_similarity_score !== null || ev.clip_verdict) {
    const simPct = ev.clip_similarity_score !== null
      ? `${Math.round(ev.clip_similarity_score <= 1 ? ev.clip_similarity_score * 100 : ev.clip_similarity_score)}%`
      : 'not scored';
    const predIdentity = [ev.clip_predicted_brand, ev.clip_predicted_model].filter(Boolean).join(' ') || 'not cleanly isolated';
    parts.push(
      `• **Visual CLIP Comparison:** ${ev.clip_verdict || ev.clip_status || 'Evaluated'} (cosine similarity ${simPct}; visual identity cue: ${predIdentity}). Note: CLIP evaluates visual similarity only and cannot independently prove physical authenticity.`
    );
  } else {
    parts.push('• **Visual CLIP Comparison:** `UNASSESSED` — no reference visual comparison score is available for this listing.');
  }

  if (ev.ocr_detected_text) {
    const metroParts = [
      ev.ocr_detected_mrp ? `MRP: ${ev.ocr_detected_mrp}` : null,
      ev.ocr_net_quantity ? `Net Qty: ${ev.ocr_net_quantity}` : null,
      ev.ocr_batch_code ? `Batch: ${ev.ocr_batch_code}` : null,
    ].filter(Boolean);
    parts.push(
      `• **Packaging OCR (${ev.ocr_status || 'EVALUATED'}):** Extracted text snippet available${metroParts.length > 0 ? ` (${metroParts.join(', ')})` : ' (statutory MRP/batch declarations were not clearly readable in the image)'}.`
    );
  } else {
    parts.push('• **Packaging OCR:** No readable statutory packaging text or MRP sticker was extracted from the available product image.');
  }
  return parts.join('\n');
}

function summarizeScoreAndVerdict(ev: GroundedReportEvidence, citations: string[]): string {
  citations.push('Decoupled 4-Dimension Trust Ledger');
  const scoreStr = ev.overall_trust_score !== null ? `${ev.overall_trust_score}/100` : 'Unassessed';
  const tierStr = ev.overall_risk_tier || 'MODERATE';
  const recStr = ev.recommendation || 'PROCEED_WITH_CAUTION';
  const parts = [
    `• **Verdict & Score:** **${ev.title}** scored **${scoreStr}** (${tierStr}, Recommendation: **${recStr}**).`,
  ];

  if (ev.contributions.length > 0 && ev.score_baseline !== null) {
    const contribs = ev.contributions
      .map((c) => `${c.title}: ${c.delta >= 0 ? `+${c.delta}` : c.delta} (${c.status_label || c.status})`)
      .join(', ');
    parts.push(`• **Score Ledger:** Starts at baseline ${ev.score_baseline} -> ${contribs}.`);
  }

  if (ev.non_masking_applied) {
    parts.push(`• **Non-Masking Guard Triggered:** ${ev.non_masking_reason || 'A severe confirmed risk signal prevented platform reputation from masking the verdict.'}`);
  } else if (ev.sparse_evidence_applied) {
    parts.push('• **Sparse Evidence Guard:** Limited live evidence caps overall confidence without falsely inflating trust.');
  }

  if (ev.reasons_for_caution.length > 0) {
    parts.push(`• **Main Cautions:** ${ev.reasons_for_caution.slice(0, 2).join('; ')}.`);
  } else if (ev.reasons_to_consider.length > 0) {
    parts.push(`• **Supporting Signals:** ${ev.reasons_to_consider.slice(0, 2).join('; ')}.`);
  }
  return parts.join('\n');
}

export function synthesizeGroundedAssistantReply(
  query: string,
  ev: GroundedReportEvidence | null,
  conversationHistory?: Array<{ role: string; content: string }>
): GroundedAssistantReply {
  const qRaw = query.trim();
  const q = qRaw.toLowerCase();
  const citations: string[] = [];

  if (!ev) {
    return {
      request_id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      query: qRaw,
      canonical_product_id: null,
      message: {
        role: 'assistant',
        content:
          'No active product investigation context was attached to this question. Open a TrustSphere investigation report or submit a marketplace URL first so I can answer using real extracted price, seller, review, OCR, and CLIP evidence.',
      },
      evidence_citations: ['No active investigation snapshot provided'],
      grounded_context: {
        status: 'NO_INVESTIGATION_CONTEXT',
        source: 'none',
        investigation_id: null,
        grounded_dimensions: [],
        invariants_enforced: ['Zero-Penalty Invariant', 'Non-Masking Invariant'],
      },
      provider_info: {
        provider: 'trustsphere-grounded-synthesizer',
        model: 'evidence-grounded-m4.5',
        status: 'GROUNDED_NO_CONTEXT',
      },
      timestamp: Date.now() / 1000,
    };
  }

  const wantsScoreOrBuy = /\b(why|score|verdict|safe\w*|buy\w*|recommend\w*|should i|worth|trust\w*|risk\w*|counterfeit\w*|fake\w*|genuine\w*|legit\w*|red flag\w*|down|penalt\w*|drag\w*|mask\w*)\b/i.test(q);
  const wantsPrice = /\b(price\w*|pricing|mrp|discount\w*|corridor\w*|cheap\w*|cost\w*|expensive|deal\w*|offer\w*|compar\w*|amazon|flipkart|myntra|ajio|croma)\b/i.test(q);
  const wantsSeller = /\b(sell\w*|sold by|merchant\w*|vendor\w*|fulfill\w*|platform\w*|domain\w*|official\w*|authori[sz]ed|store\w*)\b/i.test(q);
  const wantsReviews = /\b(review\w*|rating\w*|sentiment\w*|star\w*|absa|aspect\w*|defect\w*|complaint\w*|hinglish|duplicat\w*|cluster\w*|discord\w*|mismatch\w*|feedback|customer\w*)\b/i.test(q);
  const wantsVisionOcr = /\b(image\w*|photo\w*|pic\w*|clip|vision|visual\w*|ocr|packag\w*|label\w*|batch\w*|metrology|sticker\w*|font\w*|logo\w*)\b/i.test(q);
  const wantsModels = /\b(muril|vader|tfidf|tf-idf|cosine|onnx|tesseract|model\w*|algorithm\w*|trained|machine learning|nlp)\b/i.test(q);
  const wantsMissing = /\b(missing|unassessed|limit\w*|uncertain\w*|confidence|unknown|gap\w*|sparse|zero.?penalty|not checked)\b/i.test(q);
  const wantsDoorstep = /\b(doorstep|deliver\w*|check before|open box|return\w*|unbox\w*|inspect\w*)\b/i.test(q);

  // Check if user asks about a specific ABSA aspect or product specification
  const matchedAspects = ev.aspects.filter((a) =>
    q.includes(a.display_name.toLowerCase()) ||
    a.display_name.toLowerCase().split(/\s+/).some((tok) => tok.length > 3 && q.includes(tok))
  );
  const specEntries = Object.entries(ev.specifications || {});
  const asksSpecs = /\b(specs?|specifications?|details|features|dimensions|material|water\w*)\b/i.test(q);
  const matchedSpecs = specEntries.filter(([k, v]) => {
    const keyNormalized = k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
    const keyTokens = keyNormalized.split(/\s+/).filter((t) => t.length >= 4);
    const valStr = typeof v === 'string' ? v.toLowerCase() : '';
    return (
      q.includes(k.toLowerCase()) ||
      keyTokens.some((tok) => q.includes(tok) || (tok.startsWith('water') && q.includes('water'))) ||
      (valStr.length > 0 && q.includes(valStr))
    );
  });
  const effectiveSpecs = matchedSpecs.length > 0 ? matchedSpecs : (asksSpecs && specEntries.length > 0 ? specEntries : []);

  // Unknown product attribute / warranty / manufacturing date check when OCR & specs don't have it
  const asksUnverifiedClaim = /\b(warrant\w*|guarante\w*|expir\w*|manufactur\w*|serial\w*|imei|gst\w*|bis|isi|fssai|ingredient\w*|origin|country of origin|waterproof|mah|ram|weight)\b/i.test(q);

  const sections: string[] = [];
  const headerLine = `Grounded findings for **${ev.title}** (${ev.marketplace || 'Marketplace'}):`;

  if (wantsScoreOrBuy) sections.push(summarizeScoreAndVerdict(ev, citations));
  if (wantsPrice) sections.push(summarizePriceSection(ev, citations));
  if (wantsSeller) sections.push(summarizeSellerSection(ev, citations));
  if (wantsReviews) sections.push(summarizeReviewsSection(ev, citations));
  if (wantsVisionOcr) sections.push(summarizeVisualAndOcrSection(ev, citations));

  if (matchedAspects.length > 0 && !wantsReviews) {
    citations.push('Targeted Review Aspect Lookup (NLP ABSA)');
    const aspectSummary = matchedAspects
      .map((a) => `**${a.display_name}**: +${a.positive_mentions} positive vs -${a.negative_mentions} negative mentions (risk: ${a.defect_risk_level || 'LOW'})`)
      .join('; ');
    sections.push(`• **Matched Review Aspect(s):** ${aspectSummary}.`);
  }

  if (effectiveSpecs.length > 0) {
    citations.push('Extracted Listing Specifications');
    sections.push(
      `• **Extracted Specs:** ${effectiveSpecs.slice(0, 4).map(([k, v]) => `${k}: ${v}`).join('; ')}.`
    );
  } else if (asksUnverifiedClaim && !ev.ocr_detected_text) {
    citations.push('Evidence Gap Disclosure');
    sections.push(
      `• **Specific Claim Not Verified:** The scraped listing attributes and OCR text do not contain explicit verified data for that specification, so TrustSphere cannot confirm it from this scan alone.`
    );
  }

  if (wantsModels) {
    citations.push('Actual Runtime NLP & CV Architecture');
    sections.push(
      `• **Active Models:** TrustSphere ran lexicon/VADER-style multilingual ABSA (English + Hinglish), TF-IDF cosine similarity for duplicate review detection, heuristic seller/domain checks, and ONNX CLIP/Tesseract OCR where media was supplied. ${ev.neural_model_note || 'Note: supervised MuRIL classifier heads are NOT trained or run locally.'}`
    );
  }

  if (wantsMissing) {
    citations.push('Zero-Penalty & Missing Evidence Ledger');
    if (ev.missing_evidence.length > 0) {
      sections.push(
        `• **Missing / Unassessed Evidence (${ev.missing_evidence.length}):** ${ev.missing_evidence.join(', ')}. Under the Zero-Penalty Invariant, missing modalities reduce confidence instead of inventing fraud.`
      );
    } else {
      sections.push('• **Evidence Coverage:** Core pricing, seller, review, and visual checks had extracted data in this scan.');
    }
  }

  if (wantsDoorstep) {
    citations.push('Section 9: Doorstep Verification Checklist');
    if (ev.doorstep_checklist.length > 0) {
      sections.push(`• **Doorstep Checks:** ${ev.doorstep_checklist.slice(0, 3).join(' | ')}`);
    } else {
      sections.push('• **Doorstep Checks:** Record an unboxing video, match packaging MRP/batch code with the listing invoice, and verify seal integrity.');
    }
  }

  // Catch-all for any arbitrary custom phrasing (e.g., short follow-ups, "tell me everything", unique phrasing)
  if (sections.length === 0) {
    const prevUserMsgs = (conversationHistory || []).filter((m) => m.role === 'user');
    sections.push(summarizeScoreAndVerdict(ev, citations));
    sections.push(summarizePriceSection(ev, citations));
    if (ev.reviews_analyzed_count > 0 || ev.rating_review_dissonance_detected) {
      sections.push(summarizeReviewsSection(ev, citations));
    }
    if (ev.missing_evidence.length > 0) {
      sections.push(`• **Missing Data Note:** Not verified in this scan: ${ev.missing_evidence.slice(0, 4).join(', ')}.`);
    }
    if (asksUnverifiedClaim) {
      sections.push('• **Unverified Attribute:** No matching warranty/compliance/specification text was present in extracted metadata or OCR.');
    } else if (prevUserMsgs.length > 0 && q.split(/\s+/).length <= 5) {
      sections.push(`• **Direct Response:** Addressing "${qRaw}" from the full scan above—ask about price, MRP corridor, seller, reviews, OCR, CLIP, or missing evidence for deeper detail.`);
    }
  }

  // Avoid duplicate citations while keeping order
  const uniqueCitations = Array.from(new Set(citations));

  return {
    request_id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    query: qRaw,
    canonical_product_id: ev.canonical_product_id,
    message: {
      role: 'assistant',
      content: `${headerLine}\n\n${sections.join('\n')}`,
    },
    evidence_citations: uniqueCitations,
    grounded_context: {
      status: 'GROUNDED_DETERMINISTIC_SYNTHESIS',
      source: ev.source,
      investigation_id: ev.investigation_id,
      grounded_dimensions: [
        'Product Quality',
        'Seller Reliability',
        'Listing Authenticity',
        'Website Legitimacy',
      ],
      invariants_enforced: ['Non-Masking Invariant', 'Zero-Penalty Invariant'],
    },
    provider_info: {
      provider: 'trustsphere-grounded-synthesizer',
      model: 'evidence-grounded-m4.5',
      status: 'GROUNDED_SYNTHESIS',
    },
    timestamp: Date.now() / 1000,
  };
}
