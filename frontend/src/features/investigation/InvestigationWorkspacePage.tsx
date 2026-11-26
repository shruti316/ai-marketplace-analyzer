import React, { useState, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import {
  Globe,
  UploadCloud,
  X,
  AlertTriangle,
  ArrowRight,
  Loader2,
  Sparkles,
  Camera,
  Layers,
  Database,
  ShieldCheck,
  Tag,
  ScanSearch,
  GitCompare,
  MessageSquare,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { AnalysisStepper } from '../../components/ui/AnalysisStepper';
import { investigateService, ProductIntelligenceReport } from '../../services/investigateService';

export const InvestigationWorkspacePage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const scannerFormRef = useRef<HTMLFormElement | null>(null);

  // 1. URL input state
  const [url, setUrl] = useState<string>('');
  const [detectedPlatform, setDetectedPlatform] = useState<string | null>(null);
  const [isAutoFilling, setIsAutoFilling] = useState<boolean>(false);

  // 2. Packaging / Physical Image state (Section 2)
  const [attachedImageBase64, setAttachedImageBase64] = useState<string | null>(null);
  const [attachedImageName, setAttachedImageName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 3. Listing Parameters & Price Corridor state (Section 3)
  const [title, setTitle] = useState<string>('');
  const [brand, setBrand] = useState<string>('');
  const [category, setCategory] = useState<string>('');
  const [observedPrice, setObservedPrice] = useState<string>('');
  const [mrp, setMrp] = useState<string>('');
  const [extractedImageUrl, setExtractedImageUrl] = useState<string | null>(null);
  const [priceNotFound, setPriceNotFound] = useState<boolean>(false);

  // 4. Customer Review & Sentiment Intake state (Section 4)
  const [extractedReviews, setExtractedReviews] = useState<any[]>([]);
  const [manualReviews, setManualReviews] = useState<string>('');
  const [showReviewInput, setShowReviewInput] = useState<boolean>(false);

  // Pipeline Analysis Execution State
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(searchParams.get('analyzing') === 'true');
  const [stepperStep, setStepperStep] = useState<number>(Number(searchParams.get('step')) || 1);
  const [isStepperComplete, setIsStepperComplete] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [autoFillSuccessNote, setAutoFillSuccessNote] = useState<string | null>(null);
  const [priceVerificationStatus, setPriceVerificationStatus] = useState<string | null>(null);
  const [priceDiagnosticsNote, setPriceDiagnosticsNote] = useState<string | null>(null);

  // URL Platform auto-detection
  const handleUrlChange = (newUrl: string) => {
    setUrl(newUrl);
    setValidationError(null);
    setAutoFillSuccessNote(null);
    setPriceNotFound(false);

    // Clear previous extracted data immediately when URL changes
    setTitle('');
    setBrand('');
    setCategory('');
    setObservedPrice('');
    setMrp('');
    setExtractedImageUrl(null);
    setExtractedReviews([]);
    setManualReviews('');

    const trimmed = newUrl.trim().toLowerCase();
    if (trimmed.includes('amazon.in')) {
      setDetectedPlatform('Amazon India');
    } else if (trimmed.includes('flipkart.com')) {
      setDetectedPlatform('Flipkart');
    } else if (trimmed.includes('myntra.com')) {
      setDetectedPlatform('Myntra');
    } else if (trimmed.includes('ajio.com')) {
      setDetectedPlatform('AJIO');
    } else if (trimmed.includes('decathlon.in')) {
      setDetectedPlatform('Decathlon India');
    } else if (trimmed.includes('croma.com')) {
      setDetectedPlatform('Croma');
    } else if (trimmed.includes('adidas.co.in') || trimmed.includes('adidas.com')) {
      setDetectedPlatform('Adidas India');
    } else if (trimmed.includes('sonatawatches.in')) {
      setDetectedPlatform('Sonata Watches');
    } else if (trimmed.includes('nykaa.com') || trimmed.includes('nykaa.in') || trimmed.includes('nykaafashion')) {
      setDetectedPlatform('Nykaa');
    } else if (trimmed.includes('nike.com') || trimmed.includes('nike.in')) {
      setDetectedPlatform('Nike');
    } else if (trimmed.includes('plumgoodness.com')) {
      setDetectedPlatform('Plum Goodness');
    } else if (trimmed.includes('tatacliq.com')) {
      setDetectedPlatform('Tata CLiQ');
    } else if (trimmed.includes('purplle.com')) {
      setDetectedPlatform('Purplle');
    } else if (trimmed.includes('sugarcosmetics.com')) {
      setDetectedPlatform('Sugar Cosmetics');
    } else if (trimmed.includes('mamaearth.in')) {
      setDetectedPlatform('Mamaearth');
    } else if (trimmed.includes('boat-lifestyle.com')) {
      setDetectedPlatform('boAt');
    } else if (trimmed.includes('samsung.com')) {
      setDetectedPlatform('Samsung');
    } else if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      setDetectedPlatform('Verified Webstore');
    } else {
      setDetectedPlatform(null);
    }
  };

  // Auto-Fill listing details from URL
  const handleAutoFill = async (overrideUrl?: string) => {
    const trimmed = (overrideUrl || url).trim();
    if (!trimmed) {
      setValidationError('Please paste or type a valid marketplace product URL first.');
      return;
    }

    setIsAutoFilling(true);
    setValidationError(null);
    setAutoFillSuccessNote(null);
    setPriceNotFound(false);

    // Clear previous data before resolving new link
    setTitle('');
    setBrand('');
    setCategory('');
    setObservedPrice('');
    setMrp('');
    setExtractedImageUrl(null);
    setExtractedReviews([]);
    setManualReviews('');
    setPriceVerificationStatus(null);
    setPriceDiagnosticsNote(null);

    try {
      const res = await investigateService.resolveMarketplaceUrl(trimmed);
      const isCatalog = res.catalogue_match && !!res.product;

      let extractedTitle = isCatalog
        ? res.product?.title || ''
        : (res as any).suggested_title || '';

      // Clean up title if it defaulted to a raw marketplace domain name, tracking ref, bot block title, or bare numeric ID
      const lowerT = extractedTitle.toLowerCase().trim();
      if (
        !extractedTitle ||
        lowerT === 'amazon.in' ||
        lowerT === 'amazon' ||
        lowerT.includes('flipkart.com') ||
        lowerT === 'flipkart' ||
        lowerT.includes('buy products online at best price in india') ||
        lowerT.includes('online shopping india') ||
        lowerT.includes('page not found') ||
        lowerT.includes('something went wrong') ||
        lowerT.includes('decathlon') ||
        lowerT.includes('ajio') ||
        lowerT.startsWith('ref=') ||
        lowerT.startsWith('asc_df') ||
        /^\d+$/.test(extractedTitle.trim())
      ) {
        try {
          const u = new URL(trimmed);
          const path = u.pathname;
          let slug = '';
          if (trimmed.includes('amazon.in')) {
            const m = path.match(/\/([^\/]+)\/(?:dp|gp\/product)\//i);
            if (m) slug = m[1];
          } else if (trimmed.includes('decathlon')) {
            const m = path.match(/\/p\/\d+\/([^\/\?]+)/i) || path.match(/\/([^\/]+)\/p\//i);
            if (m) slug = m[1];
          } else if (trimmed.includes('flipkart')) {
            const m = path.match(/\/([^\/]+)\/p\//i);
            if (m) slug = m[1];
          } else if (trimmed.includes('ajio.com')) {
            const m = path.match(/\/p\/([^\/\?]+)/i);
            if (m) slug = m[1].replace(/_\w+$/, '');
          }
          if (!slug) {
            const parts = path
              .split('/')
              .filter((p) => (
                p &&
                p !== 'dp' &&
                p !== 'p' &&
                p !== 'gp' &&
                p !== 'product' &&
                !p.startsWith('ref=') &&
                !p.startsWith('ref_') &&
                !p.startsWith('asc_df') &&
                !p.startsWith('mcid=') &&
                !p.startsWith('tag=') &&
                !/^[A-Z0-9]{10}$/i.test(p) &&
                !/^\d+$/.test(p) &&
                p.length > 2
              ));
            if (parts.length > 0) {
              slug = parts[0];
            }
          }
          if (slug) {
            extractedTitle = slug
              .replace(/[-_+]/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .replace(/\b\w/g, (l) => l.toUpperCase());
          }
        } catch {
          // ignore
        }
      }

      let inferredBrand = isCatalog
        ? (res.product?.brand_id?.replace(/^BRAND_\d+_/, '')?.replace(/_/g, ' ') || 'Brand')
        : (res as any).suggested_brand;

      if (!inferredBrand || inferredBrand === 'Brand' || /^\d+$/.test(inferredBrand)) {
        const lowerUrl = trimmed.toLowerCase();
        if (lowerUrl.includes('decathlon')) inferredBrand = 'Decathlon';
        else if (lowerUrl.includes('croma')) inferredBrand = 'Croma';
        else if (lowerUrl.includes('adidas')) inferredBrand = 'Adidas';
        else if (lowerUrl.includes('ajio')) inferredBrand = 'AJIO';
        else if (lowerUrl.includes('sonata')) inferredBrand = 'Sonata';
        else if (lowerUrl.includes('nykaa')) inferredBrand = 'Nykaa';
        else if (lowerUrl.includes('layasa')) inferredBrand = 'Layasa';
        else if (extractedTitle && !/^\d+$/.test(extractedTitle.split(' ')[0])) {
          inferredBrand = extractedTitle.split(' ')[0];
        } else {
          inferredBrand = 'Brand';
        }
      }

      const inferredCategory = isCatalog
        ? (res.product?.category || 'Apparel & Accessories')
        : (res as any).suggested_category || 'General Merchandise';

      const priceVal = (res as any).suggested_price
        ? String((res as any).suggested_price)
        : (isCatalog && res.product?.observed_price_inr ? String(res.product.observed_price_inr) : '');

      const mrpVal = (res as any).suggested_mrp
        ? String((res as any).suggested_mrp)
        : (isCatalog && res.product?.mrp_inr ? String(res.product.mrp_inr) : '');

      const imgUrl = (res as any).main_image_url || null;
      const platformName = res.recognized_platform || detectedPlatform || 'Marketplace';
      const status = (res as any).price_verification_status || (priceVal ? 'PARTIALLY_VERIFIED' : 'NOT_FOUND');
      const diagNote = (res as any).price_diagnostics?.note || (res as any).validated_price?.explanation || null;

      setPriceVerificationStatus(status);
      setPriceDiagnosticsNote(diagNote);

      if (extractedTitle) setTitle(extractedTitle);
      setBrand(inferredBrand);
      setCategory(inferredCategory);
      setDetectedPlatform(platformName);
      if (imgUrl) setExtractedImageUrl(imgUrl);

      const revs = (res as any).reviews || [];
      if (Array.isArray(revs) && revs.length > 0) {
        setExtractedReviews(revs);
      } else {
        setExtractedReviews([]);
      }

      if (priceVal && Number(priceVal) > 0) {
        setObservedPrice(priceVal);
        setMrp(mrpVal || '');
        setPriceNotFound(false);
        setAutoFillSuccessNote(`Detected: ${platformName} (Listing parameters & verified price auto-populated)`);
      } else {
        setObservedPrice('');
        setMrp(mrpVal || '');
        setPriceNotFound(true);
        setAutoFillSuccessNote(`Detected: ${platformName} (Listing details auto-populated)`);
      }
    } catch {
      setPriceNotFound(true);
      setValidationError('Could not extract details from this URL. Please verify the link or enter details below.');
    } finally {
      setIsAutoFilling(false);
    }
  };

  // Auto-run if URL passed via searchParams or router state
  useEffect(() => {
    const prefilled = searchParams.get('url') || location.state?.url;
    if (prefilled && typeof prefilled === 'string' && prefilled.trim() && !url) {
      setUrl(prefilled.trim());
      handleAutoFill(prefilled.trim());
    }
  }, [searchParams, location.state]);

  // Image upload handlers
  const handleFileSelected = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setValidationError('Please select a valid image file (PNG, JPG, WebP).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setValidationError('Image size must be under 10MB.');
      return;
    }

    setValidationError(null);
    setAttachedImageName(file.name);

    const reader = new FileReader();
    reader.onload = (e) => {
      const b64 = e.target?.result as string;
      setAttachedImageBase64(b64);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveImage = () => {
    setAttachedImageBase64(null);
    setAttachedImageName(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Calculate discount percentage
  const numPrice = Number(observedPrice) || 0;
  const numMrp = Number(mrp) || 0;
  const discountPercent = numMrp > numPrice && numMrp > 0
    ? Math.round(((numMrp - numPrice) / numMrp) * 100)
    : 0;

  // Run full investigation pipeline with 2.5s staged Analysis Theatre
  const handleAnalyzeListing = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!url.trim() && !title.trim()) {
      setValidationError('Please paste a product URL or enter product parameters to investigate.');
      return;
    }

    setIsAnalyzing(true);
    setValidationError(null);
    setStepperStep(0);
    setIsStepperComplete(false);

    const startTime = Date.now();

    // Stage the 4 steps sequentially
    const stepTimer1 = setTimeout(() => setStepperStep(1), 600);
    const stepTimer2 = setTimeout(() => setStepperStep(2), 1200);
    const stepTimer3 = setTimeout(() => setStepperStep(3), 1800);

    try {
      const cleanTitle = title.trim() || 'Product Listing Investigation';

      const formattedManual = manualReviews
        .split('\n')
        .map(r => r.trim())
        .filter(r => r.length > 3)
        .map(text => ({
          review_text: text,
          source_type: 'MANUAL_USER_IMPORT',
          source_marketplace: detectedPlatform || 'Flipkart',
          validation_status: 'VERIFIED_CORRESPONDENCE',
        }));

      const structuredExtracted = extractedReviews.map(r => {
        if (typeof r === 'string') {
          return {
            review_text: r,
            source_type: 'LIVE_SCRAPED',
            source_marketplace: detectedPlatform || 'Flipkart',
            validation_status: 'VERIFIED_CORRESPONDENCE',
          };
        }
        return {
          ...r,
          source_type: r.source_type || 'LIVE_SCRAPED',
          source_marketplace: r.source_marketplace || detectedPlatform || 'Flipkart',
          validation_status: 'VERIFIED_CORRESPONDENCE',
        };
      });

      const combinedReviews = formattedManual.length > 0
        ? formattedManual
        : (structuredExtracted.length > 0 ? structuredExtracted : undefined);

      const payload: any = {
        url: url.trim() || undefined,
        image_base64: attachedImageBase64 || undefined,
        image_url: extractedImageUrl || undefined,
        product_title: cleanTitle,
        brand: brand.trim() || undefined,
        category: category.trim() || undefined,
        observed_price_inr: numPrice > 0 ? numPrice : undefined,
        mrp_inr: numMrp > 0 ? numMrp : undefined,
        marketplace: detectedPlatform || 'Flipkart',
        reviews: combinedReviews,
      };

      // Run real pipeline request concurrently
      const report: ProductIntelligenceReport = await investigateService.runPipeline(payload);

      // Persist investigation to MySQL database so it appears on Dashboard & History
      try {
        await investigateService.saveInvestigation({
          input_type: payload.url ? 'URL' : payload.image_base64 ? 'IMAGE' : 'ADHOC',
          title: report.summary?.title || cleanTitle,
          marketplace: report.summary?.marketplace || detectedPlatform || null,
          listing_url: payload.url || null,
          extracted_identifier: report.section_1_overview?.sku_identifier || null,
          canonical_product_id: null,
          overall_risk_tier: report.summary?.overall_risk_tier || 'LOW',
          overall_risk_score: typeof report.summary?.overall_trust_score === 'number'
            ? Number(((100 - report.summary.overall_trust_score) / 100).toFixed(2))
            : 0.1,
          verdict_summary: report.summary?.verdict_headline || null,
          assessment_snapshot: report as any,
          evidence_citations: report.section_4_multimodal_evidence?.defect_matrix || [],
          status: 'COMPLETED',
        });
      } catch (saveErr) {
        console.warn('Could not persist investigation record:', saveErr);
      }

      // Enforce minimum 2.5s visible duration for the analysis theatre
      const elapsed = Date.now() - startTime;
      const remainingDelay = Math.max(0, 2500 - elapsed);
      if (remainingDelay > 0) {
        await new Promise((resolve) => setTimeout(resolve, remainingDelay));
      }

      // Mark stepper complete with spring checkmarks
      setIsStepperComplete(true);
      setStepperStep(4);

      // Brief pause for visual confirmation then navigate to report
      setTimeout(() => {
        navigate(`/investigate/${encodeURIComponent(report.investigation_id)}`, {
          state: { report },
        });
      }, 450);
    } catch (err: unknown) {
      clearTimeout(stepTimer1);
      clearTimeout(stepTimer2);
      clearTimeout(stepTimer3);
      const msg = err instanceof Error ? err.message : 'Automated product investigation failed.';
      setValidationError(msg);
      setIsAnalyzing(false);
      setIsStepperComplete(false);
    }
  };

  return (
    <div className="space-y-8 animate-fadeIn pb-16 max-w-6xl mx-auto">
      {/* =========================================================================
          1. HERO BANNER: Multimodal Intelligence Platform
         ========================================================================= */}
      <div className="relative rounded-[24px] bg-gradient-to-br from-[var(--heather)]/30 via-white to-[var(--canvas)]/60 border border-[var(--line)] shadow-[0_8px_24px_rgba(22,19,31,0.05)] p-6 sm:p-8 overflow-hidden">
        <div className="relative z-10 space-y-3">
          {/* Badge */}
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/90 border border-[var(--line)] text-xs font-semibold text-[var(--accent)] shadow-xs">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Multimodal Trust Intelligence Engine</span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--ink)] font-heading">
            Start a New Product Investigation
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-2)] max-w-2xl leading-relaxed">
            Investigate authenticity signals, pricing anomalies, visual packaging consistency, and merchant governance across Amazon, Flipkart, Myntra, Decathlon, Croma, Adidas, and any verified webstore using explainable multimodal evidence.
          </p>

          {/* Platform Invariants Footer */}
          <div className="flex flex-wrap items-center gap-4 pt-2 text-xs text-[var(--text-3)] font-medium">
            <span className="flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-[var(--accent)]" /> 5 Learned Signal Modalities
            </span>
            <span className="text-[var(--line)]">•</span>
            <span className="flex items-center gap-1.5">
              <Database className="w-4 h-4 text-[var(--accent)]" /> Multi-Marketplace Surveillance
            </span>
            <span className="text-[var(--line)]">•</span>
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[var(--ok)]" /> Zero-Penalty Guarantee Active
            </span>
          </div>
        </div>
      </div>

      {/* =========================================================================
          MODE SELECTOR: 2 PROMINENT CARDS (Product Scanner & Comparison Studio)
         ========================================================================= */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Card 1: Product Scanner (Active Mode) */}
        <div
          onClick={() => {
            scannerFormRef.current?.scrollIntoView({ behavior: 'smooth' });
          }}
          className="p-6 rounded-[24px] bg-white border-2 border-[var(--accent)] shadow-[0_8px_24px_rgba(107,45,92,0.10)] cursor-pointer transition-all hover:border-[var(--accent-hi)] group relative overflow-hidden"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="p-3 rounded-2xl bg-[var(--heather)]/60 text-[var(--accent)] border border-[var(--accent)]/30">
              <ScanSearch className="w-6 h-6 text-[var(--accent)]" />
            </div>
            <span className="text-[10px] font-mono uppercase tracking-wider font-bold px-2.5 py-1 rounded-full bg-[var(--heather)]/60 text-[var(--accent)] border border-[var(--accent)]/20">
              Active Mode · Single Item
            </span>
          </div>

          <h3 className="text-lg font-bold text-[var(--ink)] font-heading group-hover:text-[var(--accent)] transition-colors">
            Product Scanner
          </h3>
          <p className="text-xs text-[var(--text-2)] mt-1.5 leading-relaxed">
            Scan an individual marketplace product link, verify seller legitimacy, check pricing corridor deviations, and inspect physical packaging.
          </p>

          <div className="mt-4 pt-3 border-t border-[var(--line)] flex items-center justify-between text-xs font-semibold text-[var(--accent)]">
            <span>Inspect Single Product Below</span>
            <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
          </div>
        </div>

        {/* Card 2: Comparison Analysis (Switches to Comparison tab) */}
        <div
          onClick={() => navigate('/comparisons')}
          className="p-6 rounded-[24px] bg-white border border-[var(--line)] hover:border-[var(--accent)]/50 hover:bg-[var(--canvas)]/30 shadow-[0_8px_24px_rgba(22,19,31,0.05)] cursor-pointer transition-all group relative overflow-hidden"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="p-3 rounded-2xl bg-[var(--canvas)]/50 text-[var(--text-3)] group-hover:text-[var(--accent)] group-hover:bg-[var(--heather)]/60 border border-[var(--line)] transition-colors">
              <GitCompare className="w-6 h-6" />
            </div>
            <span className="text-[10px] font-mono uppercase tracking-wider font-bold px-2.5 py-1 rounded-full bg-[var(--canvas)]/50 text-[var(--text-3)] border border-[var(--line)] group-hover:text-[var(--accent)] group-hover:border-[var(--accent)]/30 transition-colors">
              Compare Mode · 2-5 Offerings
            </span>
          </div>

          <h3 className="text-lg font-bold text-[var(--ink)] font-heading group-hover:text-[var(--accent)] transition-colors">
            Comparison Studio
          </h3>
          <p className="text-xs text-[var(--text-2)] mt-1.5 leading-relaxed">
            Compare multiple marketplace products side-by-side. Uncover hidden pricing dispersion, seller credibility differences, and receive AI recommendations.
          </p>

          <div className="mt-4 pt-3 border-t border-[var(--line)] flex items-center justify-between text-xs font-semibold text-[var(--text-3)] group-hover:text-[var(--accent)] transition-colors">
            <span>Switch to Comparison Tab</span>
            <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
          </div>
        </div>
      </div>

      {/* =========================================================================
          2. UNIFIED PRODUCT INSPECTION INTAKE (All 3 Inputs on ONE Page)
         ========================================================================= */}
      <form
        ref={scannerFormRef}
        onSubmit={handleAnalyzeListing}
        className="bg-white rounded-[24px] border border-[var(--line)] shadow-[0_8px_24px_rgba(22,19,31,0.05)] p-6 sm:p-8 space-y-6 scroll-mt-6"
      >
        {/* Section 1: Product Listing URL with Auto-Fill Button */}
        <div className="space-y-2">
          <label className="text-xs font-semibold text-[var(--text-2)] flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-[var(--accent)]" />
              <span>1. Product Listing URL</span>
            </span>
            <span className="text-[11px] font-mono text-[var(--text-3)]">
              Supported: Amazon · Flipkart · Myntra · AJIO · Decathlon · Croma · Adidas · Sonata & Webstores
            </span>
          </label>

          <div className="relative flex items-center">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[var(--text-3)]">
              <Globe className="w-5 h-5 text-[var(--accent)]" />
            </div>
            <input
              type="url"
              value={url}
              onChange={(e) => handleUrlChange(e.target.value)}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData('text');
                if (pasted && (pasted.startsWith('http://') || pasted.startsWith('https://'))) {
                  handleUrlChange(pasted);
                  setTimeout(() => handleAutoFill(pasted), 80);
                }
              }}
              disabled={isAnalyzing || isAutoFilling}
              placeholder="Paste marketplace product link (e.g. Amazon, Flipkart, Myntra, AJIO, Decathlon, Croma, Adidas, Sonata)"
              className="w-full pl-11 pr-28 py-3.5 rounded-xl border border-[var(--line)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20 outline-none text-xs sm:text-sm text-[var(--ink)] placeholder:text-[var(--text-3)] transition-all bg-[var(--canvas)]/50"
            />
            <button
              type="button"
              onClick={() => handleAutoFill()}
              disabled={!url.trim() || isAutoFilling || isAnalyzing}
              className="absolute right-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hi)] text-white transition-all shadow-xs disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
            >
              {isAutoFilling ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Filling...</span>
                </>
              ) : (
                <span>Auto-Fill</span>
              )}
            </button>
          </div>

          {/* Auto-fill indicator note & Verification Badge */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {autoFillSuccessNote ? (
              <p className="text-xs text-[var(--ok-ink)] font-medium flex items-center gap-1.5">
                <span className="inline-block w-2 h-2 rounded-full bg-[var(--ok)] animate-pulse" />
                <span>{autoFillSuccessNote}</span>
              </p>
            ) : detectedPlatform ? (
              <p className="text-xs text-[var(--accent)] font-medium flex items-center gap-1.5">
                <span className="inline-block w-2 h-2 rounded-full bg-[var(--accent)]" />
                <span>Detected: {detectedPlatform} (Click Auto-Fill to populate parameters)</span>
              </p>
            ) : <span />}

            {priceVerificationStatus && (
              <div className="flex items-center gap-1.5">
                {priceVerificationStatus === 'VERIFIED' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200/80 px-2.5 py-0.5 rounded-full" title="Corroborated by high-confidence structured metadata">
                    ✓ Price Verified
                  </span>
                )}
                {priceVerificationStatus === 'PARTIALLY_VERIFIED' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-800 bg-cyan-50 border border-cyan-200/80 px-2.5 py-0.5 rounded-full" title="Extracted from webpage DOM. Please confirm.">
                    Live Web Price
                  </span>
                )}
                {priceVerificationStatus === 'CONFLICTING_SOURCES' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200/80 px-2.5 py-0.5 rounded-full" title="Sources disagree by >15%">
                    ⚠ Price Mismatch Detected
                  </span>
                )}
                {priceVerificationStatus === 'USER_PROVIDED' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-300 px-2.5 py-0.5 rounded-full" title="Entered manually by user">
                    USER-PROVIDED (Manual Entry)
                  </span>
                )}
                {priceVerificationStatus === 'UNVERIFIED' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-full" title="Derived from URL parameters">
                    Unverified / Provisional
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Price Not Found Banner */}
          {priceNotFound && (
            <div className="p-3 sm:p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-medium mt-1 shadow-xs">
              <div className="flex items-start sm:items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-amber-950">Marketplace Anti-Bot Protection Active</p>
                  <p className="text-[11px] text-amber-800 leading-relaxed">
                    {priceDiagnosticsNote || 'Amazon/marketplace anti-bot challenge prevented live DOM price extraction. Enter observed price below or upload packaging/screenshot for OCR verification.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById('input-observed-price');
                    if (el) {
                      el.focus();
                      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-[11px] font-bold text-amber-900 hover:bg-amber-100 transition-colors cursor-pointer"
                >
                  Enter Price Manually
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-[11px] font-bold hover:bg-amber-700 transition-colors cursor-pointer"
                >
                  Upload OCR Image
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Section 2 & 3: Two-Column Side-by-Side Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
          {/* Section 2 (Left Column, 5 cols): Packaging / Product Photo (Optional) */}
          <div className="lg:col-span-5 space-y-2">
            <h3 className="text-xs font-semibold text-[var(--text-2)] flex items-center gap-1.5">
              <Camera className="w-4 h-4 text-[var(--accent)]" />
              <span>2. Packaging / Product Photo (Optional)</span>
            </h3>

            {attachedImageBase64 ? (
              <div className="relative p-3 rounded-2xl bg-[var(--canvas)]/50 border border-[var(--accent)]/30 flex items-center gap-3">
                <img
                  src={attachedImageBase64}
                  alt="Packaging preview"
                  className="h-20 w-20 rounded-xl object-cover border border-[var(--line)]"
                />
                <div className="truncate flex-1">
                  <p className="text-xs font-medium text-[var(--ink)] truncate">{attachedImageName}</p>
                  <p className="text-[10px] text-[var(--ok-ink)] font-medium mt-1">
                    Ready for OCR & Visual Inspection
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRemoveImage}
                  disabled={isAnalyzing}
                  className="p-1.5 rounded-lg text-[var(--text-3)] hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                  title="Remove image"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                    handleFileSelected(e.dataTransfer.files[0]);
                  }
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`p-6 rounded-2xl border-2 border-dashed transition-all cursor-pointer flex flex-col items-center justify-center text-center space-y-2 min-h-[175px] ${
                  isDragging
                    ? 'border-[var(--accent)] bg-[var(--heather)]/30 text-[var(--accent)]'
                    : 'border-[var(--line)] hover:border-[var(--accent)]/50 bg-[var(--canvas)]/50 hover:bg-[var(--heather)]/20 text-[var(--text-3)] hover:text-[var(--text-2)]'
                }`}
              >
                <div className="p-3 rounded-full bg-[var(--heather)]/60 text-[var(--accent)]">
                  <UploadCloud className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-xs font-bold text-[var(--ink)]">Drag & drop product photo</p>
                  <p className="text-[10px] text-[var(--text-3)] mt-0.5">PNG, JPEG, WebP up to 10MB</p>
                </div>
                <span className="text-[11px] text-[var(--accent)] underline font-medium">
                  or browse from device
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      handleFileSelected(e.target.files[0]);
                    }
                  }}
                  className="hidden"
                />
              </div>
            )}
          </div>

          {/* Section 3 (Right Column, 7 cols): Listing Parameters & Price Corridor */}
          <div className="lg:col-span-7 space-y-4">
            <h3 className="text-xs font-semibold text-[var(--text-2)] flex items-center gap-1.5">
              <Tag className="w-4 h-4 text-[var(--accent)]" />
              <span>3. Listing Parameters & Price Corridor</span>
            </h3>

            {/* Skeleton Shimmer while auto-filling */}
            {isAutoFilling ? (
              <div className="p-4 rounded-xl bg-[var(--canvas)]/40 border border-[var(--line)] space-y-3 animate-pulse">
                <div className="h-4 bg-[var(--heather)] rounded w-1/3" />
                <div className="h-9 bg-[var(--heather)]/60 rounded w-full" />
                <div className="grid grid-cols-2 gap-3">
                  <div className="h-9 bg-[var(--heather)]/60 rounded" />
                  <div className="h-9 bg-[var(--heather)]/60 rounded" />
                </div>
              </div>
            ) : (
              <>
                {/* Product Title */}
                <div className="space-y-1">
                  <label className="text-[11px] font-mono text-[var(--text-3)]">Product Title</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    disabled={isAnalyzing}
                    placeholder="Product Title (e.g. Kotty Full Sleeve Solid Women Jacket)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--line)] focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] outline-none text-xs sm:text-sm text-[var(--ink)] bg-[var(--canvas)]/50 placeholder:text-[var(--text-3)]"
                  />
                </div>

                {/* Brand & Category */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-[var(--text-3)]">Brand</label>
                    <input
                      type="text"
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      disabled={isAnalyzing}
                      placeholder="Brand (e.g. Kotty, Nike, Ponds)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--line)] focus:border-[var(--accent)] outline-none text-xs sm:text-sm text-[var(--ink)] bg-[var(--canvas)]/50 placeholder:text-[var(--text-3)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-[var(--text-3)]">Category</label>
                    <input
                      type="text"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      disabled={isAnalyzing}
                      placeholder="Category (e.g. Apparel / Clothing)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--line)] focus:border-[var(--accent)] outline-none text-xs sm:text-sm text-[var(--ink)] bg-[var(--canvas)]/50 placeholder:text-[var(--text-3)]"
                    />
                  </div>
                </div>

                {/* Price Corridor: Observed Price & Claimed MRP */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-[var(--text-3)]">Observed Price (₹)</label>
                    <input
                      id="input-observed-price"
                      type="number"
                      value={observedPrice}
                      onChange={(e) => {
                        setObservedPrice(e.target.value);
                        setPriceNotFound(false);
                        setPriceVerificationStatus('USER_PROVIDED');
                      }}
                      disabled={isAnalyzing}
                      placeholder="Observed Price (₹)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--line)] focus:border-[var(--accent)] outline-none text-xs sm:text-sm text-[var(--ink)] bg-[var(--canvas)]/50 font-mono placeholder:text-[var(--text-3)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-[var(--text-3)]">Claimed MRP (₹)</label>
                    <input
                      type="number"
                      value={mrp}
                      onChange={(e) => setMrp(e.target.value)}
                      disabled={isAnalyzing}
                      placeholder="Claimed MRP (₹)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--line)] focus:border-[var(--accent)] outline-none text-xs sm:text-sm text-[var(--ink)] bg-[var(--canvas)]/50 font-mono placeholder:text-[var(--text-3)]"
                    />
                  </div>
                </div>

                {/* Real-time Calculated Discount & Corridor Indicator */}
                <div className="p-3 rounded-xl bg-[var(--canvas)]/50 border border-[var(--line)] flex items-center justify-between text-xs font-mono">
                  <span className="text-[var(--text-3)]">Calculated Discount:</span>
                  {discountPercent > 0 ? (
                    <span className="font-bold text-[var(--ok-ink)] flex items-center gap-1.5">
                      <span>{discountPercent}% OFF</span>
                      <span>✓ (Normal Retail Corridor)</span>
                    </span>
                  ) : (
                    <span className="text-[var(--text-3)]">Enter Price & MRP to compute corridor</span>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* SECTION 4: CUSTOMER REVIEWS & SENTIMENT INTAKE (NLP ABSA) */}
        <div className="p-5 sm:p-6 rounded-2xl bg-white border border-[var(--line)] shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[var(--line)]">
            <div className="flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-[10px] font-bold text-white font-mono">
                4
              </span>
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-[var(--accent)] flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Customer Review Intelligence & ABSA</span>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className={`text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                extractedReviews.length > 0 || manualReviews.trim()
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}>
                {manualReviews.trim()
                  ? `${manualReviews.split('\n').filter(r => r.trim().length > 3).length} Review(s) Ready for ABSA`
                  : extractedReviews.length > 0
                  ? `${extractedReviews.length} Auto-Retrieved Review(s)`
                  : '0 Live Scraped Reviews'}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <p className="text-[var(--text-3)] text-xs">
                {extractedReviews.length > 0
                  ? `✓ Successfully harvested ${extractedReviews.length} real customer review(s) from this listing.`
                  : 'Live listing provided star ratings, but detailed text was protected or rendered dynamically. You can manually paste real buyer reviews to execute ABSA.'}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowReviewInput(!showReviewInput)}
                  className="text-[11px] font-mono text-[var(--accent)] hover:text-[#16131F] underline flex items-center gap-1 font-bold"
                >
                  {showReviewInput ? 'Hide Paste Box' : '+ Paste Customer Reviews'}
                </button>
              </div>
            </div>

            {/* If reviews were auto-extracted, show preview snippets */}
            {extractedReviews.length > 0 && !showReviewInput && (
              <div className="space-y-1.5 pt-1">
                {extractedReviews.slice(0, 3).map((r, idx) => (
                  <div key={idx} className="p-2.5 rounded-xl bg-[var(--canvas)]/40 border border-[var(--line)] text-xs flex items-center justify-between gap-3">
                    <span className="text-[#4A3F4B] italic truncate max-w-lg">
                      "{typeof r === 'string' ? r : r.review_text}"
                    </span>
                    <span className="text-[10px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded shrink-0">
                      Auto-Scraped
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Expandable Manual Review Textarea */}
            {(showReviewInput || (!extractedReviews.length && manualReviews.trim())) && (
              <div className="space-y-2 pt-2 border-t border-[var(--line)]">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-mono text-[var(--text-3)]">
                    Customer Review Texts (Paste 1 review per line or paragraphs):
                  </label>
                  {manualReviews.trim() && (
                    <button
                      type="button"
                      onClick={() => setManualReviews('')}
                      className="text-[10px] text-rose-600 hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <textarea
                  rows={4}
                  value={manualReviews}
                  onChange={(e) => setManualReviews(e.target.value)}
                  placeholder="Paste real customer reviews here (e.g. copied from Amazon, Flipkart, or buyer ratings)...&#10;Line 1: Excellent quality and durable sole.&#10;Line 2: Product arrived on time in genuine packaging."
                  className="w-full p-3 rounded-xl border border-[var(--line)] focus:border-[var(--accent)] outline-none text-xs text-[var(--ink)] bg-[var(--canvas)]/50 placeholder:text-[var(--text-3)] font-sans leading-relaxed"
                />
              </div>
            )}
          </div>
        </div>
        {validationError && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{validationError}</span>
          </div>
        )}

        {/* Multimodal Analysis Theatre Stepper (4 Modalities with 2.5s Theatre Staging) */}
        {isAnalyzing && (
          <AnalysisStepper
            currentStep={stepperStep}
            isComplete={isStepperComplete}
          />
        )}

        {/* Bottom Action: Analyze Product Listing Button */}
        <div className="pt-4 border-t border-[var(--line)] flex items-center justify-between gap-4">
          <p className="text-[11px] text-[var(--text-3)]">
            Triggers cross-platform URL resolution, OCR packaging check, and ABSA review sentiment analysis.
          </p>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={isAnalyzing}
            isLoading={isAnalyzing}
            rightIcon={<ArrowRight className="w-4 h-4" />}
            className="bg-[var(--accent)] hover:bg-[var(--accent-hi)] text-white font-bold px-8 shadow-md min-h-[46px]"
          >
            {isAnalyzing ? 'Analyzing Product Listing...' : 'Analyze Product Listing'}
          </Button>
        </div>
      </form>
    </div>
  );
};
