import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InvestigationDetailPage } from '../features/investigation/InvestigationDetailPage';
import { investigateService, ProductIntelligenceReport } from '../services/investigateService';

function buildReportFixture(): ProductIntelligenceReport {
  return {
    investigation_id: 'inv_m45_ui_test',
    timestamp: '2026-12-02T12:00:00.000Z',
    summary: {
      title: 'Roadster Chrono Analog Watch RX-400',
      brand: 'Roadster',
      category: 'Watches',
      marketplace: 'Myntra',
      overall_trust_score: 79,
      overall_risk_tier: 'LOW',
      buying_suitability_score: 79,
      suitability_category: 'PROCEED_CONFIDENTLY',
      verdict_headline: 'Promotional sale verified with clean reviews.',
      provenance: 'LIVE_STRUCTURED_PAGE',
    },
    section_1_overview: {
      title: 'Roadster Chrono Analog Watch RX-400',
      brand: 'Roadster',
      category: 'Watches',
      marketplace: 'Myntra',
      listing_url: 'https://www.myntra.com/watches/roadster/123/buy',
      primary_image_url: null,
      observed_price_inr: 749,
      claimed_mrp_inr: 2999,
      discount_percentage: 75,
      sku_identifier: 'RX-400',
      specifications: {},
      retrieval_timestamp: '2026-12-02T12:00:00.000Z',
      provenance: 'LIVE_STRUCTURED_PAGE',
      status_note: 'Verified',
    },
    section_2_website_trust: {
      domain: 'myntra.com',
      trust_score: 96,
      trust_tier: 'REPUTABLE_ESTABLISHED',
      is_https: true,
      organization_identity: 'Myntra Designs Pvt Ltd',
      registered_entity: 'Myntra Designs Pvt Ltd',
      grievance_officer_available: true,
      return_policy_status: 'STANDARD_RETURN',
      payment_security_indicator: 'TLS_1_3',
      supporting_evidence: [],
      concerning_signals: [],
      unavailable_checks: [],
      explanation: 'Established marketplace domain.',
    },
    section_3_seller_trust: {
      seller_name: 'Supercom Net',
      seller_tier: 'VERIFIED_ENTERPRISE_MERCHANT',
      seller_trust_score: 88,
      risk_tier: 'LOW',
      fulfillment_channel: 'Myntra Assured',
      fulfillment_risk: 'LOW',
      rating_summary: { average_rating: 4.4, total_ratings_estimate: '1,200 ratings', is_rating_satisfactory: true },
      pricing_integrity: {
        is_steep_discount_anomaly: false,
        discount_percentage: 75,
        observed_price_inr: 749,
        claimed_mrp_inr: 2999,
        category_corridor_status: 'PROMOTIONAL_RETAIL_DISCOUNT',
        anomaly_explanation: '75% discount reflects promotional sale.',
      },
      supporting_evidence: ['Verified corporate seller'],
      concerning_signals: [],
      explanation: 'Reliable enterprise merchant.',
    },
    section_4_multimodal_evidence: {
      risk_tier: 'LOW',
      trust_score: 79,
      confidence_score: 80,
      zero_penalty_invariant_applied: true,
      radar_signals: [],
      modality_coverage: [],
      defect_matrix: [],
    },
    section_5_review_intelligence: {
      overall_sentiment_score: 0.72,
      satisfaction_index: 84,
      aspects: [],
      rating_review_dissonance_detected: false,
      positive_themes: ['Comfortable strap'],
      negative_themes: [],
      complaints: [],
      reviews_analyzed_count: 6,
      duplicate_review_indicators: { duplicate_clusters_found: 0, duplicate_reviews_count: 0, is_suspicious_clustering: false },
      suspicious_patterns: {
        rating_review_dissonance_detected: false,
        dissonant_reviews_count: 0,
        generic_reviews_count: 0,
        counterfeit_complaints_count: 0,
        detailed_observations: [],
      },
      sample_reviews: [],
      status: 'EVALUATED',
    },
    section_6_visual_packaging: {
      evaluation_state: 'COMPLETED',
      image_uploaded: true,
      resolution_tier: 'HIGH',
      dimensions: '800 x 800px',
      laplacian_blur_score: 210,
      is_sharp: true,
      quality_status: 'Sharp',
      white_background_detected: true,
      packaging_ocr: { compliance_status: 'NO_PACKAGING_TEXT_DETECTED', detected_text: null, detected_mrp: null, net_quantity: null, batch_code: null },
      zero_shot_vision: { status: 'COMPLETED', predicted_category: 'Analog Watch', category_confidence: 0.91, predicted_brand: 'Roadster', brand_confidence: 0.85, title_consistency_match: true },
      modality_status_note: 'Visual alignment checked.',
    },
    section_7_price_comparison: {
      price_corridor_analysis: {
        listing_price: 749,
        claimed_mrp: 2999,
        corridor_min: 749,
        corridor_median: 749,
        corridor_max: 2999,
        fake_threshold: 0,
        is_anomalous: false,
        status: 'SINGLE_OFFER_ONLY',
      },
      exact_offers: [],
      price_dispersion_inr: 0,
      data_provenance_note: 'INSUFFICIENT_COMPARABLE_EVIDENCE',
    },
    section_8_competing_products: {
      status: 'NO_ALTERNATIVES_FOUND',
      alternatives: [],
      comparison_summary: 'None found.',
      search_context: { category_searched: 'Watches', normalized_categories: ['Watches'], price_min_inr: 500, price_max_inr: 2000, sources_checked: 'MySQL', total_candidates_found: 0, explanation: 'None' },
    },
    section_9_buying_recommendation: {
      overall_suitability_score: 79,
      recommendation_tier: 'PROCEED_CONFIDENTLY',
      verdict_title: 'Looks Good',
      summary_reasoning: 'Consistent seller & sentiment.',
      dimension_scores: { specification_match: 80, review_quality_and_satisfaction: 84, price_competitiveness: 75, feature_to_price_value: 78 },
      reasons_to_consider: ['Clean review sentiment'],
      reasons_for_caution: [],
      explicit_trust_warning: null,
      doorstep_verification_checklist: [],
    },
    report_html: '',
  };
}

function renderReportPage(initialRoute = '/investigate/result?id=inv_m45_ui_test&view=technical') {
  const report = buildReportFixture();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[{ pathname: '/investigate/result', search: initialRoute.split('?')[1], state: { report } }]}>
        <Routes>
          <Route path="/investigate/:id" element={<InvestigationDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Milestone 4.5 Frontend Sticky Nav & Custom AI Assistant', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as any;
    Element.prototype.scrollIntoView = vi.fn();
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as any;
  });

  it('uses top-0 z-30 sticky wrapper and scroll-mt-24 anchors with active tab highlight', () => {
    const { container } = renderReportPage('/investigate/result?id=inv_m45_ui_test&view=technical');
    const nav = screen.getByRole('navigation', { name: /Technical Report Sections/i });
    const stickyParent = nav.parentElement as HTMLElement;

    expect(stickyParent.className).toContain('sticky');
    expect(stickyParent.className).toContain('-top-4');
    expect(stickyParent.className).toContain('z-30');
    expect(stickyParent.className).not.toContain('top-20');

    const pricingTab = screen.getByRole('button', { name: 'Pricing' });
    fireEvent.click(pricingTab);
    expect(pricingTab).toHaveAttribute('aria-current', 'location');

    ['tech-overview', 'tech-seller', 'tech-pricing', 'tech-visual', 'tech-reviews', 'tech-ocr', 'tech-evidence'].forEach((secId) => {
      const el = container.querySelector(`#${secId}`);
      expect(el).not.toBeNull();
      expect(el?.className).toContain('scroll-mt-24');
    });
  });

  it('sends custom question with investigationId & reportContext and renders formatted bullets', async () => {
    const spy = vi.spyOn(investigateService, 'chatAssistant').mockResolvedValue({
      request_id: 'req_1',
      query: 'Is 75% discount fake?',
      canonical_product_id: undefined,
      message: {
        role: 'assistant',
        content: 'Grounded findings:\n\n• **Price Check:** ₹749 vs MRP ₹2,999 with `INSUFFICIENT_COMPARABLE_EVIDENCE`.\n• **Verdict:** Not standalone counterfeit proof.',
      },
      evidence_citations: ['Pricing & Cross-Marketplace Corridor Analysis'],
      grounded_context: {
        overall_risk_tier: 'LOW',
        core_modalities_count: 4,
        negative_evidence_count: 0,
        positive_evidence_count: 1,
        is_grounded: true,
      },
      provider_info: { provider: 'trustsphere-grounded-synthesizer', model: 'evidence-grounded-m4.5', status: 'OK' },
      timestamp: Date.now(),
    });

    renderReportPage('/investigate/result?id=inv_m45_ui_test');
    const input = screen.getByPlaceholderText(/Ask anything about this Myntra listing/i);
    fireEvent.change(input, { target: { value: 'Is 75% discount fake?' } });
    fireEvent.click(screen.getByRole('button', { name: /^Ask$/i }));

    await waitFor(() => {
      expect(screen.getByTestId('in-page-assistant-answer')).toBeInTheDocument();
    });
    expect(spy).toHaveBeenCalledTimes(1);
    const [, , , options] = spy.mock.calls[0];
    expect(options?.investigationId).toBe('inv_m45_ui_test');
    expect(options?.reportContext?.section_1_overview?.observed_price_inr).toBe(749);
    expect(screen.getByText(/Not standalone counterfeit proof/i)).toBeInTheDocument();
    expect(screen.getByText(/Pricing & Cross-Marketplace Corridor Analysis/i)).toBeInTheDocument();
  });

  it('surfaces real API errors cleanly with a Retry action instead of faking an answer', async () => {
    vi.spyOn(investigateService, 'chatAssistant').mockRejectedValueOnce(new Error('Network Timeout'));
    renderReportPage('/investigate/result?id=inv_m45_ui_test');

    const input = screen.getByPlaceholderText(/Ask anything about this Myntra listing/i);
    fireEvent.change(input, { target: { value: 'What does OCR say?' } });
    fireEvent.click(screen.getByRole('button', { name: /^Ask$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Failed to answer "What does OCR say\?": Network Timeout/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
  });

  it('displays URL product attributes, Seller Governance verification badge, and suppresses empty OCR table when 0 packaging regions found', () => {
    renderReportPage('/investigate/result?id=inv_m45_ui_test&view=technical');
    expect(screen.getByText(/Section 2: Product Listing Investigation \(Extracted from URL\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Section 3: Domain, Legal & Seller Governance/i)).toBeInTheDocument();
    expect(screen.getByTestId('seller-verification-badge')).toBeInTheDocument();
    expect(screen.getByText(/No packaging label photo in product URL gallery/i)).toBeInTheDocument();
    expect(screen.queryByText(/Source 2: Packaging OCR/i)).toBeNull();
  });
});
