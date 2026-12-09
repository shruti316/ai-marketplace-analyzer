import fs from 'node:fs';
import path from 'node:path';
import { URL } from 'node:url';
import { queryOne } from '../../config/database';
import { trustClient } from '../trust/trust.client';
import { hfGradioClient } from '../trust/hf_gradio.client';
import { AppError } from '../../middleware/errorHandler';
import { compareListingAndBuyerPhotos, neuralVisionService } from './neural_vision_service';
import { evaluateListingPackagingConflicts, neuralOcrService } from './neural_ocr_service';
import { enrichHfOcrFindings } from './hf_ocr_enrichment';
import { inspectImageBufferHeader } from './ssrf_image_fetcher';
import { urlRetrieverService, validatePriceAndDiscount } from './url_retriever';
import { getCategoryFallbackImage } from './marketplace_adapters/adapter_interface';
import { investigationRepository } from '../investigation_history/investigation_history.repository';
import {
  buildGroundedEvidenceFromSnapshot,
  buildGroundedEvidenceFromSystemHistory,
  synthesizeGroundedAssistantReply,
  GroundedReportEvidence,
} from './assistant_grounding';
import {
  InvestigateUrlInput,
  InvestigateImageInput,
  InvestigateAdhocInput,
  AssistantChatInput,
  CompareBuyerPhotosInput,
} from './investigate.schemas';
import { RowDataPacket } from 'mysql2';

interface ListingMatchRow extends RowDataPacket {
  listing_id: string;
  canonical_product_id: string;
  platform_id: string;
  marketplace_product_id: string;
  listing_title: string;
  listing_url: string;
  product_title: string;
  brand_id: string;
  category: string;
  selling_price_inr: number | null;
  mrp_inr: number | null;
  platform_name: string;
}

export class InvestigateService {
  /**
   * Evaluates and parses marketplace listing URL with strict SSRF defense.
   * Resolves detected identifiers against MySQL 8.4 indexed catalog tables.
   */
  async resolveMarketplaceUrl(input: InvestigateUrlInput) {
    const rawUrl = input.url.trim();

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      throw new AppError('Invalid URL structure provided.', 400, 'INVALID_URL');
    }

    // SSRF Guard: Protocols must be standard HTTP/HTTPS
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new AppError('Only HTTP and HTTPS URLs are accepted.', 400, 'SSRF_INVALID_PROTOCOL');
    }

    const hostname = parsedUrl.hostname.toLowerCase();

    // SSRF Guard: Reject loopback, link-local, private, and internal addresses
    const isPrivate = (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      /^127\./.test(hostname) ||
      /^10\./.test(hostname) ||
      /^192\.168\./.test(hostname) ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(hostname) ||
      hostname === '0.0.0.0' ||
      hostname === '[::1]'
    );

    if (isPrivate) {
      throw new AppError('Target hostname resolves to a restricted private or loopback address.', 400, 'SSRF_RESTRICTED_HOST');
    }

    // Recognize Supported Indian Retail Platforms
    let platformId: string | null = null;
    let platformName: string = 'Retail Webstore';
    let extractedIdentifier: string | null = null;

    // Strict Domain Validation (including official marketplace shortlinks)
    const isAmazon = hostname === 'amazon.in' || hostname === 'www.amazon.in' || hostname === 'amzn.in' || hostname === 'amzn.to' || /^([a-z0-9-]+\.)*amazon\.in$/.test(hostname);
    const isFlipkart = hostname === 'flipkart.com' || hostname === 'www.flipkart.com' || hostname === 'fkrt.it' || /^([a-z0-9-]+\.)*flipkart\.com$/.test(hostname);
    const isMyntra = hostname === 'myntra.com' || hostname === 'www.myntra.com' || hostname === 'myntr.in' || /^([a-z0-9-]+\.)*myntra\.com$/.test(hostname);
    const isAjio = hostname === 'ajio.com' || hostname === 'www.ajio.com' || /^([a-z0-9-]+\.)*ajio\.com$/.test(hostname);
    const isNykaa = hostname.includes('nykaa.com') || hostname.includes('nykaa.in');
    const isDecathlon = hostname === 'decathlon.in' || hostname.endsWith('.decathlon.in');
    const isCroma = hostname === 'croma.com' || hostname.endsWith('.croma.com');
    const isAdidas = hostname === 'adidas.co.in' || hostname === 'adidas.com' || hostname.endsWith('.adidas.co.in') || hostname.endsWith('.adidas.com');
    const isSonata = hostname === 'sonatawatches.in' || hostname.endsWith('.sonatawatches.in');

    const isLookAlike =
      (hostname.includes('amazon') || hostname.includes('flipkart') || hostname.includes('myntra') || hostname.includes('amaz0n') || hostname.includes('aj1o')) &&
      !isAmazon && !isFlipkart && !isMyntra && !isAjio;

    if (isLookAlike) {
      return {
        catalogue_match: false,
        is_live_scraped: false,
        is_unverified_domain: true,
        is_lookalike_domain: true,
        recognized_platform: null,
        extracted_identifier: null,
        domain_status: 'SUSPECTED_IMPERSONATION',
        message: `Look-alike domain detected: The website host '${hostname}' mimics an official retail marketplace but is hosted on an unverified domain. We can't confirm this is an official marketplace.`,
      };
    }

    if (isAmazon) {
      platformId = 'PLATFORM_AMAZON_IN';
      platformName = 'Amazon India';
      const asinMatch = parsedUrl.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
      if (asinMatch) {
        extractedIdentifier = asinMatch[1].toUpperCase();
      }
    } else if (isFlipkart) {
      platformId = 'PLATFORM_FLIPKART';
      platformName = 'Flipkart';
      const pidParam = parsedUrl.searchParams.get('pid');
      if (pidParam && pidParam.length >= 8) {
        extractedIdentifier = pidParam.trim();
      } else {
        const pathMatch = parsedUrl.pathname.match(/\/p\/([a-zA-Z0-9]+)/);
        if (pathMatch) {
          extractedIdentifier = pathMatch[1];
        }
      }
    } else if (isMyntra) {
      platformId = 'PLATFORM_MYNTRA';
      platformName = 'Myntra';
      const styleMatch = parsedUrl.pathname.match(/\/([0-9]{5,10})(?:\/buy)?/);
      if (styleMatch) {
        extractedIdentifier = styleMatch[1];
      }
    } else if (isAjio) {
      platformId = 'PLATFORM_AJIO';
      platformName = 'AJIO (Reliance Retail Limited)';
      const ajioMatch = parsedUrl.pathname.match(/\/p\/([a-zA-Z0-9_-]+)/i);
      if (ajioMatch) {
        extractedIdentifier = ajioMatch[1];
      }
    } else if (isDecathlon) {
      platformId = 'PLATFORM_DECATHLON';
      platformName = 'Decathlon India';
      const match = parsedUrl.pathname.match(/\/p\/([0-9]+)/i);
      if (match) extractedIdentifier = match[1];
    } else if (isCroma) {
      platformId = 'PLATFORM_CROMA';
      platformName = 'Croma';
      const match = parsedUrl.pathname.match(/\/p\/([0-9]+)/i);
      if (match) extractedIdentifier = match[1];
    } else if (isAdidas) {
      platformId = 'PLATFORM_ADIDAS';
      platformName = 'Adidas India';
      const match = parsedUrl.pathname.match(/\/([A-Z0-9]{5,8})\.html/i) || parsedUrl.pathname.match(/\/p\/([A-Z0-9]{5,8})/i);
      if (match) extractedIdentifier = match[1].toUpperCase();
    } else if (isSonata) {
      platformId = 'PLATFORM_SONATA';
      platformName = 'Sonata Official Store (Titan Company Limited)';
      const match = parsedUrl.pathname.match(/(?:[-_/])([a-z0-9]{8,15})\.html/i) || parsedUrl.pathname.match(/([a-z0-9]{8,15})$/i);
      if (match) extractedIdentifier = match[1].toUpperCase();
    } else if (isNykaa) {
      platformId = 'PLATFORM_NYKAA';
      platformName = 'Nykaa';
      const match = parsedUrl.pathname.match(/\/p\/([0-9]+)/i);
      if (match) extractedIdentifier = match[1];
    } else {
      platformId = null;
      platformName = 'Independent Webstore';
    }

    if (!platformId) {
      let extracted: any = null;
      try {
        extracted = await urlRetrieverService.retrieveAndExtract(parsedUrl.toString());
      } catch {
        // Fallback
      }

      return {
        catalogue_match: false,
        is_live_scraped: Boolean(extracted?.observed_price),
        is_unverified_domain: true,
        is_lookalike_domain: false,
        recognized_platform: null,
        extracted_identifier: extracted?.sku_or_asin || null,
        domain_status: 'INDEPENDENT_WEBSTORE',
        suggested_title: extracted?.title || 'E-Commerce Product Listing',
        suggested_brand: extracted?.brand || 'Brand',
        suggested_category: extracted?.category || 'General Merchandise',
        suggested_price: extracted?.observed_price || null,
        suggested_mrp: extracted?.mrp || null,
        discount_percentage: extracted?.discount_percent || null,
        validated_price: extracted?.validated_price || null,
        price_verification_status: extracted?.price_verification_status || 'NOT_FOUND',
        price_diagnostics: extracted?.price_diagnostics || null,
        main_image_url: extracted?.main_image_url || null,
        gallery_images: extracted?.gallery_images || [],
        review_images: extracted?.review_images || [],
        provenance: extracted?.extraction_provenance || 'LIVE_PAGE_EXTRACTION',
        retrieval_status: extracted?.retrieval_status || 'CONFIRMED',
        message: `Independent or unindexed webstore (${hostname}). Listing parameters extracted and ready for unbiased evidence evaluation.`,
        live_analysis_ready: true,
      };
    }

    // Query MySQL for existing marketplace listing matching product identifier or URL
    let matchedListing: ListingMatchRow | null = null;
    if (extractedIdentifier) {
      const prefixedId = platformId === 'PLATFORM_AMAZON_IN'
        ? `amazon_in_${extractedIdentifier}`
        : (platformId === 'PLATFORM_FLIPKART' ? `flipkart_${extractedIdentifier}` : `myntra_${extractedIdentifier}`);

      try {
        matchedListing = await queryOne<ListingMatchRow>(
          `SELECT ml.listing_id, ml.canonical_product_id, ml.platform_id, ml.marketplace_product_id,
                  ml.listing_title, ml.listing_url, cp.product_title, cp.brand_id, cp.category,
                  ph.selling_price_inr, ph.mrp_inr, p.platform_name
           FROM marketplace_listings ml
           JOIN canonical_products cp ON ml.canonical_product_id = cp.canonical_product_id
           JOIN platforms p ON ml.platform_id = p.platform_id
           LEFT JOIN price_history ph ON ml.listing_id = ph.listing_id
           WHERE ml.marketplace_product_id = ?
              OR ml.marketplace_product_id = ?
              OR ml.marketplace_product_id LIKE ?
           LIMIT 1`,
          [extractedIdentifier, prefixedId, `%${extractedIdentifier}%`]
        );
      } catch {
        matchedListing = null;
      }
    }

    // Fallback: search by URL substring only if pathname is specific and long enough
    if (!matchedListing && parsedUrl.pathname.length > 15) {
      const urlPattern = `%${parsedUrl.pathname.slice(0, 50)}%`;
      try {
        matchedListing = await queryOne<ListingMatchRow>(
          `SELECT ml.listing_id, ml.canonical_product_id, ml.platform_id, ml.marketplace_product_id,
                  ml.listing_title, ml.listing_url, cp.product_title, cp.brand_id, cp.category,
                  ph.selling_price_inr, ph.mrp_inr, p.platform_name
           FROM marketplace_listings ml
           JOIN canonical_products cp ON ml.canonical_product_id = cp.canonical_product_id
           JOIN platforms p ON ml.platform_id = p.platform_id
           LEFT JOIN price_history ph ON ml.listing_id = ph.listing_id
           WHERE ml.listing_url LIKE ?
           LIMIT 1`,
          [urlPattern]
        );
      } catch {
        matchedListing = null;
      }
    }

    // Always attempt live extraction so fresh prices (e.g. ₹4,000) from the live webpage take precedence over stale seed data
    let extracted: any = null;
    try {
      extracted = await urlRetrieverService.retrieveAndExtract(parsedUrl.toString());
    } catch {
      // gracefully continue with deterministic fallback
    }

    // Check if an unindexed marketplace listing was challenged or blocked by anti-bot protections
    if (!matchedListing && (extracted?.retrieval_status === 'retrieval_blocked' || extracted?.price_verification_status === 'BLOCKED')) {
      return {
        catalogue_match: false,
        is_live_scraped: false,
        retrieval_blocked: true,
        recognized_platform: platformName,
        extracted_identifier: extractedIdentifier,
        message: 'This marketplace blocked automatic retrieval. Use the TrustSphere browser extension on the page, or paste reviews.',
        fallback_actions: [
          { type: 'INSTALL_EXTENSION', label: 'Install Browser Extension' },
          { type: 'PASTE_REVIEWS', label: 'Paste Reviews Manually' },
          { type: 'UPLOAD_IMAGE', label: 'Upload Product Photo' },
        ],
      };
    }

    if (matchedListing) {
      const hasValidLiveExtract = Boolean(
        extracted &&
          extracted.retrieval_status !== 'retrieval_blocked' &&
          extracted.price_verification_status !== 'BLOCKED'
      );
      const rawLivePrice = (hasValidLiveExtract && extracted?.observed_price) ? extracted.observed_price : (matchedListing.selling_price_inr ? Number(matchedListing.selling_price_inr) : null);
      const rawLiveMrp = (hasValidLiveExtract && extracted?.mrp) ? extracted.mrp : (matchedListing.mrp_inr ? Number(matchedListing.mrp_inr) : null);
      const priceValResult = validatePriceAndDiscount(rawLivePrice, rawLiveMrp, 'VERIFIED');
      const livePrice = priceValResult.price;
      const liveMrp = priceValResult.mrp;
      const liveDiscount = priceValResult.discount_percent;
      const liveTitle = (hasValidLiveExtract && extracted?.title && !extracted.title.includes('Marketplace Listing')) ? extracted.title : matchedListing.product_title;

      return {
        catalogue_match: true,
        is_live_scraped: Boolean(hasValidLiveExtract && extracted?.observed_price),
        recognized_platform: matchedListing.platform_name,
        extracted_identifier: extractedIdentifier || matchedListing.marketplace_product_id,
        canonical_product_id: matchedListing.canonical_product_id,
        suggested_title: liveTitle,
        suggested_brand: matchedListing.brand_id ? matchedListing.brand_id.replace(/^BRAND_\d+_/, '').replace(/_/g, ' ') : undefined,
        suggested_category: matchedListing.category,
        suggested_price: livePrice,
        suggested_mrp: liveMrp,
        suggested_rating: extracted?.claimed_star_rating || null,
        suggested_review_count: extracted?.ratings_count || null,
        reviews: extracted?.reviews || [],
        review_images: extracted?.review_images || [],
        discount_percentage: liveDiscount,
        price_verification_status: priceValResult.status,
        is_price_inconsistent: priceValResult.is_price_inconsistent,
        price_anomaly_reason: priceValResult.anomaly_note,
        product: {
          canonical_product_id: matchedListing.canonical_product_id,
          title: liveTitle,
          brand_id: matchedListing.brand_id,
          category: matchedListing.category,
          platform_id: matchedListing.platform_id,
          platform_name: matchedListing.platform_name,
          observed_price_inr: livePrice,
          mrp_inr: liveMrp,
          listing_url: matchedListing.listing_url
        },
        links: {
          trust_assessment: `/api/v1/products/${encodeURIComponent(matchedListing.canonical_product_id)}/trust-assessment`,
          evidence: `/api/v1/products/${encodeURIComponent(matchedListing.canonical_product_id)}/evidence`,
          report: `/api/v1/products/${encodeURIComponent(matchedListing.canonical_product_id)}/report`
        }
      };
    }

    if (!extracted) {
      const meta = this.extractSlugMetadata(parsedUrl, platformId || 'PLATFORM_GENERIC');
      extracted = {
        title: meta.title,
        brand: meta.brand,
        category: meta.category,
        observed_price: meta.suggestedPrice,
        mrp: meta.suggestedMrp,
        discount_percent: (meta.suggestedPrice && meta.suggestedMrp && meta.suggestedMrp > meta.suggestedPrice) ? Math.round(((meta.suggestedMrp - meta.suggestedPrice) / meta.suggestedMrp) * 100) : null,
        marketplace: platformName,
        extraction_provenance: 'MARKETPLACE_SLUG_DERIVED' as const,
        sku_or_asin: extractedIdentifier,
        main_image_url: getCategoryFallbackImage(meta.category, meta.title),
      };
    }

    const isLive = extracted.extraction_provenance === 'LIVE_PAGE_EXTRACTION' || extracted.extraction_provenance === 'LIVE_STRUCTURED_PAGE';

    return {
      catalogue_match: false,
      is_live_scraped: isLive,
      is_unindexed_product: true,
      recognized_platform: extracted.marketplace || platformName,
      extracted_identifier: extractedIdentifier || extracted.sku_or_asin,
      suggested_title: extracted.title,
      suggested_brand: extracted.brand,
      suggested_category: extracted.category,
      suggested_price: extracted.observed_price || null,
      suggested_mrp: extracted.mrp || null,
      suggested_rating: extracted.claimed_star_rating || null,
      suggested_review_count: extracted.ratings_count || null,
      suggested_written_review_count: extracted.written_reviews_count ?? null,
      reviews: extracted.reviews || [],
      review_images: extracted.review_images || [],
      discount_percentage: extracted.discount_percent || null,
      effective_offer_price: extracted.effective_offer_price || null,
      reference_market_price: extracted.reference_market_price || null,
      price_evidence: extracted.price_evidence || [],
      validated_price: extracted.validated_price || null,
      price_verification_status: extracted.price_verification_status || (extracted.observed_price ? 'PARTIALLY_VERIFIED' : 'NOT_FOUND'),
      price_diagnostics: extracted.price_diagnostics || null,
      main_image_url: extracted.main_image_url || null,
      gallery_images: extracted.gallery_images || [],
      seller_name: extracted.seller_name || null,
      fulfillment_type: extracted.fulfillment_type || null,
      availability: extracted.availability || null,
      description: extracted.description || null,
      specs: extracted.specs || {},
      canonical_url: extracted.canonical_url || null,
      provenance: extracted.extraction_provenance,
      retrieval_status: extracted.retrieval_status || (isLive ? 'CONFIRMED' : 'PRICE_UNAVAILABLE'),
      message: (extractedIdentifier || extracted.sku_or_asin)
        ? `Identifier "${extractedIdentifier || extracted.sku_or_asin}" extracted successfully, but is not present in the indexed 3,643 historical marketplace catalog offers. Recognized ${extracted.marketplace || platformName} product ("${extracted.title}"). Ready for live AI multimodal inspection!`
        : `Recognized ${extracted.marketplace || platformName} product ("${extracted.title}"). Ready for live AI multimodal inspection!`,
      live_analysis_ready: true,
    };
  }

  private extractSlugMetadata(url: URL, platformId: string) {
    let cleanSlug = '';
    const path = url.pathname;

    if (platformId === 'PLATFORM_AMAZON_IN') {
      const match = path.match(/\/([^\/]+)\/(?:dp|gp\/product)\//i);
      cleanSlug = match ? match[1] : '';
    } else if (platformId === 'PLATFORM_FLIPKART') {
      const match = path.match(/\/([^\/]+)\/p\//i);
      cleanSlug = match ? match[1] : '';
    } else if (platformId === 'PLATFORM_MYNTRA') {
      const match = path.match(/\/([^\/]+)\/\d+/i);
      cleanSlug = match ? match[1] : '';
    } else if (platformId === 'PLATFORM_AJIO') {
      const match = path.match(/\/([^\/]+)\/p\//i);
      cleanSlug = match ? match[1] : '';
    } else if (platformId === 'PLATFORM_DECATHLON') {
      const match = path.match(/\/p\/\d+\/([^\/\?]+)/i) || path.match(/\/([^\/]+)\/p\//i);
      cleanSlug = match ? match[1] : '';
    } else if (platformId === 'PLATFORM_CROMA') {
      const match = path.match(/\/([^\/]+)\/p\/\d+/i) || path.match(/\/p\/\d+\/([^\/\?]+)/i);
      cleanSlug = match ? match[1] : '';
    } else if (platformId === 'PLATFORM_ADIDAS') {
      const match = path.match(/\/([^\/]+)\/[A-Z0-9]+\.html/i) || path.match(/\/([^\/]+)\.html/i);
      cleanSlug = match ? match[1] : '';
    }

    if (!cleanSlug && path.length > 2) {
      // Find the most descriptive non-numeric slug segment, strictly filtering out tracking and referral tokens
      const segments = path.split('/').filter(Boolean);
      const descriptive = segments.filter(
        (s) =>
          s !== 'p' &&
          s !== 'dp' &&
          s !== 'gp' &&
          s !== 'product' &&
          !s.startsWith('ref=') &&
          !s.startsWith('ref_') &&
          !s.startsWith('asc_df') &&
          !s.startsWith('mcid=') &&
          !s.startsWith('tag=') &&
          !/^[A-Z0-9]{10}$/i.test(s) &&
          !/^\d+$/.test(s) &&
          s.length > 3
      );
      cleanSlug = descriptive.length > 0 ? descriptive[0] : '';
    }

    const title = cleanSlug
      .replace(/[-_+]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b\w/g, (c) => c.toUpperCase());

    const lower = (cleanSlug + ' ' + title).toLowerCase();

    let brand = 'Generic';
    if (lower.includes('layasa')) brand = 'Layasa';
    else if (lower.includes('decathlon') || lower.includes('jogflow') || lower.includes('kalenji') || lower.includes('kiprun')) brand = 'Decathlon';
    else if (lower.includes('croma')) brand = 'Croma';
    else if (lower.includes('souled-store') || lower.includes('souled store')) brand = 'The Souled Store';
    else if (lower.includes('plum')) brand = 'Plum';
    else if (lower.includes('minimalist')) brand = 'Minimalist';
    else if (lower.includes('cetaphil')) brand = 'Cetaphil';
    else if (lower.includes('mamaearth')) brand = 'Mamaearth';
    else if (lower.includes('dot & key') || lower.includes('dot and key') || lower.includes('dot-key')) brand = 'Dot & Key';
    else if (lower.includes('derma co') || lower.includes('the derma co') || lower.includes('dermaco')) brand = 'The Derma Co';
    else if (lower.includes('sugar')) brand = 'Sugar Cosmetics';
    else if (lower.includes('nykaa')) brand = 'Nykaa';
    else if (lower.includes('nike')) brand = 'Nike';
    else if (lower.includes('adidas')) brand = 'Adidas';
    else if (lower.includes('puma')) brand = 'Puma';
    else if (lower.includes('boat')) brand = 'boAt';
    else if (lower.includes('sony')) brand = 'Sony';
    else if (lower.includes('apple') || lower.includes('iphone')) brand = 'Apple';
    else if (lower.includes('samsung') || lower.includes('galaxy')) brand = 'Samsung';
    else if (lower.includes('oneplus')) brand = 'OnePlus';
    else if (/\b(google\s+pixel|pixel\s+\d+|google\s+nest|chromecast)\b/i.test(lower)) brand = 'Google';
    else if (lower.includes('kotty')) brand = 'KOTTY';
    else if (title.split(' ').length > 0 && title.split(' ')[0].length > 2) brand = title.split(' ')[0];

    let category = 'General E-Commerce';
    let suggestedPrice: number | null = null;
    let suggestedMrp: number | null = null;

    if (lower.match(/facewash|face-wash|face wash|cleanser|moisturi|serum|sunscreen|cream|lotion|soap|scrub|skin|hair|beauty|shampoo|conditioner|cosmetic|toner|gel|mask|balm|bodywash|body wash/)) {
      category = 'Beauty & Personal Care';
    } else if (lower.match(/jacket|puffer|coat|parka|bomber|blazer|windcheater|winterwear/)) {
      category = lower.includes('women') || lower.includes('ladies') || lower.includes('girl')
        ? "Women's Jackets / Outerwear"
        : "Men's Jackets / Outerwear";
    } else if (lower.match(/shoe|sneaker|blaze|runner|footwear|boot|sandal|trainer/)) {
      category = 'Footwear / Shoes';
    } else if (lower.match(/earphone|headphone|airdope|earbud|audio|tws|neckband/)) {
      category = 'Electronics / Audio';
    } else if (lower.match(/\b(phone|mobile|smartphone|iphone|galaxy|pixel|oneplus|redmi|realme|poco)\b/)) {
      category = 'Electronics / Mobile Phones';
    } else if (lower.match(/tshirt|t-shirt|shirt|hoodie|pant|trouser|apparel|dress|kurta/)) {
      category = 'Apparel / Clothing';
    } else if (lower.match(/watch|smartwatch|band/)) {
      category = 'Wearables / Smartwatch';
    }

    // Direct price parameter extraction from URL query or path
    const qPrice = url.searchParams.get('price') || url.searchParams.get('sp') || url.searchParams.get('cost') || url.searchParams.get('selling_price');
    if (qPrice && !isNaN(Number(qPrice)) && Number(qPrice) > 0) {
      suggestedPrice = Math.round(Number(qPrice));
    } else {
      const pathPriceMatch = path.match(/(?:price|rs|inr)[-_:=]*(\d{2,6})/i);
      if (pathPriceMatch && Number(pathPriceMatch[1]) > 50) {
        suggestedPrice = Math.round(Number(pathPriceMatch[1]));
      }
    }

    const qMrp = url.searchParams.get('mrp') || url.searchParams.get('original_price');
    if (qMrp && !isNaN(Number(qMrp)) && Number(qMrp) > 0) {
      suggestedMrp = Math.round(Number(qMrp));
    }

    return {
      title: title || 'Marketplace Product',
      brand,
      category,
      suggestedPrice,
      suggestedMrp,
    };
  }

  /**
   * Executes real pixel-level CV + OCR inspection on an uploaded image buffer.
   * Zero fabricated dimensions, quality numbers, or null OCR placeholders:
   * returns measured values or explicit UNASSESSED with zero penalty.
   */
  async inspectImage(input: InvestigateImageInput) {
    const startTime = Date.now();
    const requestId = `insp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const cleanB64 = input.image_base64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    let decodedBuf: Buffer | null = null;
    try {
      decodedBuf = Buffer.from(cleanB64, 'base64');
    } catch {
      decodedBuf = null;
    }

    const headerCheck =
      decodedBuf && decodedBuf.length > 0
        ? inspectImageBufferHeader(decodedBuf)
        : { valid: false, reason: 'INVALID_IMAGE_FORMAT:EMPTY_BUFFER' as string };

    if (!decodedBuf || !headerCheck.valid) {
      const hW = headerCheck.dimensions?.[0] ?? null;
      const hH = headerCheck.dimensions?.[1] ?? null;
      return {
        request_id: requestId,
        source: 'LOCAL_CV_UNASSESSED',
        processing_status: 'UNASSESSED',
        image_metadata: {
          format: headerCheck.format ?? null,
          width: hW,
          height: hH,
          aspect_ratio: hW && hH && hH > 0 ? Number((hW / hH).toFixed(3)) : null,
          size_bytes: decodedBuf?.length ?? null,
        },
        quality_findings: {
          status: 'UNASSESSED',
          resolution_tier: 'UNASSESSED',
          blur_score: null,
          is_sharp: null,
          is_white_background: null,
          background_luminance: null,
          contrast_std: null,
          mean_brightness: null,
          quality_status: 'UNASSESSED',
          quality_gate: {
            gate_status: 'UNASSESSED',
            blur_score_fixed_800: null,
            blur_eval_width: 800,
            blur_status: 'UNASSESSED',
            glare_pct: null,
            glare_hotspot_count: null,
            glare_status: 'UNASSESSED',
            resolution_min_side_px: null,
            resolution_status: 'UNASSESSED',
            issues: [],
            retake_advice: [],
            thresholds_status: 'PROVISIONAL_PENDING_USER_CALIBRATION',
          },
        },
        ocr_findings: {
          status: 'UNASSESSED',
          engine_status: 'UNASSESSED',
          detected_text: null,
          extracted_mrp: null,
          extracted_net_quantity: null,
          extracted_batch_code: null,
          compliance_status: 'UNASSESSED',
          brand_alignment_status: 'UNASSESSED',
          word_count: null,
          mean_confidence: null,
          listing_conflicts: null,
        },
        barcode_findings: {
          status: 'UNASSESSED',
          counts: { total: 0, barcodes: 0, qr_codes: 0, ean13_valid: 0, ean13_invalid: 0 },
          items: [],
          image_dimensions: hW && hH ? [hW, hH] : null,
          real_photo_validation_status: 'UNTESTED_ON_USER_REAL_PHOTOS',
          zero_penalty_applied: true,
        },
        zero_shot_findings: {
          status: 'UNASSESSED',
          detected_category: null,
          category_confidence: null,
          detected_brand_guess: null,
          brand_confidence: null,
          is_brand_confident: false,
          title_image_consistent: null,
          consistency_score: null,
          consistency_note: 'Image payload could not be decoded cleanly for visual inspection (UNASSESSED).',
        },
        clip_alignment: {
          status: 'UNASSESSED',
          cosine_similarity: null,
          visual_risk_tier: 'UNASSESSED',
          is_discordant: false,
          discrepancy_explanation: null,
          matched_reference_sku: null,
          reference_image_sha256: null,
          model_provenance: null,
        },
        warnings: [headerCheck.reason || 'Invalid image payload; returned UNASSESSED with zero penalty.'],
        processing_metadata: {
          latency_ms: Math.max(Date.now() - startTime, 1),
          timestamp: Date.now(),
        },
        zero_penalty_applied: true,
        counterfeit_probability: null,
        zero_penalty_note: 'ACTIVE (Unreadable or absent visual evidence returns UNASSESSED with zero penalty).',
      };
    }

    const canTryHfRemote = Boolean(process.env.HF_SPACE_URL || process.env.HF_SPACE_ID || process.env.NODE_ENV === 'production');
    const hfExplicitlyEnabled = process.env.USE_HF_GRADIO_INSPECT === 'true';
    const hfExplicitlyDisabled = process.env.USE_HF_GRADIO_INSPECT === 'false';
    const hasLocalPythonVenv =
      Boolean(process.env.PYTHON_EXECUTABLE && fs.existsSync(process.env.PYTHON_EXECUTABLE)) ||
      fs.existsSync(path.resolve(process.cwd(), '.venv/Scripts/python.exe')) ||
      fs.existsSync(path.resolve(process.cwd(), '../.venv/Scripts/python.exe')) ||
      fs.existsSync(path.resolve(process.cwd(), '.venv/bin/python')) ||
      fs.existsSync(path.resolve(process.cwd(), '../.venv/bin/python'));
    const hasLocalCvRuntime =
      hasLocalPythonVenv &&
      (fs.existsSync(path.resolve(process.cwd(), '../models/clip_onnx/clip_vision_int8.onnx')) ||
        fs.existsSync(path.resolve(process.cwd(), 'models/clip_onnx/clip_vision_int8.onnx')));

    const enrichHfResult = (hfResult: any) => {
      const mW = hfResult.image_metadata?.width ?? headerCheck.dimensions?.[0] ?? null;
      const mH = hfResult.image_metadata?.height ?? headerCheck.dimensions?.[1] ?? null;
      const mAspect =
        hfResult.image_metadata?.aspect_ratio ??
        (mW && mH && mH > 0 ? Number((mW / mH).toFixed(3)) : null);
      const qFindings = hfResult.quality_findings || {};
      const blurVal = typeof qFindings.blur_score === 'number' ? qFindings.blur_score : null;
      const minSide = mW && mH ? Math.min(mW, mH) : null;
      const enrichedGate = qFindings.quality_gate || {
        gate_status: blurVal === null ? 'UNASSESSED' : blurVal >= 100 ? 'PASS' : 'WARN_BLURRY',
        blur_score_fixed_800: blurVal,
        blur_eval_width: 800,
        blur_status: blurVal === null ? 'UNASSESSED' : blurVal >= 100 ? 'SHARP' : 'SOFT_BLUR',
        glare_pct: null,
        glare_hotspot_count: null,
        glare_status: 'UNASSESSED',
        resolution_min_side_px: minSide,
        resolution_status: minSide === null ? 'UNASSESSED' : minSide >= 400 ? 'ACCEPTABLE' : 'LOW_RESOLUTION',
        issues: [],
        retake_advice: [],
        thresholds_status: 'PROVISIONAL_PENDING_USER_CALIBRATION',
      };
      return {
        ...hfResult,
        ocr_findings: enrichHfOcrFindings({
          ocrFindings: hfResult.ocr_findings,
          productTitle: input.product_title || 'Product Inspection Item',
          canonicalBrand: input.canonical_brand || 'Generic',
          listingMrp: typeof input.listing_mrp === 'number' ? input.listing_mrp : undefined,
          timestampIso: hfResult.inspection_timestamp,
        }),
        image_metadata: {
          ...hfResult.image_metadata,
          format: headerCheck.format ?? null,
          width: mW,
          height: mH,
          aspect_ratio: mAspect,
          size_bytes: decodedBuf!.length,
        },
        quality_findings: {
          ...qFindings,
          quality_gate: enrichedGate,
        },
        warnings: Array.isArray(hfResult.warnings) ? hfResult.warnings : [],
        zero_penalty_applied: true,
        counterfeit_probability: null,
      };
    };

    if (hfExplicitlyEnabled || (process.env.NODE_ENV === 'production' && !hasLocalCvRuntime && !hfExplicitlyDisabled && canTryHfRemote)) {
      try {
        const hfResult = await hfGradioClient.inspectImage(
          input.image_base64,
          input.product_title || 'Product Inspection Item',
          input.canonical_brand || 'Generic',
          typeof input.listing_mrp === 'number' ? input.listing_mrp : undefined
        );
        if (hfResult.processing_status === 'COMPLETED') {
          return enrichHfResult(hfResult);
        }
      } catch (hfErr: any) {
        console.warn('[InvestigateService] Hugging Face ZeroGPU image inspection deferred:', hfErr.message);
      }
    }

    const [visionSettled, ocrSettled] = hasLocalCvRuntime
      ? await Promise.allSettled([
          neuralVisionService.inspectImage(undefined, {
            imageBase64: input.image_base64,
            expectedBrand: input.canonical_brand,
            expectedSku: input.canonical_product_id,
            requireVerifiedReference: true,
            timeoutMs: 12000,
          }),
          neuralOcrService.inspectPackaging(
            [
              {
                image_base64: input.image_base64,
                image_source: 'USER_SUPPLIED_IMAGE',
                explicit_packaging_evidence: true,
              },
            ],
            {
              maxOcrCandidates: 1,
              timeoutMs: 28000,
            }
          ),
        ])
      : [
          { status: 'rejected' as const, reason: new Error('LOCAL_PYTHON_RUNTIME_ABSENT') },
          { status: 'rejected' as const, reason: new Error('LOCAL_PYTHON_RUNTIME_ABSENT') },
        ];

    const visionRes = visionSettled.status === 'fulfilled' ? visionSettled.value : null;
    const visionAssessed = Boolean(
      visionRes &&
        !visionRes.fallback_applied &&
        visionRes.inference_status !== 'INFERENCE_FAILED' &&
        visionRes.inference_status !== 'TIMEOUT' &&
        visionRes.inference_status !== 'NO_PRODUCT_IMAGE' &&
        visionRes.image_quality
    );
    const mq = visionAssessed ? visionRes!.image_quality! : null;

    const ocrRes = ocrSettled.status === 'fulfilled' ? ocrSettled.value : null;
    const ocrImgRun = ocrRes?.per_image_results?.find((r: any) => r?.ocr_executed) ?? null;
    const ocrPrimaryDims =
      Array.isArray(ocrImgRun?.classification?.provenance?.dimensions) &&
      ocrImgRun.classification.provenance.dimensions.length >= 2
        ? (ocrImgRun.classification.provenance.dimensions as [number, number])
        : null;

    const width = mq?.width ?? ocrPrimaryDims?.[0] ?? headerCheck.dimensions?.[0] ?? null;
    const height = mq?.height ?? ocrPrimaryDims?.[1] ?? headerCheck.dimensions?.[1] ?? null;
    const aspectRatio = width && height && height > 0 ? Number((width / height).toFixed(3)) : null;

    const ocrEngineStatus = ocrRes?.ocr_engine_provenance?.inference_status || 'UNASSESSED';
    const ocrFailed =
      !ocrRes ||
      ocrRes.ocr_executed_count === 0 ||
      ocrEngineStatus === 'OCR_FAILED' ||
      ocrEngineStatus === 'OCR_ENGINE_UNAVAILABLE' ||
      ocrRes.admission_status === 'MODEL_UNAVAILABLE' ||
      ocrRes.admission_status === 'TIMEOUT';

    const warnings: string[] = [];
    if (!visionAssessed) {
      warnings.push(
        `Visual quality/embedding inference unassessed (${visionRes?.fallback_reason || (visionSettled.status === 'rejected' ? visionSettled.reason?.message : 'VISION_UNAVAILABLE')}).`
      );
    } else if (mq && mq.is_sharp === false) {
      warnings.push(`Low sharpness measured (Laplacian variance ${mq.blur_score}); fine packaging print may be difficult to read.`);
    }
    if (ocrFailed) {
      warnings.push(`Physical OCR unassessed (${ocrRes?.ocr_engine_provenance?.fallback_reason || ocrEngineStatus}).`);
    }

    // Build OCR findings strictly from real OCR output or UNASSESSED
    let ocrFindings: Record<string, any>;
    if (!ocrFailed && ocrRes) {
      const mrpNorm = ocrRes.fields?.mrp?.normalized_value ?? null;
      const mrpCleaned =
        typeof mrpNorm === 'number'
          ? String(mrpNorm)
          : typeof mrpNorm === 'string'
          ? mrpNorm.replace(/[^0-9.]/g, '')
          : '';
      const parsedMrp =
        mrpCleaned.length > 0 && !Number.isNaN(Number(mrpCleaned)) && Number(mrpCleaned) > 0
          ? Number(mrpCleaned)
          : null;
      const rawRunText =
        typeof ocrImgRun?.ocr_result?.raw_text === 'string' && ocrImgRun.ocr_result.raw_text.trim().length > 0
          ? ocrImgRun.ocr_result.raw_text
          : ocrRes.raw_ocr_text && ocrRes.raw_ocr_text.trim().length > 0
          ? ocrRes.raw_ocr_text
          : null;
      const wordCount =
        typeof ocrImgRun?.ocr_result?.word_count === 'number'
          ? ocrImgRun.ocr_result.word_count
          : rawRunText
          ? rawRunText.split(/\s+/).filter(Boolean).length
          : 0;
      const meanConf =
        typeof ocrImgRun?.ocr_result?.mean_confidence === 'number'
          ? ocrImgRun.ocr_result.mean_confidence
          : null;

      const conflictEval = evaluateListingPackagingConflicts({
        title: input.product_title || '',
        brand: input.canonical_brand || '',
        listingMrp: typeof input.listing_mrp === 'number' ? input.listing_mrp : null,
        observedPrice: typeof input.observed_price === 'number' ? input.observed_price : null,
        specs: input.listing_net_quantity ? { net_quantity: input.listing_net_quantity } : undefined,
        ocrResult: ocrRes,
      });

      let brandAlignmentStatus = 'NO_PACKAGING_TEXT';
      if (rawRunText && input.canonical_brand) {
        brandAlignmentStatus = conflictEval.brand_relation_status;
      } else if (rawRunText) {
        brandAlignmentStatus = 'UNASSESSED';
      }

      ocrFindings = {
        status: 'ASSESSED',
        engine_status: ocrEngineStatus,
        detected_text: rawRunText,
        extracted_mrp: parsedMrp,
        extracted_brand: ocrRes.fields?.brand_name?.normalized_value ?? null,
        extracted_product_name: ocrRes.fields?.product_name?.normalized_value ?? ocrRes.sku_or_model ?? null,
        extracted_model_number: ocrRes.sku_or_model ?? null,
        extracted_net_quantity: ocrRes.fields?.net_quantity?.normalized_value ?? null,
        extracted_batch_code: ocrRes.fields?.batch_number?.normalized_value ?? null,
        extracted_mfg_date: ocrRes.fields?.mfg_or_pkd_date?.normalized_value ?? null,
        extracted_expiry_date: ocrRes.fields?.expiry_or_best_before?.normalized_value ?? null,
        extracted_manufacturer: ocrRes.fields?.manufacturer?.normalized_value ?? null,
        compliance_status: ocrRes.compliance_status,
        brand_alignment_status: brandAlignmentStatus,
        word_count: wordCount,
        mean_confidence: meanConf,
        image_dimensions: ocrImgRun?.ocr_result?.image_dimensions ?? (width && height ? [width, height] : null),
        lines: Array.isArray(ocrImgRun?.ocr_result?.lines) ? ocrImgRun.ocr_result.lines : [],
        statutory_fields: ocrRes.fields ?? null,
        ocr_engine_provenance: ocrRes.ocr_engine_provenance ?? null,
        listing_conflicts: conflictEval,
      };
    } else {
      ocrFindings = {
        status: 'UNASSESSED',
        engine_status: ocrEngineStatus,
        detected_text: null,
        extracted_mrp: null,
        extracted_net_quantity: null,
        extracted_batch_code: null,
        compliance_status: 'UNASSESSED',
        brand_alignment_status: 'UNASSESSED',
        word_count: null,
        mean_confidence: null,
        image_dimensions: width && height ? [width, height] : null,
        lines: [],
        statutory_fields: null,
        ocr_engine_provenance: ocrRes?.ocr_engine_provenance ?? null,
        listing_conflicts: null,
      };
    }

    const bestRef = visionAssessed ? visionRes!.visual_alignment?.best_matching_reference ?? null : null;
    const rawSim = visionAssessed ? visionRes!.visual_alignment?.max_cosine_similarity : null;
    const hasSim = typeof rawSim === 'number' && Number.isFinite(rawSim);

    const clipAlignment = hasSim
      ? {
          status: 'ASSESSED',
          cosine_similarity: rawSim,
          visual_risk_tier: rawSim! >= 0.88 ? 'LOW' : rawSim! >= 0.70 ? 'MODERATE' : 'HIGH_DISCORDANCE',
          is_discordant: rawSim! < 0.70,
          discrepancy_explanation:
            rawSim! < 0.70 ? 'Visual embedding diverges from catalog reference baseline; difference alone does not establish counterfeit risk.' : null,
          matched_reference_sku: bestRef?.sku || null,
          reference_image_sha256: bestRef?.image_sha256 || null,
          model_provenance: {
            model_type: visionRes!.model_type,
            model_version: visionRes!.model_version,
            execution_time_ms: visionRes!.execution_time_ms,
            inference_status: visionRes!.inference_status,
          },
        }
      : {
          status: 'UNASSESSED',
          cosine_similarity: null,
          visual_risk_tier: 'UNASSESSED',
          is_discordant: false,
          discrepancy_explanation: null,
          matched_reference_sku: null,
          reference_image_sha256: null,
          model_provenance: visionRes
            ? {
                model_type: visionRes.model_type,
                model_version: visionRes.model_version,
                execution_time_ms: visionRes.execution_time_ms,
                inference_status: visionRes.inference_status,
              }
            : null,
        };

    const zeroShotFindings =
      visionAssessed && bestRef && hasSim
        ? {
            status: 'ASSESSED',
            detected_category: bestRef.category || null,
            category_confidence: visionRes!.confidence ?? null,
            detected_brand_guess: bestRef.brand || null,
            brand_confidence: visionRes!.confidence ?? null,
            is_brand_confident: Boolean(bestRef.brand),
            title_image_consistent: rawSim! >= 0.70,
            consistency_score: visionRes!.confidence ?? null,
            consistency_note: `Measured via CLIP ONNX INT8 against ${bestRef.brand} reference (${(rawSim! * 100).toFixed(1)}% cosine similarity).`,
          }
        : {
            status: 'UNASSESSED',
            detected_category: null,
            category_confidence: null,
            detected_brand_guess: null,
            brand_confidence: null,
            is_brand_confident: false,
            title_image_consistent: null,
            consistency_score: null,
            consistency_note: 'No verified catalog reference alignment available for visual category/brand comparison (UNASSESSED).',
          };

    const processingStatus =
      visionAssessed && !ocrFailed
        ? 'COMPLETED'
        : visionAssessed || !ocrFailed
        ? 'PARTIAL'
        : 'UNASSESSED';

    return {
      request_id: requestId,
      source: visionAssessed || !ocrFailed ? 'LOCAL_CLIP_RAPIDOCR_PIPELINE' : 'LOCAL_CV_UNASSESSED',
      processing_status: processingStatus,
      image_metadata: {
        format: headerCheck.format ?? null,
        width,
        height,
        aspect_ratio: aspectRatio,
        size_bytes: decodedBuf.length,
      },
      quality_findings: mq
        ? {
            status: 'ASSESSED',
            resolution_tier: mq.resolution_tier,
            blur_score: mq.blur_score,
            is_sharp: mq.is_sharp,
            is_white_background: mq.is_white_background,
            background_luminance: mq.background_luminance,
            contrast_std: mq.contrast_std,
            mean_brightness: mq.mean_brightness,
            quality_status: mq.quality_status,
            quality_gate: mq.quality_gate ?? null,
          }
        : {
            status: 'UNASSESSED',
            resolution_tier: 'UNASSESSED',
            blur_score: null,
            is_sharp: null,
            is_white_background: null,
            background_luminance: null,
            contrast_std: null,
            mean_brightness: null,
            quality_status: 'UNASSESSED',
            quality_gate: {
              gate_status: 'UNASSESSED',
              blur_score_fixed_800: null,
              blur_eval_width: 800,
              blur_status: 'UNASSESSED',
              glare_pct: null,
              glare_hotspot_count: null,
              glare_status: 'UNASSESSED',
              resolution_min_side_px: null,
              resolution_status: 'UNASSESSED',
              issues: [],
              retake_advice: [],
              thresholds_status: 'PROVISIONAL_PENDING_USER_CALIBRATION',
            },
          },
      ocr_findings: ocrFindings,
      barcode_findings: ocrRes?.barcode_findings ?? {
        status: 'UNASSESSED',
        counts: { total: 0, barcodes: 0, qr_codes: 0, ean13_valid: 0, ean13_invalid: 0 },
        items: [],
        image_dimensions: width && height ? [width, height] : null,
        real_photo_validation_status: 'UNTESTED_ON_USER_REAL_PHOTOS',
        zero_penalty_applied: true,
      },
      zero_shot_findings: zeroShotFindings,
      clip_alignment: clipAlignment,
      warnings,
      processing_metadata: {
        latency_ms: Math.max(Date.now() - startTime, 1),
        timestamp: Date.now(),
      },
      zero_penalty_applied: true,
      counterfeit_probability: null,
      zero_penalty_note: 'ACTIVE (Preserved Invariant: Absence of packaging text or visual reference returns UNASSESSED with zero penalty).',
    };
  }

  /**
   * Forwards ad-hoc manual product details to Python inference engine.
   */
  async inferAdhoc(input: InvestigateAdhocInput) {
    return trustClient.post('/api/v1/infer', input, 15000);
  }

  /**
   * Answers arbitrary user questions strictly grounded in the current investigation snapshot,
   * saved investigation history, or MySQL catalog records.
   */
  async chatAssistant(input: AssistantChatInput) {
    // When full investigation context or investigation_id is present, synthesize directly
    // from verified report evidence first; otherwise consult Python service and fall back cleanly.
    if (input.investigation_id || input.report_context) {
      return this.generateGroundedAssistantReply(input);
    }
    try {
      return await trustClient.post('/api/v1/assistant/chat', input, 2500);
    } catch (err: any) {
      console.warn('[InvestigateService] Python assistant unreachable, using deterministic evidence synthesizer:', err.message);
      return this.generateGroundedAssistantReply(input);
    }
  }

  async generateGroundedAssistantReply(input: AssistantChatInput) {
    let evidence: GroundedReportEvidence | null = null;

    // 1. Real saved investigation snapshot by investigation_id (MySQL investigations table)
    if (input.investigation_id) {
      try {
        const invRow = await investigationRepository.findById(input.investigation_id);
        if (invRow && invRow.assessment_snapshot && typeof invRow.assessment_snapshot === 'object') {
          evidence = buildGroundedEvidenceFromSnapshot(invRow.assessment_snapshot, {
            investigation_id: invRow.id,
            canonical_product_id: invRow.canonical_product_id || input.canonical_product_id || null,
            source: 'investigation_snapshot',
          });
        }
      } catch {
        // Proceed cleanly to report_context / catalog fallback
      }
    }

    // 2. Live report context sent from frontend
    if (!evidence && input.report_context && typeof input.report_context === 'object') {
      evidence = buildGroundedEvidenceFromSnapshot(input.report_context, {
        investigation_id: input.investigation_id || (input.report_context as any).investigation_id || null,
        canonical_product_id: input.canonical_product_id || null,
        source: 'report_context',
      });
    }

    // 3. Indexed catalog lookup by canonical_product_id (using actual schema tables)
    const pid = input.canonical_product_id || evidence?.canonical_product_id;
    if (!evidence && pid) {
      try {
        const catalogRow = await queryOne<RowDataPacket>(
          `SELECT cp.canonical_product_id, cp.product_title, cp.brand_id, cp.category,
                  ph.selling_price_inr, ph.mrp_inr, p.platform_name,
                  ta.overall_trust_score, ta.overall_risk_tier
           FROM canonical_products cp
           LEFT JOIN marketplace_listings ml ON cp.canonical_product_id = ml.canonical_product_id
           LEFT JOIN platforms p ON ml.platform_id = p.platform_id
           LEFT JOIN price_history ph ON ml.listing_id = ph.listing_id
           LEFT JOIN trust_assessments ta ON cp.canonical_product_id = ta.canonical_product_id
           WHERE cp.canonical_product_id = ?
           ORDER BY ph.recorded_at DESC
           LIMIT 1`,
          [pid]
        );
        if (catalogRow) {
          const observedPrice = catalogRow.selling_price_inr !== null ? Number(catalogRow.selling_price_inr) : null;
          const claimedMrp = catalogRow.mrp_inr !== null ? Number(catalogRow.mrp_inr) : null;
          const discountPct = (observedPrice && claimedMrp && claimedMrp > observedPrice)
            ? Math.round(((claimedMrp - observedPrice) / claimedMrp) * 100)
            : null;
          evidence = buildGroundedEvidenceFromSnapshot(
            {
              canonical_product_id: catalogRow.canonical_product_id,
              summary: {
                title: catalogRow.product_title,
                brand: catalogRow.brand_id,
                category: catalogRow.category,
                marketplace: catalogRow.platform_name || 'Marketplace',
                overall_trust_score: catalogRow.overall_trust_score !== null ? Number(catalogRow.overall_trust_score) : null,
                overall_risk_tier: catalogRow.overall_risk_tier || null,
              },
              section_1_overview: {
                title: catalogRow.product_title,
                brand: catalogRow.brand_id,
                category: catalogRow.category,
                marketplace: catalogRow.platform_name || 'Marketplace',
                observed_price_inr: observedPrice,
                claimed_mrp_inr: claimedMrp,
                discount_percentage: discountPct,
              },
            },
            {
              canonical_product_id: catalogRow.canonical_product_id,
              source: 'catalog_record',
            }
          );
        }
      } catch {
        // Safe fallback if catalog lookup or optional column is unavailable
      }
    }

    // 4. Fallback to structured system message in conversation_history
    if (!evidence && input.conversation_history) {
      evidence = buildGroundedEvidenceFromSystemHistory(input.conversation_history);
    }

    return synthesizeGroundedAssistantReply(input.query, evidence, input.conversation_history);
  }

  /**
   * Compares up to 6 listing photos (from report gallery or URL) against up to 6 manually uploaded
   * or URL-extracted buyer review photos via multi-crop CLIP + foreground CIELAB comparator.
   */
  async compareBuyerPhotos(input: CompareBuyerPhotosInput) {
    const listingUrls: string[] = [];
    const preloadedListing: Array<{ image_base64: string; image_url?: string | null }> = [];

    for (const raw of input.listing_images || []) {
      const trimmed = String(raw || '').trim();
      if (!trimmed) continue;
      if (/^https?:\/\//i.test(trimmed)) {
        listingUrls.push(trimmed);
      } else {
        preloadedListing.push({
          image_base64: trimmed,
          image_url: trimmed.startsWith('data:') ? trimmed : `data:image/jpeg;base64,${trimmed}`,
        });
      }
    }

    if (listingUrls.length === 0 && preloadedListing.length === 0 && input.listing_url) {
      try {
        const extracted = await urlRetrieverService.retrieveAndExtract(input.listing_url);
        if (extracted.main_image_url) listingUrls.push(extracted.main_image_url);
        for (const gu of extracted.gallery_images || []) {
          if (gu && !listingUrls.includes(gu) && listingUrls.length < 6) {
            listingUrls.push(gu);
          }
        }
      } catch {
        // Ignore live re-fetch errors cleanly; comparator handles empty listing_images via UNASSESSED
      }
    }

    const buyerInputs = (input.buyer_review_images || []).slice(0, 6).map((v) => ({
      value: v,
      target_source: /^https?:\/\//i.test(v) ? 'URL_REVIEW_PHOTO' : 'UPLOADED_PHOTO',
    }));

    return compareListingAndBuyerPhotos({
      preloadedListing: preloadedListing.slice(0, 6),
      listingUrls: listingUrls.slice(0, 6),
      buyerInputs,
      service: neuralVisionService,
    });
  }
}

export const investigateService = new InvestigateService();
