import { URL } from 'node:url';
import { AppError } from '../../middleware/errorHandler';
import {
  adapterRegistry,
  ExtractedProductData,
  PriceEvidenceItem,
  PriceVerificationStatus,
  PriceType,
  ValidatedPriceItem,
} from './marketplace_adapters';

export function isJunkBotBlockTitle(t?: string | null): boolean {
  if (!t) return true;
  const clean = t.trim().toLowerCase();
  if (clean.length < 3) return true;
  return (
    clean === 'amazon.in' ||
    clean === 'amazon' ||
    clean === 'flipkart.com' ||
    clean === 'flipkart' ||
    clean === 'myntra.com' ||
    clean === 'myntra' ||
    clean === 'ajio' ||
    clean === 'ajio.com' ||
    clean === 'decathlon.in' ||
    clean === 'decathlon' ||
    clean === 'croma.com' ||
    clean === 'croma' ||
    clean === 'adidas' ||
    clean === 'adidas india' ||
    clean === 'robot check' ||
    clean.includes('buy products online at best price') ||
    clean.includes('all categories | flipkart') ||
    clean.includes('online shopping india | buy mobiles') ||
    clean.includes('online shopping site for mobile') ||
    clean.includes('page not found') ||
    clean.includes('404 not found') ||
    clean.includes('something went wrong') ||
    clean.includes('an error occurred') ||
    clean.includes('captcha') ||
    clean.includes('access denied') ||
    clean.includes('service unavailable') ||
    clean.includes('503 service') ||
    clean.includes('403 forbidden') ||
    clean.includes('security check') ||
    clean.includes('just a moment') ||
    clean.includes('attention required') ||
    clean.includes('are you human') ||
    clean.includes('please wait') ||
    clean.startsWith('ref=') ||
    clean.startsWith('ref_') ||
    clean.startsWith('asc_df') ||
    clean.startsWith('mcid=') ||
    clean.startsWith('http') ||
    /^\d+$/.test(clean) ||
    /^[A-Z0-9]{10}$/i.test(clean)
  );
}

export interface ExtractedPriceResult {
  value: number | null;
  currency: string;
  source: 'JSON_LD' | 'EMBEDDED_STATE' | 'OPEN_GRAPH_META' | 'DOM_SEMANTIC' | 'URL_QUERY_HINT' | 'SLUG_DERIVED' | 'NONE';
  method: string;
  confidence: number;
  timestamp: string;
  validationStatus: PriceVerificationStatus;
}

export interface PriceValidationResult {
  price: number | null;
  mrp: number | null;
  discount_percent: number | null;
  status: PriceVerificationStatus;
  is_price_inconsistent: boolean;
  anomaly_note?: string;
}

/**
 * Standard Discount and Price Corridor Validation.
 * Formula: Discount percentage = ((MRP - Selling Price) / MRP) * 100
 * Rules:
 * - MRP must be positive (>0).
 * - Selling price must be positive (>0).
 * - MRP must normally be >= Selling Price.
 * - If Selling Price > MRP: flag INVALID_PRICE_DATA (inconsistent relationship). Never display negative discount!
 * - If MRP is unavailable: display discount as unavailable (null), not 0%.
 * - Manual prices must be labelled MANUALLY_ENTERED / USER_PROVIDED.
 */
export function validatePriceAndDiscount(
  rawPrice: number | null | undefined,
  rawMrp: number | null | undefined,
  sourceStatus?: PriceVerificationStatus
): PriceValidationResult {
  const price = (typeof rawPrice === 'number' && !isNaN(rawPrice) && rawPrice > 0) ? Math.round(rawPrice * 100) / 100 : null;
  const mrp = (typeof rawMrp === 'number' && !isNaN(rawMrp) && rawMrp > 0) ? Math.round(rawMrp * 100) / 100 : null;

  if (!price && !mrp) {
    return {
      price: null,
      mrp: null,
      discount_percent: null,
      status: sourceStatus === 'BLOCKED' ? 'BLOCKED' : 'NOT_FOUND',
      is_price_inconsistent: false,
      anomaly_note: 'No pricing data found on page or provided in investigation.',
    };
  }

  if (price && mrp) {
    if (price > mrp) {
      return {
        price,
        mrp,
        discount_percent: null,
        status: 'INVALID_PRICE_DATA',
        is_price_inconsistent: true,
        anomaly_note: `Inconsistent pricing relationship: Selling price (₹${price.toLocaleString()}) exceeds declared MRP (₹${mrp.toLocaleString()}). Selling above MRP violates statutory Legal Metrology rules, or price extraction captured an offer/EMI artifact.`,
      };
    }
    const discount = Math.round(((mrp - price) / mrp) * 100);
    return {
      price,
      mrp,
      discount_percent: discount >= 0 ? discount : null,
      status: sourceStatus || 'EXTRACTED',
      is_price_inconsistent: false,
    };
  }

  if (price && !mrp) {
    return {
      price,
      mrp: null,
      discount_percent: null,
      status: sourceStatus === 'EXTRACTED' || sourceStatus === 'VERIFIED' ? 'PARTIALLY_EXTRACTED' : (sourceStatus || 'PARTIALLY_EXTRACTED'),
      is_price_inconsistent: false,
      anomaly_note: 'Selling price identified; declared manufacturer MRP is unavailable on listing.',
    };
  }

  return {
    price: null,
    mrp,
    discount_percent: null,
    status: 'MANUAL_INPUT_REQUIRED',
    is_price_inconsistent: false,
    anomaly_note: 'Declared manufacturer MRP identified, but selling price was not found or requires manual entry.',
  };
}

export class UrlRetrieverService {
  /**
   * Validates and normalizes URL against SSRF and protocol exploits.
   */
  validateAndNormalizeUrl(rawUrl: string): URL {
    const trimmed = rawUrl.trim();
    let parsed: URL;

    try {
      parsed = new URL(trimmed);
    } catch {
      throw new AppError('Invalid URL structure provided.', 400, 'INVALID_URL');
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new AppError('Only standard HTTP and HTTPS URLs are permitted.', 400, 'SSRF_INVALID_PROTOCOL');
    }

    const host = parsed.hostname.toLowerCase();

    // SSRF Guard: Disallow private, loopback, and local network IPs
    const isPrivate = (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '0.0.0.0' ||
      host === '[::1]' ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host) ||
      /^169\.254\./.test(host)
    );

    if (isPrivate) {
      throw new AppError('Target hostname resolves to a restricted private or internal network address.', 400, 'SSRF_RESTRICTED_HOST');
    }

    return parsed;
  }

  /**
   * Deterministically parses explicit price and MRP hints embedded in URL query parameters or strict price slug tokens.
   * Excludes ambiguous single-letter tokens ('p'), deal IDs ('deal'), and arbitrary identifiers.
   */
  extractPriceFromUrl(url: URL): { price: number | null; mrp: number | null } {
    let price: number | null = null;
    let mrp: number | null = null;

    // 1. Strict Query parameters: price, selling_price, sp, cost (exclude generic 'p' or 'amt')
    const qPrice = url.searchParams.get('price') ||
      url.searchParams.get('selling_price') ||
      url.searchParams.get('sp') ||
      url.searchParams.get('cost');
    if (qPrice && !isNaN(Number(qPrice)) && Number(qPrice) >= 50 && Number(qPrice) <= 500000) {
      price = Math.round(Number(qPrice));
    }

    const qMrp = url.searchParams.get('mrp') || url.searchParams.get('original_price');
    if (qMrp && !isNaN(Number(qMrp)) && Number(qMrp) >= 50) {
      mrp = Math.round(Number(qMrp));
    }

    // 2. Strict Path patterns with explicit price indicator e.g. /price-2499/ or /selling-price-2499/
    if (!price) {
      const pathMatch = url.pathname.match(/(?:^|[-_/:])(?:selling[-_]?price|price|retail[-_]?price)[-_:=/]+([1-9][0-9]{2,5})(?:[-_/:?#]|$)/i);
      if (pathMatch) {
        const val = Number(pathMatch[1]);
        if (val >= 50 && val <= 500000) price = val;
      }
    }

    // 3. Path patterns with currency prefix e.g. /inr-2499/ or /rs-2499/
    if (!price) {
      const currMatch = url.pathname.match(/(?:^|[-_/:])(?:inr|rs)[-_]([1-9][0-9]{2,5})(?:[-_/:?#]|$)/i);
      if (currMatch) {
        const val = Number(currMatch[1]);
        if (val >= 50 && val <= 500000) price = val;
      }
    }

    return { price, mrp };
  }

  /**
   * Layered product metadata and price extraction pipeline:
   * Layer 1: JSON-LD Structured Data (<script type="application/ld+json">)
   * Layer 2: Embedded Next.js / Nuxt / Hydration State (__NEXT_DATA__)
   * Layer 3: Open Graph and Product Meta Tags (og:price:amount, product:price:amount)
   * Layer 4: Semantic DOM Microdata (itemprop="price", retailer-specific price classes)
   * Layer 5: Marketplace-Specific Slug and URL Parameter Parsers
   */
  async retrieveAndExtract(rawUrl: string): Promise<ExtractedProductData> {
    const url = this.validateAndNormalizeUrl(rawUrl);
    const adapter = adapterRegistry.getAdapter(url);

    // Initial deterministic baseline extraction from adapter slug
    const slugData = adapter.extractFromSlug(url);
    const urlPriceData = this.extractPriceFromUrl(url);
    let wasBlocked = false;
    let blockReason = '';

    try {
      // Safe, non-invasive fetch with 7-second timeout
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);

      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'en-IN,en-US;q=0.9,en;q=0.8',
          'Sec-Ch-Ua': '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
          'Sec-Ch-Ua-Mobile': '?0',
          'Sec-Ch-Ua-Platform': '"Windows"',
        },
        signal: controller.signal,
      }).catch(() => null);

      clearTimeout(timeout);

      if (response) {
        const finalUrl = response.url || url.toString();
        if (!response.ok) {
          if (response.status === 403 || response.status === 503 || response.status === 429) {
            wasBlocked = true;
            blockReason = `HTTP ${response.status} Anti-Bot Gate`;
          }
        } else {
          const text = await response.text();
          const hostLower = url.hostname.toLowerCase();
          const isAmazonBotInterstitial =
            hostLower.includes('amazon.') &&
            text.length < 25000 &&
            !text.includes('id="productTitle"') &&
            !text.includes("id='productTitle'") &&
            !text.includes('dp-container');
          const isFlipkartShellBlock =
            hostLower.includes('flipkart.') &&
            text.length < 15000 &&
            !text.includes('__INITIAL_STATE__') &&
            !text.includes('Nx9bqj');

          if (
            text.includes('Attention Required! | Cloudflare') ||
            text.includes('Robot Check') ||
            text.includes('security check') ||
            text.includes('captcha') ||
            text.includes('Sign in to continue') ||
            isAmazonBotInterstitial ||
            isFlipkartShellBlock ||
            text.trim().length < 200
          ) {
            wasBlocked = true;
            blockReason = isAmazonBotInterstitial
              ? 'Amazon Anti-Bot JS Challenge Interstitial'
              : isFlipkartShellBlock
              ? 'Flipkart Access Challenge Interstitial'
              : 'Cloudflare / CAPTCHA Bot Challenge / Empty Response';
          } else {
            const htmlChunk = text;
            const canonicalMatch = htmlChunk.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
            const canonicalUrl = canonicalMatch?.[1] || finalUrl;

            // Layer 1: JSON-LD Structured Data
            const jsonLdData = this.parseJsonLd(htmlChunk);

        // Layer 2: Embedded Page State (__NEXT_DATA__, Nuxt, inline hydration blobs)
        const embeddedStateData = this.parseEmbeddedState(htmlChunk);

        // Layer 3: Open Graph and Meta Tags
        const metaTags = this.parseMetaTags(htmlChunk);
        const metaData = adapter.extractFromMetadata(url, metaTags);

        // Layer 4: DOM-based Semantic and Retailer Prices
        const domPriceData = this.parseDomPrices(htmlChunk);

        // Layer 5: DOM-based Customer Review Extraction
        const domReviews = this.parseDomReviews(htmlChunk, adapter.platformName);

        // ===============================================================
        // LAYERED WATERFALL & PRICE CONFLICT RESOLUTION
        // ===============================================================
        const candidates: Array<{ source: string; amount: number }> = [];
        if (jsonLdData.price !== undefined && jsonLdData.price > 0) {
          candidates.push({ source: 'JSON_LD', amount: jsonLdData.price });
        }
        if (embeddedStateData.price !== undefined && embeddedStateData.price > 0) {
          candidates.push({ source: 'EMBEDDED_STATE', amount: embeddedStateData.price });
        }
        if (metaData.observed_price !== undefined && metaData.observed_price !== null && metaData.observed_price > 0) {
          candidates.push({ source: 'OPEN_GRAPH_META', amount: metaData.observed_price });
        }
        if (domPriceData.price !== undefined && domPriceData.price !== null && domPriceData.price > 0) {
          candidates.push({ source: 'DOM_SEMANTIC', amount: domPriceData.price });
        }

        let resolvedPrice: number | null = null;
        let resolvedMrp: number | null = null;
        let resolvedOfferPrice: number | null = null;
        let priceExtractionSource: ExtractedPriceResult['source'] = 'NONE';
        let priceConfidence = 0.50;
        let verificationStatus: PriceVerificationStatus = 'NOT_FOUND';
        let conflictingSources: Array<{ source: string; amount: number }> | undefined = undefined;

        // Check for conflicts between independent candidates (>15% discrepancy)
        if (candidates.length >= 2) {
          const amounts = candidates.map((c) => c.amount);
          const minVal = Math.min(...amounts);
          const maxVal = Math.max(...amounts);
          if ((maxVal - minVal) / maxVal > 0.15) {
            verificationStatus = 'CONFLICTING_SOURCES';
            conflictingSources = candidates;
          }
        }

        // Waterfall priority: JSON-LD -> Embedded State -> Meta Tags -> DOM Semantic -> URL Query -> Slug
        if (jsonLdData.price !== undefined && jsonLdData.price > 0) {
          resolvedPrice = jsonLdData.price;
          resolvedMrp = jsonLdData.mrp || null;
          priceExtractionSource = 'JSON_LD';
          priceConfidence = 0.98;
          if (verificationStatus !== 'CONFLICTING_SOURCES') {
            verificationStatus = candidates.length >= 2 ? 'VERIFIED' : 'VERIFIED';
          }
        } else if (embeddedStateData.price !== undefined && embeddedStateData.price > 0) {
          resolvedPrice = embeddedStateData.price;
          resolvedMrp = embeddedStateData.mrp || null;
          priceExtractionSource = 'EMBEDDED_STATE';
          priceConfidence = 0.97;
          if (verificationStatus !== 'CONFLICTING_SOURCES') {
            verificationStatus = candidates.length >= 2 ? 'VERIFIED' : 'VERIFIED';
          }
        } else if (metaData.observed_price !== undefined && metaData.observed_price !== null && metaData.observed_price > 0) {
          resolvedPrice = metaData.observed_price;
          resolvedMrp = metaData.mrp || null;
          priceExtractionSource = 'OPEN_GRAPH_META';
          priceConfidence = 0.92;
          if (verificationStatus !== 'CONFLICTING_SOURCES') {
            verificationStatus = 'PARTIALLY_VERIFIED';
          }
        } else if (domPriceData.price !== undefined && domPriceData.price !== null && domPriceData.price > 0) {
          resolvedPrice = domPriceData.price;
          resolvedMrp = domPriceData.mrp || null;
          resolvedOfferPrice = domPriceData.effective_offer_price || null;
          priceExtractionSource = 'DOM_SEMANTIC';
          priceConfidence = 0.88;
          if (verificationStatus !== 'CONFLICTING_SOURCES') {
            verificationStatus = 'PARTIALLY_VERIFIED';
          }
        } else if (urlPriceData.price !== null) {
          resolvedPrice = urlPriceData.price;
          resolvedMrp = urlPriceData.mrp || null;
          priceExtractionSource = 'URL_QUERY_HINT';
          priceConfidence = 0.80;
          verificationStatus = 'UNVERIFIED';
        } else if (slugData.observed_price !== null && slugData.observed_price !== undefined && slugData.observed_price > 0) {
          resolvedPrice = slugData.observed_price;
          resolvedMrp = slugData.mrp || null;
          priceExtractionSource = 'SLUG_DERIVED';
          priceConfidence = 0.75;
          verificationStatus = 'UNVERIFIED';
        } else {
          verificationStatus = 'NOT_FOUND';
        }

        // Secondary MRP resolution if price was found but MRP was omitted in that layer
        if (resolvedPrice !== null && resolvedMrp === null) {
          resolvedMrp = jsonLdData.mrp || embeddedStateData.mrp || domPriceData.mrp || metaData.mrp || urlPriceData.mrp || slugData.mrp || null;
        }

        // Offer price resolution
        if (!resolvedOfferPrice && domPriceData.effective_offer_price) {
          resolvedOfferPrice = domPriceData.effective_offer_price;
        }

        // Title resolution: Structured data -> Embedded state -> Clean meta -> Slug
        // CRITICAL: Strictly reject junk / bot-block / generic domain titles at every stage!
        let resolvedTitle = slugData.title;
        if (jsonLdData.title && jsonLdData.title.length > 3 && !isJunkBotBlockTitle(jsonLdData.title)) {
          resolvedTitle = jsonLdData.title;
        } else if (embeddedStateData.title && embeddedStateData.title.length > 3 && !isJunkBotBlockTitle(embeddedStateData.title)) {
          resolvedTitle = embeddedStateData.title;
        } else if (metaData.title && metaData.title.length > 3 && !isJunkBotBlockTitle(metaData.title)) {
          resolvedTitle = metaData.title;
        } else if (slugData.title && !isJunkBotBlockTitle(slugData.title)) {
          resolvedTitle = slugData.title;
        } else {
          resolvedTitle = 'Marketplace Product Listing';
        }

        // Brand resolution
        let resolvedBrand = jsonLdData.brand || embeddedStateData.brand || metaTags['og:brand'] || metaTags['product:brand'] || slugData.brand;
        const MARKETPLACE_NAMES = /^(?:amazon(?:\.in)?|flipkart|myntra|ajio|meesho|croma|nykaa|tatacliq)$/i;
        if (!resolvedBrand || MARKETPLACE_NAMES.test(resolvedBrand.trim())) {
          const titleBrandMatch = resolvedTitle.match(/^(boAt|Noise|Apple|Samsung|OnePlus|Titan|Sonata|Fastrack|Realme|Sony|JBL|Puma|Nike|Adidas|Bata|Red Tape|Kielz|Klaur|Boult|Zebronics|Fire-Boltt|TAG Heuer)\b/i);
          if (titleBrandMatch) {
            resolvedBrand = titleBrandMatch[1];
          } else if (slugData.brand && !MARKETPLACE_NAMES.test(slugData.brand)) {
            resolvedBrand = slugData.brand;
          }
        }

        // Category resolution
        const resolvedCategory = jsonLdData.category || embeddedStateData.category || slugData.category;

        // Image & Gallery extraction (Workstream A: multi-image packaging discovery)
        let domImage: string | null = null;
        const amazonImgMatch = htmlChunk.match(/id=["']landingImage["'][^>]*?data-a-dynamic-image="\{&quot;([^&]+)&quot;/i) ||
                               htmlChunk.match(/id=["']landingImage["'][^>]*?src=["']([^"']+)["']/i) ||
                               htmlChunk.match(/data-old-hires=["']([^"']+)["']/i);
        if (amazonImgMatch) domImage = amazonImgMatch[1];
        if (!domImage) {
          const fkImgMatch = htmlChunk.match(/<img[^>]*?class=["'][^"']*?(?:_396cs4|_2r_T1I|DByuf4)[^"']*?["'][^>]*?src=["']([^"']+)["']/i);
          if (fkImgMatch) domImage = fkImgMatch[1];
        }

        const resolvedImage = jsonLdData.image || embeddedStateData.image || domImage || metaData.main_image_url || slugData.main_image_url;

        // Collect unique high-res gallery images (up to 10) across JSON-LD, embedded state, and DOM
        const gallerySet = new Set<string>(slugData.gallery_images || []);
        if (resolvedImage) gallerySet.add(resolvedImage);
        for (const ji of (jsonLdData.images || [])) {
          if (gallerySet.size >= 10) break;
          if (ji && /^https?:\/\//i.test(ji)) gallerySet.add(ji);
        }
        for (const ei of (embeddedStateData.images || [])) {
          if (gallerySet.size >= 10) break;
          if (ei && /^https?:\/\//i.test(ei)) gallerySet.add(ei);
        }
        for (const m of htmlChunk.matchAll(/"(?:hiRes|large)"\s*:\s*"(https:\/\/[^"]+)"/g)) {
          if (gallerySet.size >= 10) break;
          if (!m[1].includes('sprite') && !m[1].includes('icon')) gallerySet.add(m[1]);
        }
        for (const m of htmlChunk.matchAll(/<img[^>]*?class=["'][^"']*?(?:_0DkuPH|q6DClP|DByuf4)[^"']*?["'][^>]*?src=["'](https:\/\/[^"']+)["']/g)) {
          if (gallerySet.size >= 10) break;
          gallerySet.add(m[1].replace(/\/image\/\d+\/\d+\//, '/image/832/832/'));
        }
        const resolvedGallery = Array.from(gallerySet).slice(0, 10);

        // Detect canonical URL & slug identity conflicts (e.g. URL slug says "men" while SKU resolves to "women")
        const resolvedSpecs: Record<string, string> = { ...(slugData.specs || {}) };
        if (canonicalUrl && canonicalUrl !== url.toString()) {
          resolvedSpecs['Canonical Listing URL'] = canonicalUrl;
        }
        let slugIdentityConflict: string | undefined = undefined;
        const inputSlugLower = url.pathname.toLowerCase();
        const canonicalLower = `${canonicalUrl} ${resolvedTitle}`.toLowerCase();
        const slugHasMen = /(?:^|[-_/])men(?:s|'s)?(?:[-_/]|$)/.test(inputSlugLower) && !/(?:^|[-_/])women(?:s|'s)?(?:[-_/]|$)/.test(inputSlugLower);
        const canonicalHasWomen = /\bwomen(?:'?s)?\b/.test(canonicalLower) && !/\bmen(?:'?s)?\b/.test(canonicalLower);
        const slugHasWomen = /(?:^|[-_/])women(?:s|'s)?(?:[-_/]|$)/.test(inputSlugLower);
        const canonicalHasMen = /\bmen(?:'?s)?\b/.test(canonicalLower) && !/\bwomen(?:'?s)?\b/.test(canonicalLower);
        if ((slugHasMen && canonicalHasWomen) || (slugHasWomen && canonicalHasMen)) {
          slugIdentityConflict = `URL slug ("${url.pathname}") conflicts with canonical product identity for SKU ${slugData.sku_or_asin || 'unknown'} ("${resolvedTitle}" at ${canonicalUrl}). Canonical product data takes precedence.`;
          resolvedSpecs['URL Slug Identity Note'] = slugIdentityConflict;
        }

        // Seller & Merchant extraction
        let extractedSeller: string | null = null;
        let extractedFulfillment: string | null = null;

        const amazonSellerMatch = htmlChunk.match(/id=["']sellerProfileTriggerId["'][^>]*>([^<]+)<\/a>/i) ||
                                  htmlChunk.match(/id=["']merchant-info["'][^>]*>[\s\S]*?Sold by\s*:?\s*<a[^>]*>([^<]+)<\/a>/i) ||
                                  htmlChunk.match(/Sold by\s*:?\s*([^<.,\n]+)/i);
        if (amazonSellerMatch) {
          extractedSeller = amazonSellerMatch[1].trim();
        }
        if (htmlChunk.includes('Fulfilled by Amazon') || htmlChunk.includes('amazon.in/gp/help/customer/display.html?nodeId=200904360')) {
          extractedFulfillment = 'Fulfilled by Amazon (Direct Brand Fulfillment)';
        }

        const fkSellerMatch = htmlChunk.match(/id=["']sellerName["'][^>]*>[\s\S]*?<span>([^<]+)<\/span>/i) ||
                              htmlChunk.match(/class=["'][^"']*?_3enT-a[^"']*?["'][^>]*>([^<]+)<\/span>/i);
        if (fkSellerMatch) {
          extractedSeller = fkSellerMatch[1].trim();
        }
        if (htmlChunk.includes('F-Assured') || htmlChunk.includes('plus-badge')) {
          extractedFulfillment = 'Flipkart Assured (F-Assured Warehouse)';
        }

        const resolvedSeller = extractedSeller || slugData.seller_name || null;
        const resolvedFulfillment = extractedFulfillment || slugData.fulfillment_type || null;

        // Ratings & review count extraction (strictly separated from written review retrieval)
        let domRating: number | null = null;
        let domRatingsCount: number | null = null;
        let domWrittenReviewsCount: number | null = null;
        const ratingMatch = htmlChunk.match(/id=["']acrPopover["'][^>]*?title=["']([0-9\.]+)\s*out of/i) ||
                            htmlChunk.match(/class=["'][^"']*?a-icon-star[^"']*?["'][^>]*><span[^>]*>([0-9\.]+)\s*out of/i) ||
                            htmlChunk.match(/class=["'][^"']*?(?:_3LWZlK|XQDdHH)[^"']*?["'][^>]*>([0-9\.]+)/i);
        if (ratingMatch) domRating = parseFloat(ratingMatch[1]);

        const countMatch = htmlChunk.match(/id=["']acrCustomerReviewText["'][^>]*>([0-9,]+)/i) ||
                           htmlChunk.match(/data-hook=["']total-review-count["'][^>]*>([0-9,]+)/i) ||
                           htmlChunk.match(/class=["'][^"']*?_2_R_DZ[^"]*?"[^>]*><span>([0-9,]+)\s*Ratings/i);
        if (countMatch) domRatingsCount = parseInt(countMatch[1].replace(/,/g, ''), 10);

        const amazonWrittenMatch = htmlChunk.match(/([0-9,]+)\s*with\s*reviews/i) ||
                                   htmlChunk.match(/class=["'][^"']*?_2_R_DZ[^"]*?"[^>]*>[\s\S]*?([0-9,]+)\s*Reviews/i);
        if (amazonWrittenMatch) domWrittenReviewsCount = parseInt(amazonWrittenMatch[1].replace(/,/g, ''), 10);

        // Live review retrieval across JSON-LD, embedded hydration state, DOM cards, and public marketplace review endpoints
        let extractedReviews: NonNullable<ExtractedProductData['reviews']> = [];
        let reviewRetrievalStatus: ExtractedProductData['review_retrieval_status'] = 'UNAVAILABLE';
        let reviewRetrievalProvenance = 'NONE';
        let reviewRetrievalNote: string | undefined = undefined;
        let apiRatingsCount: number | null = null;
        let apiRating: number | null = null;
        let apiWrittenCount: number | null = null;
        let reviewsDiscoveredCount = 0;

        if (jsonLdData.reviews && jsonLdData.reviews.length > 0) {
          extractedReviews = jsonLdData.reviews.map((r) => ({ ...r, source_url: canonicalUrl, source_marketplace: slugData.marketplace }));
          reviewRetrievalStatus = 'RETRIEVED';
          reviewRetrievalProvenance = 'LIVE_JSON_LD_REVIEWS';
          reviewsDiscoveredCount = extractedReviews.length;
        } else if (embeddedStateData.reviews && embeddedStateData.reviews.length > 0) {
          extractedReviews = embeddedStateData.reviews.map((r) => ({ ...r, source_url: canonicalUrl, source_marketplace: slugData.marketplace }));
          reviewRetrievalStatus = 'RETRIEVED';
          reviewRetrievalProvenance = 'LIVE_EMBEDDED_STATE_REVIEWS';
          reviewsDiscoveredCount = extractedReviews.length;
        } else if (domReviews.length > 0) {
          extractedReviews = domReviews.map((r) => ({ ...r, source_url: canonicalUrl, source_marketplace: slugData.marketplace }));
          reviewRetrievalStatus = 'RETRIEVED';
          reviewRetrievalProvenance = 'LIVE_DOM_REVIEW_CARDS';
          reviewsDiscoveredCount = extractedReviews.length;
        }

        // Decathlon public reviews API (/services/be/reviews/api/v4/decathlon.product:{modelId})
        if (extractedReviews.length === 0 && adapter.platformId === 'PLATFORM_DECATHLON' && slugData.sku_or_asin && /^\d+$/.test(slugData.sku_or_asin)) {
          const decApi = await this.fetchDecathlonPublicReviews(slugData.sku_or_asin, canonicalUrl);
          if (decApi.reviews.length > 0) {
            extractedReviews = decApi.reviews;
            reviewRetrievalStatus = 'RETRIEVED';
            reviewRetrievalProvenance = 'DECATHLON_PUBLIC_REVIEWS_API_V4';
            reviewsDiscoveredCount = decApi.reviewsDiscovered || decApi.reviews.length;
            reviewRetrievalNote = decApi.note;
          } else if (decApi.status === 'BLOCKED') {
            reviewRetrievalStatus = 'BLOCKED';
            reviewRetrievalProvenance = 'DECATHLON_PUBLIC_REVIEWS_API_V4';
            reviewRetrievalNote = decApi.note;
          } else {
            reviewRetrievalNote = decApi.note;
          }
          if (decApi.totalCount) apiRatingsCount = decApi.totalCount;
          if (decApi.totalCount) apiWrittenCount = decApi.totalCount;
          if (decApi.averageRating) apiRating = decApi.averageRating;
        }

        const resolvedRating = jsonLdData.rating || embeddedStateData.rating || apiRating || domRating || null;
        const resolvedRatingsCount = jsonLdData.ratings_count || embeddedStateData.ratings_count || apiRatingsCount || domRatingsCount || null;
        const resolvedWrittenReviewsCount = apiWrittenCount || domWrittenReviewsCount || (extractedReviews.length > 0 ? extractedReviews.length : null);

        if (extractedReviews.length === 0) {
          if (reviewRetrievalStatus !== 'BLOCKED') {
            reviewRetrievalStatus = resolvedRatingsCount && resolvedRatingsCount > 0 ? 'PARTIAL' : 'UNAVAILABLE';
            if (!reviewRetrievalNote) {
              reviewRetrievalNote = resolvedRatingsCount
                ? `Listing displays ${resolvedRating ? resolvedRating.toFixed(1) + '/5 ' : ''}across ${resolvedRatingsCount.toLocaleString()} ratings, but written review text requires client-side rendering or browser extension capture on ${slugData.marketplace}.`
                : `No written customer reviews were exposed in public server HTML for this ${slugData.marketplace} listing.`;
            }
          }
        }

        // Standardized Price & Discount Validation (Priority 1)
        const priceValidation = validatePriceAndDiscount(resolvedPrice, resolvedMrp, verificationStatus);
        resolvedPrice = priceValidation.price;
        resolvedMrp = priceValidation.mrp;
        const discount = priceValidation.discount_percent;
        if (priceValidation.status) {
          verificationStatus = priceValidation.status;
        }

        const isLiveExtracted = Boolean(resolvedPrice || (jsonLdData.title && !isJunkBotBlockTitle(jsonLdData.title)) || (embeddedStateData.title && !isJunkBotBlockTitle(embeddedStateData.title)));
        const nowIso = new Date().toISOString();

        // Construct ValidatedPriceItem
        const priceType: PriceType = (resolvedPrice !== null && resolvedMrp !== null && resolvedPrice < resolvedMrp)
          ? 'DISCOUNTED_PRICE'
          : 'SELLING_PRICE';

        const validatedPrice: ValidatedPriceItem = {
          value: resolvedPrice,
          currency: 'INR',
          price_type: priceType,
          source: (priceExtractionSource === 'JSON_LD'
            ? 'JSON_LD'
            : priceExtractionSource === 'EMBEDDED_STATE'
            ? 'EMBEDDED_STATE'
            : priceExtractionSource === 'OPEN_GRAPH_META'
            ? 'OPEN_GRAPH_META'
            : priceExtractionSource === 'DOM_SEMANTIC'
            ? 'DOM_SEMANTIC'
            : priceExtractionSource === 'URL_QUERY_HINT'
            ? 'FALLBACK_URL'
            : priceExtractionSource === 'SLUG_DERIVED'
            ? 'RETAILER_ADAPTER'
            : 'FALLBACK_URL') as ValidatedPriceItem['source'],
          extraction_method: priceExtractionSource,
          confidence: priceConfidence,
          verification_status: verificationStatus,
          extracted_at: nowIso,
          explanation: verificationStatus === 'VERIFIED'
            ? 'Corroborated by high-confidence structured metadata from product listing.'
            : verificationStatus === 'CONFLICTING_SOURCES'
            ? `Price sources disagree across page layers (${candidates.map((c) => `${c.source}: ₹${c.amount}`).join(', ')}). High candidate prioritized with warning.`
            : verificationStatus === 'PARTIALLY_VERIFIED'
            ? 'Extracted from a single layer on the webpage; uncorroborated by secondary structured source.'
            : verificationStatus === 'NOT_FOUND'
            ? 'Price not found on page or listing is gated behind anti-bot challenge.'
            : 'Derived from URL parameters or slug hints only.',
          conflicting_sources: conflictingSources,
        };

        // Construct 4 Distinct Price Concepts (Price Evidence)
        const priceEvidence: PriceEvidenceItem[] = [];
        if (resolvedPrice !== null) {
          priceEvidence.push({
            amount: resolvedPrice,
            currency: 'INR',
            source_url: url.toString(),
            marketplace: slugData.marketplace,
            seller: slugData.seller_name || undefined,
            product_identity: resolvedTitle,
            variant: 'Standard / Selected Listing Variant',
            retrieval_timestamp: nowIso,
            retrieval_status: 'CONFIRMED',
            price_type: 'OBSERVED_LISTING_PRICE',
          });
        }
        if (resolvedMrp !== null) {
          priceEvidence.push({
            amount: resolvedMrp,
            currency: 'INR',
            source_url: url.toString(),
            marketplace: slugData.marketplace,
            seller: slugData.seller_name || undefined,
            product_identity: resolvedTitle,
            variant: 'Manufacturer Statutory Declaration',
            retrieval_timestamp: nowIso,
            retrieval_status: 'CONFIRMED',
            price_type: 'CLAIMED_MRP',
          });
        }
        if (resolvedOfferPrice !== null) {
          priceEvidence.push({
            amount: resolvedOfferPrice,
            currency: 'INR',
            source_url: url.toString(),
            marketplace: slugData.marketplace,
            seller: slugData.seller_name || undefined,
            product_identity: resolvedTitle,
            variant: 'Conditional Coupon / Bank Offer',
            retrieval_timestamp: nowIso,
            retrieval_status: 'CONFIRMED',
            price_type: 'EFFECTIVE_OFFER_PRICE',
          });
        }

        const overallConfidence = isLiveExtracted ? Math.max(priceConfidence, 0.90) : 0.85;

        return {
          ...slugData,
          title: resolvedTitle,
          brand: resolvedBrand,
          category: resolvedCategory,
          observed_price: resolvedPrice,
          mrp: resolvedMrp,
          discount_percent: discount,
          is_price_inconsistent: priceValidation.is_price_inconsistent,
          price_anomaly_reason: priceValidation.anomaly_note,
          effective_offer_price: resolvedOfferPrice,
          reference_market_price: {
            min: resolvedPrice ? Math.round(resolvedPrice * 0.95) : 0,
            max: resolvedMrp || (resolvedPrice ? Math.round(resolvedPrice * 1.3) : 0),
            median: resolvedPrice || 0,
            reliable_offers_count: resolvedPrice ? 1 : 0,
            status: 'INSUFFICIENT_DATA',
            explanation: 'Fewer than 2 independent market offers found across monitored platforms (insufficient data to establish reference market price).',
          },
          price_evidence: priceEvidence,
          validated_price: validatedPrice,
          price_verification_status: verificationStatus,
          price_diagnostics: {
            status: verificationStatus,
            extracted_source: priceExtractionSource,
            conflicting_sources: conflictingSources,
            note: validatedPrice.explanation || '',
          },
          claimed_star_rating: resolvedRating,
          ratings_count: resolvedRatingsCount,
          written_reviews_count: resolvedWrittenReviewsCount,
          reviews_discovered_count: reviewsDiscoveredCount,
          review_retrieval_status: reviewRetrievalStatus,
          review_retrieval_provenance: reviewRetrievalProvenance,
          review_retrieval_note: reviewRetrievalNote,
          reviews: extractedReviews,
          canonical_url: canonicalUrl,
          slug_identity_conflict: slugIdentityConflict,
          specs: resolvedSpecs,
          raw_url: canonicalUrl || url.toString(),
          main_image_url: resolvedImage,
          gallery_images: resolvedGallery,
          seller_name: resolvedSeller,
          fulfillment_type: resolvedFulfillment,
          extraction_provenance: (priceExtractionSource === 'JSON_LD' || priceExtractionSource === 'EMBEDDED_STATE')
            ? 'LIVE_STRUCTURED_PAGE'
            : isLiveExtracted ? 'LIVE_PAGE_EXTRACTION' : 'MARKETPLACE_SLUG_DERIVED',
          extraction_confidence: overallConfidence,
          retrieval_timestamp: nowIso,
          retrieval_status: resolvedPrice !== null ? 'CONFIRMED' : 'PRICE_UNAVAILABLE',
        };
          }
        }
      }
    } catch {
      // Fallback gracefully to slug extraction if live network retrieval is blocked
    }

    const rawFallbackPrice = wasBlocked ? null : (urlPriceData.price || slugData.observed_price || null);
    const rawFallbackMrp = wasBlocked ? null : (urlPriceData.mrp || slugData.mrp || null);
    let fallbackStatus: PriceVerificationStatus = wasBlocked
      ? 'BLOCKED'
      : rawFallbackPrice !== null
      ? 'UNVERIFIED'
      : 'NOT_FOUND';

    const fallbackValidation = validatePriceAndDiscount(rawFallbackPrice, rawFallbackMrp, fallbackStatus);
    const finalPrice = fallbackValidation.price;
    const finalMrp = fallbackValidation.mrp;
    const finalDiscount = fallbackValidation.discount_percent;
    if (fallbackValidation.status) {
      fallbackStatus = fallbackValidation.status;
    }

    const fallbackValidatedPrice: ValidatedPriceItem = {
      value: finalPrice,
      currency: 'INR',
      price_type: finalPrice ? 'SELLING_PRICE' : 'SELLING_PRICE',
      source: slugData.observed_price ? 'RETAILER_ADAPTER' : (finalPrice ? 'FALLBACK_URL' : 'RETAILER_ADAPTER'),
      extraction_method: wasBlocked ? 'ACCESS_BLOCKED' : (finalPrice ? 'URL_OR_SLUG_FALLBACK' : 'NONE'),
      confidence: finalPrice ? 0.60 : 0.0,
      verification_status: fallbackStatus,
      extracted_at: new Date().toISOString(),
      explanation: wasBlocked
        ? `Automated retrieval was blocked by marketplace access restrictions (${blockReason || 'Anti-Bot Protection'}). Manual price and details entry available.`
        : fallbackValidation.is_price_inconsistent
        ? fallbackValidation.anomaly_note
        : finalPrice
        ? 'Derived from URL parameters or fallback adapter defaults. Unverified against live DOM.'
        : 'Price could not be verified from available page data or the retailer challenged automated access.',
    };

    return {
      ...slugData,
      title: !isJunkBotBlockTitle(slugData.title) ? slugData.title : 'Marketplace Product Listing',
      observed_price: finalPrice,
      mrp: finalMrp,
      discount_percent: finalDiscount,
      is_price_inconsistent: fallbackValidation.is_price_inconsistent,
      price_anomaly_reason: fallbackValidation.anomaly_note,
      validated_price: fallbackValidatedPrice,
      price_verification_status: fallbackStatus,
      price_diagnostics: {
        status: fallbackStatus,
        extracted_source: wasBlocked ? 'NETWORK_ACCESS_BLOCKED' : (finalPrice ? 'URL_OR_SLUG_FALLBACK' : 'NETWORK_RESTRICTED_OR_BLOCKED'),
        note: wasBlocked
          ? `Automated page access was blocked (${blockReason || 'Anti-Bot Challenge'}). Manual entry available.`
          : finalPrice ? 'Unverified price from URL' : 'Automated access restricted or price not found on page. Manual entry available.',
      },
      retrieval_status: wasBlocked ? ('retrieval_blocked' as any) : (finalPrice !== null ? 'CONFIRMED' : 'PRICE_UNAVAILABLE'),
      retrieval_message: wasBlocked
        ? 'This marketplace blocked automatic retrieval. Use the TrustSphere browser extension on the page, or paste reviews.'
        : undefined,
      claimed_star_rating: null,
      ratings_count: null,
      written_reviews_count: null,
      reviews_discovered_count: 0,
      review_retrieval_status: wasBlocked ? 'BLOCKED' : 'UNAVAILABLE',
      review_retrieval_provenance: wasBlocked ? 'SERVER_FETCH_BLOCKED' : 'NO_PUBLIC_HTML_RETRIEVED',
      review_retrieval_note: wasBlocked
        ? `Marketplace blocked automated retrieval (${blockReason || 'Anti-Bot Gate'}). Use the TrustSphere browser extension on the product page or paste reviews manually.`
        : 'Could not retrieve public product page HTML; written customer reviews are unavailable.',
      reviews: [],
    };
  }

  /**
   * Layer 1: Parses JSON-LD script blocks (<script type="application/ld+json">)
   * Supports schema.org Product, Offer, AggregateOffer, nested @graph, and schema arrays.
   */
  public parseJsonLd(htmlChunk: string): {
    title?: string;
    brand?: string;
    category?: string;
    price?: number;
    mrp?: number;
    image?: string;
    images?: string[];
    currency?: string;
    availability?: string;
    rating?: number;
    ratings_count?: number;
    reviews?: Array<{ review_text: string; review_title?: string; rating?: number; reviewer_name?: string; date?: string }>;
  } {
    const res: {
      title?: string;
      brand?: string;
      category?: string;
      price?: number;
      mrp?: number;
      image?: string;
      images?: string[];
      currency?: string;
      availability?: string;
      rating?: number;
      ratings_count?: number;
      reviews?: Array<{ review_text: string; review_title?: string; rating?: number; reviewer_name?: string; date?: string }>;
    } = {};

    const scriptRegex = /<script\s+[^>]*?type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let match: RegExpExecArray | null;

    while ((match = scriptRegex.exec(htmlChunk)) !== null) {
      try {
        const rawJson = match[1].trim();
        // Sanitize illegal control characters in JSON strings
        const sanitized = rawJson.replace(/[\u0000-\u001F]+/g, (c) => (c === '\t' || c === '\r' || c === '\n' ? ' ' : ''));
        const parsed = JSON.parse(sanitized);

        const items = Array.isArray(parsed) ? parsed : (parsed['@graph'] ? parsed['@graph'] : [parsed]);

        for (const item of items) {
          if (!item || typeof item !== 'object') continue;

          const rawType = item['@type'];
          const types = Array.isArray(rawType) ? rawType.map(t => String(t).toLowerCase()) : [String(rawType || '').toLowerCase()];
          const isProduct = types.some(t => t.includes('product'));

          if (isProduct) {
            const rawName = item.name && typeof item.name === 'string' ? item.name.replace(/\s+/g, ' ').trim() : '';
            if (rawName === 'undefined' || rawName === 'null') {
              continue;
            }
            // Title
            if (rawName) {
              res.title = rawName;
            }

            // Category
            if (item.category && typeof item.category === 'string' && item.category !== 'undefined') {
              res.category = item.category.trim();
            }

            // Brand
            if (item.brand) {
              if (typeof item.brand === 'string') {
                res.brand = item.brand.trim();
              } else if (typeof item.brand === 'object' && item.brand.name) {
                res.brand = String(item.brand.name).trim();
              }
            }

            // Image (primary + full gallery array)
            if (item.image) {
              const collectedImages: string[] = [];
              if (typeof item.image === 'string') {
                collectedImages.push(item.image);
              } else if (Array.isArray(item.image)) {
                for (const imgEntry of item.image) {
                  const u = typeof imgEntry === 'string' ? imgEntry : imgEntry?.url;
                  if (typeof u === 'string' && /^https?:\/\//i.test(u)) {
                    collectedImages.push(u);
                  }
                }
              } else if (typeof item.image === 'object' && item.image.url) {
                collectedImages.push(String(item.image.url));
              }
              if (collectedImages.length > 0) {
                res.image = res.image || collectedImages[0];
                res.images = Array.from(new Set([...(res.images || []), ...collectedImages]));
              }
            }

            // Offers (Price & MRP)
            if (item.offers) {
              const offerList = Array.isArray(item.offers) ? item.offers : [item.offers];
              for (const offer of offerList) {
                if (!offer || typeof offer !== 'object') continue;

                // Selling price
                const p = parseFloat(offer.price || offer.lowPrice);
                if (!isNaN(p) && p > 0 && !res.price) {
                  res.price = p;
                }

                // Currency
                if (offer.priceCurrency && !res.currency) {
                  res.currency = String(offer.priceCurrency).toUpperCase();
                }

                // Availability
                if (offer.availability && !res.availability) {
                  res.availability = String(offer.availability).includes('InStock') ? 'IN_STOCK' : 'OUT_OF_STOCK';
                }

                // MRP / High price
                const high = parseFloat(offer.highPrice || offer.priceSpecification?.maxPrice);
                if (!isNaN(high) && high > (res.price || 0) && !res.mrp) {
                  res.mrp = high;
                }
              }
            }

            // Description MRP fallback (e.g. "MRP: Rs. 2,999.00")
            if (!res.mrp && item.description && typeof item.description === 'string') {
              const descMrpMatch = item.description.match(/(?:Only\s+Rs\.?|MRP\s*[:\-]?\s*₹?)\s*([\d,]+(?:\.\d+)?)/i);
              if (descMrpMatch) {
                const parsedMrp = parseFloat(descMrpMatch[1].replace(/,/g, ''));
                if (!isNaN(parsedMrp) && parsedMrp > 0) res.mrp = parsedMrp;
              }
            }

            // Aggregate Rating (Rating value and review/rating count)
            if (item.aggregateRating) {
              const rVal = parseFloat(item.aggregateRating.ratingValue);
              if (!isNaN(rVal) && rVal >= 1 && rVal <= 5) {
                res.rating = Math.round(rVal * 10) / 10;
              }
              const countVal = parseInt(item.aggregateRating.ratingCount || item.aggregateRating.reviewCount, 10);
              if (!isNaN(countVal) && countVal > 0) {
                res.ratings_count = countVal;
              }
            }

            // Customer Reviews Array
            if (item.review) {
              const reviewList = Array.isArray(item.review) ? item.review : [item.review];
              const extractedReviews: Array<{ review_text: string; rating?: number; reviewer_name?: string; date?: string }> = [];
              for (const rev of reviewList) {
                if (!rev || typeof rev !== 'object') continue;
                const text = rev.reviewBody || rev.description || rev.name;
                if (typeof text === 'string' && text.trim().length > 5) {
                  const revRating = parseFloat(rev.reviewRating?.ratingValue);
                  const author = typeof rev.author === 'string' ? rev.author : rev.author?.name;
                  extractedReviews.push({
                    review_text: text.trim(),
                    rating: !isNaN(revRating) ? revRating : undefined,
                    reviewer_name: author ? String(author).trim() : undefined,
                    date: rev.datePublished ? String(rev.datePublished) : undefined,
                  });
                }
              }
              if (extractedReviews.length > 0) {
                res.reviews = extractedReviews;
              }
            }
          }
        }
      } catch {
        // Continue to next script block
      }
    }

    return res;
  }

  /**
   * Layer 2: Parses Embedded Application State (__NEXT_DATA__, Nuxt, inline hydration blobs)
   * Critical for modern React/Next.js/Nuxt webstores like Decathlon, Croma, Nike, Tata CLiQ.
   */
  public parseEmbeddedState(htmlChunk: string): {
    title?: string;
    brand?: string;
    category?: string;
    price?: number;
    mrp?: number;
    image?: string;
    images?: string[];
    rating?: number;
    ratings_count?: number;
    reviews?: Array<{ review_text: string; review_title?: string; rating?: number; reviewer_name?: string; date?: string }>;
  } {
    const res: {
      title?: string;
      brand?: string;
      category?: string;
      price?: number;
      mrp?: number;
      image?: string;
      images?: string[];
      rating?: number;
      ratings_count?: number;
      reviews?: Array<{ review_text: string; review_title?: string; rating?: number; reviewer_name?: string; date?: string }>;
    } = {};

    // 1. Next.js Hydration Payload: <script id="__NEXT_DATA__" type="application/json">
    const nextDataMatch = htmlChunk.match(/<script\s+id=["']__NEXT_DATA__["']\s+type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/i);
    if (nextDataMatch) {
      try {
        const rawJson = nextDataMatch[1].trim();
        const parsed = JSON.parse(rawJson);
        const pageProps = parsed?.props?.pageProps;

        if (pageProps) {
          // Recursive / deep property search in pageProps
          const findInObject = (obj: any, depth = 0) => {
            if (!obj || typeof obj !== 'object' || depth > 4) return;

            // Product name / title
            if (!res.title && (obj.productName || obj.product_name || obj.productTitle || (obj.title && typeof obj.title === 'string' && obj.title.length > 3) || (obj.name && typeof obj.name === 'string' && obj.name.length > 3))) {
              res.title = String(obj.productName || obj.product_name || obj.productTitle || obj.title || obj.name).trim();
            }

            // Brand
            if (!res.brand && (obj.brandName || obj.brand || obj.brand_name)) {
              const b = obj.brandName || obj.brand || obj.brand_name;
              res.brand = typeof b === 'string' ? b.trim() : (b?.name ? String(b.name).trim() : undefined);
            }

            // Category
            if (!res.category && (obj.categoryName || obj.category_name || obj.category)) {
              const c = obj.categoryName || obj.category_name || obj.category;
              if (typeof c === 'string') res.category = c.trim();
            }

            // Price fields
            if (!res.price) {
              const pVal = obj.sellingPrice ?? obj.finalPrice ?? obj.specialPrice ?? obj.discountedPrice ?? obj.price ?? obj.salePrice ?? obj.priceValue;
              if (pVal !== undefined && !isNaN(Number(pVal)) && Number(pVal) >= 50) {
                res.price = Number(pVal);
              }
            }

            // MRP fields
            if (!res.mrp) {
              const mrpVal = obj.mrp ?? obj.originalPrice ?? obj.regularPrice ?? obj.listPrice ?? obj.fullPrice ?? obj.strikePrice;
              if (mrpVal !== undefined && !isNaN(Number(mrpVal)) && Number(mrpVal) >= 50) {
                res.mrp = Number(mrpVal);
              }
            }

            // Image
            if (!res.image && (obj.imageUrl || obj.mainImage || obj.image || obj.primaryImage)) {
              const img = obj.imageUrl || obj.mainImage || obj.image || obj.primaryImage;
              if (typeof img === 'string' && img.startsWith('http')) res.image = img;
              else if (Array.isArray(img) && img[0] && typeof img[0] === 'string') res.image = img[0];
            }

            // Rating
            if (!res.rating) {
              const r = obj.rating ?? obj.ratingValue ?? obj.averageRating ?? obj.avgRating;
              if (r !== undefined && !isNaN(Number(r)) && Number(r) >= 1 && Number(r) <= 5) {
                res.rating = Math.round(Number(r) * 10) / 10;
              }
            }

            // Ratings Count
            if (!res.ratings_count) {
              const rc = obj.ratingCount ?? obj.reviewCount ?? obj.totalReviews ?? obj.ratingsCount;
              if (rc !== undefined && !isNaN(Number(rc)) && Number(rc) > 0) {
                res.ratings_count = Number(rc);
              }
            }

            // Reviews
            if (!res.reviews && (Array.isArray(obj.reviews) || Array.isArray(obj.userReviews))) {
              const rawRevList = Array.isArray(obj.reviews) ? obj.reviews : obj.userReviews;
              const extractedRev: Array<{ review_text: string; rating?: number; reviewer_name?: string; date?: string }> = [];
              for (const item of rawRevList) {
                if (!item || typeof item !== 'object') continue;
                const txt = item.reviewText || item.text || item.comment || item.reviewBody || item.description;
                if (typeof txt === 'string' && txt.trim().length > 5) {
                  const ratingVal = Number(item.rating || item.stars);
                  extractedRev.push({
                    review_text: txt.trim(),
                    rating: !isNaN(ratingVal) ? ratingVal : undefined,
                    reviewer_name: item.userName || item.author || item.reviewerName,
                    date: item.date || item.createdAt,
                  });
                }
              }
              if (extractedRev.length > 0) {
                res.reviews = extractedRev;
              }
            }

            for (const key of Object.keys(obj)) {
              if (typeof obj[key] === 'object' && obj[key] !== null) {
                findInObject(obj[key], depth + 1);
              }
            }
          };

          findInObject(pageProps);
        }
      } catch {
        // Fall back to DOM parsing
      }
    }

    // 2. Generic window.__INITIAL_STATE__ or window.__PRELOADED_STATE__
    if (!res.price) {
      const stateMatch = htmlChunk.match(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\});/);
      if (stateMatch) {
        try {
          const stateObj = JSON.parse(stateMatch[1]);
          const p = stateObj?.product || stateObj?.pdp;
          if (p) {
            if (p.price && !isNaN(Number(p.price))) res.price = Number(p.price);
            if (p.mrp && !isNaN(Number(p.mrp))) res.mrp = Number(p.mrp);
            if (p.title && !res.title) res.title = String(p.title);
            if (p.brand && !res.brand) res.brand = String(p.brand);
          }
        } catch {
          // Continue
        }
      }
    }

    // 3. Myntra window.__myx SSR payload (pdpData: ratings, topReviews, media, price)
    const myxMatch = htmlChunk.match(/window\.__myx\s*=\s*(\{[\s\S]*?\})\s*<\/script>/);
    if (myxMatch) {
      try {
        const myx = JSON.parse(myxMatch[1]);
        const pd = myx?.pdpData;
        if (pd && typeof pd === 'object') {
          if (!res.title && pd.name) res.title = String(pd.name).trim();
          if (!res.brand && pd.brand?.name) res.brand = String(pd.brand.name).trim();
          if (!res.price && pd.price?.discounted) res.price = Number(pd.price.discounted);
          if (!res.mrp && (pd.price?.mrp || pd.mrp)) res.mrp = Number(pd.price?.mrp || pd.mrp);
          const albums = Array.isArray(pd.media?.albums) ? pd.media.albums : [];
          const imgs: string[] = [];
          for (const alb of albums) {
            for (const imgObj of (alb.images || [])) {
              const rawSrc = imgObj?.secureSrc || imgObj?.imageURL || imgObj?.src;
              if (typeof rawSrc === 'string' && /^https?:\/\//i.test(rawSrc)) {
                const resolved = rawSrc
                  .replace(/\(\$height\)/g, '1080')
                  .replace(/\(\$qualityPercentage\)/g, '90')
                  .replace(/\(\$width\)/g, '810');
                imgs.push(resolved);
              }
            }
          }
          if (imgs.length > 0) {
            res.image = res.image || imgs[0];
            res.images = Array.from(new Set([...(res.images || []), ...imgs])).slice(0, 10);
          }
          if (!res.rating && pd.ratings?.averageRating) {
            const rv = parseFloat(pd.ratings.averageRating);
            if (!isNaN(rv) && rv >= 1 && rv <= 5) res.rating = Math.round(rv * 10) / 10;
          }
          if (!res.ratings_count && pd.ratings?.totalCount) {
            const tc = parseInt(pd.ratings.totalCount, 10);
            if (!isNaN(tc) && tc > 0) res.ratings_count = tc;
          }
          const topRevs = pd.ratings?.reviewInfo?.topReviews;
          if (Array.isArray(topRevs) && topRevs.length > 0 && !res.reviews) {
            const extracted: Array<{ review_text: string; review_title?: string; rating?: number; reviewer_name?: string; date?: string }> = [];
            for (const r of topRevs) {
              const txt = r?.review || r?.reviewText || r?.comment;
              if (typeof txt === 'string' && txt.trim().length > 3) {
                const rScore = parseFloat(r.userRating ?? r.rating);
                extracted.push({
                  review_text: txt.trim(),
                  rating: !isNaN(rScore) && rScore >= 1 && rScore <= 5 ? rScore : undefined,
                  reviewer_name: r.userName ? String(r.userName).trim() : undefined,
                  date: r.updatedAt ? String(r.updatedAt) : undefined,
                });
              }
            }
            if (extracted.length > 0) res.reviews = extracted;
          }
        }
      } catch {
        // Ignore malformed __myx JSON
      }
    }

    return res;
  }

  /**
   * Retrieves public customer reviews from Decathlon India's verified PDP reviews API:
   * GET https://www.decathlon.in/services/be/reviews/api/v4/decathlon.product:{productId}?range=0-19
   * Supports pagination (up to 40 reviews across 2 pages) and extracts full provenance & variant attribution.
   */
  public async fetchDecathlonPublicReviews(
    productId: string,
    sourceUrl?: string
  ): Promise<{
    status: 'RETRIEVED' | 'UNAVAILABLE' | 'BLOCKED';
    reviews: NonNullable<ExtractedProductData['reviews']>;
    reviewsDiscovered: number;
    totalCount: number | null;
    averageRating: number | null;
    note?: string;
  }> {
    if (!productId || !/^\d{4,12}$/.test(productId.trim())) {
      return { status: 'UNAVAILABLE', reviews: [], reviewsDiscovered: 0, totalCount: null, averageRating: null };
    }

    const cleanId = productId.trim();
    const collected: NonNullable<ExtractedProductData['reviews']> = [];
    const seenIds = new Set<string>();
    let totalCount: number | null = null;
    let averageRating: number | null = null;

    const fetchPage = async (range: string) => {
      const endpoint = `https://www.decathlon.in/services/be/reviews/api/v4/decathlon.product:${encodeURIComponent(cleanId)}?range=${encodeURIComponent(range)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(endpoint, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'application/json',
            'X-Country': 'IN',
            'Referer': sourceUrl || `https://www.decathlon.in/p/${cleanId}`,
          },
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (res.status === 403 || res.status === 429) {
          return { blocked: true as const, data: null };
        }
        if (!res.ok) {
          return { blocked: false as const, data: null };
        }
        const ctype = (res.headers.get('content-type') || '').toLowerCase();
        if (!ctype.includes('json')) {
          return { blocked: false as const, data: null };
        }
        const json = await res.json();
        return { blocked: false as const, data: json };
      } catch {
        clearTimeout(timer);
        return { blocked: false as const, data: null };
      }
    };

    const page1 = await fetchPage('0-19');
    if (page1.blocked) {
      return {
        status: 'BLOCKED',
        reviews: [],
        reviewsDiscovered: 0,
        totalCount: null,
        averageRating: null,
        note: 'Decathlon reviews API returned an access-restricted status (403/429).',
      };
    }

    const appendReviews = (payload: any): { count?: number; avg?: number } => {
      const statsOut: { count?: number; avg?: number } = {};
      if (!payload || typeof payload !== 'object') return statsOut;
      if (payload.stats) {
        const cnt = parseInt(payload.stats.count, 10);
        if (!isNaN(cnt) && cnt > 0) statsOut.count = cnt;
        const avg = parseFloat(payload.stats.averageRating);
        if (!isNaN(avg) && avg >= 1 && avg <= 5) statsOut.avg = Math.round(avg * 10) / 10;
      }
      if (!Array.isArray(payload.reviews)) return statsOut;
      for (const item of payload.reviews) {
        if (!item || typeof item !== 'object') continue;
        const revId = String(item.id || '');
        if (revId && seenIds.has(revId)) continue;
        if (revId) seenIds.add(revId);

        const stripHtml = (s: string) => s
          .replace(/<br\s*\/?>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/\s+/g, ' ')
          .trim();

        const rawComment = typeof item.comment === 'string' ? stripHtml(item.comment) : '';
        const rawTitle = typeof item.title === 'string' ? stripHtml(item.title) : '';
        const text = rawComment.length >= 4 ? rawComment : rawTitle;
        if (!text || text.length < 4) continue;

        const ratingCode = Number(item.rating?.code);
        const variantId = item.subject?.identifier ? String(item.subject.identifier).trim() : undefined;
        const variantLabel = item.subject?.label ? String(item.subject.label).trim() : undefined;

        collected.push({
          review_text: text,
          review_title: rawTitle && rawTitle !== text ? rawTitle : undefined,
          rating: !isNaN(ratingCode) && ratingCode >= 1 && ratingCode <= 5 ? ratingCode : undefined,
          reviewer_name: item.author?.username ? String(item.author.username).trim() : undefined,
          date: item.publisherDate ? String(item.publisherDate) : undefined,
          verified_purchase: Boolean(item.tags?.buyer),
          source_marketplace: 'Decathlon India',
          source_url: sourceUrl || `https://www.decathlon.in/p/${cleanId}`,
          product_model: `DEC-${cleanId}`,
          variant_id: variantId,
          variant_label: variantLabel,
          retrieval_method: 'AUTOMATED_SCRAPE',
        });
      }
      return statsOut;
    };

    const s1Stats = appendReviews(page1.data);
    if (s1Stats.count !== undefined) totalCount = s1Stats.count;
    if (s1Stats.avg !== undefined) averageRating = s1Stats.avg;

    // Fetch second page if more reviews exist (balances diversity & latency)
    if ((totalCount ?? 0) > 20 && collected.length >= 15) {
      const page2 = await fetchPage('20-39');
      if (!page2.blocked && page2.data) {
        const s2Stats = appendReviews(page2.data);
        if (s2Stats.count !== undefined) totalCount = s2Stats.count;
        if (s2Stats.avg !== undefined) averageRating = s2Stats.avg;
      }
    }

    if (collected.length === 0) {
      return {
        status: 'UNAVAILABLE',
        reviews: [],
        reviewsDiscovered: 0,
        totalCount,
        averageRating,
        note: 'No published written reviews were returned by Decathlon public reviews API.',
      };
    }

    return {
      status: 'RETRIEVED',
      reviews: collected,
      reviewsDiscovered: totalCount ?? collected.length,
      totalCount,
      averageRating,
      note: `Retrieved ${collected.length} customer reviews from Decathlon public reviews API (v4) across product ID ${cleanId}${totalCount !== null ? ` (${totalCount.toLocaleString()} total product reviews reported by Decathlon)` : ''}.`,
    };
  }

  /**
   * Layer 3: Parses OpenGraph, Twitter, and standard HTML meta tags.
   */
  public parseMetaTags(htmlChunk: string): Record<string, string> {
    const tags: Record<string, string> = {};

    // Match <meta property="..." content="..."> or <meta name="..." content="...">
    const metaRegex = /<meta\s+[^>]*?(?:name|property)=["']([^"']+)["'][^>]*?content=["']([^"']*)["'][^>]*?>/gi;
    let match: RegExpExecArray | null;

    while ((match = metaRegex.exec(htmlChunk)) !== null) {
      const key = match[1].toLowerCase();
      const val = match[2];
      tags[key] = val;
    }

    // Match <title>
    const titleMatch = htmlChunk.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleMatch) {
      tags['title'] = titleMatch[1].trim();
    }

    return tags;
  }

  /**
   * Layer 4: Extracts real-world prices directly from semantic DOM selectors and retailer microdata.
   * Filters out EMI amounts, delivery charges, discounts/savings, and review counts.
   */
  public parseDomPrices(htmlChunk: string): {
    price?: number;
    mrp?: number;
    effective_offer_price?: number;
  } {
    const res: { price?: number; mrp?: number; effective_offer_price?: number } = {};

    // 1. Semantic microdata: itemprop="price"
    const itempropPriceMatch = htmlChunk.match(/itemprop=["']price["'][^>]*?content=["']([\d,]+(?:\.\d+)?)["']/i) ||
                               htmlChunk.match(/itemprop=["']price["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i);
    if (itempropPriceMatch) {
      const val = parseFloat(itempropPriceMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val >= 50 && val <= 1000000) res.price = val;
    }

    // 2. Flipkart script state: "ppd":{"fsp":828,"finalPrice":928,"mrp":2999...}
    const ppdMatch = htmlChunk.match(/["']ppd["']\s*:\s*\{([^}]+)\}/);
    if (ppdMatch) {
      const block = ppdMatch[1];
      const fspMatch = block.match(/["']fsp["']\s*:\s*["']?([\d,]+(?:\.\d+)?)/);
      if (fspMatch) {
        const val = parseFloat(fspMatch[1].replace(/,/g, ''));
        if (!isNaN(val) && val > 0) res.price = val;
      }
      const mrpMatch = block.match(/["']mrp["']\s*:\s*["']?([\d,]+(?:\.\d+)?)/);
      if (mrpMatch) {
        const val = parseFloat(mrpMatch[1].replace(/,/g, ''));
        if (!isNaN(val) && val > 0) res.mrp = val;
      }
      const nepMatch = block.match(/["']nepPrice["']\s*:\s*["']?([\d,]+(?:\.\d+)?)/);
      if (nepMatch) {
        const val = parseFloat(nepMatch[1].replace(/,/g, ''));
        if (!isNaN(val) && val > 0) res.effective_offer_price = val;
      }
    }

    // Flipkart DOM patterns: Modern Nx9bqj and legacy _30jeq3
    const flipkartPriceMatch = htmlChunk.match(/class=["'][^"']*?(?:Nx9bqj|_30jeq3)[^"']*?["'][^>]*>₹?([\d,]+)/i);
    if (flipkartPriceMatch && !res.price) {
      const val = parseFloat(flipkartPriceMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0) res.price = val;
    }
    const flipkartMrpMatch = htmlChunk.match(/class=["'][^"']*?(?:yRaY8j|_3I9_wc)[^"']*?["'][^>]*>₹?([\d,]+)/i);
    if (flipkartMrpMatch && !res.mrp) {
      const val = parseFloat(flipkartMrpMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0) res.mrp = val;
    }

    // 3. Amazon India patterns:
    const amazonPriceMatch = htmlChunk.match(/<span\s+class=["'][^"']*?a-price-whole[^"']*?["'][^>]*>([\d,]+)<\/span>/i) ||
                             htmlChunk.match(/<span\s+class=["'][^"']*?a-offscreen[^"']*?["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i) ||
                             htmlChunk.match(/class=["'][^"']*?apexPriceToPay[^"']*?["'][^>]*>[\s\S]*?₹?([\d,]+(?:\.\d+)?)/i);
    if (amazonPriceMatch && !res.price) {
      const val = parseFloat(amazonPriceMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0) res.price = val;
    }
    const amazonMrpMatch = htmlChunk.match(/class=["'][^"']*?a-text-price[^"']*?["'][^>]*>[\s\S]*?<span\s+class=["'][^"']*?a-offscreen[^"']*?["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i) ||
                           htmlChunk.match(/class=["'][^"']*?basisPrice[^"']*?["'][^>]*>[\s\S]*?<span\s+class=["'][^"']*?a-offscreen[^"']*?["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i);
    if (amazonMrpMatch && !res.mrp) {
      const val = parseFloat(amazonMrpMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0) res.mrp = val;
    }

    // Myntra Price & MRP
    const myntraPriceMatch = htmlChunk.match(/class=["'][^"']*?pdp-price[^"']*?["'][^>]*>(?:<strong[^>]*>)?\s*₹?\s*([\d,]+)/i);
    if (myntraPriceMatch && !res.price) {
      const val = parseFloat(myntraPriceMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0) res.price = val;
    }
    const myntraMrpMatch = htmlChunk.match(/class=["'][^"']*?pdp-mrp[^"']*?["'][^>]*>(?:<s[^>]*>)?\s*₹?\s*([\d,]+)/i);
    if (myntraMrpMatch && !res.mrp) {
      const val = parseFloat(myntraMrpMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0) res.mrp = val;
    }

    // AJIO Price & MRP
    const ajioPriceMatch = htmlChunk.match(/class=["'][^"']*?prod-sp[^"']*?["'][^>]*>\s*₹?\s*([\d,]+)/i);
    if (ajioPriceMatch && !res.price) {
      const val = parseFloat(ajioPriceMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0) res.price = val;
    }
    const ajioMrpMatch = htmlChunk.match(/class=["'][^"']*?prod-cp[^"']*?["'][^>]*>\s*₹?\s*([\d,]+)/i);
    if (ajioMrpMatch && !res.mrp) {
      const val = parseFloat(ajioMrpMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0) res.mrp = val;
    }

    // 4. Decathlon Price Patterns:
    // Decathlon displays: ₹2,499 MRP ₹3,399, or .selling-price and .cross-price
    const decathlonPriceMatch = htmlChunk.match(/class=["'][^"']*?(?:selling-price|pdp-price)[^"']*?["'][^>]*>₹?\s*([\d,]+)/i) ||
                                htmlChunk.match(/₹\s*([\d,]+)\s*(?:<[^>]+>\s*)*MRP\s*₹\s*([\d,]+)/i) ||
                                htmlChunk.match(/class=["'][^"']*?price[^"']*?["'][^>]*>₹\s*([\d,]+)/i);
    if (decathlonPriceMatch && !res.price) {
      const val = parseFloat(decathlonPriceMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val >= 50) res.price = val;
      if (decathlonPriceMatch[2] && !res.mrp) {
        const mrpVal = parseFloat(decathlonPriceMatch[2].replace(/,/g, ''));
        if (!isNaN(mrpVal) && mrpVal >= val) res.mrp = mrpVal;
      }
    }
    const decathlonMrpMatch = htmlChunk.match(/class=["'][^"']*?(?:cross-price|strike-price)[^"']*?["'][^>]*>₹?\s*([\d,]+)/i) ||
                              htmlChunk.match(/data-testid=["']mrp["'][^>]*>₹?\s*([\d,]+)/i);
    if (decathlonMrpMatch && !res.mrp) {
      const mrpVal = parseFloat(decathlonMrpMatch[1].replace(/,/g, ''));
      if (!isNaN(mrpVal) && mrpVal >= 50) res.mrp = mrpVal;
    }

    // 5. Croma Price Patterns (cp-price, new-price, final-price)
    const cromaPriceMatch = htmlChunk.match(/class=["'][^"']*?(?:cp-price|new-price|final-price)[^"']*?["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i);
    if (cromaPriceMatch && !res.price) {
      const val = parseFloat(cromaPriceMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val >= 50) res.price = val;
    }
    const cromaMrpMatch = htmlChunk.match(/class=["'][^"']*?(?:old-price|strike|mrp)[^"']*?["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i);
    if (cromaMrpMatch && !res.mrp) {
      const val = parseFloat(cromaMrpMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val >= 50) res.mrp = val;
    }

    // 6. Adidas Price Patterns (gl-price-item)
    const adidasPriceMatch = htmlChunk.match(/class=["'][^"']*?gl-price-item--sale[^"']*?["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i) ||
                             htmlChunk.match(/class=["'][^"']*?gl-price-item[^"']*?["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i);
    if (adidasPriceMatch && !res.price) {
      const val = parseFloat(adidasPriceMatch[1].replace(/,/g, ''));
      if (!isNaN(val) && val >= 50) res.price = val;
    }

    // 7. Generic Semantic MRP / Strike Price Fallback across all retailers
    if (!res.mrp) {
      const genericMrpMatch = htmlChunk.match(/(?:MRP|Original\s*Price|Regular\s*Price|strike)[\s\S]{0,30}?₹\s*([\d,]+(?:\.\d+)?)/i) ||
                              htmlChunk.match(/MRP\s*[:\-]?\s*₹?\s*([\d,]+(?:\.\d+)?)/i);
      if (genericMrpMatch) {
        const val = parseFloat(genericMrpMatch[1].replace(/,/g, ''));
        if (!isNaN(val) && val >= (res.price || 50) && val <= 1000000) res.mrp = val;
      }
    }

    // 7. Generic Visible Price with Rupee Symbol
    // Exclude EMI: (EMI, /month, /mo, per month) and delivery
    if (!res.price) {
      const lines = htmlChunk.split(/[\r\n]+/);
      for (const line of lines) {
        if (/emi|month|\/mo|delivery|shipping|save\s*₹|discount/i.test(line)) continue;
        const rupeeMatch = line.match(/(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d+)?)/i);
        if (rupeeMatch) {
          const val = parseFloat(rupeeMatch[1].replace(/,/g, ''));
          if (!isNaN(val) && val >= 99 && val <= 500000) {
            res.price = val;
            break;
          }
        }
      }
    }

    return res;
  }

  /**
   * Layer 5: Extracts real customer reviews directly from semantic HTML DOM elements,
   * review cards, and consumer feedback containers across Indian e-commerce platforms.
   */
  public parseDomReviews(htmlChunk: string, marketplace?: string): Array<{
    review_text: string;
    review_title?: string;
    rating?: number;
    reviewer_name?: string;
    date?: string;
    verified_purchase?: boolean;
    source_marketplace?: string;
  }> {
    const reviews: Array<{
      review_text: string;
      review_title?: string;
      rating?: number;
      reviewer_name?: string;
      date?: string;
      verified_purchase?: boolean;
      source_marketplace?: string;
    }> = [];
    const seenTexts = new Set<string>();

    const addReview = (
      text: string,
      rating?: number,
      reviewer?: string,
      date?: string,
      title?: string,
      verified?: boolean
    ) => {
      if (!text || typeof text !== 'string') return;
      const clean = text
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();

      if (clean.length >= 4 && clean.length <= 2500 && !seenTexts.has(clean.toLowerCase())) {
        if (/^(read more|verified purchase|certified buyer|helpful|report abuse|view all|size:|color:|colour:)/i.test(clean)) return;
        seenTexts.add(clean.toLowerCase());
        reviews.push({
          review_text: clean,
          review_title: title ? title.trim() : undefined,
          rating: typeof rating === 'number' && !isNaN(rating) && rating >= 1 && rating <= 5 ? rating : undefined,
          reviewer_name: reviewer ? reviewer.trim() : undefined,
          date: date ? date.trim() : undefined,
          verified_purchase: verified ?? true,
          source_marketplace: marketplace,
        });
      }
    };

    // 1. Amazon: split by data-hook="review" or review container
    const amazonBlocks = htmlChunk.split(/data-hook=["']review["']|<div[^>]+id=["']customer_review-[^"']+["']/i);
    if (amazonBlocks.length > 1) {
      for (let i = 1; i < amazonBlocks.length; i++) {
        const block = amazonBlocks[i].slice(0, 4500);
        const starMatch = block.match(/data-hook=["']review-star-rating["'][^>]*>[\s\S]*?<span[^>]*>([\d\.]+)/i) ||
                          block.match(/class=["'][^"']*?a-star-(\d)[^"']*?["']/i) ||
                          block.match(/<i[^>]*?class=["'][^"']*?a-icon-star[^"']*?["'][^>]*><span[^>]*>([\d\.]+)/i);
        const authorMatch = block.match(/class=["'][^"']*?a-profile-name[^"']*?["'][^>]*>([^<]+)<\/span>/i);
        const dateMatch = block.match(/data-hook=["']review-date["'][^>]*>([^<]+)<\/span>/i);
        const titleMatch = block.match(/data-hook=["']reviewTitle["'][^>]*>([^<]+)<\/h5>/i) ||
                           block.match(/data-hook=["']review-title["'][^>]*>(?:<span[^>]*>)?([^<]+)<\/(?:span|h5)>/i);
        const bodyMatch = block.match(/data-hook=["']review-collapsed["'][^>]*>([\s\S]*?)<\/span>/i) ||
                          block.match(/data-hook=["']reviewRichContentContainer["'][^>]*>([\s\S]*?)<\/div>/i) ||
                          block.match(/data-hook=["']review-body["'][^>]*>([\s\S]*?)<\/span>/i) ||
                          block.match(/data-hook=["']reviewText["'][^>]*>([\s\S]*?)<\/div>/i) ||
                          block.match(/class=["'][^"']*?review-text-content[^"']*?["'][^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);

        let rTitle = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, '').trim() : '';
        if (rTitle.toLowerCase().includes('reviewed in') || rTitle.toLowerCase().includes('stars')) {
          rTitle = '';
        }
        let rBody = bodyMatch ? bodyMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
        const fullText = rBody || rTitle;
        const ratingVal = starMatch ? parseFloat(starMatch[1]) : 5.0;
        const isVerified = Boolean(block.match(/data-hook=["']avp-badge["']/i)) || /verified purchase/i.test(block);
        addReview(fullText, ratingVal, authorMatch?.[1]?.trim(), dateMatch?.[1]?.trim(), rTitle || undefined, isVerified);
      }
    }

    // 2. Flipkart: _27M-vq / _2wzgFH / ZmyHeo / EPCmJX
    const flipkartBlocks = htmlChunk.split(/<div[^>]*?class=["'][^"']*?(?:_27M-vq|_2wzgFH|EPCmJX|col\s+_2wzgFH)[^"']*?["']/i);
    if (flipkartBlocks.length > 1) {
      for (let i = 1; i < flipkartBlocks.length; i++) {
        const block = flipkartBlocks[i].slice(0, 4500);
        const textMatch = block.match(/class=["'][^"']*?ZmyHeo[^"']*?["'][^>]*>[\s\S]*?<div>(?:<div[^>]*>)?([\s\S]*?)(?:<\/div>)?<\/div>/i) ||
                          block.match(/class=["'][^"']*?ZmyHeo[^"']*?["'][^>]*>([\s\S]*?)<\/div>/i);
        const titleMatch = block.match(/class=["'][^"']*?(?:_2-N8zT|p\s+_2-N8zT)[^"']*?["'][^>]*>([^<]+)<\/p>/i);
        const ratingMatch = block.match(/class=["'][^"']*?(?:X5LH0c|_3LWZlK|XQDdHH)[^"']*?["'][^>]*>([\d\.]+)/i);
        const authorMatch = block.match(/class=["'][^"']*?_2sc7ZR[^"']*?["'][^>]*>([^<]+)<\/p>/i);
        const dateMatch = block.match(/class=["'][^"']*?_2sc7ZR[^"']*?["'][^>]*>[^<]+<\/p>[\s\S]*?<p[^>]*>([^<]+)<\/p>/i);
        const isVerified = /certified buyer/i.test(block);

        if (textMatch && textMatch[1]) {
          const ratingVal = ratingMatch ? parseFloat(ratingMatch[1]) : undefined;
          addReview(textMatch[1], ratingVal, authorMatch?.[1], dateMatch?.[1], titleMatch?.[1], isVerified);
        }
      }
    }

    // 3. Myntra: user-review-reviewTextWrapper / user-review-main
    const myntraBlocks = htmlChunk.split(/<div[^>]*?class=["'][^"']*?(?:user-review-main|detailed-reviews-userReviewsContainer)[^"']*?["']/i);
    if (myntraBlocks.length > 1) {
      for (let i = 1; i < myntraBlocks.length; i++) {
        const block = myntraBlocks[i].slice(0, 4500);
        const textMatch = block.match(/class=["'][^"']*?user-review-reviewTextWrapper[^"']*?["'][^>]*>([\s\S]*?)<\/div>/i);
        const ratingMatch = block.match(/class=["'][^"']*?user-review-starRating[^"']*?["'][^>]*>([\d\.]+)/i);
        const authorMatch = block.match(/class=["'][^"']*?user-review-left[^"']*?["'][^>]*><span[^>]*>([^<]+)<\/span>/i);
        const isVerified = /verified/i.test(block);
        if (textMatch && textMatch[1]) {
          addReview(textMatch[1], ratingMatch ? parseFloat(ratingMatch[1]) : undefined, authorMatch?.[1], undefined, undefined, isVerified);
        }
      }
    }

    // 4. AJIO: review-description / customer-review-body / prod-review-text / reviewBlock
    const ajioBlocks = htmlChunk.split(/<div[^>]*?class=["'][^"']*?(?:review-card|customer-review|reviewBlock)[^"']*?["']/i);
    if (ajioBlocks.length > 1) {
      for (let i = 1; i < ajioBlocks.length; i++) {
        const block = ajioBlocks[i].slice(0, 4500);
        const textMatch = block.match(/class=["'][^"']*?(?:review-description|customer-review-body|prod-review-text)[^"']*?["'][^>]*>([\s\S]*?)<\/div>/i);
        const titleMatch = block.match(/class=["'][^"']*?review-title[^"']*?["'][^>]*>([\s\S]*?)<\/div>/i);
        const ratingMatch = block.match(/class=["'][^"']*?(?:star|rating)[^"']*?["'][^>]*>([\d\.]+)/i);
        const authorMatch = block.match(/class=["'][^"']*?(?:reviewer-name|customer-name|author)[^"']*?["'][^>]*>([\s\S]*?)<\/div>/i);
        const isVerified = /verified/i.test(block);
        if (textMatch && textMatch[1]) {
          addReview(textMatch[1], ratingMatch ? parseFloat(ratingMatch[1]) : undefined, authorMatch?.[1], undefined, titleMatch?.[1], isVerified);
        }
      }
    }

    // 5. Croma: cp-review-item / review-desc / review-comment
    const cromaBlocks = htmlChunk.split(/<div[^>]*?class=["'][^"']*?(?:cp-review-item|review-item|reviewCard)[^"']*?["']/i);
    if (cromaBlocks.length > 1) {
      for (let i = 1; i < cromaBlocks.length; i++) {
        const block = cromaBlocks[i].slice(0, 4500);
        const textMatch = block.match(/class=["'][^"']*?(?:review-desc|review-comment|review-text)[^"']*?["'][^>]*>([\s\S]*?)<\/div>/i);
        const titleMatch = block.match(/class=["'][^"']*?review-title[^"']*?["'][^>]*>([\s\S]*?)<\/div>/i);
        const ratingMatch = block.match(/class=["'][^"']*?(?:rating-star|rating-value)[^"']*?["'][^>]*>([\d\.]+)/i);
        const authorMatch = block.match(/class=["'][^"']*?(?:user-name|reviewer-name)[^"']*?["'][^>]*>([\s\S]*?)<\/div>/i);
        const isVerified = /verified/i.test(block);
        if (textMatch && textMatch[1]) {
          addReview(textMatch[1], ratingMatch ? parseFloat(ratingMatch[1]) : undefined, authorMatch?.[1], undefined, titleMatch?.[1], isVerified);
        }
      }
    }

    // 6. Decathlon / BazaarVoice / Generic review cards
    const decathlonBlocks = htmlChunk.split(/<div[^>]*?class=["'][^"']*?(?:review__item|bv-content-item|review-card)[^"']*?["']/i);
    if (decathlonBlocks.length > 1) {
      for (let i = 1; i < decathlonBlocks.length; i++) {
        const block = decathlonBlocks[i].slice(0, 4500);
        const textMatch = block.match(/class=["'][^"']*?(?:bv-content-summary-body-text|review__item-body|review-comment|customer-review-text)[^"']*?["'][^>]*>([\s\S]*?)<\/(?:div|p|span)>/i);
        const titleMatch = block.match(/class=["'][^"']*?(?:bv-content-title|review-title)[^"']*?["'][^>]*>([\s\S]*?)<\/(?:div|p|span)>/i);
        const ratingMatch = block.match(/class=["'][^"']*?bv-rating-ratio[^"']*?["'][^>]*>([\d\.]+)/i);
        const authorMatch = block.match(/class=["'][^"']*?(?:bv-author|reviewer-name)[^"']*?["'][^>]*>([\s\S]*?)<\/(?:div|p|span)>/i);
        const dateMatch = block.match(/class=["'][^"']*?(?:bv-content-datetime|review-date)[^"']*?["'][^>]*>([\s\S]*?)<\/(?:div|p|span)>/i);
        const isVerified = /verified|certified/i.test(block);
        if (textMatch && textMatch[1]) {
          addReview(textMatch[1], ratingMatch ? parseFloat(ratingMatch[1]) : undefined, authorMatch?.[1], dateMatch?.[1], titleMatch?.[1], isVerified);
        }
      }
    }

    // 7. Generic itemprop="review" or itemprop="reviewBody"
    const itempropMatches = htmlChunk.match(/itemprop=["']reviewBody["'][^>]*>([\s\S]*?)<\/(?:div|span|p)>/gi) || [];
    for (const m of itempropMatches) {
      const textContent = m.replace(/^<[^>]+>/, '').replace(/<\/[^>]+>$/, '');
      addReview(textContent);
    }

    return reviews.slice(0, 25);
  }
}

export const urlRetriever = new UrlRetrieverService();
export const urlRetrieverService = urlRetriever;
