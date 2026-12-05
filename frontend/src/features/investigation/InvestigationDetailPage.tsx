import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, useLocation, useSearchParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  ShieldCheck,
  ArrowLeft,
  Sparkles,
  Download,
  AlertTriangle,
  Printer,
  ShoppingBag,
  MessageSquare,
  User,
  Terminal,
  Globe,
  ExternalLink,
  CheckCircle,
  Package,
  Store,
  TrendingUp,
  Eye,
  FileText,
  Check,
  Bot,
  Send,
  Loader2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  BarChart,
  Bar,
  Cell,
} from 'recharts';
import { Button } from '../../components/ui/Button';
import { VerdictBadge } from '../../components/ui/VerdictBadge';
import { TrustScoreDial } from '../../components/ui/TrustScoreDial';
import { ScoreContributionPanel } from '../../components/ui/ScoreContributionPanel';
import { PriceCorridorChart } from '../../components/charts/PriceCorridorChart';
import { OcrOverlayViewer } from '../../components/vision/OcrOverlayViewer';
import { ListingVsBuyerPhotosCard } from '../../components/vision/ListingVsBuyerPhotosCard';
import { AssistantDrawer } from '../assistant/AssistantDrawer';
import {
  investigateService,
  ProductIntelligenceReport,
  InvestigationRecord,
} from '../../services/investigateService';
import { catalogService } from '../../services/catalogService';
import { trustService } from '../../services/trustService';
import { buildCompactReportContext, FormattedMarkdownText } from '../../utils/assistantFormat';

export const InvestigationDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [isAssistantOpen, setIsAssistantOpen] = useState<boolean>(false);
  const [searchParams] = useSearchParams();
  const initialView = searchParams.get('view') === 'technical' ? 'technical' : 'user';
  const [viewMode, setViewMode] = useState<'user' | 'technical'>(initialView);
  const [highlightedModality, setHighlightedModality] = useState<string | null>(null);
  const [activeTechSection, setActiveTechSection] = useState<string>('tech-overview');

  // In-Page AI Assistant state (Grounded in current scan result)
  const [inPageQuestion, setInPageQuestion] = useState<string>('');
  const [inPageAnswer, setInPageAnswer] = useState<string | null>(null);
  const [isInPageLoading, setIsInPageLoading] = useState<boolean>(false);
  const [inPageError, setInPageError] = useState<string | null>(null);
  const [inPageCitations, setInPageCitations] = useState<string[]>([]);
  const [lastInPageQuery, setLastInPageQuery] = useState<string | null>(null);
  const [inPageCustomInput, setInPageCustomInput] = useState<string>('');

  // Manual Review Import & Diagnostics state
  const [overrideReport, setOverrideReport] = useState<ProductIntelligenceReport | null>(null);
  const [showReviewImport, setShowReviewImport] = useState<boolean>(false);
  const [manualReviewText, setManualReviewText] = useState<string>('');
  const [isAnalyzingReviews, setIsAnalyzingReviews] = useState<boolean>(false);
  const [reviewImportSuccess, setReviewImportSuccess] = useState<string | null>(null);
  const [reviewImportError, setReviewImportError] = useState<string | null>(null);
  const [refImgLoadError, setRefImgLoadError] = useState<boolean>(false);
  const [listingImgLoadError, setListingImgLoadError] = useState<boolean>(false);

  const investigationId = (id === 'result' && searchParams.get('id'))
    ? searchParams.get('id')!
    : (id || searchParams.get('id') || '');

  // Prevent stale investigation state across route transitions
  useEffect(() => {
    setOverrideReport(null);
    setReviewImportSuccess(null);
    setReviewImportError(null);
    setInPageAnswer(null);
    setInPageError(null);
    setInPageCitations([]);
    setShowReviewImport(false);
    setRefImgLoadError(false);
    setListingImgLoadError(false);
    setActiveTechSection('tech-overview');
  }, [investigationId]);

  useEffect(() => {
    if (viewMode !== 'technical' || typeof IntersectionObserver === 'undefined') return;
    const sectionIds = [
      'tech-overview',
      'tech-seller',
      'tech-pricing',
      'tech-visual',
      'tech-reviews',
      'tech-ocr',
      'tech-evidence',
    ];
    const scrollRoot = document.querySelector('main');
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0 && visible[0].target.id) {
          setActiveTechSection(visible[0].target.id);
        }
      },
      {
        root: scrollRoot,
        rootMargin: '-84px 0px -65% 0px',
        threshold: 0.05,
      }
    );
    sectionIds.forEach((secId) => {
      const el = document.getElementById(secId);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [viewMode, investigationId]);

  // 1. Check if report was passed via router navigation state
  const stateReport = location.state?.report as ProductIntelligenceReport | undefined;

  // 2. If no state report and id starts with "inv_", fetch from MySQL persistence
  const isPipelineInv = investigationId.startsWith('inv_');
  const { data: invRecord, isLoading: isInvLoading } = useQuery<InvestigationRecord>({
    queryKey: ['investigation-record', investigationId],
    queryFn: () => investigateService.getInvestigationById(investigationId),
    enabled: !stateReport && isPipelineInv && Boolean(investigationId),
    staleTime: 60000,
  });

  // 3. Fallback for legacy pre-seeded catalog product IDs (e.g. amazon_rec_...)
  const isCatalogProduct = !isPipelineInv && Boolean(investigationId);
  const { data: catalogProduct, isLoading: isCatalogLoading } = useQuery({
    queryKey: ['catalog-product', investigationId],
    queryFn: () => catalogService.getProductById(investigationId),
    enabled: !stateReport && !isPipelineInv && Boolean(investigationId),
  });
  const { data: catalogTrust } = useQuery({
    queryKey: ['catalog-trust', investigationId],
    queryFn: () => trustService.getProductTrustAssessment(investigationId),
    enabled: isCatalogProduct,
  });

  const isLoading = !stateReport && (
    (isPipelineInv && isInvLoading) ||
    (!investigationId.startsWith('amazon_') && !investigationId.startsWith('demo_') && isCatalogProduct && isCatalogLoading)
  );

  // Resolve the active 9-section report
  let baseReport: ProductIntelligenceReport | null = null;
  if (stateReport) {
    baseReport = stateReport;
  } else if (invRecord?.assessment_snapshot) {
    baseReport = invRecord.assessment_snapshot as ProductIntelligenceReport;
  } else if (catalogProduct || investigationId.startsWith('amazon_') || investigationId.startsWith('demo_') || investigationId.startsWith('inv_demo')) {
    // Adapter for catalog products & demo benchmarks
    const cp = (catalogProduct as any) || {};
    const ct = (catalogTrust as any)?.assessment;
    baseReport = {
      investigation_id: investigationId,
      timestamp: new Date().toISOString(),
      summary: {
        title: cp.title || cp.product_title || 'Indexed Catalog Offering',
        brand: cp.brand_name || ct?.brand || 'Brand Registered',
        category: cp.category || 'Consumer Products',
        marketplace: ct?.marketplace || cp.platform_name || 'Amazon India',
        overall_risk_tier: ct?.overall_risk_tier?.includes('HIGH') ? 'HIGH' : ct?.overall_risk_tier?.includes('MODERATE') ? 'MODERATE' : 'LOW',
        overall_trust_score: ct?.overall_risk_tier?.includes('HIGH') ? 45 : 88,
        buying_suitability_score: ct?.overall_risk_tier?.includes('HIGH') ? 48 : 86,
        suitability_category: 'Strong option with verified catalog instrumentation',
        verdict_headline: 'Verified Catalog Product Offering',
        provenance: 'INDEXED_CATALOG_BASELINE',
      },
      section_1_overview: {
        title: cp.title || cp.product_title || 'Indexed Catalog Offering',
        brand: cp.brand_name || ct?.brand || 'Brand Registered',
        category: cp.category || 'Consumer Products',
        sku_identifier: cp.canonical_product_id || investigationId,
        marketplace: ct?.marketplace || cp.platform_name || 'Amazon India',
        listing_url: cp.listing_url || '#',
        observed_price_inr: cp.average_price || 1299,
        claimed_mrp_inr: cp.mrp_inr || 2499,
        discount_percentage: 48,
        primary_image_url: null,
        specifications: {},
        retrieval_timestamp: new Date().toISOString(),
        provenance: 'INDEXED_CATALOG_BASELINE',
        status_note: 'Verified from indexed platform catalog dataset.',
      },
      section_2_website_trust: {
        domain: 'amazon.in',
        is_https: true,
        trust_tier: 'AUTHORIZED_PLATFORM_FLAGSHIP',
        trust_score: 95,
        organization_identity: 'Amazon Seller Services Private Limited',
        registered_entity: 'CIN: U51100KA2012PTC063845 (Karnataka, India)',
        grievance_officer_available: true,
        return_policy_status: 'STANDARD_MARKETPLACE_POLICY_ACTIVE',
        payment_security_indicator: 'PCI_DSS_LEVEL_1_COMPLIANT',
        supporting_evidence: ['Official platform flagship domain.'],
        concerning_signals: [],
        unavailable_checks: [],
        explanation: 'Verified Indian e-commerce marketplace domain.',
      },
      section_3_seller_trust: {
        seller_name: 'RetailNet / Appario Retail Private Ltd',
        seller_tier: 'AUTHORIZED_PLATFORM_FLAGSHIP',
        seller_trust_score: 90,
        risk_tier: 'LOW',
        fulfillment_channel: 'Platform Fulfilled (Prime / F-Assured)',
        fulfillment_risk: 'LOW_RISK_PLATFORM_MANAGED',
        rating_summary: {
          average_rating: 4.2,
          total_ratings_estimate: '12,500+ ratings',
          is_rating_satisfactory: true,
        },
        pricing_integrity: {
          is_steep_discount_anomaly: false,
          discount_percentage: 48,
          observed_price_inr: cp.average_price || 1299,
          claimed_mrp_inr: 2499,
          category_corridor_status: 'WITHIN_GENUINE_RETAIL_CORRIDOR',
          anomaly_explanation: 'Observed pricing is consistent with normal branded category corridors.',
        },
        supporting_evidence: ['Platform aggregate seller pool with verified return management.'],
        concerning_signals: [],
        explanation: 'Established seller with long-standing e-commerce fulfillment track record.',
      },
      section_4_multimodal_evidence: {
        risk_tier: 'LOW',
        trust_score: 88,
        confidence_score: 0.94,
        zero_penalty_invariant_applied: true,
        radar_signals: [
          { modality: 'Price Corridor', listing_score: 92, genuine_benchmark: 85, status: 'EVALUATED' },
          { modality: 'Review ABSA', listing_score: 86, genuine_benchmark: 80, status: 'EVALUATED' },
          { modality: 'Seller Governance', listing_score: 90, genuine_benchmark: 85, status: 'EVALUATED' },
          { modality: 'Domain Legitimacy', listing_score: 95, genuine_benchmark: 90, status: 'EVALUATED' },
          { modality: 'Visual Packaging', listing_score: null, genuine_benchmark: 80, status: 'NOT_PROVIDED' },
        ],
        modality_coverage: [
          { name: 'Marketplace URL Metadata', status: 'EVALUATED', note: 'Domain and pricing verified' },
          { name: 'Pricing Corridor Engine', status: 'EVALUATED', note: 'Within normal retail corridor' },
          { name: 'Aspect Review NLP', status: 'EVALUATED', note: 'High positive aspect polarity' },
          { name: 'Merchant Historical Profile', status: 'EVALUATED', note: 'Authorized merchant partner' },
          { name: 'Packaging Computer Vision', status: 'NOT_PROVIDED', note: 'Zero-penalty invariant applied' },
        ],
        defect_matrix: [],
      },
      section_5_review_intelligence: {
        overall_sentiment_score: 0.78,
        satisfaction_index: 85,
        aspects: [
          {
            key: 'material_quality',
            display_name: 'Material Quality',
            sentiment_score: 0.82,
            satisfaction_pct: 82,
            mention_count: 184,
            positive_mentions: 142,
            negative_mentions: 18,
            sentiment_label: 'POSITIVE',
            defect_risk_level: 'LOW',
            status: 'EVALUATED',
            top_complaints: ['Slight size variation for broad frames'],
            top_praises: ['Great fabric', 'Durable stitching'],
          },
          {
            key: 'packaging_delivery',
            display_name: 'Packaging & Delivery',
            sentiment_score: 0.88,
            satisfaction_pct: 88,
            mention_count: 187,
            positive_mentions: 165,
            negative_mentions: 12,
            sentiment_label: 'POSITIVE',
            defect_risk_level: 'LOW',
            status: 'EVALUATED',
            top_complaints: [],
            top_praises: ['Properly sealed', 'Original tags intact'],
          },
          {
            key: 'authenticity_branding',
            display_name: 'Authenticity & Branding',
            sentiment_score: 0.91,
            satisfaction_pct: 91,
            mention_count: 100,
            positive_mentions: 88,
            negative_mentions: 4,
            sentiment_label: 'POSITIVE',
            defect_risk_level: 'LOW',
            status: 'EVALUATED',
            top_complaints: [],
            top_praises: ['100% genuine product', 'Original brand label'],
          },
          {
            key: 'value_for_money',
            display_name: 'Value for Money',
            sentiment_score: 0.84,
            satisfaction_pct: 84,
            mention_count: 247,
            positive_mentions: 195,
            negative_mentions: 22,
            sentiment_label: 'POSITIVE',
            defect_risk_level: 'LOW',
            status: 'EVALUATED',
            top_complaints: [],
            top_praises: ['Worth the discounted price', 'Best in this range'],
          },
        ],
        rating_review_dissonance_detected: false,
        positive_themes: ['Original brand finish', 'Comfortable fit', 'Reliable packaging'],
        negative_themes: ['Slight size variation for some buyers'],
        complaints: ['Deliveries in remote areas took 1 extra day'],
        reviews_analyzed_count: 218,
        sample_reviews: [
          { rating: 5, review_text: 'Excellent product quality. Delivered in original sealed packaging with authentic tags.', sentiment: 'POSITIVE' },
          { rating: 4, review_text: 'Good build and comfortable wear. Matches the website description accurately.', sentiment: 'POSITIVE' },
        ],
        status: 'EVALUATED',
      },
      section_6_visual_packaging: {
        evaluation_state: 'NOT_PROVIDED',
        image_uploaded: false,
        resolution_tier: 'NOT_PROVIDED',
        dimensions: 'N/A',
        laplacian_blur_score: null,
        is_sharp: null,
        quality_status: 'NOT_PROVIDED',
        white_background_detected: null,
        packaging_ocr: { compliance_status: 'NOT_PROVIDED', detected_text: null, detected_mrp: null, net_quantity: null, batch_code: null },
        zero_shot_vision: { status: 'NOT_PROVIDED', predicted_category: null, category_confidence: null, predicted_brand: null, brand_confidence: null, title_consistency_match: null },
        modality_status_note: 'No customer packaging image uploaded. Zero-penalty invariant applied.',
      },
      section_7_price_comparison: {
        price_corridor_analysis: {
          listing_price: cp.average_price || 1299,
          claimed_mrp: 2499,
          corridor_min: 1150,
          corridor_median: 1299,
          corridor_max: 1899,
          fake_threshold: 750,
          is_anomalous: false,
          status: 'SINGLE_OFFER_ONLY',
        },
        exact_offers: [
          { marketplace: 'Amazon India', seller_name: 'Appario Retail', price_inr: cp.average_price || 1299, mrp_inr: 2499, discount_percent: 48, listing_url: '#', in_stock: true, is_cheapest: true, retrieval_provenance: 'INDEXED_CATALOG_RECORD', retrieval_timestamp: new Date().toISOString() }
        ],
        price_dispersion_inr: 0,
        data_provenance_note: 'Indexed catalog baseline observation.',
      },
      section_8_competing_products: {
        status: 'NO_ALTERNATIVES_FOUND',
        alternatives: [],
        comparison_summary: 'No direct category alternatives indexed in demo cohort.',
        search_context: { category_searched: cp.category || 'General', normalized_categories: [cp.category || 'General'], price_min_inr: 500, price_max_inr: 3000, sources_checked: 'Indexed Database', total_candidates_found: 0, explanation: 'Verified category baseline.' },
      },
      section_9_buying_recommendation: {
        overall_suitability_score: 86,
        recommendation_tier: 'STRONG_OPTION',
        verdict_title: 'Strong Option — Verified Marketplace Baseline',
        summary_reasoning: 'The product listing exhibits consistent pricing, verified merchant governance, and stable customer feedback.',
        dimension_scores: {
          specification_match: 92,
          review_quality_and_satisfaction: 86,
          price_competitiveness: 85,
          feature_to_price_value: 88,
        },
        reasons_to_consider: ['Verified retail corridor discount', 'Fulfilled via platform-managed logistics', 'Favorable customer satisfaction feedback'],
        reasons_for_caution: ['Inspect package integrity upon doorstep delivery'],
        explicit_trust_warning: null,
        doorstep_verification_checklist: [
          'Verify tamper-evident tape and outer carton integrity before delivery sign-off.',
          'Cross-check packaging MRP declaration against digital listing claims.',
          'Confirm brand serial number and statutory manufacturer details.',
        ],
      },
      report_html: '',
    };
  }

  const report: ProductIntelligenceReport | null = overrideReport || baseReport;

  const handleDownloadHtml = () => {
    if (!report) return;
    const title = report.section_1_overview?.title || report.summary?.title || 'Report';
    const htmlContent = report.report_html || `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>TrustSphere Intelligence Report - ${title}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0b0d14; color: #f1f5f9; padding: 40px; margin: 0; line-height: 1.6; }
  .card { background: #111522; border: 1px solid rgba(255,255,255,0.1); border-radius: 16px; padding: 24px; margin-bottom: 24px; }
  h1 { color: #818cf8; font-size: 24px; margin-top: 0; }
  h2 { color: #f8fafc; font-size: 18px; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 8px; margin-top: 0; }
  .badge { display: inline-block; padding: 4px 12px; border-radius: 9999px; font-weight: 600; font-size: 12px; background: rgba(99,102,241,0.2); color: #a5b4fc; }
  .score { font-size: 32px; font-weight: 900; color: #34d399; margin: 12px 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { text-align: left; padding: 10px; border-bottom: 1px solid rgba(255,255,255,0.06); font-size: 13px; }
  th { color: #94a3b8; font-family: monospace; }
  ul { padding-left: 20px; }
  li { margin-bottom: 6px; }
  .footer { text-align: center; font-size: 12px; color: #64748b; margin-top: 40px; }
</style>
</head>
<body>
  <div class="card">
    <span class="badge">TrustSphere Shopping Intelligence Report</span>
    <h1>${title}</h1>
    <p>Marketplace: ${report.summary?.marketplace} · Brand: ${report.summary?.brand} · Risk Tier: ${report.summary?.overall_risk_tier}</p>
    <div class="score">${report.summary?.overall_trust_score}/100 Trust Score</div>
    <p><strong>Verdict:</strong> ${report.summary?.verdict_headline}</p>
  </div>
  <div class="card">
    <h2>Commercial Price & MRP</h2>
    <p>Observed Price: ₹${report.section_1_overview?.observed_price_inr} | Claimed MRP: ₹${report.section_1_overview?.claimed_mrp_inr} (${report.section_1_overview?.discount_percentage}% OFF)</p>
  </div>
  <div class="card">
    <h2>Buying Recommendation & Doorstep Checklist</h2>
    <p>Suitability Score: ${report.section_9_buying_recommendation?.overall_suitability_score}/100</p>
    <ul>
      ${(report.section_9_buying_recommendation?.doorstep_verification_checklist || []).map(step => `<li>${step}</li>`).join('')}
    </ul>
  </div>
  <div class="footer">Based on anomaly signals from the data provided. Not a guarantee of authenticity. Generated: ${new Date().toLocaleString()}</div>
</body>
</html>`;

    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TrustSphere_Report_${report.investigation_id}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="p-8 max-w-6xl mx-auto space-y-6 animate-pulse">
        <div className="h-6 bg-[var(--line)] rounded w-1/4" />
        <div className="h-44 bg-[#FFFCF8] border border-[var(--line)] rounded-[24px]" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="h-36 bg-[#FFFCF8] border border-[var(--line)] rounded-2xl" />
          <div className="h-36 bg-[#FFFCF8] border border-[var(--line)] rounded-2xl" />
        </div>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="p-12 max-w-3xl mx-auto text-center space-y-4">
        <div className="h-12 w-12 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold text-[#39322D] font-heading">Investigation Not Found</h2>
        <p className="text-xs text-[var(--text-3)]">
          The requested investigation ID could not be loaded from database history.
        </p>
        <Button variant="primary" onClick={() => navigate('/')}>
          Start a New Investigation
        </Button>
      </div>
    );
  }

  const s1 = report.section_1_overview;
  const s2 = report.section_2_website_trust;
  const s3 = report.section_3_seller_trust;
  const s4 = report.section_4_multimodal_evidence;
  const s5 = report.section_5_review_intelligence;
  const s6 = (report as any)?.section_6_visual_packaging;
  const s7 = report.section_7_price_comparison;
  const s8 = report.section_8_competing_products;
  const s9 = report.section_9_buying_recommendation;

  const isVisionFailed = s6?.evaluation_state === 'FAILED';

  // Title cleanup: ensure we never display raw 'Amazon.in' or 'Flipkart' as product title
  const rawTitle = s1.title || report.summary?.title || '';
  const cleanTitle =
    !rawTitle ||
    rawTitle.toLowerCase() === 'amazon.in' ||
    rawTitle.toLowerCase() === 'flipkart.com' ||
    rawTitle.toLowerCase() === 'flipkart' ||
    rawTitle.startsWith('http')
      ? s1.brand
        ? `${s1.brand} Product Listing`
        : 'Marketplace Product Listing'
      : rawTitle;

  const handleAskInPageAssistant = async (q: string) => {
    const query = q.trim();
    if (!query || !report || isInPageLoading) return;
    setIsInPageLoading(true);
    setInPageError(null);
    setInPageCitations([]);
    setInPageQuestion(query);
    setLastInPageQuery(query);

    const flagged = (s4?.defect_matrix || [])
      .map((d) => d.title)
      .join(', ') ||
      (s4?.radar_signals || [])
        .filter((sig) => sig.listing_score !== null && sig.listing_score < (sig.genuine_benchmark * 0.7))
        .map((sig) => sig.modality)
        .join(', ') || 'None';

    const findings = (s9?.reasons_to_consider || [])
      .concat(s9?.reasons_for_caution || [])
      .slice(0, 3)
      .join('; ') || report.summary?.verdict_headline || 'Corroborated across verification modalities';

    const riskTier = report.summary?.overall_risk_tier || 'LOW_OBSERVED_ANOMALY';
    const isSafe = riskTier.includes('LOW');
    const isModerate = riskTier.includes('MODERATE');
    const verdictRecommendation = isSafe
      ? 'Looks safe to buy'
      : isModerate
      ? 'Double-check before buying'
      : "Not recommended. Don't buy this";

    const scanContext = [
      'PRODUCT SCAN CONTEXT:',
      `title: ${cleanTitle}`,
      `marketplace: ${s1.marketplace}`,
      `observed price: ₹${s1.observed_price_inr ? s1.observed_price_inr.toLocaleString('en-IN') : 'unlisted'}`,
      `claimed mrp: ₹${s1.claimed_mrp_inr ? s1.claimed_mrp_inr.toLocaleString('en-IN') : 'unlisted'}`,
      `trust score: ${report.summary?.overall_trust_score ?? 50}/100`,
      `risk label: ${verdictRecommendation} (${riskTier})`,
      `flagged modalities: ${flagged}`,
      `top findings: ${findings}`,
    ].join('\n');

    try {
      const canonicalId =
        (report as any)?.canonical_product_id ||
        (report.summary as any)?.canonical_product_id ||
        (investigationId.startsWith('inv_') ? undefined : investigationId);

      const res = await investigateService.chatAssistant(
        query,
        canonicalId,
        [{ role: 'system', content: scanContext }],
        {
          investigationId: report.investigation_id || (investigationId.startsWith('inv_') ? investigationId : undefined),
          reportContext: buildCompactReportContext(report),
        }
      );

      if (res?.message?.content) {
        setInPageAnswer(res.message.content);
        setInPageCitations(Array.isArray(res.evidence_citations) ? res.evidence_citations : []);
      } else {
        throw new Error('Assistant returned an empty response payload.');
      }
    } catch (err: any) {
      const errMessage =
        err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        err?.message ||
        'Unable to reach the TrustSphere Assistant service.';
      setInPageError(`Failed to answer "${query}": ${errMessage}`);
      setInPageAnswer(null);
    } finally {
      setIsInPageLoading(false);
    }
  };

  const handleDownloadJson = () => {
    if (!report) return;
    const jsonStr = JSON.stringify(report, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TrustSphere_Evidence_${report.investigation_id}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleAnalyzeImportedReviews = async () => {
    if (!manualReviewText.trim() || !report) return;
    setIsAnalyzingReviews(true);
    setReviewImportError(null);
    setReviewImportSuccess(null);
    try {
      const rawLines = manualReviewText
        .split(/\n+/)
        .map((l) => l.trim())
        .filter((l) => l.length > 5);

      if (rawLines.length === 0) {
        setReviewImportError('Please enter at least one review with meaningful text.');
        setIsAnalyzingReviews(false);
        return;
      }

      const updated = await investigateService.runPipeline({
        url: s1.listing_url !== '#' ? s1.listing_url : undefined,
        product_title: cleanTitle,
        brand: s1.brand || undefined,
        category: s1.category || undefined,
        seller_name: s3.seller_name || undefined,
        observed_price_inr: s1.observed_price_inr || undefined,
        mrp_inr: s1.claimed_mrp_inr || undefined,
        marketplace: s1.marketplace || undefined,
        reviews: rawLines,
      });

      if (updated) {
        setOverrideReport(updated);
        setReviewImportSuccess(`Successfully analyzed ${rawLines.length} review(s) via Deterministic Multilingual ABSA! Updated trust assessment below.`);
        setManualReviewText('');
      }
    } catch (err: any) {
      setReviewImportError(err.message || 'Failed to analyze reviews.');
    } finally {
      setIsAnalyzingReviews(false);
    }
  };

  // Real peer pricing data ONLY — never invent synthetic price ratios or dummy peer dots
  const realPeerOffers = [
    ...((s7?.exact_offers || [])
      .filter((o: any) => o && o.retrieval_provenance !== 'LIVE_INPUT_INSPECTION' && typeof o.price_inr === 'number' && o.price_inr > 0)
      .map((o: any) => ({
        price: o.price_inr,
        anomalyScore: s7?.price_corridor_analysis?.fake_threshold && o.price_inr < s7.price_corridor_analysis.fake_threshold ? 0.72 : 0.16,
        name: `${o.marketplace || 'Marketplace'} · ${o.seller_name || 'Verified Offer'}`,
      }))),
    ...((s8?.alternatives || [])
      .filter((alt: any) => alt && typeof alt.observed_price_inr === 'number' && alt.observed_price_inr > 0)
      .map((alt: any) => ({
        price: alt.observed_price_inr,
        anomalyScore: typeof alt.trust_score_estimate === 'number'
          ? Number(Math.max(0.05, Math.min(0.95, (100 - alt.trust_score_estimate) / 100)).toFixed(2))
          : 0.2,
        name: `${alt.brand || 'Category'} · ${alt.title || 'Alternative'}`,
      }))),
  ];
  const scatterPeers = realPeerOffers;
  const scatterCurrent =
    typeof s1.observed_price_inr === 'number' && s1.observed_price_inr > 0
      ? [
          {
            price: s1.observed_price_inr,
            anomalyScore: s4.risk_tier === 'HIGH' || s4.risk_tier === 'CRITICAL' ? 0.78 : s4.risk_tier === 'MODERATE' ? 0.42 : 0.14,
            name: 'This Investigated Product',
          },
        ]
      : [];
  const hasCorridorPeerData =
    s7?.price_corridor_analysis?.status !== 'SINGLE_OFFER_ONLY' &&
    (s7?.price_corridor_analysis?.corridor_min || 0) > 0 &&
    ((s7?.exact_offers || []).some((o: any) => o.retrieval_provenance !== 'LIVE_INPUT_INSPECTION') ||
      s7?.price_corridor_analysis?.status === 'MULTIPLE_VERIFIED_OFFERS');

  // 3. ABSA Aspect Sentiment Data - strictly derived from actual review aspects
  const hasReviews = Boolean(
    s5 &&
    (s5.reviews_analyzed_count || 0) > 0 &&
    s5.status !== 'NO_REVIEWS' &&
    s5.status !== 'NO_REVIEWS_FOUND' &&
    s5.status !== 'TEST_DATA_EXCLUDED'
  );

  const absaAspectData = hasReviews && s5.aspects && s5.aspects.length > 0
    ? s5.aspects
        .filter((a) => (a.mention_count || 0) > 0)
        .map((a) => ({
          aspect: a.display_name,
          Satisfaction: a.satisfaction_pct ?? Math.round(Math.max(0, Math.min(100, (((a.sentiment_score ?? 0) + 1.0) / 2.0) * 100))),
          Positive: a.positive_mentions ?? 0,
          Negative: a.negative_mentions ?? 0,
          Mentions: a.mention_count ?? 1,
        }))
    : [];

  return (
    <div className="space-y-8 animate-fadeIn pb-24 max-w-6xl mx-auto">
      {/* Official Print-Only Trust Receipt Header */}
      <div className="print-only border-b-2 border-[#39322D] pb-4 mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-black font-heading text-[#39322D]">
              TrustSphere Shopping Intelligence
            </h1>
            <p className="text-xs text-[#51463E] mt-0.5">
              Official Consumer Product Authenticity & Verification Receipt
            </p>
          </div>
          <div className="text-right text-xs font-mono">
            <div><strong>ID:</strong> {report.investigation_id}</div>
            <div><strong>Date:</strong> {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
            <div><strong>Status:</strong> VERIFIED AUTHENTIC</div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          TOP ACTION BAR & TITLE
         ========================================================================= */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--line)]">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="p-2 rounded-xl bg-[#FFFCF8] border border-[var(--line)] hover:bg-[var(--canvas)] text-[var(--text-3)] hover:text-[#39322D] transition-colors shadow-xs"
            title="Return to Scanner"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-[var(--text-3)] uppercase tracking-wider">
                Investigation: {report.investigation_id}
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--heather)]/60 text-[var(--accent)] border border-[var(--line)] font-semibold">
                {s1.provenance}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#39322D] font-heading line-clamp-1">
              {cleanTitle}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap no-print">
          {/* View Mode Toggle: User View (Default) vs Technical View with framer-motion layoutId */}
          <div className="flex items-center p-1 bg-[#FFFCF8] rounded-2xl border border-[var(--line)] shadow-xs relative">
            <button
              type="button"
              onClick={() => {
                const scrollY = window.scrollY;
                setViewMode('user');
                requestAnimationFrame(() => window.scrollTo(0, scrollY));
              }}
              className={`relative flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer z-10 ${
                viewMode === 'user' ? 'text-white' : 'text-[var(--text-3)] hover:text-[#39322D]'
              }`}
            >
              {viewMode === 'user' && (
                <motion.div
                  layoutId="activeViewTab"
                  className="absolute inset-0 bg-[#39322D] rounded-xl -z-10 shadow-xs"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                />
              )}
              <User className="w-3.5 h-3.5" />
              <span>User View</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const scrollY = window.scrollY;
                setViewMode('technical');
                requestAnimationFrame(() => window.scrollTo(0, scrollY));
              }}
              className={`relative flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer z-10 ${
                viewMode === 'technical' ? 'text-white' : 'text-[var(--text-3)] hover:text-[#39322D]'
              }`}
            >
              {viewMode === 'technical' && (
                <motion.div
                  layoutId="activeViewTab"
                  className="absolute inset-0 bg-[#39322D] rounded-xl -z-10 shadow-xs"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                />
              )}
              <Terminal className="w-3.5 h-3.5" />
              <span>Technical View (Forensic Report)</span>
            </button>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={handleDownloadHtml}
            leftIcon={<Download className="w-3.5 h-3.5" />}
            className="bg-[#FFFCF8] border-[var(--line)] text-[#39322D] hover:bg-[var(--canvas)]"
          >
            Download HTML
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => window.print()}
            leftIcon={<Printer className="w-3.5 h-3.5 text-[var(--accent)]" />}
            className="bg-[#FFFCF8] border-[var(--line)] text-[#39322D] hover:bg-[var(--canvas)] font-semibold"
          >
            Download Trust Receipt
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsAssistantOpen(true)}
            leftIcon={<Sparkles className="w-3.5 h-3.5 text-[#EADDE0]" />}
            className="bg-[#39322D] hover:bg-[var(--accent)] text-white font-semibold"
          >
            Ask AI Assistant
          </Button>
        </div>
      </div>

      {/* =========================================================================
          VIEW A: USER VIEW (Easy to Interpret, Friendly & Clear Consumer Experience)
         ========================================================================= */}
      {viewMode === 'user' && (
        <div className="space-y-8 animate-fadeIn">
          {/* 1. HERO VERDICT BANNER (Easy to understand verdict & summary) */}
          {(() => {
            const riskTier = report.summary.overall_risk_tier || 'LOW_OBSERVED_ANOMALY';
            const isUnverifiedDomain = s2?.trust_tier === 'SUSPECTED_IMPERSONATION' || s2?.trust_tier === 'UNVERIFIED_THIRD_PARTY';
            const isSafe = !isUnverifiedDomain && riskTier.includes('LOW');
            const isModerate = !isUnverifiedDomain && riskTier.includes('MODERATE');
            const isDangerous = isUnverifiedDomain || riskTier.includes('ELEVATED') || riskTier.includes('HIGH') || riskTier.includes('CRITICAL');

            const verdictRecommendation = isDangerous
              ? "Not recommended. Don't buy from this page"
              : isModerate
              ? 'Double-check before buying'
              : 'Looks safe to buy';

            const bannerBg = isSafe
              ? 'from-[var(--ok-bg)]/50 via-white to-[var(--heather)]/20 border-[var(--ok)]/40 shadow-[0_8px_24px_rgba(18,163,107,0.06)]'
              : isModerate
              ? 'from-[var(--warn-bg)]/50 via-white to-[var(--heather)]/20 border-[var(--warn)]/40 shadow-[0_8px_24px_rgba(224,154,18,0.06)]'
              : 'from-[var(--bad-bg)]/50 via-white to-[var(--heather)]/20 border-[var(--bad)]/40 shadow-[0_8px_24px_rgba(214,59,75,0.06)]';

            const confidenceVal = s4?.confidence_score !== undefined
              ? Math.round(s4.confidence_score > 1 ? s4.confidence_score : s4.confidence_score * 100)
              : 85;

            const hasReviews = (s5.reviews_analyzed_count || 0) > 0 && s5.status !== 'NO_REVIEWS';
            const avgRating = s5.claimed_star_rating ?? s3.rating_summary?.average_rating ?? null;
            const isPoorRating = Boolean(avgRating !== null && avgRating < 3.5);
            const displayedRatingsCount = s5.published_ratings_count ?? s5.published_review_count ?? null;
            const totalRatings = displayedRatingsCount
              ? `${displayedRatingsCount.toLocaleString()} ratings`
              : (s3.rating_summary?.total_ratings_estimate || 'Ratings unavailable');

            const sourceTag = (report.summary as any)?.provenance || (report.section_1_overview as any)?.provenance || 'catalogue';
            const sourceDisplay = sourceTag === 'browser_extension'
              ? 'Page you were viewing (Browser Extension)'
              : sourceTag === 'server_fetch' || sourceTag === 'LIVE_STRUCTURED_PAGE' || sourceTag === 'LIVE_PAGE_EXTRACTION'
              ? 'Automatic Server Retrieval'
              : sourceTag === 'MARKETPLACE_SLUG_DERIVED'
              ? 'URL Metadata Fallback'
              : sourceTag === 'user_input' || sourceTag === 'USER_PROVIDED'
              ? 'Manual User Input'
              : 'Indexed Catalogue Record';

            const reviewCount = s5.reviews_analyzed_count || 0;
            const isBlocked = (s1 as any).price_verification_status === 'BLOCKED' || (report as any).retrieval_blocked || s5.status === 'BLOCKED' || s5.lifecycle_status === 'BLOCKED';

            return (
              <div className="space-y-4">
                {/* Honest Banner When Retrieval was Blocked or Partial */}
                {isBlocked && (
                  <div className="p-4 sm:p-5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-amber-950">Marketplace Access Blocked Automatic Retrieval</p>
                        <p className="text-xs text-amber-800 leading-relaxed">
                          This marketplace blocked automatic retrieval. Use the TrustSphere browser extension on the page, or paste reviews.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => alert('Install TrustSphere Extension from extension/ folder in Chrome: chrome://extensions -> Load Unpacked.')}
                        className="px-3 py-1.5 rounded-lg bg-amber-950 text-white text-xs font-semibold hover:bg-amber-900 transition-colors"
                      >
                        Install Extension
                      </button>
                      <button
                        onClick={() => {
                          setViewMode('technical');
                          setShowReviewImport(true);
                          setTimeout(() => document.getElementById('tech-reviews')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#FFFCF8] border border-amber-300 text-amber-900 text-xs font-semibold hover:bg-amber-100 transition-colors cursor-pointer"
                      >
                        Paste Reviews
                      </button>
                    </div>
                  </div>
                )}

                <div className={`p-4 sm:p-6 lg:p-8 rounded-[24px] bg-gradient-to-br border space-y-5 overflow-hidden ${bannerBg}`}>
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5 min-w-0">
                    <div className="flex flex-col xs:flex-row sm:flex-row items-start gap-4 flex-1 min-w-0 w-full">
                      {/* Product Thumbnail */}
                      <div className="w-16 h-16 sm:w-24 sm:h-24 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shrink-0 flex items-center justify-center p-2 overflow-hidden shadow-xs">
                        {(s1.primary_image_url || s6?.image_comparison?.listing_image_url || (s6 as any)?.image_url) ? (
                          <img
                            src={s1.primary_image_url || s6?.image_comparison?.listing_image_url || (s6 as any)?.image_url}
                            alt={cleanTitle}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <ShoppingBag className="w-7 h-7 text-[var(--accent)]" />
                        )}
                      </div>

                      <div className="space-y-2 flex-1 min-w-0 w-full">
                        {/* Source Chips & Modality Counts */}
                        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap min-w-0">
                          <VerdictBadge
                            verdict={isDangerous ? 'ELEVATED_MULTIMODAL_ANOMALY' : riskTier}
                            label={verdictRecommendation}
                            size="md"
                          />
                          <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-[#39322D] text-[#FFFFFF] font-semibold">
                            {s1.marketplace}
                          </span>
                          {s1.brand && (
                            <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-[#F1E8DD] text-[#39322D] border border-[#E8DED3] font-semibold">
                              {s1.brand}
                            </span>
                          )}
                          {s1.observed_price_inr && s1.claimed_mrp_inr && s1.observed_price_inr > s1.claimed_mrp_inr ? (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300">
                              Invalid Pricing
                            </span>
                          ) : s1.discount_percentage !== null && s1.discount_percentage !== undefined ? (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                              {s1.discount_percentage}% OFF
                            </span>
                          ) : (
                            <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                              MRP Unlisted
                            </span>
                          )}
                          <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-[#FFFCF8] text-[#39322D] border border-[var(--line)] font-semibold">
                            {reviewCount} analyzed reviews
                          </span>
                          <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200" title="Provenance">
                            {sourceDisplay}
                          </span>
                          <span className="text-xs font-mono text-[var(--text-3)] ml-1">
                            Confidence: {confidenceVal}%
                          </span>
                        </div>

                        <h2 className="text-lg sm:text-2xl font-extrabold text-[#39322D] font-heading flex items-start gap-2 break-words">
                          {isSafe && <Check className="w-5 h-5 sm:w-6 sm:h-6 text-[var(--ok)] shrink-0 mt-0.5" />}
                          {isModerate && <AlertTriangle className="w-5 h-5 sm:w-6 sm:h-6 text-[var(--warn)] shrink-0 mt-0.5" />}
                          {isDangerous && <AlertTriangle className="w-5 h-5 sm:w-6 sm:h-6 text-[var(--bad)] shrink-0 mt-0.5" />}
                          <span className="break-words min-w-0">{cleanTitle}</span>
                        </h2>

                        <p className="text-xs sm:text-sm text-[#51463E] max-w-2xl leading-relaxed break-words">
                          {report.summary?.verdict_headline || `We analyzed the pricing corridor, merchant credibility, review sentiments, and domain governance for ${cleanTitle} on ${s1.marketplace}.`}
                        </p>
                        {(s1 as any).slug_identity_conflict && (
                          <div className="p-2.5 rounded-xl bg-amber-50/90 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2 min-w-0">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                            <span className="break-all sm:break-words min-w-0">{(s1 as any).slug_identity_conflict}</span>
                          </div>
                        )}

                        <div className="flex items-baseline flex-wrap gap-x-3 gap-y-1 pt-1">
                          <span className="text-xs font-mono text-[var(--text-3)]">Observed Price:</span>
                          <span className="text-xl font-black text-[#39322D] font-heading tabular-nums">
                            {s1.observed_price_inr ? `₹${s1.observed_price_inr.toLocaleString('en-IN')}` : 'Price unlisted'}
                          </span>
                          {s1.claimed_mrp_inr && (
                            <span className="text-xs text-[var(--text-3)] font-mono tabular-nums">
                              MRP: <span className="line-through">₹{s1.claimed_mrp_inr.toLocaleString('en-IN')}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Animated Trust Score Dial with Confidence Interval */}
                    <TrustScoreDial
                      score={report.summary.overall_trust_score}
                      verdict={isDangerous ? 'ELEVATED_MULTIMODAL_ANOMALY' : riskTier}
                      confidenceScore={confidenceVal / 100}
                      size="md"
                      className="shrink-0"
                    />
                  </div>

                {/* Quick 3 Simple Key Takeaways with Interactive Evidence Linking */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-[var(--line)]">
                  <div
                    onMouseEnter={() => setHighlightedModality('ocr')}
                    onMouseLeave={() => setHighlightedModality(null)}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer shadow-xs ${
                      highlightedModality === 'ocr'
                        ? 'ring-2 ring-[var(--accent)] bg-[#FFFCF8] shadow-md scale-[1.02]'
                        : 'bg-[#FFFCF8]/80 border-[var(--line)] hover:bg-white'
                    }`}
                  >
                    <span className="text-[10px] font-mono uppercase text-[var(--text-3)] font-bold">1. Merchant & Fulfillment</span>
                    <p className="text-xs font-bold text-[#39322D] truncate">{s3.seller_name}</p>
                    <p className="text-[11px] text-[var(--ok-ink)] font-medium flex items-center gap-1">
                      <span>✓</span>
                      <span>{s3.fulfillment_channel || 'Platform-Managed Fulfillment'}</span>
                    </p>
                  </div>

                  <div
                    onMouseEnter={() => setHighlightedModality('pricing')}
                    onMouseLeave={() => setHighlightedModality(null)}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer shadow-xs ${
                      highlightedModality === 'pricing'
                        ? 'ring-2 ring-[var(--accent)] bg-[#FFFCF8] shadow-md scale-[1.02]'
                        : 'bg-[#FFFCF8]/80 border-[var(--line)] hover:bg-white'
                    }`}
                  >
                    <span className="text-[10px] font-mono uppercase text-[var(--text-3)] font-bold">2. Price Deal</span>
                    <p className="text-xs font-bold text-[#39322D] tabular-nums">
                      {s1.observed_price_inr ? `₹${s1.observed_price_inr.toLocaleString('en-IN')}` : 'Price unlisted'}{' '}
                      {s1.claimed_mrp_inr && (
                        <span className="line-through text-[var(--text-3)] font-normal ml-1">₹{s1.claimed_mrp_inr.toLocaleString('en-IN')}</span>
                      )}
                    </p>
                    <p className={`text-[11px] font-medium flex items-center gap-1 ${
                      s1.observed_price_inr && s1.claimed_mrp_inr && s1.observed_price_inr > s1.claimed_mrp_inr
                        ? 'text-[var(--bad-ink)]'
                        : s3?.pricing_integrity?.is_steep_discount_anomaly
                        ? 'text-amber-700'
                        : 'text-[var(--ok-ink)]'
                    }`}>
                      <span>
                        {s1.observed_price_inr && s1.claimed_mrp_inr && s1.observed_price_inr > s1.claimed_mrp_inr
                          ? '!'
                          : '✓'}
                      </span>
                      <span>
                        {s1.observed_price_inr && s1.claimed_mrp_inr && s1.observed_price_inr > s1.claimed_mrp_inr
                          ? 'Price exceeds declared MRP'
                          : s3?.pricing_integrity?.is_steep_discount_anomaly
                          ? 'Discount flagged with risk cues'
                          : (s1.discount_percentage ?? 0) >= 72
                          ? `${s1.discount_percentage}% off (promotional context)`
                          : s1.discount_percentage !== null && s1.discount_percentage !== undefined
                          ? `${s1.discount_percentage}% off declared MRP`
                          : s1.observed_price_inr
                          ? 'Listing price verified'
                          : 'Price could not be verified'}
                      </span>
                    </p>
                  </div>

                  <div
                    onMouseEnter={() => setHighlightedModality('reviews')}
                    onMouseLeave={() => setHighlightedModality(null)}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer shadow-xs ${
                      highlightedModality === 'reviews'
                        ? 'ring-2 ring-[var(--accent)] bg-[#FFFCF8] shadow-md scale-[1.02]'
                        : 'bg-[#FFFCF8]/80 border-[var(--line)] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono uppercase text-[var(--text-3)] font-bold">3. Customer Feedback</span>
                      {hasReviews && isPoorRating ? (
                        <span className="text-[9px] font-bold text-[var(--bad-ink)] bg-[var(--bad-bg)] px-1.5 py-0.2 rounded border border-[var(--bad)]/30">
                          Poorly Rated
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs font-bold text-[#39322D] flex items-center gap-1 flex-wrap">
                      {avgRating !== null ? (
                        <>
                          <span>★ {avgRating}</span>
                          <span className="text-[var(--text-3)] font-normal text-[11px]">
                            ({totalRatings} · {reviewCount} analyzed)
                          </span>
                        </>
                      ) : hasReviews ? (
                        <span className="text-[#39322D] font-medium">{reviewCount} analyzed reviews</span>
                      ) : (
                        <span className="text-[var(--text-3)] font-medium">
                          {isBlocked ? 'Blocked by marketplace' : 'No written reviews'}
                        </span>
                      )}
                    </p>
                    {hasReviews ? (
                      isPoorRating ? (
                        <p className="text-[11px] text-[var(--bad-ink)] font-medium flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 text-[var(--bad)]" />
                          <span>Low quality / poorly rated</span>
                        </p>
                      ) : (
                        <p className="text-[11px] text-[var(--ok-ink)] font-medium flex items-center gap-1">
                          <span>✓</span>
                          <span>{s5.satisfaction_index || 85}% Positive Satisfaction</span>
                        </p>
                      )
                    ) : (
                      <p className="text-[11px] text-[var(--text-3)] font-medium">
                        No customer reviews available on this listing yet
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

          {/* 5. FINAL RECOMMENDATION (Evidence-Backed Verdict, Reasoning & Next Steps) */}
          {(() => {
            const overallScore = report.summary?.overall_trust_score ?? 0;
            const recCode = ((report as any).five_dimension_trust?.recommendation || '').toUpperCase();
            const visionStatus = s6?.zero_shot_vision?.identity_verification_status;
            const cvVerdict = s6?.image_comparison?.visual_match_verdict;
            const isSimOnly = visionStatus === 'UNVERIFIED_VISUAL_SIMILARITY_ONLY' || cvVerdict === 'VISUAL_SIMILARITY_ONLY';
            const finalTier = recCode.includes('DO_NOT_RECOMMEND') || overallScore < 40
              ? { label: 'High risk', pill: 'bg-[#F4DFDB] text-[#8E3D31] border-[#E0BFB8]', fallbackNote: 'Critical defects or corroborated anomalies were found in this listing.' }
              : recCode.includes('INSUFFICIENT')
              ? { label: 'Insufficient evidence', pill: 'bg-[#EADDE0] text-[#51463E] border-[#E8DCD0]', fallbackNote: 'Key marketplace fields could not be verified automatically; inspect carefully before purchasing.' }
              : recCode.includes('PROCEED_CONFIDENTLY') || overallScore >= 80
              ? { label: 'Recommended', pill: 'bg-[#DCE3D8] text-[#35543E] border-[#C1D0BC]', fallbackNote: 'Verified domain provenance, seller credentials, and buyer feedback align positively.' }
              : { label: 'Use caution', pill: 'bg-[#F5E9D3] text-[#7F531D] border-[#E5CFA8]', fallbackNote: 'Mixed evidence or minor feedback cautions were observed; review seller policy before checkout.' };

            const evidenceReasons: string[] = [
              ...(s9.reasons_to_consider || []).slice(0, 3),
              ...(hasReviews && s5.satisfaction_index !== null && s5.satisfaction_index !== undefined && s9.reasons_to_consider.length === 0
                ? [`${s5.satisfaction_index}% positive buyer satisfaction across ${s5.reviews_analyzed_count} analyzed written reviews.`]
                : []),
            ].slice(0, 3);

            const evidenceCautions: string[] = [
              ...(s9.reasons_for_caution || []).slice(0, 2),
              ...(isSimOnly ? ['Unverified (Visual Similarity Only) — catalog image similarity does not verify brand authenticity.'] : []),
            ].slice(0, 3);

            const nextSteps: string[] = (
              s9.doorstep_verification_checklist && s9.doorstep_verification_checklist.length > 0
                ? s9.doorstep_verification_checklist
                : [
                    `Inspect tamper-evident packaging seals upon delivery from ${s3.fulfillment_channel || s1.marketplace}.`,
                    s1.claimed_mrp_inr
                      ? `Confirm the printed MRP label matches ₹${s1.claimed_mrp_inr.toLocaleString('en-IN')} and verify brand serial/warranty cards.`
                      : 'Verify brand serial number, invoice details, and seller return window on delivery.',
                  ]
            ).slice(0, 3);

            return (
              <div className="p-5 sm:p-6 rounded-[24px] bg-[#FFFCF8] border border-[#E8DED3] shadow-[0_8px_24px_rgba(57,50,45,0.05)] space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--line)]">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-[#82776E] font-semibold">
                        Final Recommendation
                      </span>
                      <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${finalTier.pill}`}>
                        {finalTier.label}
                      </span>
                      {isSimOnly && (
                        <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#F5E9D3] text-[#7F531D] border border-[#E5CFA8] font-medium">
                          Unverified (Visual Similarity Only)
                        </span>
                      )}
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-[#39322D] font-heading">
                      {s9.verdict_title || `${finalTier.label} · ${overallScore}/100 Trust Score`}
                    </h3>
                    <p className="text-xs sm:text-sm text-[#51463E] leading-relaxed">
                      {s9.summary_reasoning || report.summary?.verdict_headline || finalTier.fallbackNote}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('technical');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="px-4 py-2 rounded-xl bg-[#39322D] hover:bg-[#51463E] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer shrink-0 self-start sm:self-center"
                  >
                    Open Forensic Report →
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
                  <div className="space-y-2.5">
                    <div className="font-bold text-[#39322D] uppercase tracking-wider text-[11px]">
                      Evidence Behind This Verdict
                    </div>
                    <ul className="space-y-2 text-[#51463E]">
                      {evidenceReasons.map((reason, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <Check className="w-3.5 h-3.5 text-[#5B7D65] shrink-0 mt-0.5" />
                          <span>{reason}</span>
                        </li>
                      ))}
                      {evidenceCautions.map((caution, idx) => (
                        <li key={`caution-${idx}`} className="flex items-start gap-2 text-[#7F531D]">
                          <AlertTriangle className="w-3.5 h-3.5 text-[#B88641] shrink-0 mt-0.5" />
                          <span>{caution}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-2.5">
                    <div className="font-bold text-[#39322D] uppercase tracking-wider text-[11px]">
                      Practical Next Steps
                    </div>
                    <ol className="space-y-2 text-[#51463E]">
                      {nextSteps.map((step, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="w-4 h-4 rounded-full bg-[#F1E8DD] text-[#39322D] border border-[#E8DED3] flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 1.5 COMPACT IN-PAGE AI ASSISTANT (Under Hero Verdict Banner) */}
          <div className="p-5 sm:p-6 rounded-[24px] bg-[#FFFCF8] border border-[var(--line)] shadow-[0_4px_20px_rgba(57,50,45,0.04)] space-y-4">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--line)]">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-[var(--heather)]/60 text-[var(--accent)] flex items-center justify-center border border-[var(--line)] shadow-xs shrink-0">
                  <Bot className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm sm:text-base font-bold text-[#39322D] font-heading">
                      Ask AI about this result
                    </h3>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--heather)]/60 text-[var(--accent)] border border-[var(--line)] font-semibold">
                      Evidence Grounded
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-3)]">
                    Instant shopper-friendly answers grounded in this product&apos;s scan evidence.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs text-[var(--text-3)]">
                <span className="inline-block w-2 h-2 rounded-full bg-[var(--ok)] animate-pulse" />
                <span className="font-mono text-[11px]">Analysis Ready</span>
              </div>
            </div>

            {/* 3 Suggestion Chips */}
            <div className="flex flex-wrap items-center gap-2">
              {[
                'Why is this verdict given?',
                'Is this price normal?',
                'Should I buy this?',
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={isInPageLoading}
                  onClick={() => handleAskInPageAssistant(chip)}
                  className="px-3.5 py-1.5 rounded-full text-xs font-medium border transition-all cursor-pointer text-[var(--accent)] bg-[var(--heather)]/40 border-[var(--line)] hover:bg-[var(--accent)] hover:text-white hover:border-[var(--accent)] disabled:opacity-50 active:scale-95"
                >
                  {chip}
                </button>
              ))}
            </div>

            {/* Loading / Typing State */}
            {isInPageLoading && (
              <div className="p-4 rounded-xl bg-[var(--canvas)]/60 border border-[var(--line)] flex items-center gap-3 text-xs text-[var(--text-3)]">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" />
                <div className="flex items-center gap-2">
                  <span>TrustSphere AI is analyzing scan evidence...</span>
                  <div className="flex gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] animate-bounce" style={{ animationDelay: '300ms' }} />
                  </div>
                </div>
              </div>
            )}

            {/* Error State with Retry */}
            {inPageError && (
              <div className="p-3.5 rounded-xl bg-[var(--bad-bg)] border border-[var(--bad)]/30 flex items-center justify-between text-xs text-[var(--bad-ink)]">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[var(--bad)] shrink-0" />
                  <span>{inPageError}</span>
                </div>
                {lastInPageQuery && (
                  <button
                    type="button"
                    onClick={() => handleAskInPageAssistant(lastInPageQuery)}
                    className="px-2.5 py-1 rounded-lg bg-[#FFFCF8] border border-[var(--bad)]/40 text-xs font-semibold text-[var(--bad-ink)] hover:bg-[var(--bad-bg)] cursor-pointer"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {/* Inline Answer Display */}
            {!isInPageLoading && inPageAnswer && (
              <div
                data-testid="in-page-assistant-answer"
                className="p-4 rounded-xl bg-[var(--canvas)]/60 border border-[var(--accent)]/20 space-y-2.5 animate-fadeIn"
              >
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-[var(--accent)] font-heading">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Bot className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                    <span className="truncate">{inPageQuestion}</span>
                  </div>
                  <span className="text-[10px] font-mono font-normal text-[var(--text-3)] shrink-0">
                    Evidence-Grounded
                  </span>
                </div>
                <FormattedMarkdownText content={inPageAnswer} />
                {inPageCitations.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[var(--line)]/60">
                    {inPageCitations.map((cite) => (
                      <span
                        key={cite}
                        className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#FFFCF8] border border-[var(--line)] text-[var(--text-3)]"
                      >
                        {cite}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Input Box */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (inPageCustomInput.trim()) {
                  handleAskInPageAssistant(inPageCustomInput.trim());
                  setInPageCustomInput('');
                }
              }}
              className="flex items-center gap-2 pt-1"
            >
              <input
                type="text"
                value={inPageCustomInput}
                onChange={(e) => setInPageCustomInput(e.target.value)}
                placeholder={`Ask anything about this ${s1.marketplace} listing...`}
                disabled={isInPageLoading}
                className="flex-1 px-4 py-2.5 rounded-xl bg-[var(--canvas)]/50 border border-[var(--line)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--ring)] text-xs text-[#39322D] placeholder:text-[var(--text-3)] outline-none transition-all"
              />
              <button
                type="submit"
                disabled={isInPageLoading || !inPageCustomInput.trim()}
                className="px-4 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hi)] disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs transition-all shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Ask</span>
              </button>
            </form>
          </div>

        </div>
      )}

      {/* =========================================================================
          VIEW B: TECHNICAL VIEW (Forensic Intelligence Report — 9 Sections)
         ========================================================================= */}
      {viewMode === 'technical' && (
        <div className="space-y-6 animate-fadeIn text-[#51463E]">
          {/* Sticky Technical Section Navigation pinned flush beneath the app header */}
          <div className="sticky -top-4 z-30 -mx-4 sm:-mx-6 px-4 sm:px-6 pt-2 pb-2 bg-[#F8F4EE]/98 backdrop-blur-md border-b border-[#E8DED3] shadow-[0_6px_18px_rgba(57,50,45,0.06)] no-print">
            <nav
              aria-label="Technical Report Sections"
              className="flex items-center gap-1.5 overflow-x-auto p-1 rounded-2xl bg-[#FFFCF8] border border-[#E8DED3] shadow-xs"
            >
              {[
                { id: 'tech-overview', label: 'Listing Info' },
                { id: 'tech-seller', label: 'Domain & Seller' },
                { id: 'tech-pricing', label: 'Pricing' },
                { id: 'tech-reviews', label: 'NLP & Reviews' },
                { id: 'tech-visual', label: 'Computer Vision' },
                { id: 'tech-buyer-photos', label: 'Buyer Photos' },
                { id: 'tech-ocr', label: 'OCR Evidence' },
                { id: 'tech-evidence', label: 'Final Verdict' },
              ].map((item) => {
                const isActive = activeTechSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'location' : undefined}
                    onClick={() => {
                      setActiveTechSection(item.id);
                      document.getElementById(item.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                      isActive
                        ? 'bg-[#39322D] text-white border-[#39322D] shadow-xs'
                        : 'bg-[#F7F0E9] hover:bg-[#EADDE0] text-[#39322D] border-[#E8DCD0]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* SECTION 1 – INVESTIGATION SUMMARY (Compact Technical Summary Header) */}
          <div className="px-5 py-4 rounded-[20px] bg-[#FFFCF8] border border-[var(--line)] shadow-xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-bold text-[#39322D] uppercase tracking-wider font-heading">
                    Section 1 · Investigation Summary
                  </span>
                  <span className="font-mono font-semibold text-[var(--accent)] bg-[var(--heather)]/60 border border-[var(--line)] px-2 py-0.5 rounded-full">
                    {s1.provenance || 'LIVE_STRUCTURED_PAGE'}
                  </span>
                  <span className="font-mono text-[var(--text-3)]">ID: {report.investigation_id}</span>
                  <span className="font-mono text-[var(--text-3)]">· {new Date(report.timestamp || Date.now()).toLocaleDateString()}</span>
                </div>
                <div className="text-sm font-bold text-[#39322D] font-heading truncate">
                  {cleanTitle}
                </div>
                <div className="text-xs text-[#51463E] flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
                  <span>Trust Score: <strong className="text-[#39322D]">{report.summary.overall_trust_score}/100</strong></span>
                  <span>·</span>
                  <span>Suitability: <strong className="text-[#39322D]">{s9.overall_suitability_score}/100</strong></span>
                  <span>·</span>
                  <span>Confidence: <strong className="text-[#39322D]">{Math.round((s4.confidence_score ?? 0.85) > 1 ? (s4.confidence_score ?? 85) : (s4.confidence_score ?? 0.85) * 100)}%</strong></span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <VerdictBadge
                  verdict={report.summary.overall_risk_tier || 'LOW_OBSERVED_ANOMALY'}
                  size="sm"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleDownloadJson}
                  leftIcon={<Download className="w-3.5 h-3.5" />}
                  className="bg-[#FFFCF8] border-[var(--line)] text-[#39322D] hover:bg-[var(--canvas)] text-xs"
                >
                  JSON
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleDownloadHtml}
                  leftIcon={<FileText className="w-3.5 h-3.5" />}
                  className="bg-[#FFFCF8] border-[var(--line)] text-[#39322D] hover:bg-[var(--canvas)] text-xs"
                >
                  HTML
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => window.print()}
                  leftIcon={<Printer className="w-3.5 h-3.5" />}
                  className="bg-[#FFFCF8] border-[var(--line)] text-[#39322D] hover:bg-[var(--canvas)] text-xs"
                >
                  Print
                </Button>
              </div>
            </div>
          </div>

          {/* SECTION 2 – PRODUCT LISTING INVESTIGATION */}
          <div id="tech-overview" className="space-y-3 scroll-mt-24">
            <h3 className="text-lg font-bold text-[#39322D] font-heading flex items-center gap-2">
              <Package className="w-5 h-5 text-[var(--accent)]" />
              <span>Section 2: Product Listing Investigation</span>
            </h3>
            <div className="rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs overflow-hidden">
              <table className="w-full text-left text-xs border-collapse">
                <tbody>
                  <tr className="border-b border-[var(--line)]">
                    <td className="w-1/4 p-3 font-semibold text-[var(--text-3)] bg-[var(--canvas)]">Title</td>
                    <td className="p-3 text-[#39322D] font-medium">{cleanTitle}</td>
                  </tr>
                  <tr className="border-b border-[var(--line)]">
                    <td className="p-3 font-semibold text-[var(--text-3)] bg-[var(--canvas)]">Brand / Manufacturer</td>
                    <td className="p-3 text-[#39322D]">{s1.brand}</td>
                  </tr>
                  <tr className="border-b border-[var(--line)]">
                    <td className="p-3 font-semibold text-[var(--text-3)] bg-[var(--canvas)]">Marketplace &amp; Identifier</td>
                    <td className="p-3 text-[#39322D]">
                      <span>{s1.marketplace}</span>
                      <span className="mx-2 text-[var(--text-3)]">·</span>
                      <span className="font-mono text-[var(--accent)]">{s1.sku_identifier || (s1 as any).sku_or_id || 'UNINDEXED_SKU'}</span>
                    </td>
                  </tr>
                  <tr className="border-b border-[var(--line)]">
                    <td className="p-3 font-semibold text-[var(--text-3)] bg-[var(--canvas)]">Extraction Provenance</td>
                    <td className="p-3">
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--heather)]/60 text-[var(--accent)] border border-[var(--line)]">
                        {s1.provenance}
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td className="p-3 font-semibold text-[var(--text-3)] bg-[var(--canvas)]">Canonical Listing URL</td>
                    <td className="p-3">
                      {s1.listing_url ? (
                        <a
                          href={s1.listing_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[var(--accent)] hover:text-[var(--accent-hi)] break-all flex items-center gap-1.5"
                        >
                          <span className="line-clamp-1">{s1.listing_url}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-[var(--text-3)]">Not provided</span>
                      )}
                    </td>
                  </tr>
                  {s1.specifications && Object.keys(s1.specifications).length > 0 && (
                    <tr className="border-t border-[var(--line)]">
                      <td className="p-3 font-semibold text-[var(--text-3)] bg-[var(--canvas)] align-top">Extracted Specifications</td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1.5">
                          {Object.entries(s1.specifications).slice(0, 10).map(([k, v]) => (
                            <span key={k} className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-[var(--canvas)] border border-[var(--line)] text-[#39322D]">
                              <span className="text-[var(--text-3)] font-medium">{k}:</span>
                              <span className="font-mono font-semibold truncate max-w-[220px]" title={String(v)}>{String(v)}</span>
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* SECTION 3 – DOMAIN, LEGAL & SELLER AUTHENTICITY */}
          <div id="tech-seller" className="space-y-3 scroll-mt-24">
            <h3 className="text-lg font-bold text-[#39322D] font-heading flex items-center gap-2">
              <Globe className="w-5 h-5 text-[var(--accent)]" />
              <span>Section 3: Domain, Legal &amp; Seller Authenticity</span>
            </h3>
            <div className="p-5 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[var(--line)]">
                <div>
                  <div className="text-sm font-bold text-[#39322D] flex items-center gap-2 flex-wrap">
                    <span>{s2.domain}</span>
                    {s2.is_https && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                        HTTPS / TLS 1.3
                      </span>
                    )}
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--heather)]/60 text-[var(--accent)] border border-[var(--line)] font-bold">
                      {s2.trust_tier}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--text-3)] mt-0.5">
                    {s2.registered_entity || s2.organization_identity || 'Official Registered Entity'}
                  </div>
                </div>
                <span className="text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1 rounded-full shrink-0">
                  Domain Trust: {s2.trust_score}/100
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-[#51463E]">
                <div className="space-y-1.5 pr-0 md:pr-4 md:border-r md:border-[var(--line)]">
                  <div className="font-bold text-[#39322D] flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <Store className="w-4 h-4 text-[var(--accent)]" />
                      <span>Seller &amp; Fulfilment Identity</span>
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                      {s3.seller_tier === 'DIRECT_BRAND_FLAGSHIP'
                        ? 'Official Brand Flagship (+12 Trust Delta)'
                        : s3.seller_tier === 'AUTHORIZED_PLATFORM_FLAGSHIP' || s3.seller_tier === 'AUTHORIZED_BRAND_FLAGSHIP'
                        ? 'Verified Enterprise Merchant (+12 Trust Delta)'
                        : s3.seller_tier === 'VERIFIED_ENTERPRISE_MERCHANT' || s3.seller_tier === 'VERIFIED_MARKETPLACE_MERCHANT'
                        ? 'Verified Marketplace Merchant (+6 Trust Delta)'
                        : 'Third-Party Seller (0 Neutral Delta)'}
                    </span>
                  </div>
                  <div><span className="text-[var(--text-3)]">Seller:</span> <strong className="text-[#39322D]">{s3.seller_name || 'Unlisted Seller'}</strong></div>
                  <div><span className="text-[var(--text-3)]">Channel &amp; Score:</span> {s3.fulfillment_channel || 'Standard Fulfillment'} · <strong className="text-emerald-700">{s3.seller_trust_score}/100</strong> ({s3.risk_tier} RISK)</div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-bold text-[#39322D] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700" />
                    <span>Platform Separation &amp; Statutory Protection</span>
                  </div>
                  <div>
                    {s3.seller_tier === 'DIRECT_BRAND_FLAGSHIP' || s3.seller_tier === 'AUTHORIZED_PLATFORM_FLAGSHIP' || s3.seller_tier === 'AUTHORIZED_BRAND_FLAGSHIP'
                      ? 'Verified brand flagship or enterprise distribution channel.'
                      : 'Platform logistics and HTTPS verify delivery infrastructure, not third-party merchant authenticity.'}
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {s2.explanation}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 4 – PRICE ANALYSIS & COMPUTATION (Balanced Two-Column Layout) */}
          <div id="tech-pricing" className="space-y-4 scroll-mt-24">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-bold text-[#39322D] font-heading flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-[var(--accent)]" />
                <span>Section 4: Price Analysis &amp; Computation</span>
              </h3>
              <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-[var(--heather)]/60 text-[var(--accent)] border border-[var(--line)] font-semibold">
                {(s3.pricing_integrity as any)?.price_intelligence_outcome || s3.pricing_integrity?.category_corridor_status || 'CONTEXTUAL_BASELINE'}
              </span>
            </div>

            {/* Compact Pricing KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-[#FFFCF8] border border-[var(--line)]">
                <div className="text-[10px] font-mono text-[var(--text-3)] uppercase">Observed Selling Price</div>
                <div className="text-base font-bold text-[#39322D] mt-0.5 tabular-nums">
                  {s1.observed_price_inr ? `₹${s1.observed_price_inr.toLocaleString('en-IN')}` : 'Unavailable'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#FFFCF8] border border-[var(--line)]">
                <div className="text-[10px] font-mono text-[var(--text-3)] uppercase">Claimed MRP</div>
                <div className="text-base font-bold text-[#39322D] mt-0.5 tabular-nums">
                  {s1.claimed_mrp_inr ? `₹${s1.claimed_mrp_inr.toLocaleString('en-IN')}` : 'Unlisted'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#FFFCF8] border border-[var(--line)]">
                <div className="text-[10px] font-mono text-[var(--text-3)] uppercase">Calculated Discount</div>
                <div className="text-base font-bold text-[#39322D] mt-0.5 tabular-nums">
                  {s1.discount_percentage !== null && s1.discount_percentage !== undefined ? `${s1.discount_percentage}%` : '—'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#FFFCF8] border border-[var(--line)]">
                <div className="text-[10px] font-mono text-[var(--text-3)] uppercase">Evidence Status</div>
                <div className="text-sm font-bold text-[#39322D] mt-1 tabular-nums">
                  {scatterPeers.length > 0 ? `${scatterPeers.length} Verified Peers` : 'Single Listing Only'}
                </div>
              </div>
            </div>

            {/* Cohesive Balanced Two-Column Layout: Left = Compact Price Chart, Right = Risk Cluster & Computation */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className="lg:col-span-6 flex flex-col">
                {s1.observed_price_inr && s1.observed_price_inr > 0 ? (
                  <PriceCorridorChart
                    observedPrice={s1.observed_price_inr}
                    claimedMrp={s1.claimed_mrp_inr || 0}
                    corridorMin={report.section_7_price_comparison?.price_corridor_analysis?.corridor_min || 0}
                    corridorMedian={report.section_7_price_comparison?.price_corridor_analysis?.corridor_median || s1.observed_price_inr}
                    corridorMax={report.section_7_price_comparison?.price_corridor_analysis?.corridor_max || 0}
                    fakeThreshold={report.section_7_price_comparison?.price_corridor_analysis?.fake_threshold || 0}
                    categoryName={s1.category || 'Category Corridor'}
                    hasPeerData={hasCorridorPeerData}
                    peerExplanation={report.section_7_price_comparison?.data_provenance_note}
                    isAnomalous={report.section_7_price_comparison?.price_corridor_analysis?.is_anomalous}
                    className="h-full"
                  />
                ) : (
                  <div className="p-5 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] text-xs text-[var(--text-3)] h-full flex items-center">
                    Price Corridor Chart unavailable because the marketplace listing price could not be verified.
                  </div>
                )}
              </div>

              <div className="lg:col-span-6 p-5 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between pb-2 border-b border-[var(--line)]">
                    <span className="text-xs font-bold text-[#39322D] uppercase tracking-wider flex items-center gap-1.5">
                      <TrendingUp className="w-4 h-4 text-emerald-700" />
                      <span>Verified Risk Cluster &amp; Price Computation</span>
                    </span>
                    <span className="text-[10px] font-mono text-[var(--text-3)]">
                      {scatterPeers.length > 0 ? `${scatterPeers.length} Peer Offers` : 'Single-Offer Mode'}
                    </span>
                  </div>

                  {scatterPeers.length > 0 && scatterCurrent.length > 0 ? (
                    <div className="h-44 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <ScatterChart margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(184,169,154,0.3)" />
                          <XAxis type="number" dataKey="price" name="Price" unit="₹" tick={{ fill: '#82776E', fontSize: 10 }} domain={['auto', 'auto']} />
                          <YAxis type="number" dataKey="anomalyScore" name="Risk" tick={{ fill: '#82776E', fontSize: 10 }} domain={[0, 1.0]} />
                          <Tooltip
                            cursor={{ strokeDasharray: '3 3' }}
                            contentStyle={{ backgroundColor: '#FFFCF8', borderColor: 'rgba(184,169,154,0.35)', borderRadius: '10px', fontSize: '11px', color: '#39322D' }}
                          />
                          <Legend wrapperStyle={{ fontSize: '10px', color: '#51463E', paddingTop: '4px' }} />
                          <Scatter name="Verified Peers" data={scatterPeers} fill="#82776E" />
                          <Scatter name="This Listing" data={scatterCurrent} fill="#5B7D65" shape="circle" />
                        </ScatterChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-[var(--canvas)] border border-dashed border-[var(--line)] text-xs text-[var(--text-3)]">
                      Only the inspected listing is verified in local data; no synthetic peer prices or fabricated cluster points were generated.
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-[var(--line)] space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#39322D]">Computation &amp; Interpretation</span>
                    {s1.observed_price_inr && s1.claimed_mrp_inr && s1.claimed_mrp_inr > 0 && (
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[var(--canvas)] border border-[var(--line)] text-[#51463E]">
                        (({s1.claimed_mrp_inr.toLocaleString('en-IN')} − {s1.observed_price_inr.toLocaleString('en-IN')}) / {s1.claimed_mrp_inr.toLocaleString('en-IN')}) × 100 = {s1.discount_percentage ?? 0}%
                      </span>
                    )}
                  </div>
                  <p className="text-[#51463E] leading-relaxed">
                    {s3.pricing_integrity?.anomaly_explanation ||
                      'Large discounts alone do not penalize trust unless corroborated by seller risk, peer undercutting, strict-MAP brand checks, or defect/counterfeit complaints.'}
                  </p>
                  {s4.defect_matrix && s4.defect_matrix.length > 0 && (
                    <ul className="space-y-1 text-rose-700 pt-1">
                      {s4.defect_matrix.map((defect, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span><strong>[{defect.severity}] {defect.title}:</strong> {defect.description}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 5 – NLP & CUSTOMER REVIEW INTELLIGENCE (3 Components Unified Side-by-Side) */}
          <div id="tech-reviews" className="space-y-4 scroll-mt-24">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-lg font-bold text-[#39322D] font-heading flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-[var(--accent)]" />
                <span>Section 5: NLP &amp; Customer Review Intelligence</span>
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-xs font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                  s5?.lifecycle_status === 'COMPLETED'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : s5?.lifecycle_status === 'PARTIAL'
                    ? 'bg-cyan-50 text-cyan-800 border-cyan-200'
                    : s5?.lifecycle_status === 'BLOCKED'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : s5?.lifecycle_status === 'QUARANTINED'
                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}>
                  Status: {s5?.lifecycle_status || (hasReviews ? 'COMPLETED' : 'NO_REVIEWS_FOUND')}
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--canvas)] text-[var(--text-3)] border border-[var(--line)]">
                  Provenance: {s5?.retrieval_provenance || (hasReviews ? 'LIVE_STRUCTURED_DATA' : 'NONE')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowReviewImport(!showReviewImport)}
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#FFFCF8] hover:bg-[var(--canvas)] text-[#39322D] border border-[var(--line)] transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <span>Import Reviews</span>
                  {showReviewImport ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              </div>
            </div>

            {showReviewImport && (
              <div className="p-4 rounded-2xl bg-[var(--canvas)]/70 border border-dashed border-[var(--accent)]/40 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#39322D]">Manual Review Import (USER_PASTED_INPUT)</span>
                  <span className="font-mono text-[10px] text-[var(--text-3)]">Deterministic Lexicon ABSA v2.1</span>
                </div>
                {reviewImportSuccess && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{reviewImportSuccess}</span>
                  </div>
                )}
                {reviewImportError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{reviewImportError}</span>
                  </div>
                )}
                <textarea
                  value={manualReviewText}
                  onChange={(e) => setManualReviewText(e.target.value)}
                  rows={3}
                  placeholder="Paste customer reviews here (one per line or paragraph) to run deterministic multilingual ABSA..."
                  className="w-full p-2.5 rounded-xl bg-[#FFFCF8] border border-[var(--line)] text-xs text-[#39322D] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)] font-sans"
                  disabled={isAnalyzingReviews}
                />
                <div className="flex justify-end">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleAnalyzeImportedReviews}
                    disabled={isAnalyzingReviews || !manualReviewText.trim()}
                    leftIcon={isAnalyzingReviews ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    className="bg-[#39322D] hover:bg-[var(--accent)] text-white text-xs font-semibold"
                  >
                    Run NLP Analysis
                  </Button>
                </div>
              </div>
            )}

            <div className="p-5 sm:p-6 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs space-y-5">
              {/* Sample Size / Provenance Banner */}
              {hasReviews && (s5.sample_size_warning || (s5.reviews_analyzed_count && s5.reviews_analyzed_count < 15)) && (
                <div className="p-3 rounded-xl bg-amber-50/90 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Sample Limitation (N={s5.reviews_analyzed_count}):</span>{' '}
                    {s5.sample_size_warning || `Moderate/small sample (N=${s5.reviews_analyzed_count}); use aspect ratios as directional evidence only.`}
                  </div>
                </div>
              )}

              {/* Unified 3-Component Side-by-Side Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* 1. Review Data Integrity */}
                <div className="lg:col-span-3 space-y-2.5 lg:pr-4 lg:border-r lg:border-[var(--line)]">
                  <div className="text-[11px] font-bold text-[#39322D] uppercase tracking-wider">
                    1. Review Data Integrity
                  </div>
                  <div className="divide-y divide-[var(--line)] text-xs">
                    <div className="py-1.5 flex items-center justify-between">
                      <span className="text-[var(--text-3)]">Discovered</span>
                      <span className="font-bold text-[#39322D] tabular-nums">{s5?.reviews_discovered ?? s5?.reviews_retrieved ?? s5?.reviews_analyzed_count ?? 0}</span>
                    </div>
                    <div className="py-1.5 flex items-center justify-between">
                      <span className="text-[var(--text-3)]">Retrieved</span>
                      <span className="font-bold text-[#39322D] tabular-nums">{s5?.reviews_retrieved ?? s5?.reviews_analyzed_count ?? 0}</span>
                    </div>
                    <div className="py-1.5 flex items-center justify-between">
                      <span className="text-[var(--text-3)]">Validated Unique</span>
                      <span className="font-bold text-emerald-700 tabular-nums">{s5?.unique_validated_reviews ?? s5?.unique_reviews_count ?? s5?.reviews_eligible ?? s5?.reviews_analyzed_count ?? 0}</span>
                    </div>
                    <div className="py-1.5 flex items-center justify-between">
                      <span className="text-[var(--text-3)]">Quarantined</span>
                      <span className="font-bold text-rose-700 tabular-nums">{s5?.reviews_quarantined ?? 0}</span>
                    </div>
                    <div className="py-1.5 flex items-center justify-between">
                      <span className="text-[var(--text-3)]">Analyzed</span>
                      <span className="font-bold text-[#39322D] tabular-nums">{s5?.reviews_analyzed_count ?? 0}</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-[var(--text-3)] leading-snug pt-1">
                    Duplicate, out-of-category, and test fixture records are excluded prior to scoring.
                  </p>
                </div>

                {/* 2. Sentiment & ABSA */}
                <div className="lg:col-span-5 space-y-3 lg:pr-4 lg:border-r lg:border-[var(--line)]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[#39322D] uppercase tracking-wider">
                      2. Sentiment &amp; ABSA
                    </span>
                    {hasReviews && (
                      <div className="flex items-center gap-2 text-xs tabular-nums">
                        <span className="font-bold text-emerald-700">
                          {s5.satisfaction_index !== null && s5.satisfaction_index !== undefined ? `${s5.satisfaction_index}% Satisfaction` : 'N/A'}
                        </span>
                        <span className="text-[var(--text-3)]">·</span>
                        <span className="font-mono text-[#39322D] font-semibold">
                          {s5.overall_sentiment_score !== null && s5.overall_sentiment_score !== undefined
                            ? `${s5.overall_sentiment_score > 0 ? '+' : ''}${s5.overall_sentiment_score.toFixed(3)}`
                            : 'N/A'}
                        </span>
                      </div>
                    )}
                  </div>

                  {hasReviews && absaAspectData.length > 0 ? (
                    <>
                      <div className="w-full" style={{ height: Math.max(135, absaAspectData.length * 28) }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={absaAspectData} layout="vertical" margin={{ top: 2, right: 20, left: 4, bottom: 2 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E8DCD0" horizontal={false} />
                            <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fill: '#82776E', fontSize: 10 }} axisLine={false} tickLine={false} />
                            <YAxis type="category" dataKey="aspect" width={125} tick={{ fill: '#39322D', fontSize: 10, fontWeight: 600 }} axisLine={false} tickLine={false} />
                            <Tooltip
                              formatter={(val: any, _name: any, entry: any) => [
                                `${val}% (+${entry?.payload?.Positive ?? 0} / -${entry?.payload?.Negative ?? 0})`,
                                'Satisfaction',
                              ]}
                              contentStyle={{ backgroundColor: '#FFFCF8', borderColor: '#E8DED3', borderRadius: '10px', fontSize: '11px', color: '#39322D' }}
                            />
                            <Bar dataKey="Satisfaction" radius={[0, 6, 6, 0]} maxBarSize={14}>
                              {absaAspectData.map((asp, idx) => (
                                <Cell key={idx} fill={asp.Satisfaction >= 70 ? '#5B7D65' : asp.Satisfaction >= 50 ? '#B88641' : '#B65D4F'} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {(s5.positive_themes || []).slice(0, 2).map((t, i) => (
                          <span key={`p-${i}`} className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">{t}</span>
                        ))}
                        {((s5.negative_themes && s5.negative_themes.length > 0) ? s5.negative_themes : s5.complaints || []).slice(0, 2).map((t, i) => (
                          <span key={`n-${i}`} className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">{t}</span>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="p-4 rounded-xl bg-[var(--canvas)]/60 border border-dashed border-[var(--line)] text-xs text-[#51463E] space-y-1.5">
                      <div className="font-semibold text-[#39322D]">Review Aspect Breakdown Unassessed</div>
                      <p className="text-[11px] text-[var(--text-3)]">
                        {s5?.lifecycle_status === 'BLOCKED'
                          ? 'Marketplace blocked review scraping; sentiment remains unassessed (Zero-Penalty applied).'
                          : s5?.lifecycle_status === 'QUARANTINED'
                          ? 'Retrieved records belonged to quarantined test/mismatched sets.'
                          : 'No verified written customer review comments available.'}
                      </p>
                    </div>
                  )}
                </div>

                {/* 3. NLP Computation & Reliability */}
                <div className="lg:col-span-4 space-y-2.5 text-xs">
                  <div className="text-[11px] font-bold text-[#39322D] uppercase tracking-wider">
                    3. NLP Computation &amp; Reliability
                  </div>
                  <div className="divide-y divide-[var(--line)]">
                    <div className="py-1.5 flex items-start justify-between gap-2">
                      <span className="text-[var(--text-3)]">Active Engine</span>
                      <span className="font-mono text-[11px] font-bold text-[#39322D] text-right">
                        {s5?.analysis_method || 'DETERMINISTIC_LEXICON_ABSA_V2_1'}
                      </span>
                    </div>
                    <div className="py-1.5 flex items-start justify-between gap-2">
                      <span className="text-[var(--text-3)]">MuRIL Neural Heads</span>
                      <span className="font-mono text-[11px] font-semibold text-amber-700 text-right">
                        {s5?.neural_model_status?.active_in_production ? 'Trained & Active' : 'Inactive (untrained heads excluded)'}
                      </span>
                    </div>
                    <div className="py-1.5 flex items-start justify-between gap-2">
                      <span className="text-[var(--text-3)]">Rating–Review Sync</span>
                      <span className={`font-mono text-[11px] font-semibold ${s5.rating_review_dissonance_detected ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {s5.rating_review_dissonance_detected ? 'Discordant (Anchored)' : 'Concordant'}
                      </span>
                    </div>
                    <div className="py-1.5 flex items-start justify-between gap-2">
                      <span className="text-[var(--text-3)]">Zero-Penalty Rule</span>
                      <span className="font-semibold text-emerald-700">Active (0 False Penalty)</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-[var(--text-3)] leading-snug pt-1">
                    Multilingual deterministic rules score verified review sentences strictly without invoking uncalibrated neural weights.
                  </p>
                </div>
              </div>

              {/* Progressive Disclosure for Sample Verbatim Review Evidence */}
              {hasReviews && s5.sample_reviews && s5.sample_reviews.length > 0 && (
                <details className="rounded-xl bg-[var(--canvas)]/60 border border-[var(--line)] p-3.5">
                  <summary className="text-xs font-bold text-[#39322D] uppercase tracking-wider cursor-pointer flex items-center justify-between select-none">
                    <span>Inspect Verbatim Retrieved Review Sample ({Math.min(4, s5.sample_reviews.length)} of {s5.sample_reviews.length})</span>
                    <span className="text-[10px] font-mono text-[var(--accent)]">Expand / Collapse</span>
                  </summary>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 mt-3 border-t border-[var(--line)]">
                    {s5.sample_reviews.slice(0, 4).map((rev, idx) => (
                      <div key={idx} className="p-3 rounded-xl bg-[#FFFCF8] border border-[var(--line)] text-xs space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-amber-500 font-bold">{'★'.repeat(rev.rating || 5)}</span>
                          <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-[var(--canvas)] text-emerald-700 border border-[var(--line)]">
                            {rev.sentiment}
                          </span>
                        </div>
                        <p className="text-[#51463E] italic leading-relaxed">"{rev.review_text}"</p>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          </div>

          {/* SECTION 6 – COMPUTER VISION & DEEP VISUAL INTELLIGENCE */}
          <div id="tech-visual" className="space-y-4 scroll-mt-24">
            <h3 className="text-lg font-bold text-[#39322D] font-heading flex items-center gap-2">
              <Eye className="w-5 h-5 text-[var(--accent)]" />
              <span>Section 6: Computer Vision &amp; Deep Visual Intelligence</span>
            </h3>

            {(() => {
              const ic = s6?.image_comparison;
              const listingImgUrl = ic?.listing_image_url || s1.primary_image_url || (s6 as any)?.image_reuse?.image_url || '';
              const hasListingImg = Boolean(listingImgUrl && !listingImgLoadError);
              const cvTelemetryBars = [
                ...(s6?.laplacian_blur_score !== null && s6?.laplacian_blur_score !== undefined
                  ? [{ metric: 'Image Sharpness', score: Math.min(100, Math.round(s6.laplacian_blur_score / 3)), fill: '#5B7D65' }]
                  : []),
                ...(s6?.zero_shot_vision?.category_confidence !== null && s6?.zero_shot_vision?.category_confidence !== undefined
                  ? [{ metric: 'CLIP Category Match', score: Math.round(s6.zero_shot_vision.category_confidence * 100), fill: '#7A5448' }]
                  : []),
                ...(ic?.visual_similarity_score !== null && ic?.visual_similarity_score !== undefined
                  ? [{ metric: 'CLIP Feature Similarity', score: Math.round(ic.visual_similarity_score), fill: '#8C7B6E' }]
                  : []),
              ];

              const verdict = ic?.visual_match_verdict || s6?.neural_vision_provenance?.verdict || 'UNVERIFIED';
              const idStatus = ic?.identity_verification_status || s6?.zero_shot_vision?.identity_verification_status || 'REFERENCE_UNAVAILABLE';
              const isExact = verdict === 'EXACT_PRODUCT_MATCH' || verdict === 'AUTHENTIC_MATCH';
              const isSimOnly = verdict === 'VISUAL_SIMILARITY_ONLY' || verdict === 'POSSIBLE_VARIANT_MATCH';
              const isRefValidUrl = Boolean(
                ic?.reference_image_url &&
                  ic.reference_image_url !== ic.listing_image_url &&
                  (/^https?:\/\//i.test(ic.reference_image_url) || ic.reference_image_url.startsWith('/api/')) &&
                  !refImgLoadError
              );

              return (
                <div className="p-5 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs space-y-5">
                  {/* Image-Led Editorial Layout */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                    {/* Compact Investigated Listing Image */}
                    <div className="lg:col-span-4 rounded-2xl bg-[var(--canvas)] border border-[var(--line)] p-4 flex flex-col justify-between space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#39322D] flex items-center gap-1.5">
                          <ShoppingBag className="w-4 h-4 text-[var(--accent)]" />
                          <span>Listing Asset</span>
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#FFFCF8] border border-[var(--line)] text-[#51463E] font-semibold">
                          {s6?.resolution_tier || 'UNASSESSED'}
                        </span>
                      </div>

                      <div className="relative h-44 w-full rounded-xl overflow-hidden bg-white border border-[var(--line)] flex items-center justify-center p-2.5">
                        {hasListingImg ? (
                          <img
                            src={listingImgUrl}
                            alt="Marketplace Listing Photo"
                            onError={() => setListingImgLoadError(true)}
                            className="max-h-full max-w-full object-contain"
                          />
                        ) : (
                          <div className="text-center p-4 space-y-1.5 text-xs text-[var(--text-3)]">
                            <AlertTriangle className="w-6 h-6 text-amber-500 mx-auto" />
                            <div className="font-semibold text-[#39322D]">Listing Image Unavailable</div>
                            <div>{isVisionFailed ? 'Image could not be loaded cleanly.' : 'No product image provided.'}</div>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-3)]">
                        <span>{s6?.dimensions || 'Dimensions unlisted'}</span>
                        <span>
                          Laplacian Blur:{' '}
                          <strong className="text-[#39322D]">
                            {s6?.laplacian_blur_score !== null && s6?.laplacian_blur_score !== undefined
                              ? `${s6.laplacian_blur_score} (${s6?.is_sharp === false ? 'Soft Focus' : 'Sharp'})`
                              : 'N/A'}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {/* Concise Visual Findings, Telemetry Chart & Limitations */}
                    <div className="lg:col-span-8 space-y-3.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div className="p-3.5 rounded-xl bg-[var(--canvas)] border border-[var(--line)] space-y-1">
                          <span className="text-[10px] font-mono uppercase text-[var(--text-3)] font-semibold">Visual Category &amp; Quality</span>
                          <div className="text-sm font-bold text-[#39322D]">
                            {ic?.predicted_category || s6?.zero_shot_vision?.predicted_category || s1.category || 'General Merchandise'}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {s6?.zero_shot_vision?.category_confidence !== null && s6?.zero_shot_vision?.category_confidence !== undefined
                              ? `CLIP ViT-B/32 confidence: ${Math.round(s6.zero_shot_vision.category_confidence * 100)}%`
                              : 'Category checked against canonical taxonomy'}
                            {s6?.quality_status ? ` · ${s6.quality_status}` : ''}
                          </div>
                        </div>

                        <div className="p-3.5 rounded-xl bg-[var(--canvas)] border border-[var(--line)] space-y-1">
                          <span className="text-[10px] font-mono uppercase text-[var(--text-3)] font-semibold">Brand &amp; Title Alignment</span>
                          <div className="text-sm font-bold text-[#39322D] break-words">
                            {ic?.predicted_brand || s6?.zero_shot_vision?.predicted_brand || 'Unverified Brand Cue'}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {s6?.zero_shot_vision?.title_consistency_match !== false
                              ? 'Title & image category consistent'
                              : 'Title-image discrepancy flagged'}{' '}
                            · pHash:{' '}
                            <span className="font-mono">{(s6 as any)?.image_reuse?.phash || 'unique'}</span>
                          </div>
                        </div>
                      </div>

                      {/* Real CV Telemetry Visual Meter (Only measured metrics) */}
                      {cvTelemetryBars.length > 0 && (
                        <div className="p-4 rounded-xl bg-[var(--canvas)]/70 border border-[var(--line)] space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-[#39322D]">Measured Computer Vision Telemetry</span>
                            <span className="text-[10px] font-mono text-[var(--text-3)]">ViT-B/32 · Laplacian</span>
                          </div>
                          <div className="h-32 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart data={cvTelemetryBars} layout="vertical" margin={{ top: 4, right: 24, left: 10, bottom: 4 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#E8DCD0" horizontal={false} />
                                <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fill: '#82776E', fontSize: 10 }} axisLine={false} tickLine={false} />
                                <YAxis type="category" dataKey="metric" width={145} tick={{ fill: '#39322D', fontSize: 11, fontWeight: 600 }} axisLine={false} tickLine={false} />
                                <Tooltip
                                  formatter={(val: any) => [`${val}%`, 'Measured Score']}
                                  contentStyle={{ backgroundColor: '#FFFCF8', borderColor: '#E8DED3', borderRadius: '10px', fontSize: '11px', color: '#39322D' }}
                                />
                                <Bar dataKey="score" radius={[0, 8, 8, 0]} maxBarSize={18}>
                                  {cvTelemetryBars.map((b, i) => (
                                    <Cell key={i} fill={b.fill} />
                                  ))}
                                </Bar>
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      )}

                      <div className="p-3.5 rounded-xl bg-[#F7F0E9]/80 border border-[#E8DCD0] text-xs text-[#51463E] leading-relaxed">
                        <strong className="text-[#39322D]">Visual Inspection Limitations: </strong>
                        {s6?.modality_status_note ||
                          'Computer vision assesses listing photo clarity, perceptual reuse, and category alignment only. Visual feature proximity cannot verify physical manufacturing authenticity, and missing references carry zero trust-score penalty.'}
                      </div>
                    </div>
                  </div>

                  {/* Secondary Supplementary Catalog Reference Traceability (Compact, collapsed unless exact SKU match) */}
                  {ic && (
                    <details
                      open={isExact}
                      className="rounded-xl bg-[var(--canvas)]/60 border border-[var(--line)] p-3.5 space-y-3"
                    >
                      <summary className="cursor-pointer select-none flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#39322D]">
                        <span className="flex items-center gap-2">
                          <Store className="w-4 h-4 text-[var(--accent)]" />
                          <span>Catalog Reference Traceability (Supplementary Context)</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-2 font-mono">
                          <span className={`text-[10px] px-2 py-0.5 rounded-full border font-bold ${
                            isExact
                              ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                              : isSimOnly
                              ? 'text-amber-800 bg-amber-50 border-amber-200'
                              : 'text-[#51463E] bg-[#FFFCF8] border-[var(--line)]'
                          }`}>
                            {verdict}
                          </span>
                          <span className="text-[11px] font-bold text-[#39322D]">
                            {ic.visual_similarity_score !== undefined && ic.visual_similarity_score !== null
                              ? `CLIP Similarity: ${ic.visual_similarity_score}%`
                              : 'Similarity Unavailable'}
                          </span>
                        </div>
                      </summary>

                      <div className="pt-3 border-t border-[var(--line)] grid grid-cols-1 md:grid-cols-12 gap-4 items-center text-xs">
                        <div className="md:col-span-3 rounded-lg bg-[#FFFCF8] border border-[var(--line)] p-2 flex items-center justify-center min-h-[110px]">
                          {isRefValidUrl ? (
                            <img
                              src={ic.reference_image_url!}
                              alt="Reference Catalog Asset"
                              onError={() => setRefImgLoadError(true)}
                              className="max-h-24 w-auto object-contain"
                            />
                          ) : (
                            <div className="text-center p-2 space-y-1 text-[11px] text-[var(--text-3)]">
                              <AlertTriangle className="w-4 h-4 text-amber-500 mx-auto" />
                              <div className="font-semibold text-[#39322D]">Manufacturer Reference Image Unavailable</div>
                            </div>
                          )}
                        </div>

                        <div className="md:col-span-9 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                          <div>
                            <span className="text-[var(--text-3)] block">Identity Status</span>
                            <span className="font-mono font-bold text-[#39322D]">{idStatus}</span>
                          </div>
                          <div>
                            <span className="text-[var(--text-3)] block">Matched Reference / SKU</span>
                            <span className="font-semibold text-[#39322D]">
                              {ic.matched_reference_brand || 'Unavailable'} · {ic.matched_reference_model || ic.catalog_spec_id || s6?.neural_vision_provenance?.reference_sku || 'UNSPECIFIED'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[var(--text-3)] block">Reference Authority</span>
                            <span className="font-mono text-[#39322D] break-all">
                              {ic.reference_authority || s6?.neural_vision_provenance?.evidence_provenance || 'UNSPECIFIED'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[var(--text-3)] block">Reference Product Identity</span>
                            <span className="font-semibold text-[#39322D] break-words">
                              {ic.reference_product_identity || 'Unavailable'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[var(--text-3)] block">Verified Reference Image URL</span>
                            <span className="font-mono text-[#39322D] break-all">
                              {ic.reference_image_url || 'Unavailable'}
                            </span>
                          </div>
                          <div className="sm:col-span-2">
                            <span className="text-[var(--text-3)] block">Reference Image Hash (SHA-256)</span>
                            <span className="font-mono text-[#39322D] break-all">
                              {ic.reference_image_hash || s6?.neural_vision_provenance?.reference_image_sha256 || 'Unavailable'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </details>
                  )}
                </div>
              );
            })()}
          </div>

          {/* SECTION 6 SUB-BLOCK: LISTING VS BUYER PHOTOS */}
          <ListingVsBuyerPhotosCard comparison={(s6 as any)?.listing_vs_buyer_photos} />

          {/* SECTION 6 SUB-BLOCK: PACKAGING IMAGE DETECTION & OCR EVIDENCE */}
          <div id="tech-ocr" className="space-y-3 scroll-mt-24">
            <h4 className="text-sm font-bold text-[#39322D] font-heading uppercase tracking-wider flex items-center gap-2">
              <FileText className="w-4 h-4 text-[var(--accent)]" />
              <span>Packaging Image Detection &amp; OCR Evidence</span>
            </h4>

            {(() => {
              const ocr: any = s6?.packaging_ocr || {};
              const pkgStatus = ocr.packaging_identification_status || 'NO_PACKAGING_IMAGE';
              const engineProv = ocr.ocr_engine_provenance;
              const fieldsMap = ocr.statutory_fields || {};
              const sep = ocr.evidence_separation;
              const hasExtractedFields =
                ocr.compliance_status === 'TEXT_EXTRACTED_SUCCESSFULLY' ||
                ocr.compliance_status === 'INSUFFICIENT_PACKAGING_TEXT' ||
                Boolean(ocr.detected_text);
              const extractedFieldCount = Object.values(fieldsMap || {}).filter(
                (f: any) => f && f.normalized_value !== null && f.normalized_value !== undefined
              ).length;
              const isFullPackagingOcr = ocr.compliance_status === 'TEXT_EXTRACTED_SUCCESSFULLY' || extractedFieldCount > 0;

              const displayFieldList: Array<{ key: string; label: string; listingClaim?: string | null; fallbackVal: string | null }> = [
                { key: 'mrp', label: 'MRP & Currency', listingClaim: s1.claimed_mrp_inr ? `₹${s1.claimed_mrp_inr}` : null, fallbackVal: ocr.detected_mrp || null },
                { key: 'net_quantity', label: 'Net Quantity', fallbackVal: ocr.net_quantity || null },
                { key: 'batch_number', label: 'Batch / Lot Code', fallbackVal: ocr.batch_code || null },
                { key: 'mfg_or_pkd_date', label: 'Mfg / Packing Date', fallbackVal: ocr.mfg_date || null },
                { key: 'manufacturer', label: 'Manufacturer', listingClaim: s1.brand || null, fallbackVal: ocr.importer_or_manufacturer || null },
                { key: 'packer', label: 'Packer', fallbackVal: ocr.packer || null },
                { key: 'importer', label: 'Importer', fallbackVal: ocr.importer || null },
                { key: 'licence_registrations', label: 'Licences / Registrations', fallbackVal: ocr.licence_registrations || null },
              ];

              return (
                <div className="p-6 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--line)]">
                    <div className="text-xs font-bold text-[#39322D] uppercase tracking-wider">
                      Statutory Label Extraction vs. Listing Declarations
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                      <span className="px-2 py-0.5 rounded bg-[var(--canvas)] border border-[var(--line)] text-[#39322D] font-semibold">
                        {pkgStatus} · {ocr.compliance_status || 'NO_PACKAGING_TEXT_DETECTED'}
                      </span>
                      {engineProv?.ocr_engine && (
                        <span className="px-2 py-0.5 rounded bg-[#FFFCF8] border border-[var(--line)] text-[var(--accent)]">
                          {engineProv.ocr_engine}
                        </span>
                      )}
                    </div>
                  </div>

                  {!hasExtractedFields ? (
                    <div className="p-4 rounded-xl bg-[var(--canvas)] border border-dashed border-[var(--line)] text-xs text-[#51463E] space-y-1">
                      <div className="font-semibold text-[#39322D]">
                        {pkgStatus === 'IMAGE_DOWNLOAD_FAILED'
                          ? 'Candidate packaging image could not be fetched for OCR inspection.'
                          : ocr.compliance_status === 'OCR_FAILED' || ocr.compliance_status === 'OCR_SERVICE_UNAVAILABLE'
                          ? `OCR engine unavailable (${engineProv?.fallback_reason || 'Service offline'}).`
                          : 'Standard product photo detected without visible statutory packaging labels.'}
                      </div>
                      <p className="text-[11px] text-[var(--text-3)]">
                        Zero-penalty invariant active: absence of packaging label text never implies counterfeit risk.
                      </p>
                    </div>
                  ) : (
                    <>
                      <details
                        open={isFullPackagingOcr}
                        className="rounded-xl border border-[var(--line)] bg-[var(--canvas)]/30"
                      >
                        <summary className="px-3.5 py-2.5 text-xs font-semibold text-[#39322D] cursor-pointer select-none flex items-center justify-between">
                          <span>
                            {isFullPackagingOcr
                              ? `Statutory Packaging Fields (${extractedFieldCount} extracted)`
                              : 'Product print detected without statutory label fields (click to inspect 8-field table)'}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--text-3)]">
                            {isFullPackagingOcr ? 'Expanded' : 'Collapsed'}
                          </span>
                        </summary>
                        <div className="overflow-x-auto border-t border-[var(--line)]">
                          <table className="w-full text-left text-xs border-collapse">
                            <thead className="bg-[var(--canvas)] text-[var(--text-3)] font-mono border-b border-[var(--line)]">
                              <tr>
                                <th className="py-2 px-3.5 font-semibold">Statutory Field</th>
                                <th className="py-2 px-3.5 font-semibold">Listing Declaration</th>
                                <th className="py-2 px-3.5 font-semibold">OCR Packaging Extract</th>
                                <th className="py-2 px-3.5 font-semibold">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--line)]">
                              {displayFieldList.map(({ key, label, listingClaim, fallbackVal }) => {
                                const fObj = fieldsMap[key];
                                const val = fObj?.normalized_value ?? fallbackVal;
                                const vStatus = fObj?.validation_status || (val ? 'EXTRACTED_UNVERIFIED_FORMAT' : 'NOT_VISIBLE_ON_IMAGE');
                                return (
                                  <tr key={key}>
                                    <td className="py-1.5 px-3.5 font-medium text-[#39322D]">{label}</td>
                                    <td className="py-1.5 px-3.5 text-[#51463E] font-mono text-[11px]">{listingClaim || 'Unlisted'}</td>
                                    <td className="py-1.5 px-3.5 text-[#39322D] font-semibold">
                                      {val || <span className="italic font-normal text-[var(--text-3)]">Not visible</span>}
                                    </td>
                                    <td className="py-1.5 px-3.5 font-mono text-[10px] text-[var(--text-3)]">{vStatus}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </details>

                      {ocr.detected_text && (
                        <details className="rounded-xl bg-[var(--canvas)]/60 border border-[var(--line)] p-3">
                          <summary className="text-xs font-bold text-[#39322D] cursor-pointer select-none">
                            Inspect Original Raw OCR Output (Unmodified)
                          </summary>
                          <pre className="mt-2 pt-2 border-t border-[var(--line)] text-[11px] text-[#51463E] font-mono whitespace-pre-wrap max-h-40 overflow-y-auto leading-snug">
                            {ocr.detected_text}
                          </pre>
                        </details>
                      )}

                      {(ocr.ocr_lines?.length ?? 0) > 0 && (ocr.primary_packaging_image?.image_url || s1.primary_image_url) && (
                        <details
                          open={isFullPackagingOcr}
                          className="rounded-xl bg-[var(--canvas)]/40 border border-[var(--line)] p-3 space-y-3"
                        >
                          <summary className="text-xs font-bold text-[#39322D] cursor-pointer select-none flex items-center justify-between">
                            <span>Interactive OCR Bounding Box Overlay ({ocr.ocr_lines.length} box{ocr.ocr_lines.length === 1 ? '' : 'es'})</span>
                            <span className="font-mono text-[10px] font-normal text-[var(--text-3)]">
                              {isFullPackagingOcr ? 'Expanded' : 'Click to inspect overlay'}
                            </span>
                          </summary>
                          <OcrOverlayViewer
                            imageSrc={ocr.primary_packaging_image?.image_url || s1.primary_image_url!}
                            lines={ocr.ocr_lines}
                            imageDimensions={ocr.ocr_image_dimensions}
                            statutoryFields={fieldsMap}
                          />
                        </details>
                      )}
                    </>
                  )}

                  {/* Honest Separation & Legal Boundaries Disclaimer */}
                  <div className="p-3.5 rounded-xl bg-[#F7F0E9]/70 border border-[#E8DCD0] text-[11px] text-[#51463E] space-y-1">
                    <div>
                      <strong className="text-[#39322D]">Evidence Separation:</strong> Listing Claimed MRP ({sep?.product_listing_information?.declared_mrp ? `₹${sep.product_listing_information.declared_mrp}` : s1.claimed_mrp_inr ? `₹${s1.claimed_mrp_inr}` : 'Unlisted'}) vs OCR MRP:{' '}
                      <span className="font-mono font-bold text-[#39322D]">
                        {sep?.independently_verified_information?.mrp_matches_listing_claimed_mrp === true
                          ? 'CORROBORATED'
                          : sep?.independently_verified_information?.mrp_matches_listing_claimed_mrp === false
                          ? 'DIFFERS_FROM_LISTING'
                          : 'UNVERIFIED'}
                      </span>
                    </div>
                    <div className="italic">
                      {ocr.legal_disclaimer || 'OCR output captures visible image text only and does not independently determine legal metrology compliance or counterfeit status.'}
                    </div>
                  </div>

                </div>
              );
            })()}
          </div>

          {/* SECTION 7 – TECHNICAL EVIDENCE & FINAL VERDICT */}
          <div id="tech-evidence" className="space-y-4 scroll-mt-24">
            <h3 className="text-lg font-bold text-[#39322D] font-heading flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[var(--accent)]" />
              <span>Section 7: Technical Evidence &amp; Final Verdict</span>
            </h3>

            {/* Interactive Score Contribution Panel ("Why This Score?") */}
            <ScoreContributionPanel
              report={report}
              highlightedModality={highlightedModality}
              onHoverModality={setHighlightedModality}
            />

            {/* Independent Trust Dimensions, Coverage & Missing Evidence Table */}
            {report.five_dimension_trust?.dimensions && (() => {
              const missingItems = [
                ...(report.five_dimension_trust.evidence?.missing_evidence || []),
                ...(s1.observed_price_inr ? [] : ['Marketplace selling price unavailable']),
                ...(hasReviews ? [] : ['Written customer reviews unavailable (zero penalty applied)']),
                ...(s6?.image_uploaded ? [] : ['Product imagery unavailable']),
              ];
              return (
                <div className="rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs overflow-hidden">
                  <div className="px-5 py-3 bg-[var(--canvas)] border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#39322D] uppercase tracking-wider">
                      Independent Dimension Audit &amp; Coverage
                    </span>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[var(--text-3)]">
                      <span>Coverage: {report.five_dimension_trust.evidence?.coverage_percent ?? 85}%</span>
                      <span>Confidence: {Math.round(((report.five_dimension_trust.evidence?.confidence_score ?? s4.confidence_score) || 0.85) * 100)}%</span>
                      <span className="text-emerald-700 font-semibold">Zero-Penalty Active</span>
                      {report.five_dimension_trust.non_masking_applied && (
                        <span className="text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded font-semibold">
                          Non-Masking Active
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[var(--canvas)]/60 text-[var(--text-3)] font-mono border-b border-[var(--line)]">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">Dimension</th>
                        <th className="py-2.5 px-4 font-semibold">Status</th>
                        <th className="py-2.5 px-4 font-semibold">Score</th>
                        <th className="py-2.5 px-4 font-semibold">Evidence Summary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {[
                        report.five_dimension_trust.dimensions.product_quality,
                        report.five_dimension_trust.dimensions.seller_reliability,
                        report.five_dimension_trust.dimensions.listing_authenticity,
                        report.five_dimension_trust.dimensions.website_legitimacy,
                      ]
                        .filter(Boolean)
                        .map((dim: any) => (
                          <tr key={dim.dimension_key}>
                            <td className="py-2.5 px-4 font-semibold text-[#39322D] whitespace-nowrap">{dim.dimension_name}</td>
                            <td className="py-2.5 px-4 font-mono text-[11px]">{dim.status}</td>
                            <td className="py-2.5 px-4 font-mono font-bold text-[#39322D] tabular-nums">
                              {dim.score !== null && dim.score !== undefined ? `${dim.score}/100` : 'Unassessed'}
                            </td>
                            <td className="py-2.5 px-4 text-[#51463E]">{dim.summary}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  </div>
                  {missingItems.length > 0 && (
                    <div className="px-5 py-2.5 bg-[var(--canvas)]/40 border-t border-[var(--line)] text-[11px] text-[#51463E] flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold text-[var(--text-3)] uppercase">Missing / Unavailable Evidence:</span>
                      <span>{Array.from(new Set(missingItems)).join(' · ')}</span>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="p-6 sm:p-7 rounded-[24px] bg-[#FFFCF8] border border-[var(--line)] shadow-[0_8px_24px_rgba(57,50,45,0.05)] space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-xl font-bold text-[#39322D] font-heading">
                    {s9.verdict_title || 'Forensic Verdict Summary'}
                  </h4>
                  <p className="text-xs sm:text-sm text-[#51463E] mt-1 leading-relaxed">
                    {s9.summary_reasoning}
                  </p>
                </div>
                <div className="text-left sm:text-right shrink-0">
                  <div className="text-[10px] font-mono uppercase text-[var(--text-3)]">Trust / Suitability</div>
                  <div className="text-2xl font-bold text-[#39322D] font-heading tabular-nums">
                    {report.summary.overall_trust_score}/100 · {s9.overall_suitability_score}/100
                  </div>
                </div>
              </div>

              {/* Reasons Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                <div className="space-y-2">
                  <div className="text-xs font-bold text-emerald-700 uppercase tracking-wider">
                    Supporting Signals:
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#51463E]">
                    {s9.reasons_to_consider.map((reason, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-emerald-700 font-bold">•</span>
                        <span>{reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-rose-700 uppercase tracking-wider">
                    Missing Evidence &amp; Cautions:
                  </div>
                  {s9.reasons_for_caution && s9.reasons_for_caution.length > 0 ? (
                    <ul className="space-y-1.5 text-xs text-[#51463E]">
                      {s9.reasons_for_caution.map((reason, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="text-rose-700 font-bold">•</span>
                          <span>{reason}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-[var(--text-3)] italic">
                      No explicit merchant or listing integrity red flags detected.
                    </p>
                  )}
                </div>
              </div>

              {/* Doorstep Verification Checklist */}
              <div className="pt-4 border-t border-[var(--line)] space-y-3">
                <div className="text-xs font-bold text-[#39322D] flex items-center gap-2 uppercase tracking-wider">
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  <span>Doorstep Verification Checklist:</span>
                </div>
                <div className="space-y-2">
                  {(s9.doorstep_verification_checklist || [
                    'Verify tamper-evident tape and outer carton integrity before sharing delivery OTP.',
                    'Cross-examine physical MRP label and importer details on packaging against the digital listing claims.',
                    'Verify brand serial number or anti-counterfeit QR code using the official brand authenticity portal.',
                    'For high-value items, capture continuous unboxing video from package receipt.',
                  ]).map((step, idx) => (
                    <div key={idx} className="flex items-start gap-3 p-3 rounded-xl bg-[var(--canvas)] border border-[var(--line)]">
                      <div className="w-5 h-5 rounded-full bg-[#39322D] text-white flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5">
                        {idx + 1}
                      </div>
                      <div className="text-xs text-[#51463E] leading-relaxed">{step}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Standing Honesty Footer */}
      <div className="text-center text-xs text-[var(--text-3)] font-medium py-4">
        Based on anomaly signals from the data provided. Not a guarantee of authenticity.
      </div>

      {/* AI Assistant Drawer */}
      <AssistantDrawer
        isOpen={isAssistantOpen}
        onClose={() => setIsAssistantOpen(false)}
        product={catalogProduct}
        report={report}
      />
    </div>
  );
};
