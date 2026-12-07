import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect } from 'vitest';
import { ScoreContributionPanel } from '../components/ui/ScoreContributionPanel';
import { PriceCorridorChart } from '../components/charts/PriceCorridorChart';
import { ComparisonsPage } from '../features/comparisons/ComparisonsPage';
import { OcrOverlayViewer } from '../components/vision/OcrOverlayViewer';
import { AuthProvider } from '../app/providers/AuthProvider';
import type { ProductIntelligenceReport } from '../services/investigateService';

const MINIMAL_REPORT = {
  investigation_id: 'inv_refinement_test',
  timestamp: '2026-12-06T06:00:00.000Z',
  summary: {
    title: 'Puma Smash V2 Sneakers',
    brand: 'PUMA',
    category: 'Footwear',
    marketplace: 'Amazon India',
    overall_trust_score: 88,
    overall_risk_tier: 'LOW_OBSERVED_ANOMALY',
    buying_suitability_score: 86,
    suitability_category: 'RECOMMENDED',
    verdict_headline: 'Verified official flagship store.',
    provenance: 'LIVE',
  },
  section_1_overview: {
    title: 'Puma Smash V2 Sneakers',
    brand: 'PUMA',
    category: 'Footwear',
    marketplace: 'Amazon India',
    listing_url: 'https://www.amazon.in/dp/B09TEST',
    primary_image_url: null,
    observed_price_inr: 2019,
    claimed_mrp_inr: 4499,
    discount_percentage: 55,
    sku_identifier: 'B09TEST',
    specifications: {},
    retrieval_timestamp: '2026-12-06T06:00:00.000Z',
    provenance: 'LIVE',
    status_note: 'Verified',
  },
  section_2_website_trust: {
    domain: 'amazon.in',
    trust_score: 94,
    trust_tier: 'VERIFIED_MARKETPLACE',
    is_https: true,
    organization_identity: 'Amazon Seller Services Pvt Ltd',
    registered_entity: 'Amazon Seller Services Pvt Ltd',
    grievance_officer_available: true,
    return_policy_status: 'STANDARD_MARKETPLACE',
    payment_security_indicator: 'PCI_DSS_GATEWAY',
    supporting_evidence: [],
    concerning_signals: [],
    unavailable_checks: [],
    explanation: 'Verified tier-1 marketplace.',
  },
  section_3_seller_trust: {
    seller_name: 'Puma Sports India',
    seller_tier: 'DIRECT_BRAND_FLAGSHIP',
    seller_trust_score: 94,
    fulfillment_channel: 'Brand Direct',
    feedback_rating: 4.5,
    review_count: 1000,
    is_verified_merchant: true,
    governance_signals: [],
    missing_seller_evidence: [],
    explanation: 'Puma Sports India Private Limited verified via corporate registry.',
  },
  section_4_review_authenticity: {
    status: 'ASSESSED',
    explanation: 'Consistent organic patterns.',
  },
  section_5_review_intelligence: {
    status: 'EVALUATED',
    reviews_analyzed_count: 14,
    satisfaction_index: 79,
    aspect_breakdown: [],
    explanation: 'Positive customer satisfaction.',
  },
  section_6_visual_packaging: {
    evaluation_state: 'COMPLETED',
    image_uploaded: true,
    images_processed_count: 4,
    cv_analysis_score: 84,
    zero_shot_vision: {
      predicted_category: 'Footwear',
      category_confidence: 0.91,
      predicted_brand: null,
      predicted_model: null,
      brand_confidence: null,
      matched_reference_brand: null,
      matched_reference_model: null,
      visual_similarity_score: null,
      identity_verification_status: 'REFERENCE_UNAVAILABLE',
      title_consistency_match: null,
    },
    packaging_ocr: {
      extracted_text: ['Brand: PUMA', 'MRP: ₹4499', 'Net Qty: 1 Pair'],
      compliance_status: 'TEXT_EXTRACTED_SUCCESSFULLY',
      statutory_fields_extracted_count: 3,
      extracted_mrp: '4499',
    },
    modality_status_note: 'Analyzed 4 images.',
  },
  section_7_price_comparison: {
    price_corridor_analysis: {
      listing_price: 2019,
      claimed_mrp: 4499,
      corridor_min: 2019,
      corridor_median: 2019,
      corridor_max: 2019,
      fake_threshold: 1200,
      is_anomalous: false,
      status: 'INSUFFICIENT_COMPARABLE_EVIDENCE',
    },
    exact_offers: [],
    price_dispersion_inr: 0,
    data_provenance_note: 'Insufficient comparable offers.',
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
    overall_suitability_score: 86,
    recommendation_tier: 'RECOMMENDED',
    verdict_title: 'Recommended',
    summary_reasoning: 'Strong seller governance and visual quality.',
    dimension_scores: {
      specification_match: 82,
      review_quality_and_satisfaction: 79,
      price_competitiveness: 84,
      feature_to_price_value: 84,
    },
    reasons_to_consider: [],
    reasons_for_caution: [],
    explicit_trust_warning: null,
    doorstep_verification_checklist: [],
  },
  five_dimension_trust: {
    score_breakdown: {
      baseline: 50,
      final_score: 88,
      contributions: [
        {
          key: 'seller',
          title: 'Seller Governance',
          modality_name: 'Seller Reliability',
          status: 'EVALUATED',
          raw_score: 94,
          delta: 12,
          max_pts: 15,
          status_label: 'Verified Brand Flagship (Direct Brand Channel)',
          description: 'Puma Sports India Private Limited verified via corporate registry.',
        },
        {
          key: 'vision',
          title: 'Computer Vision & Hashing',
          modality_name: 'Computer Vision & Hashing',
          status: 'EVALUATED',
          processing_status: 'COMPLETED',
          processing_status_label: 'Completed · Verified',
          raw_score: 84,
          delta: 0,
          max_pts: 10,
          status_label: 'Evaluated · No Verified Reference',
          description: 'Analyzed 4 images. Visual quality clear; no verified reference SKU.',
        },
        {
          key: 'ocr',
          title: 'Packaging OCR & Metrology',
          modality_name: 'Packaging OCR & Metrology',
          status: 'EVALUATED',
          processing_status: 'COMPLETED',
          processing_status_label: 'Completed · Verified',
          raw_score: 68,
          delta: 0,
          max_pts: 10,
          status_label: '3 Fields Extracted (Zero-Penalty)',
          description: 'Extracted Brand Name, MRP, Net Quantity via RapidOCR.',
        },
      ],
    },
  },
  report_html: '',
} as unknown as ProductIntelligenceReport;

describe('TrustSphere targeted refinements (Charts, Governance, CV/OCR Contributions, Comparison Criteria)', () => {
  it('ScoreContributionPanel displays real CV/OCR scores without mid-word truncation or catalog-baseline disclaimer', () => {
    render(<ScoreContributionPanel report={MINIMAL_REPORT} />);

    expect(screen.getByText(/Verified Brand Flagship \(Direct Brand Channel\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Score: 84\/100/i)).toBeInTheDocument();
    expect(screen.getByText(/Score: 68\/100/i)).toBeInTheDocument();
    expect(screen.queryByText(/against catalog baselines/i)).not.toBeInTheDocument();
  });

  it('PriceCorridorChart handles missing peer corridors and missing selling price gracefully without fake values', () => {
    const { rerender } = render(
      <PriceCorridorChart
        observedPrice={2019}
        claimedMrp={4499}
        corridorMin={2019}
        corridorMedian={2019}
        corridorMax={2019}
        hasPeerData={false}
        peerCount={0}
        anomalyStatus="INSUFFICIENT_COMPARABLE_EVIDENCE"
      />
    );

    expect(screen.getByText(/Verified exact-variant cross-marketplace peer offers are not yet available/i)).toBeInTheDocument();
    expect(screen.getByText(/Price Anomaly Detection/i)).toBeInTheDocument();

    rerender(
      <PriceCorridorChart
        observedPrice={0}
        claimedMrp={4499}
        hasPeerData={false}
        anomalyStatus="MISSING"
      />
    );
    expect(screen.getByText(/Observed listing selling price could not be verified/i)).toBeInTheDocument();
  });

  it('ComparisonsPage renders multi-select comparison criteria and contains zero hardcoded jacket prose', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <ComparisonsPage />
          </MemoryRouter>
        </QueryClientProvider>
      </AuthProvider>
    );

    expect(screen.getByText(/Comparison Basis & Selected Criteria/i)).toBeInTheDocument();
    const visionBtn = screen.getByRole('button', { name: /Computer Vision/i });
    const specsBtn = screen.getByRole('button', { name: /Specifications/i });
    expect(visionBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(visionBtn);
    fireEvent.click(specsBtn);
    expect(visionBtn).toHaveAttribute('aria-pressed', 'true');
    expect(specsBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/2 Selected/i)).toBeInTheDocument();
    expect(screen.queryByText(/Quilted thermal insulation shell/i)).not.toBeInTheDocument();
  });

  it('ScoreContributionPanel shows green processing_status badges for verified CV and OCR and OcrOverlayViewer toggles bounding boxes', () => {
    render(<ScoreContributionPanel report={MINIMAL_REPORT} />);
    expect(screen.getByTestId('modality-proc-status-vision')).toHaveTextContent(/Completed · Verified/i);
    expect(screen.getByTestId('modality-proc-status-ocr')).toHaveTextContent(/Completed · Verified/i);

    render(
      <OcrOverlayViewer
        imageSrc="https://example.com/box.jpg"
        imageDimensions={[800, 600]}
        lines={[
          {
            line_id: 'l1',
            text: 'MRP Rs. 4499.00',
            confidence: 0.94,
            bbox: [40, 60, 220, 32],
            polygon: [[40, 60], [260, 60], [260, 92], [40, 92]],
            norm_bbox: [0.05, 0.1, 0.275, 0.053],
            norm_polygon: [[0.05, 0.1], [0.325, 0.1], [0.325, 0.153], [0.05, 0.153]],
          },
        ]}
      />
    );
    expect(screen.getByTestId('ocr-box-0')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('ocr-box-0'));
    expect(screen.getByTestId('selected-ocr-banner')).toHaveTextContent(/MRP Rs\. 4499\.00/i);
    fireEvent.click(screen.getByRole('button', { name: /Hide Boxes/i }));
    expect(screen.queryByTestId('ocr-box-0')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Show Boxes/i }));
    expect(screen.getByTestId('ocr-box-0')).toBeInTheDocument();
  });

  it('inferCleanBrand avoids URL query GOOGLE bleed on PUMA/BRUTON listings', async () => {
    const { inferCleanBrand } = await import('../features/comparisons/ComparisonsPage');
    expect(inferCleanBrand('Buy PUMA | Smashic Comfort Casual Sneakers at Amazon.in', 'Google', null)).toBe('Puma');
    expect(inferCleanBrand('Buy BRUTON Trendy Casual Shoes at Amazon.in', 'Google', null)).toBe('BRUTON');
    expect(inferCleanBrand('Buy Google Pixel 9 Pro (Hazel, 256 GB)', 'Google', null)).toBe('Google');
  });
});
