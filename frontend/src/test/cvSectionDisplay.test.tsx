import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InvestigationDetailPage } from '../features/investigation/InvestigationDetailPage';
import { ProductIntelligenceReport } from '../services/investigateService';

function buildBaseReport(overrides?: Partial<ProductIntelligenceReport['section_6_visual_packaging']>): ProductIntelligenceReport {
  return {
    investigation_id: 'inv_cv_test_1',
    timestamp: '2026-12-02T03:00:00.000Z',
    summary: {
      title: 'Women Running Grip Foam Cushion Shoes, Jogflow 190.1 - White/Purple',
      brand: 'DECATHLON',
      category: 'Footwear',
      marketplace: 'Decathlon India',
      overall_trust_score: 76,
      overall_risk_tier: 'LOW',
      buying_suitability_score: 76,
      suitability_category: 'PROCEED_WITH_CAUTION',
      verdict_headline: 'Verified visual check.',
      provenance: 'LIVE',
    },
    section_1_overview: {
      title: 'Women Running Grip Foam Cushion Shoes, Jogflow 190.1 - White/Purple',
      brand: 'DECATHLON',
      category: 'Footwear',
      marketplace: 'Decathlon India',
      listing_url: 'https://www.decathlon.in/p/8832420/jogflow-190-1-women-s-running-shoes-white-purple',
      primary_image_url: 'https://contents.mediadecathlon.com/p2606964/jogflow.jpg',
      observed_price_inr: 2499,
      claimed_mrp_inr: 3399,
      discount_percentage: 26,
      sku_identifier: '8832420',
      specifications: {},
      retrieval_timestamp: '2026-12-02T03:00:00.000Z',
      provenance: 'LIVE',
      status_note: 'Verified',
    },
    section_2_website_trust: {
      domain: 'decathlon.in',
      trust_score: 95,
      trust_tier: 'VERIFIED_OFFICIAL_STORE',
      is_https: true,
      organization_identity: 'Decathlon Sports India Pvt Ltd',
      registered_entity: 'Decathlon Sports India Pvt Ltd',
      grievance_officer_available: true,
      return_policy_status: 'STANDARD_RETURN',
      payment_security_indicator: 'TLS_1_3',
      supporting_evidence: [],
      concerning_signals: [],
      unavailable_checks: [],
      explanation: 'Official brand domain.',
    },
    section_3_seller_trust: {
      seller_name: 'Decathlon Sports India',
      seller_tier: 'OFFICIAL_BRAND',
      seller_trust_score: 92,
      risk_tier: 'LOW',
      fulfillment_channel: 'Direct Brand Warehouse Dispatch',
      fulfillment_risk: 'LOW',
      rating_summary: { average_rating: 4.7, total_ratings_estimate: '4,760 ratings', is_rating_satisfactory: true },
      pricing_integrity: {
        is_steep_discount_anomaly: false,
        discount_percentage: 26,
        observed_price_inr: 2499,
        claimed_mrp_inr: 3399,
        category_corridor_status: 'WITHIN_NORMAL_RANGE',
        anomaly_explanation: 'Normal',
      },
      supporting_evidence: [],
      concerning_signals: [],
      explanation: 'Direct dispatch.',
    },
    section_4_multimodal_evidence: {
      risk_tier: 'LOW',
      trust_score: 76,
      confidence_score: 0.85,
      zero_penalty_invariant_applied: true,
      radar_signals: [],
      modality_coverage: [],
      defect_matrix: [],
    },
    section_5_review_intelligence: {
      overall_sentiment_score: 0.48,
      satisfaction_index: 74,
      aspects: [],
      rating_review_dissonance_detected: false,
      positive_themes: [],
      negative_themes: [],
      complaints: [],
      reviews_analyzed_count: 34,
      sample_reviews: [],
      status: 'EVALUATED',
    },
    section_6_visual_packaging: {
      evaluation_state: 'COMPLETED',
      image_uploaded: true,
      resolution_tier: 'HIGH_RES',
      dimensions: '1000 x 1000px',
      laplacian_blur_score: 165,
      is_sharp: true,
      quality_status: 'Sharp / Studio Quality',
      white_background_detected: true,
      packaging_ocr: {
        compliance_status: 'NO_PACKAGING_TEXT_DETECTED',
        detected_text: null,
        detected_mrp: null,
        net_quantity: null,
        batch_code: null,
      },
      zero_shot_vision: {
        status: 'COMPLETED',
        predicted_category: 'Footwear',
        category_confidence: 0.94,
        predicted_brand: null,
        predicted_model: null,
        brand_confidence: null,
        matched_reference_brand: 'Guava',
        matched_reference_model: 'Guava Brown Casual Derby Lace-Up Shoes',
        visual_similarity_score: 82,
        identity_verification_status: 'UNVERIFIED_VISUAL_SIMILARITY_ONLY',
        title_consistency_match: null,
      },
      image_comparison: {
        listing_image_url: 'https://contents.mediadecathlon.com/p2606964/jogflow.jpg',
        reference_image_url: '/api/v1/investigate/reference-asset/48FE3WZZ3CZ6',
        reference_image_available: true,
        reference_source: 'Authentic Manufacturer Reference Catalog',
        reference_source_url: 'http://www.flipkart.com/guava-brown-casuals-shoes/p/itme48fe6fwh7492?pid=SHOE48FE3WZZ3CZ6',
        reference_authority: 'AUTHORIZED_MARKETPLACE_ARCHIVE',
        reference_image_hash: '89bab819350c19344b1ffa2978782dd5e95f5f89ba5d451e9f1ffa18d72e8426',
        reference_product_identity: 'Guava — Guava Brown Casual Derby Lace-Up Shoes (SKU: 48FE3WZZ3CZ6)',
        matched_reference_brand: 'Guava',
        matched_reference_model: 'Guava Brown Casual Derby Lace-Up Shoes',
        predicted_brand: null,
        predicted_model: null,
        predicted_category: 'Footwear',
        identity_verification_status: 'UNVERIFIED_VISUAL_SIMILARITY_ONLY',
        visual_similarity_score: 82,
        visual_match_verdict: 'VISUAL_SIMILARITY_ONLY',
        logo_alignment_pct: 76,
        material_finish_pct: 74,
        packaging_conformity_pct: 90,
        concordance_notes: [
          'CLIP ViT-B/32 ONNX INT8 nearest catalog neighbor is Guava (SKU 48FE3WZZ3CZ6).',
        ],
        catalog_spec_id: '48FE3WZZ3CZ6',
      },
      modality_status_note: 'Product photo inspected via CLIP ViT-B/32 ONNX INT8.',
      ...overrides,
    },
    section_7_price_comparison: {
      price_corridor_analysis: {
        listing_price: 2499,
        claimed_mrp: 3399,
        corridor_min: 2000,
        corridor_median: 2500,
        corridor_max: 3500,
        fake_threshold: 1200,
        is_anomalous: false,
        status: 'SINGLE_OFFER_ONLY',
      },
      exact_offers: [],
      price_dispersion_inr: 0,
      data_provenance_note: 'Single seller.',
    },
    section_8_competing_products: {
      status: 'NO_ALTERNATIVES_FOUND',
      alternatives: [],
      comparison_summary: 'None',
      search_context: {
        category_searched: 'Footwear',
        normalized_categories: ['Footwear'],
        price_min_inr: 1500,
        price_max_inr: 3500,
        sources_checked: 'Catalog',
        total_candidates_found: 0,
        explanation: 'None',
      },
    },
    section_9_buying_recommendation: {
      overall_suitability_score: 76,
      recommendation_tier: 'PROCEED_WITH_CAUTION',
      verdict_title: 'Proceed with Caution',
      summary_reasoning: 'Legitimate store listing.',
      dimension_scores: {
        specification_match: 80,
        review_quality_and_satisfaction: 74,
        price_competitiveness: 80,
        feature_to_price_value: 78,
      },
      reasons_to_consider: [],
      reasons_for_caution: [],
      explicit_trust_warning: null,
      doorstep_verification_checklist: [],
    },
    report_html: '',
  };
}

function renderReport(report: ProductIntelligenceReport) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[{ pathname: `/investigate/${report.investigation_id}`, state: { report } }]}>
        <Routes>
          <Route path="/investigate/:id" element={<InvestigationDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Phase 2B Computer Vision UI Separation & Verified-Only Reference Handling', () => {
  it('suppresses unverified catalog visual-similarity leaks and requires exact verified reference matches', () => {
    const report = buildBaseReport();
    renderReport(report);

    // Final Recommendation must never show "Unverified (Visual Similarity Only)"
    expect(screen.queryByText(/Unverified \(Visual Similarity Only\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Guava (Footwear)')).not.toBeInTheDocument();

    // Open Technical View (Section 6 CV Inspection & Reference Comparison)
    fireEvent.click(screen.getByText(/Technical View/i));

    // Unrelated VISUAL_SIMILARITY_ONLY must show Reference Unavailable rather than misleading catalog match
    expect(screen.getAllByText(/Reference Unavailable/i).length).toBeGreaterThan(0);
    expect(screen.queryByText('VISUAL_SIMILARITY_ONLY')).not.toBeInTheDocument();
    expect(screen.queryByAltText('Reference Catalog Asset')).not.toBeInTheDocument();
  });

  it('displays Verified Reference Asset Traceability when EXACT_PRODUCT_MATCH is verified', () => {
    const base = buildBaseReport();
    const report = buildBaseReport({
      zero_shot_vision: {
        ...base.section_6_visual_packaging.zero_shot_vision,
        identity_verification_status: 'VERIFIED_EXACT_MATCH',
      },
      image_comparison: {
        ...base.section_6_visual_packaging.image_comparison!,
        identity_verification_status: 'VERIFIED_EXACT_MATCH',
        visual_match_verdict: 'EXACT_PRODUCT_MATCH',
        visual_similarity_score: 88,
      },
    });
    renderReport(report);
    fireEvent.click(screen.getByText(/Technical View/i));

    expect(screen.getByText('EXACT_PRODUCT_MATCH')).toBeInTheDocument();
    expect(screen.getByText('CLIP Similarity: 88%')).toBeInTheDocument();
    expect(screen.getByText('/api/v1/investigate/reference-asset/48FE3WZZ3CZ6')).toBeInTheDocument();
    expect(screen.getByText('AUTHORIZED_MARKETPLACE_ARCHIVE')).toBeInTheDocument();

    // Simulate broken reference image load error -> explicit unavailable fallback renders cleanly
    const refImg = screen.getByAltText('Reference Catalog Asset');
    fireEvent.error(refImg);
    expect(screen.getByText(/Manufacturer Reference Image Unavailable/i)).toBeInTheDocument();
  });

  it('shows Reference Unavailable panel when reference_image_url is null without rendering a broken img', () => {
    const base = buildBaseReport();
    const report = buildBaseReport({
      zero_shot_vision: {
        ...base.section_6_visual_packaging.zero_shot_vision,
        identity_verification_status: 'VERIFIED_EXACT_MATCH',
      },
      image_comparison: {
        ...base.section_6_visual_packaging.image_comparison!,
        identity_verification_status: 'VERIFIED_EXACT_MATCH',
        visual_match_verdict: 'EXACT_PRODUCT_MATCH',
        reference_image_url: null,
        reference_image_available: false,
      },
    });
    renderReport(report);
    fireEvent.click(screen.getByText(/Technical View/i));

    expect(screen.getByText(/Manufacturer Reference Image Unavailable/i)).toBeInTheDocument();
    expect(screen.queryByAltText('Reference Catalog Asset')).not.toBeInTheDocument();
  });

  it('recognizes DIRECT_BRAND_FLAGSHIP sellers, suppresses fake ₹699 chart when price is null, and reflects Soft Focus blur', () => {
    const base = buildBaseReport({ is_sharp: false, laplacian_blur_score: 42.5 });
    base.section_1_overview.observed_price_inr = null;
    base.section_1_overview.claimed_mrp_inr = null;
    base.section_1_overview.discount_percentage = null;
    base.section_3_seller_trust.seller_tier = 'DIRECT_BRAND_FLAGSHIP';
    renderReport(base);

    fireEvent.click(screen.getByText(/Technical View/i));
    expect(screen.getByText(/Official Brand Flagship \(\+12 Trust Delta\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Observed listing selling price could not be verified/i)).toBeInTheDocument();
    expect(screen.getByText(/42\.5 \(Soft Focus\)/i)).toBeInTheDocument();
  });
});
