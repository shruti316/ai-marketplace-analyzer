import { URL } from 'node:url';
import { AppError } from '../../middleware/errorHandler';
import {
  adapterRegistry,
  ExtractedProductData,
  FieldProvenance,
  PriceEvidenceItem,
  PriceVerificationStatus,
  PriceType,
  ValidatedPriceItem,
} from './marketplace_adapters';

/**
 * Produces a canonical asset key for marketplace CDN image URLs by stripping resize/crop tokens
 * (e.g. Amazon `._SX679_`, `._SY695_`, Flipkart `/image/128/128/`, query params) so duplicate resolution variants map identically.
 */
export function canonicalImageAssetKey(rawUrl: string): string {
  const clean = (rawUrl || '').trim().replace(/&amp;/g, '&');
  if (!clean) return '';
  try {
    const u = new URL(clean);
    let pathKey = u.pathname
      .replace(/\._[^/.]+_\./gi, '.')
      .replace(/\._[A-Z0-9_,]+_(?=\.[a-z0-9]+$)/gi, '')
      .replace(/\/image\/\d+\/\d+\//gi, '/image/SIZE/')
      .replace(/\/w_\d+(?:,[a-z_]+\d+)*\//gi, '/w_SIZE/');
    return `${u.hostname.toLowerCase()}${pathKey}`;
  } catch {
    return clean.split('?')[0].replace(/\._[^/.]+_\./gi, '.').toLowerCase();
  }
}

export interface ReviewImageRecord {
  image_url: string;
  source: string;
  rating?: number | null;
  review_snippet?: string | null;
  verified_purchase?: boolean | null;
}

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&ndash;|&mdash;/gi, '-')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = parseInt(num, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : '';
    });
}

/**
 * Safely extracts a balanced `{ ... }` JSON/object payload starting after `anchorRe`,
 * tracking string literals and escape sequences so nested `};` inside strings or sub-objects
 * never truncates the state payload (critical for Flipkart __INITIAL_STATE__ and Croma __INITIAL_DATA__).
 */
export function extractBalancedJsonObject(html: string, anchorRe: RegExp): any | null {
  const match = anchorRe.exec(html);
  if (!match) return null;

  let i = match.index + match[0].length;
  while (i < html.length && html[i] !== '{') {
    if (html[i] === '<') return null; // Hit HTML tag before object start
    i++;
  }
  if (i >= html.length || html[i] !== '{') return null;

  const start = i;
  let depth = 0;
  let inString = false;
  let stringQuote = '';
  let escaped = false;

  for (; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === stringQuote) {
        inString = false;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      stringQuote = ch;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const rawSlice = html.slice(start, i + 1);
        try {
          return JSON.parse(rawSlice);
        } catch {
          // Handle Croma / JS-serialized `: undefined` properties safely
          const sanitized = rawSlice
            .replace(/(":\s*|:\s*|,\s*|\[\s*)undefined(?=\s*[,}\]])/g, '$1null')
            .replace(/[\u0000-\u001F]+/g, (c) => (c === '\t' || c === '\r' || c === '\n' ? ' ' : ''));
          try {
            return JSON.parse(sanitized);
          } catch {
            return null;
          }
        }
      }
    }
  }
  return null;
}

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
   * Follows up to 5 HTTP redirects safely with SSRF validation on every hop
   * (supports amzn.in, amzn.to, fkrt.it, dl.flipkart.com, myntr.in, bit.ly, and canonical redirects).
   */
  private async safeFetchPageHtml(initialUrl: URL, timeoutMs = 7500): Promise<{
    ok: boolean;
    status: number;
    finalUrl: URL;
    text: string;
    wasBlocked: boolean;
    blockReason: string;
  } | null> {
    let currentUrl = initialUrl;
    const headers: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-IN,en-US;q=0.9,en;q=0.8',
      'Upgrade-Insecure-Requests': '1',
    };

    for (let hop = 0; hop <= 5; hop++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      let response: Response | null = null;
      try {
        response = await fetch(currentUrl.toString(), {
          method: 'GET',
          headers,
          redirect: 'manual',
          signal: controller.signal,
        });
      } catch {
        clearTimeout(timeout);
        return null;
      }
      clearTimeout(timeout);

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === 5) {
          break;
        }
        try {
          const resolvedNext = new URL(location, currentUrl).toString();
          currentUrl = this.validateAndNormalizeUrl(resolvedNext);
          continue;
        } catch (err: any) {
          if (err instanceof AppError) throw err;
          return null;
        }
      }

      if (!response.ok) {
        const isChallengeStatus = response.status === 403 || response.status === 503 || response.status === 429;
        return {
          ok: false,
          status: response.status,
          finalUrl: currentUrl,
          text: '',
          wasBlocked: isChallengeStatus,
          blockReason: isChallengeStatus ? `HTTP ${response.status} Anti-Bot Gate` : `HTTP ${response.status}`,
        };
      }

      const text = await response.text();
      const blockCheck = this.detectWafOrChallenge(text, currentUrl);
      return {
        ok: true,
        status: response.status,
        finalUrl: currentUrl,
        text,
        wasBlocked: blockCheck.blocked,
        blockReason: blockCheck.reason,
      };
    }

    return null;
  }

  /**
   * Accurate WAF / CAPTCHA / Interstitial detector.
   * Never marks valid large SSR bundles (e.g. Myntra 450KB HTML with window.__myx / JSON-LD)
   * as blocked merely because a bundled JS script contains substrings like "captcha".
   */
  public detectWafOrChallenge(text: string, url: URL): { blocked: boolean; reason: string } {
    if (!text || text.trim().length < 200) {
      return { blocked: true, reason: 'Empty or truncated server response' };
    }

    const hostLower = url.hostname.toLowerCase();
    const titleMatch = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = decodeHtmlEntities(titleMatch?.[1] || '').trim().toLowerCase();

    const hasStructuredPayload =
      text.includes('application/ld+json') ||
      text.includes('window.__myx') ||
      text.includes('window.__INITIAL_STATE__') ||
      text.includes('window.__INITIAL_DATA__') ||
      text.includes('window.__PRELOADED_STATE__') ||
      text.includes('__NEXT_DATA__') ||
      text.includes('id="productTitle"') ||
      text.includes("id='productTitle'");

    const isChallengeTitle =
      /^(?:robot check|attention required!?\s*\|\s*cloudflare|access denied|just a moment|security check|are you human|pardon our interruption)/i.test(pageTitle) ||
      pageTitle.includes('amazon.in captcha');

    if (isChallengeTitle) {
      return { blocked: true, reason: `Anti-bot challenge title detected ("${pageTitle.slice(0, 60)}")` };
    }

    if (hostLower.includes('amazon.') && text.length < 25000 && !text.includes('id="productTitle"') && !text.includes("id='productTitle'") && !text.includes('dp-container')) {
      return { blocked: true, reason: 'Amazon Anti-Bot JS Challenge Interstitial' };
    }

    if (hostLower.includes('flipkart.') && text.length < 15000 && !text.includes('__INITIAL_STATE__') && !text.includes('application/ld+json') && !text.includes('Nx9bqj')) {
      return { blocked: true, reason: 'Flipkart Access Challenge Interstitial' };
    }

    if (!hasStructuredPayload && text.length < 40000) {
      const visibleText = text
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (/(?:Attention Required!\s*\|\s*Cloudflare|Robot Check|Are you a robot|Verify you are human|Access Denied|You don't have permission to access|Sign in to continue|enable JavaScript and cookies to continue)/i.test(visibleText)) {
        return { blocked: true, reason: 'Cloudflare / WAF / CAPTCHA Challenge' };
      }
    }

    return { blocked: false, reason: '' };
  }

  /**
   * Layered product metadata and price extraction pipeline:
   * Layer 0: Safe Redirect & Shortlink Resolution (amzn.in, fkrt.it, myntr.in)
   * Layer 1: JSON-LD Structured Data (<script type="application/ld+json">)
   * Layer 2: Embedded Application State (__NEXT_DATA__, __myx, __INITIAL_STATE__, __INITIAL_DATA__, __PRELOADED_STATE__)
   * Layer 3: Open Graph and Product Meta Tags
   * Layer 4: Scoped Semantic DOM & Retailer Containers (never scans unrelated page filters)
   * Layer 5: DOM Customer Reviews & Marketplace Public Review APIs
   */
  async retrieveAndExtract(rawUrl: string): Promise<ExtractedProductData> {
    const initialUrl = this.validateAndNormalizeUrl(rawUrl);
    let activeUrl = initialUrl;
    let adapter = adapterRegistry.getAdapter(initialUrl);

    // Initial deterministic baseline extraction from adapter slug
    let slugData = adapter.extractFromSlug(initialUrl);
    const urlPriceData = this.extractPriceFromUrl(initialUrl);
    let wasBlocked = false;
    let blockReason = '';

    try {
      const fetchOutcome = await this.safeFetchPageHtml(initialUrl);

      if (fetchOutcome) {
        if (fetchOutcome.finalUrl.toString() !== initialUrl.toString()) {
          activeUrl = fetchOutcome.finalUrl;
          adapter = adapterRegistry.getAdapter(activeUrl);
          slugData = adapter.extractFromSlug(activeUrl);
        }

        if (fetchOutcome.wasBlocked) {
          wasBlocked = true;
          blockReason = fetchOutcome.blockReason;
        } else if (fetchOutcome.ok && fetchOutcome.text) {
          const htmlChunk = fetchOutcome.text;
          const isSoftNotFound = /<title[^>]*>\s*(?:404\b|page not found\b|product not found\b)/i.test(htmlChunk);
          const finalUrl = activeUrl.toString();
          const canonicalMatch = htmlChunk.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
          const rawCanonical = canonicalMatch?.[1] || finalUrl;
          const canonicalUrl = rawCanonical.startsWith('http') ? rawCanonical : new URL(rawCanonical, activeUrl).toString();

          // Layer 1: JSON-LD Structured Data
          const jsonLdData = this.parseJsonLd(htmlChunk);

          // Layer 2: Embedded Page State (__NEXT_DATA__, __myx, __INITIAL_STATE__, __INITIAL_DATA__, __PRELOADED_STATE__)
          const embeddedStateData = this.parseEmbeddedState(htmlChunk, activeUrl.hostname);

          // Layer 3: Open Graph and Meta Tags
          const metaTags = this.parseMetaTags(htmlChunk);
          const metaData = adapter.extractFromMetadata(activeUrl, metaTags);

          // Layer 4: Scoped DOM Prices & Availability & Marketplace Product Details (Breadcrumbs, Seller, Specs, Written Count)
          const domPriceData = this.parseDomPrices(htmlChunk, activeUrl.hostname);
          const domDetails = this.parseDomProductDetails(htmlChunk, activeUrl.hostname);

          // Layer 5: DOM-based Customer Review Extraction
          const domReviews = this.parseDomReviews(htmlChunk, adapter.platformName);

        // ===============================================================
        // LAYERED WATERFALL & PRICE CONFLICT RESOLUTION
        // ===============================================================
        const resolvedAvailability = isSoftNotFound
          ? 'OUT_OF_STOCK'
          : (domPriceData.unavailable ? 'OUT_OF_STOCK' : undefined) ||
            embeddedStateData.availability ||
            domDetails.availability ||
            jsonLdData.availability ||
            'UNKNOWN';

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

        // Waterfall priority: JSON-LD -> Embedded State -> Meta Tags -> Scoped DOM -> URL Query -> Slug
        if (jsonLdData.price !== undefined && jsonLdData.price > 0) {
          resolvedPrice = jsonLdData.price;
          resolvedMrp = jsonLdData.mrp || null;
          priceExtractionSource = 'JSON_LD';
          priceConfidence = 0.98;
          if (verificationStatus !== 'CONFLICTING_SOURCES') {
            verificationStatus = 'VERIFIED';
          }
        } else if (embeddedStateData.price !== undefined && embeddedStateData.price > 0) {
          resolvedPrice = embeddedStateData.price;
          resolvedMrp = embeddedStateData.mrp || null;
          priceExtractionSource = 'EMBEDDED_STATE';
          priceConfidence = 0.97;
          if (verificationStatus !== 'CONFLICTING_SOURCES') {
            verificationStatus = 'VERIFIED';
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

        if (!resolvedOfferPrice && domPriceData.effective_offer_price) {
          resolvedOfferPrice = domPriceData.effective_offer_price;
        }

        // Title resolution: Structured data -> Embedded state -> Clean meta -> Slug
        let resolvedTitle = slugData.title;
        let titleSource = 'SLUG_DERIVED';
        if (jsonLdData.title && jsonLdData.title.length > 3 && !isJunkBotBlockTitle(jsonLdData.title)) {
          resolvedTitle = jsonLdData.title;
          titleSource = 'JSON_LD';
        } else if (embeddedStateData.title && embeddedStateData.title.length > 3 && !isJunkBotBlockTitle(embeddedStateData.title)) {
          resolvedTitle = embeddedStateData.title;
          titleSource = 'EMBEDDED_STATE';
        } else if (metaData.title && metaData.title.length > 3 && !isJunkBotBlockTitle(metaData.title)) {
          resolvedTitle = metaData.title;
          titleSource = 'OPEN_GRAPH_META';
        } else if (slugData.title && !isJunkBotBlockTitle(slugData.title)) {
          resolvedTitle = slugData.title;
        } else {
          resolvedTitle = 'Marketplace Product Listing';
        }

        // Brand resolution
        let resolvedBrand = jsonLdData.brand || embeddedStateData.brand || domDetails.brand || metaTags['og:brand'] || metaTags['product:brand'] || slugData.brand;
        const MARKETPLACE_NAMES = /^(?:amazon(?:\.in)?|flipkart|myntra|ajio|meesho|croma|nykaa|tatacliq|generic)$/i;
        if (!resolvedBrand || MARKETPLACE_NAMES.test(resolvedBrand.trim())) {
          const titleBrandMatch = resolvedTitle.match(/^(boAt|Noise|Apple|Samsung|OnePlus|Titan|Sonata|Fastrack|Realme|Sony|JBL|Puma|Nike|Adidas|Bata|Red Tape|Casio|Dell|HP|Lenovo|Asus|LG|Nothing|Kielz|Klaur|Boult|Zebronics|Fire-Boltt|TAG Heuer|Roadster)\b/i);
          if (titleBrandMatch) {
            resolvedBrand = titleBrandMatch[1];
          } else if (domDetails.brand && !MARKETPLACE_NAMES.test(domDetails.brand)) {
            resolvedBrand = domDetails.brand;
          } else if (slugData.brand && !MARKETPLACE_NAMES.test(slugData.brand)) {
            resolvedBrand = slugData.brand;
          }
        }

        // Category & Description resolution (Embedded State -> JSON-LD -> DOM Breadcrumbs -> Slug)
        const resolvedCategory = embeddedStateData.category || jsonLdData.category || domDetails.category || slugData.category;
        const resolvedDescription =
          jsonLdData.description ||
          embeddedStateData.description ||
          domDetails.description ||
          (metaTags['description'] && metaTags['description'].length > 20 ? metaTags['description'] : undefined) ||
          (metaTags['og:description'] && metaTags['og:description'].length > 15 ? metaTags['og:description'] : undefined);
        const specModelVal =
          domDetails.specs?.['Model number'] ||
          domDetails.specs?.['Item model number'] ||
          domDetails.specs?.['Model Number'] ||
          domDetails.specs?.['Model Name'] ||
          domDetails.specs?.['Part Number'] ||
          domDetails.specs?.['Style Code'] ||
          embeddedStateData.specs?.['Model Number'] ||
          embeddedStateData.specs?.['Model Name'];
        const resolvedModel = jsonLdData.model || embeddedStateData.model || specModelVal || slugData.model;
        const resolvedSku = jsonLdData.sku || slugData.sku_or_asin;
        const resolvedVariants = embeddedStateData.variants || jsonLdData.variants;

        // Image & Gallery extraction (Workstream A: multi-image packaging discovery)
        let domImage: string | null = null;
        const amazonImgMatch = htmlChunk.match(/id=["']landingImage["'][^>]*?data-a-dynamic-image="\{&quot;([^&]+)&quot;/i) ||
                               htmlChunk.match(/id=["']landingImage["'][^>]*?src=["']([^"']+)["']/i) ||
                               htmlChunk.match(/data-old-hires=["']([^"']+)["']/i);
        if (amazonImgMatch) domImage = decodeHtmlEntities(amazonImgMatch[1]);
        if (!domImage) {
          const fkImgMatch = htmlChunk.match(/<img[^>]*?class=["'][^"']*?(?:_396cs4|_2r_T1I|DByuf4)[^"']*?["'][^>]*?src=["']([^"']+)["']/i);
          if (fkImgMatch) domImage = fkImgMatch[1];
        }

        const resolvedImage = jsonLdData.image || embeddedStateData.image || domImage || metaData.main_image_url || slugData.main_image_url;

        // Collect unique high-res gallery images (up to 6+ distinct assets) prioritizing full-size over resized CDN variants
        const galleryKeyMap = new Map<string, string>();
        const addGalleryCandidate = (rawUrl?: string | null) => {
          if (!rawUrl || galleryKeyMap.size >= 10) return;
          const clean = decodeHtmlEntities(String(rawUrl)).trim();
          if (!/^https?:\/\//i.test(clean)) return;
          const lower = clean.toLowerCase();
          if (lower.includes('sprite') || lower.includes('icon') || lower.includes('avatar') || lower.includes('.svg') || lower.includes('transparent-pixel')) return;
          const upgraded = clean
            .replace(/\._(?:SX|SY|UX|UY|AC_US|AC_UL|AC_SR|SS)\d+[^.]*\./gi, '._SL1500_.')
            .replace(/\/image\/\d+\/\d+\//, '/image/832/832/');
          const key = canonicalImageAssetKey(upgraded);
          if (!key) return;
          const existing = galleryKeyMap.get(key);
          if (!existing || upgraded.includes('SL1500') || upgraded.includes('hiRes') || (!existing.includes('832') && upgraded.includes('832'))) {
            galleryKeyMap.set(key, upgraded);
          }
        };

        for (const ji of (jsonLdData.images || [])) addGalleryCandidate(ji);
        for (const ei of (embeddedStateData.images || [])) addGalleryCandidate(ei);
        for (const m of htmlChunk.matchAll(/"hiRes"\s*:\s*"(https:\/\/[^"]+)"/g)) addGalleryCandidate(m[1]);
        for (const m of htmlChunk.matchAll(/"large"\s*:\s*"(https:\/\/[^"]+)"/g)) addGalleryCandidate(m[1]);
        for (const m of htmlChunk.matchAll(/<img[^>]*?class=["'][^"']*?(?:_0DkuPH|q6DClP|DByuf4)[^"']*?["'][^>]*?src=["'](https:\/\/[^"']+)["']/g)) {
          addGalleryCandidate(m[1]);
        }
        addGalleryCandidate(resolvedImage);
        for (const si of (slugData.gallery_images || [])) addGalleryCandidate(si);
        const resolvedGallery = Array.from(galleryKeyMap.values()).slice(0, 6);
        const listingExcludeKeys = new Set<string>(Array.from(galleryKeyMap.keys()));
        if (resolvedImage) {
          const rk = canonicalImageAssetKey(resolvedImage);
          if (rk) listingExcludeKeys.add(rk);
        }

        // Real specifications only (embedded state + DOM tables + canonical conflict note — never invented)
        const resolvedSpecs: Record<string, string> = {
          ...(domDetails.specs || {}),
          ...(embeddedStateData.specs || {}),
        };
        if (canonicalUrl && canonicalUrl !== activeUrl.toString()) {
          resolvedSpecs['Canonical Listing URL'] = canonicalUrl;
        }
        let slugIdentityConflict: string | undefined = undefined;
        const inputSlugLower = activeUrl.pathname.toLowerCase();
        const canonicalLower = `${canonicalUrl} ${resolvedTitle}`.toLowerCase();
        const slugHasMen = /(?:^|[-_/])men(?:s|'s)?(?:[-_/]|$)/.test(inputSlugLower) && !/(?:^|[-_/])women(?:s|'s)?(?:[-_/]|$)/.test(inputSlugLower);
        const canonicalHasWomen = /\bwomen(?:'?s)?\b/.test(canonicalLower) && !/\bmen(?:'?s)?\b/.test(canonicalLower);
        const slugHasWomen = /(?:^|[-_/])women(?:s|'s)?(?:[-_/]|$)/.test(inputSlugLower);
        const canonicalHasMen = /\bmen(?:'?s)?\b/.test(canonicalLower) && !/\bwomen(?:'?s)?\b/.test(canonicalLower);
        if ((slugHasMen && canonicalHasWomen) || (slugHasWomen && canonicalHasMen)) {
          slugIdentityConflict = `URL slug ("${activeUrl.pathname}") conflicts with canonical product identity for SKU ${slugData.sku_or_asin || 'unknown'} ("${resolvedTitle}" at ${canonicalUrl}). Canonical product data takes precedence.`;
          resolvedSpecs['URL Slug Identity Note'] = slugIdentityConflict;
        }

        // Seller & Merchant resolution (never invent third-party seller)
        const resolvedSeller = jsonLdData.seller || embeddedStateData.seller || domDetails.seller || slugData.seller_name || null;
        const resolvedFulfillment = embeddedStateData.fulfillment || domDetails.fulfillment || slugData.fulfillment_type || null;

        // Live review retrieval across JSON-LD, embedded hydration state, DOM cards, and public marketplace review endpoints
        let extractedReviewImageRecords = this.parseDomReviewImagesWithMetadata(
          htmlChunk,
          listingExcludeKeys,
          slugData.marketplace
        );
        let reviewImagesNote: string | undefined = undefined;
        if (extractedReviewImageRecords.length < 6) {
          let secondaryReviewUrl: string | null = null;
          if (adapter.platformId === 'PLATFORM_AMAZON_IN' && resolvedSku && /^[A-Z0-9]{10}$/i.test(resolvedSku)) {
            secondaryReviewUrl = `https://${activeUrl.hostname}/product-reviews/${resolvedSku}/ref=cm_cr_dp_d_show_all_btm?ie=UTF8&reviewerType=all_reviews&mediaType=media_reviews_only`;
          } else if (adapter.platformId === 'PLATFORM_FLIPKART' && activeUrl.pathname.includes('/p/')) {
            secondaryReviewUrl = `https://${activeUrl.hostname}${activeUrl.pathname.replace('/p/', '/product-reviews/')}`;
          }
          if (secondaryReviewUrl) {
            try {
              const secTarget = this.validateAndNormalizeUrl(secondaryReviewUrl);
              const secFetch = await this.safeFetchPageHtml(secTarget, 4000);
              if (secFetch && secFetch.ok && !secFetch.wasBlocked && secFetch.text.length > 500) {
                const moreRecords = this.parseDomReviewImagesWithMetadata(
                  secFetch.text,
                  listingExcludeKeys,
                  slugData.marketplace
                );
                const seenKeys = new Set(
                  extractedReviewImageRecords
                    .map((r) => canonicalImageAssetKey(r.image_url))
                    .filter((k): k is string => Boolean(k))
                );
                for (const rec of moreRecords) {
                  if (extractedReviewImageRecords.length >= 6) break;
                  const k = canonicalImageAssetKey(rec.image_url);
                  if (!k || seenKeys.has(k) || listingExcludeKeys.has(k)) continue;
                  seenKeys.add(k);
                  extractedReviewImageRecords.push(rec);
                }
              } else if (secFetch && secFetch.wasBlocked && extractedReviewImageRecords.length < 6) {
                reviewImagesNote = `Showing ${extractedReviewImageRecords.length} buyer photo(s) from the public listing page; the expanded marketplace review photo gallery is gated behind login/anti-bot protection.`;
              }
            } catch {
              // Secondary public review fetch unavailable; keep public main-page captures only
            }
          }
        }
        if (!reviewImagesNote && extractedReviewImageRecords.length > 0 && extractedReviewImageRecords.length < 6) {
          reviewImagesNote = `Retrieved ${extractedReviewImageRecords.length} publicly exposed buyer review photo(s) from ${slugData.marketplace} (up to 6 shown when publicly accessible).`;
        }
        const extractedReviewImages = extractedReviewImageRecords.map((r) => r.image_url);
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

        // Strict separation: ratings_count vs written_reviews_count (never equate retrieved sample length with total written count)
        const resolvedRating = jsonLdData.rating || embeddedStateData.rating || apiRating || domDetails.rating || null;
        const resolvedRatingsCount = jsonLdData.ratings_count || embeddedStateData.ratings_count || apiRatingsCount || domDetails.ratings_count || null;
        const resolvedWrittenReviewsCount =
          apiWrittenCount ??
          domDetails.written_reviews_count ??
          embeddedStateData.written_reviews_count ??
          jsonLdData.written_reviews_count ??
          null;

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

        const isLiveExtracted = Boolean(
          resolvedPrice ||
          (jsonLdData.title && !isJunkBotBlockTitle(jsonLdData.title)) ||
          (embeddedStateData.title && !isJunkBotBlockTitle(embeddedStateData.title)) ||
          resolvedRatingsCount
        );
        const nowIso = new Date().toISOString();

        const priceType: PriceType = (resolvedPrice !== null && resolvedMrp !== null && resolvedPrice < resolvedMrp)
          ? 'DISCOUNTED_PRICE'
          : 'SELLING_PRICE';

        const validatedPrice: ValidatedPriceItem = {
          value: resolvedPrice,
          currency: jsonLdData.currency || 'INR',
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
            ? (resolvedAvailability === 'OUT_OF_STOCK'
                ? 'Listing is currently unavailable / out of stock on marketplace; no selling price exposed.'
                : 'Price not found on page or listing is gated behind anti-bot challenge.')
            : 'Derived from URL parameters or slug hints only.',
          conflicting_sources: conflictingSources,
        };

        const provenanceMap: Record<string, FieldProvenance<any>> = {
          title: { value: resolvedTitle, source: titleSource, source_url: canonicalUrl, timestamp: nowIso, method: titleSource, confidence: titleSource === 'SLUG_DERIVED' ? 0.7 : 0.96, validation_status: resolvedTitle !== 'Marketplace Product Listing' ? 'EXTRACTED' : 'NOT_FOUND' },
          brand: { value: resolvedBrand, source: jsonLdData.brand ? 'JSON_LD' : embeddedStateData.brand ? 'EMBEDDED_STATE' : 'SLUG_OR_TITLE', source_url: canonicalUrl, timestamp: nowIso, method: 'EXTRACTED', confidence: jsonLdData.brand || embeddedStateData.brand ? 0.95 : 0.75, validation_status: resolvedBrand && resolvedBrand !== 'Generic' ? 'EXTRACTED' : 'PARTIALLY_EXTRACTED' },
          category: { value: resolvedCategory, source: jsonLdData.category ? 'JSON_LD' : embeddedStateData.category ? 'EMBEDDED_STATE' : domDetails.category ? 'BREADCRUMB_DOM' : 'SLUG_DERIVED', source_url: canonicalUrl, timestamp: nowIso, method: 'TAXONOMY', confidence: 0.9, validation_status: 'EXTRACTED' },
          selling_price: { value: resolvedPrice, source: priceExtractionSource, source_url: canonicalUrl, timestamp: nowIso, method: priceExtractionSource, confidence: priceConfidence, validation_status: resolvedPrice !== null ? 'EXTRACTED' : 'NOT_FOUND' },
          mrp: { value: resolvedMrp, source: jsonLdData.mrp ? 'JSON_LD' : embeddedStateData.mrp ? 'EMBEDDED_STATE' : domPriceData.mrp ? 'DOM_SEMANTIC' : 'NONE', source_url: canonicalUrl, timestamp: nowIso, method: 'STRUCTURED', confidence: resolvedMrp !== null ? 0.95 : 0.0, validation_status: resolvedMrp !== null ? 'EXTRACTED' : 'UNAVAILABLE' },
          seller_name: { value: resolvedSeller, source: jsonLdData.seller ? 'JSON_LD' : embeddedStateData.seller ? 'EMBEDDED_STATE' : domDetails.seller ? 'DOM_SEMANTIC' : slugData.seller_name ? 'RETAILER_DIRECT' : 'NONE', source_url: canonicalUrl, timestamp: nowIso, method: 'SELLER', confidence: resolvedSeller ? 0.92 : 0.0, validation_status: resolvedSeller ? 'EXTRACTED' : 'UNAVAILABLE' },
          ratings_count: { value: resolvedRatingsCount, source: jsonLdData.ratings_count ? 'JSON_LD' : embeddedStateData.ratings_count ? 'EMBEDDED_STATE' : domDetails.ratings_count ? 'DOM_SEMANTIC' : 'NONE', source_url: canonicalUrl, timestamp: nowIso, method: 'RATINGS', confidence: resolvedRatingsCount !== null ? 0.95 : 0.0, validation_status: resolvedRatingsCount !== null ? 'EXTRACTED' : 'UNAVAILABLE' },
          written_reviews_count: { value: resolvedWrittenReviewsCount, source: resolvedWrittenReviewsCount !== null ? 'LISTING_METADATA' : 'NONE', source_url: canonicalUrl, timestamp: nowIso, method: 'REVIEWS_COUNT', confidence: resolvedWrittenReviewsCount !== null ? 0.95 : 0.0, validation_status: resolvedWrittenReviewsCount !== null ? 'EXTRACTED' : 'UNAVAILABLE' },
        };

        // Construct 4 Distinct Price Concepts (Price Evidence)
        const priceEvidence: PriceEvidenceItem[] = [];
        if (resolvedPrice !== null) {
          priceEvidence.push({
            amount: resolvedPrice,
            currency: jsonLdData.currency || 'INR',
            source_url: canonicalUrl,
            marketplace: slugData.marketplace,
            seller: resolvedSeller || undefined,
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
            currency: jsonLdData.currency || 'INR',
            source_url: canonicalUrl,
            marketplace: slugData.marketplace,
            seller: resolvedSeller || undefined,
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
            currency: jsonLdData.currency || 'INR',
            source_url: canonicalUrl,
            marketplace: slugData.marketplace,
            seller: resolvedSeller || undefined,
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
          model: resolvedModel,
          sku_or_asin: resolvedSku,
          description: resolvedDescription,
          variants: resolvedVariants,
          observed_price: resolvedPrice,
          mrp: resolvedMrp,
          currency: jsonLdData.currency || 'INR',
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
          availability: resolvedAvailability,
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
          provenance_map: provenanceMap,
          raw_url: canonicalUrl || activeUrl.toString(),
          main_image_url: resolvedImage,
          gallery_images: resolvedGallery,
          review_images: extractedReviewImages,
          review_images_note: reviewImagesNote,
          review_image_records: extractedReviewImageRecords,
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
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      // Fallback gracefully to slug extraction if live network retrieval fails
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
      availability: 'UNKNOWN',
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
   * Supports schema.org Product, ProductGroup, Offer, AggregateOffer, nested @graph, and schema arrays.
   * Strictly separates aggregateRating.ratingCount from aggregateRating.reviewCount.
   */
  public parseJsonLd(htmlChunk: string): {
    title?: string;
    brand?: string;
    category?: string;
    model?: string;
    sku?: string;
    description?: string;
    price?: number;
    mrp?: number;
    image?: string;
    images?: string[];
    currency?: string;
    availability?: string;
    seller?: string;
    rating?: number;
    ratings_count?: number;
    written_reviews_count?: number;
    variants?: Array<{ name: string; value: string; sku?: string }>;
    reviews?: Array<{ review_text: string; review_title?: string; rating?: number; reviewer_name?: string; date?: string }>;
  } {
    const res: {
      title?: string;
      brand?: string;
      category?: string;
      model?: string;
      sku?: string;
      description?: string;
      price?: number;
      mrp?: number;
      image?: string;
      images?: string[];
      currency?: string;
      availability?: string;
      seller?: string;
      rating?: number;
      ratings_count?: number;
      written_reviews_count?: number;
      variants?: Array<{ name: string; value: string; sku?: string }>;
      reviews?: Array<{ review_text: string; review_title?: string; rating?: number; reviewer_name?: string; date?: string }>;
    } = {};

    const scriptRegex = /<script\s+[^>]*?type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let match: RegExpExecArray | null;

    const cleanText = (v: unknown): string =>
      decodeHtmlEntities(String(v ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

    const parseMoney = (v: unknown): number => {
      if (typeof v === 'number') return v;
      if (typeof v === 'string') return parseFloat(v.replace(/[₹,\sINR]/gi, ''));
      return NaN;
    };

    while ((match = scriptRegex.exec(htmlChunk)) !== null) {
      try {
        const rawJson = match[1].trim();
        const sanitized = rawJson.replace(/[\u0000-\u001F]+/g, (c) => (c === '\t' || c === '\r' || c === '\n' ? ' ' : ''));
        const parsed = JSON.parse(sanitized);

        const items = Array.isArray(parsed) ? parsed : (parsed['@graph'] ? parsed['@graph'] : [parsed]);

        for (const item of items) {
          if (!item || typeof item !== 'object') continue;

          const rawType = item['@type'];
          const types = Array.isArray(rawType) ? rawType.map(t => String(t).toLowerCase()) : [String(rawType || '').toLowerCase()];

          if (types.some(t => t.includes('breadcrumblist')) && !res.category && Array.isArray(item.itemListElement)) {
            const titleLower = (res.title || '').toLowerCase();
            const crumbs = item.itemListElement
              .map((el: any) => cleanText(el?.name || el?.item?.name || ''))
              .filter((c: string) =>
                c &&
                !/^(home|croma|amazon|flipkart|myntra|decathlon)$/i.test(c) &&
                !/^more by\b/i.test(c) &&
                c.toLowerCase() !== titleLower
              );
            if (crumbs.length > 0) {
              const candidate = crumbs[crumbs.length - 1];
              if (candidate.length <= 45) {
                res.category = candidate;
              } else if (crumbs.length >= 2) {
                res.category = crumbs[crumbs.length - 2];
              }
            }
          }

          const isProduct = types.some(t => t.includes('product'));

          if (isProduct) {
            const rawName = item.name && typeof item.name === 'string' ? cleanText(item.name) : '';
            if (rawName === 'undefined' || rawName === 'null') {
              continue;
            }
            if (rawName && !res.title) res.title = rawName;

            if (!res.category && item.category && typeof item.category === 'string' && item.category !== 'undefined') {
              res.category = cleanText(item.category);
            }

            if (!res.description && item.description && typeof item.description === 'string') {
              const desc = cleanText(item.description);
              if (desc && desc !== 'undefined') res.description = desc.slice(0, 800);
            }

            if (!res.sku && (item.sku || item.productID)) {
              res.sku = cleanText(item.sku || item.productID);
            }
            if (!res.model && item.model) {
              res.model = typeof item.model === 'string' ? cleanText(item.model) : cleanText(item.model?.name);
            }

            // Brand
            if (!res.brand && item.brand) {
              if (typeof item.brand === 'string') {
                res.brand = cleanText(item.brand);
              } else if (typeof item.brand === 'object' && item.brand.name) {
                res.brand = cleanText(item.brand.name);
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

            // ProductGroup variant aggregation
            const offerCandidates: any[] = [];
            if (item.offers) {
              offerCandidates.push(...(Array.isArray(item.offers) ? item.offers : [item.offers]));
            }
            if (Array.isArray(item.hasVariant)) {
              const variants: Array<{ name: string; value: string; sku?: string }> = [];
              for (const variant of item.hasVariant.slice(0, 12)) {
                if (!variant || typeof variant !== 'object') continue;
                const vLabel = cleanText(variant.size || variant.color || variant.name || '');
                if (vLabel) {
                  variants.push({
                    name: variant.size ? 'Size' : variant.color ? 'Color' : 'Variant',
                    value: vLabel,
                    sku: variant.sku ? String(variant.sku) : undefined,
                  });
                }
                if (variant.offers) {
                  offerCandidates.push(...(Array.isArray(variant.offers) ? variant.offers : [variant.offers]));
                }
                if (!res.image && variant.image) {
                  const vu = typeof variant.image === 'string' ? variant.image : variant.image?.url;
                  if (typeof vu === 'string' && /^https?:\/\//i.test(vu)) res.image = vu;
                }
              }
              if (variants.length > 0 && !res.variants) res.variants = variants;
            }

            // Offers (Price, MRP, Seller, Currency, Availability)
            for (const offer of offerCandidates) {
              if (!offer || typeof offer !== 'object') continue;
              const p = parseMoney(offer.price ?? offer.lowPrice);
              if (!isNaN(p) && p > 0 && !res.price) {
                res.price = p;
              }
              if (offer.priceCurrency && !res.currency) {
                res.currency = String(offer.priceCurrency).toUpperCase();
              }
              if (offer.availability && !res.availability) {
                res.availability = String(offer.availability).includes('InStock') ? 'IN_STOCK' : 'OUT_OF_STOCK';
              }
              if (!res.seller && offer.seller) {
                const sName = typeof offer.seller === 'string' ? offer.seller : offer.seller?.name;
                if (sName) res.seller = cleanText(sName);
              }
              const high = parseMoney(offer.highPrice ?? offer.priceSpecification?.maxPrice);
              if (!isNaN(high) && high > (res.price || 0) && !res.mrp) {
                res.mrp = high;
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

            // Aggregate Rating: strictly separate ratingCount from reviewCount
            if (item.aggregateRating) {
              const rVal = parseFloat(item.aggregateRating.ratingValue);
              if (!isNaN(rVal) && rVal >= 1 && rVal <= 5) {
                res.rating = Math.round(rVal * 10) / 10;
              }
              const rCountVal = parseInt(String(item.aggregateRating.ratingCount ?? '').replace(/,/g, ''), 10);
              if (!isNaN(rCountVal) && rCountVal > 0) {
                res.ratings_count = rCountVal;
              }
              const wCountVal = parseInt(String(item.aggregateRating.reviewCount ?? '').replace(/,/g, ''), 10);
              if (!isNaN(wCountVal) && wCountVal > 0) {
                res.written_reviews_count = wCountVal;
              }
            }

            // Customer Reviews Array
            if (item.review) {
              const reviewList = Array.isArray(item.review) ? item.review : [item.review];
              const extractedReviews: Array<{ review_text: string; review_title?: string; rating?: number; reviewer_name?: string; date?: string }> = [];
              for (const rev of reviewList) {
                if (!rev || typeof rev !== 'object') continue;
                const body = cleanText(rev.reviewBody || rev.description || '');
                const rTitle = rev.name ? cleanText(rev.name) : undefined;
                const text = body.length >= 4 ? body : (rTitle || '');
                if (text.length >= 4) {
                  const revRating = parseFloat(rev.reviewRating?.ratingValue);
                  const author = typeof rev.author === 'string' ? rev.author : rev.author?.name;
                  extractedReviews.push({
                    review_text: text,
                    review_title: rTitle && rTitle !== text ? rTitle : undefined,
                    rating: !isNaN(revRating) ? revRating : undefined,
                    reviewer_name: author ? cleanText(author) : undefined,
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
   * Layer 2: Parses Embedded Application State using brace-balanced JSON extraction
   * (__NEXT_DATA__, Myntra __myx, Flipkart __INITIAL_STATE__, Croma __INITIAL_DATA__, AJIO __PRELOADED_STATE__).
   */
  public parseEmbeddedState(htmlChunk: string, hostname = ''): {
    title?: string;
    brand?: string;
    category?: string;
    model?: string;
    description?: string;
    price?: number;
    mrp?: number;
    image?: string;
    images?: string[];
    seller?: string;
    fulfillment?: string;
    availability?: string;
    specs?: Record<string, string>;
    variants?: Array<{ name: string; value: string; sku?: string }>;
    rating?: number;
    ratings_count?: number;
    written_reviews_count?: number;
    reviews?: Array<{ review_text: string; review_title?: string; rating?: number; reviewer_name?: string; date?: string }>;
  } {
    const res: {
      title?: string;
      brand?: string;
      category?: string;
      model?: string;
      description?: string;
      price?: number;
      mrp?: number;
      image?: string;
      images?: string[];
      seller?: string;
      fulfillment?: string;
      availability?: string;
      specs?: Record<string, string>;
      variants?: Array<{ name: string; value: string; sku?: string }>;
      rating?: number;
      ratings_count?: number;
      written_reviews_count?: number;
      reviews?: Array<{ review_text: string; review_title?: string; rating?: number; reviewer_name?: string; date?: string }>;
    } = {};
    const hostLower = hostname.toLowerCase();

    // 1. Myntra window.__myx SSR payload
    if (hostLower.includes('myntra') || htmlChunk.includes('window.__myx')) {
      const myx = extractBalancedJsonObject(htmlChunk, /window\.__myx\s*=\s*/);
      const pd = myx?.pdpData;
      if (pd && typeof pd === 'object') {
        if (pd.name) res.title = decodeHtmlEntities(String(pd.name)).trim();
        if (pd.brand?.name) res.brand = decodeHtmlEntities(String(pd.brand.name)).trim();
        const catParts = [pd.analytics?.masterCategory, pd.analytics?.articleType].filter((x) => typeof x === 'string' && x.trim());
        if (catParts.length > 0) res.category = catParts.join(' / ');

        if (pd.price?.discounted) res.price = Number(pd.price.discounted);
        if (pd.price?.mrp || pd.mrp) res.mrp = Number(pd.price?.mrp || pd.mrp);

        const primarySeller = Array.isArray(pd.sellers) && pd.sellers[0] ? (pd.sellers[0].displayName || pd.sellers[0].sellerName) : null;
        if (primarySeller) res.seller = String(primarySeller).trim();

        if (Array.isArray(pd.descriptors)) {
          const descEntry = pd.descriptors.find((d: any) => String(d?.title || '').toLowerCase() === 'description');
          if (descEntry?.description) {
            res.description = decodeHtmlEntities(String(descEntry.description).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 700);
          }
        }
        if (pd.articleAttributes && typeof pd.articleAttributes === 'object') {
          const specs: Record<string, string> = {};
          for (const [k, v] of Object.entries(pd.articleAttributes)) {
            if (v && typeof v === 'string' && v.toLowerCase() !== 'na' && Object.keys(specs).length < 12) {
              specs[k] = v.trim();
            }
          }
          if (Object.keys(specs).length > 0) res.specs = specs;
        }
        if (Array.isArray(pd.sizes)) {
          const anyAvail = pd.sizes.some((s: any) => Boolean(s?.available));
          res.availability = anyAvail ? 'IN_STOCK' : 'OUT_OF_STOCK';
          res.variants = pd.sizes.slice(0, 12).map((s: any) => ({
            name: 'Size',
            value: String(s?.label || s?.unifiedSize || ''),
            sku: s?.skuId ? String(s.skuId) : undefined,
          })).filter((v: any) => v.value);
        }

        const albums = Array.isArray(pd.media?.albums) ? pd.media.albums : [];
        const imgs: string[] = [];
        for (const alb of albums) {
          for (const imgObj of (alb.images || [])) {
            const rawSrc = imgObj?.secureSrc || imgObj?.imageURL || imgObj?.src;
            if (typeof rawSrc === 'string' && /^https?:\/\//i.test(rawSrc)) {
              imgs.push(rawSrc.replace(/\(\$height\)/g, '1080').replace(/\(\$qualityPercentage\)/g, '90').replace(/\(\$width\)/g, '810'));
            }
          }
        }
        if (imgs.length > 0) {
          res.image = imgs[0];
          res.images = Array.from(new Set(imgs)).slice(0, 10);
        }
        if (pd.ratings?.averageRating) {
          const rv = parseFloat(pd.ratings.averageRating);
          if (!isNaN(rv) && rv >= 1 && rv <= 5) res.rating = Math.round(rv * 10) / 10;
        }
        if (pd.ratings?.totalCount) {
          const tc = parseInt(pd.ratings.totalCount, 10);
          if (!isNaN(tc) && tc > 0) res.ratings_count = tc;
        }
        if (pd.ratings?.reviewInfo?.reviewsCount) {
          const wc = parseInt(String(pd.ratings.reviewInfo.reviewsCount), 10);
          if (!isNaN(wc) && wc >= 0) res.written_reviews_count = wc;
        }
        const topRevs = pd.ratings?.reviewInfo?.topReviews;
        if (Array.isArray(topRevs) && topRevs.length > 0) {
          const extracted: Array<{ review_text: string; review_title?: string; rating?: number; reviewer_name?: string; date?: string }> = [];
          for (const r of topRevs) {
            const txt = r?.review || r?.reviewText || r?.comment;
            if (typeof txt === 'string' && txt.trim().length > 3) {
              const rScore = parseFloat(r.userRating ?? r.rating);
              extracted.push({
                review_text: decodeHtmlEntities(txt).trim(),
                rating: !isNaN(rScore) && rScore >= 1 && rScore <= 5 ? rScore : undefined,
                reviewer_name: r.userName ? String(r.userName).trim() : undefined,
                date: r.updatedAt ? String(r.updatedAt) : undefined,
              });
            }
          }
          if (extracted.length > 0) res.reviews = extracted;
        }
      }
    }

    // 2. Croma window.__INITIAL_DATA__ payload
    if (hostLower.includes('croma') || htmlChunk.includes('window.__INITIAL_DATA__')) {
      const cromaState = extractBalancedJsonObject(htmlChunk, /window\.__INITIAL_DATA__\s*=\s*/);
      const pdpData = cromaState?.pdpReducer?.pdpData;
      const priceData = cromaState?.pdpPriceReducer?.pdpPriceData;
      if (priceData) {
        const sp = parseFloat(String(priceData.sellingPrice?.value ?? ''));
        const mrp = parseFloat(String(priceData.mrp?.value ?? ''));
        if (!isNaN(sp) && sp >= 50) res.price = sp;
        if (!isNaN(mrp) && mrp >= 50) res.mrp = mrp;
      }
      if (pdpData && typeof pdpData === 'object') {
        if (!res.title && pdpData.name) res.title = decodeHtmlEntities(String(pdpData.name)).trim();
        if (!res.description && (pdpData.summary || pdpData.description)) {
          res.description = decodeHtmlEntities(String(pdpData.summary || pdpData.description).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 700);
        }
        if (pdpData.averageRating) {
          const rv = parseFloat(pdpData.averageRating);
          if (!isNaN(rv) && rv >= 1 && rv <= 5) res.rating = Math.round(rv * 10) / 10;
        }
        if (pdpData.numberOfRatings) {
          const rc = parseInt(String(pdpData.numberOfRatings), 10);
          if (!isNaN(rc) && rc >= 0) res.ratings_count = rc;
        }
        if (pdpData.numberOfReviews !== undefined) {
          const wc = parseInt(String(pdpData.numberOfReviews), 10);
          if (!isNaN(wc) && wc >= 0) res.written_reviews_count = wc;
        }
        if (pdpData.stock?.stockLevelStatus) {
          res.availability = String(pdpData.stock.stockLevelStatus).toLowerCase().includes('out') ? 'OUT_OF_STOCK' : 'IN_STOCK';
        }
        if (Array.isArray(pdpData.categories) && pdpData.categories.length > 0) {
          const catNames = pdpData.categories.map((c: any) => c?.name).filter((n: any) => typeof n === 'string' && !/croma/i.test(n));
          if (catNames.length > 0) res.category = catNames[catNames.length - 1];
        }
        const specs: Record<string, string> = {};
        if (Array.isArray(pdpData.classifications)) {
          for (const cls of pdpData.classifications) {
            for (const feat of (cls?.features || [])) {
              const fName = feat?.name;
              const fVal = feat?.featureValues?.[0]?.value;
              if (fName && fVal) {
                if (fName === 'Brand' && !res.brand) res.brand = String(fVal).trim();
                if ((fName === 'Model Number' || fName === 'Model Series') && !res.model) res.model = String(fVal).trim();
                if (Object.keys(specs).length < 14) specs[String(fName)] = String(fVal).trim();
              }
            }
          }
        }
        if (!res.brand && pdpData.brandName) res.brand = String(pdpData.brandName).trim();
        if (Object.keys(specs).length > 0) res.specs = specs;

        if (Array.isArray(pdpData.images)) {
          const imgs: string[] = [];
          for (const im of pdpData.images) {
            const rawImg = im?.url;
            if (typeof rawImg === 'string') {
              const full = rawImg.startsWith('http') ? rawImg : `https://media.tatacroma.com${rawImg}`;
              if (/^https?:\/\//i.test(full)) imgs.push(full);
            }
          }
          if (imgs.length > 0) {
            res.image = res.image || imgs[0];
            res.images = Array.from(new Set([...(res.images || []), ...imgs])).slice(0, 10);
          }
        }
        if (!res.seller) res.seller = 'Infiniti Retail Limited (Tata Croma)';
        if (!res.fulfillment) res.fulfillment = 'Tata Croma Authorized Store Dispatch';
      }
      const cRevs = cromaState?.reviewProductReducer?.reviewProductData?.reviews;
      if (Array.isArray(cRevs) && cRevs.length > 0 && !res.reviews) {
        const extracted = cRevs
          .filter((r: any) => r?.comment && String(r.comment).trim().length >= 4)
          .map((r: any) => ({
            review_text: decodeHtmlEntities(String(r.comment)).trim(),
            review_title: r.headline ? decodeHtmlEntities(String(r.headline)).trim() : undefined,
            rating: typeof r.rating === 'number' ? r.rating : undefined,
            reviewer_name: r.alias ? String(r.alias).trim() : undefined,
            date: r.date ? String(r.date) : undefined,
          }));
        if (extracted.length > 0) res.reviews = extracted;
      }
    }

    // 3. Flipkart brace-balanced window.__INITIAL_STATE__
    if (hostLower.includes('flipkart') || htmlChunk.includes('window.__INITIAL_STATE__')) {
      const fkState = extractBalancedJsonObject(htmlChunk, /window\.__INITIAL_STATE__\s*=\s*/);
      if (fkState && typeof fkState === 'object') {
        const ctx = fkState.multiWidgetState?.pageDataResponse?.pageContext || fkState.pageDataV4?.page?.context;
        const tv2 = ctx?.trackingDataV2;
        if (tv2 && typeof tv2 === 'object') {
          if (tv2.sellerCount === 0 && tv2.serviceable === false) {
            res.availability = 'OUT_OF_STOCK';
          }
          if (tv2.sellerName && !res.seller) res.seller = String(tv2.sellerName).trim();
          if (tv2.fbfAvailable && !res.fulfillment) res.fulfillment = 'Flipkart Assured (F-Assured Warehouse)';
        }
        const pr = ctx?.fdpEventTracking?.events?.psi?.pr;
        if (pr && typeof pr === 'object') {
          if (pr.ratingCount && !res.ratings_count) res.ratings_count = Number(pr.ratingCount);
          if (pr.reviewCount !== undefined && !res.written_reviews_count) res.written_reviews_count = Number(pr.reviewCount);
        }
        const trackingPrice = fkState.multiWidgetState?.pageDataResponse?.tracking;
        if (trackingPrice?.MetaKey === 'productPrice' && trackingPrice?.MetaValue && !res.price) {
          const tp = parseFloat(String(trackingPrice.MetaValue));
          if (!isNaN(tp) && tp >= 50) res.price = tp;
        }
      }
    }

    // 4. AJIO window.__PRELOADED_STATE__
    if (hostLower.includes('ajio') || htmlChunk.includes('window.__PRELOADED_STATE__')) {
      const ajioState = extractBalancedJsonObject(htmlChunk, /window\.__PRELOADED_STATE__\s*=\s*/);
      const pd = ajioState?.product?.productDetails || ajioState?.product?.details || ajioState?.product;
      if (pd && typeof pd === 'object') {
        if (!res.title && pd.name) res.title = decodeHtmlEntities(String(pd.name)).trim();
        if (!res.brand && pd.brandName) res.brand = decodeHtmlEntities(String(pd.brandName)).trim();
        if (!res.category && pd.brickName) res.category = decodeHtmlEntities(String(pd.brickName)).trim();
        if (!res.price && pd.price?.value) res.price = Number(pd.price.value);
        if (!res.mrp && pd.wasPriceData?.value) res.mrp = Number(pd.wasPriceData.value);
        if (!res.seller && pd.fnlProductData?.sellerName) res.seller = String(pd.fnlProductData.sellerName).trim();
        if (!res.rating && pd.averageRating) res.rating = Math.round(Number(pd.averageRating) * 10) / 10;
        if (!res.written_reviews_count && pd.totalReviews) res.written_reviews_count = Number(pd.totalReviews);
      }
    }

    // 5. Next.js Hydration Payload: <script id="__NEXT_DATA__" type="application/json">
    const nextDataMatch = htmlChunk.match(/<script\s+id=["']__NEXT_DATA__["']\s+type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/i);
    if (nextDataMatch) {
      try {
        const parsed = JSON.parse(nextDataMatch[1].trim());
        const pageProps = parsed?.props?.pageProps;
        if (pageProps) {
          const findInObject = (obj: any, depth = 0) => {
            if (!obj || typeof obj !== 'object' || depth > 4) return;
            if (!res.title && (obj.productName || obj.product_name || obj.productTitle)) {
              res.title = decodeHtmlEntities(String(obj.productName || obj.product_name || obj.productTitle)).trim();
            }
            if (!res.brand && (obj.brandName || obj.brand_name)) {
              const b = obj.brandName || obj.brand_name;
              if (typeof b === 'string') res.brand = b.trim();
            }
            if (!res.category && (obj.categoryName || obj.category_name)) {
              res.category = String(obj.categoryName || obj.category_name).trim();
            }
            if (!res.price) {
              const pVal = obj.sellingPrice ?? obj.finalPrice ?? obj.specialPrice ?? obj.discountedPrice ?? obj.salePrice;
              if (pVal !== undefined && !isNaN(Number(pVal)) && Number(pVal) >= 50) res.price = Number(pVal);
            }
            if (!res.mrp) {
              const mrpVal = obj.mrp ?? obj.originalPrice ?? obj.regularPrice ?? obj.listPrice;
              if (mrpVal !== undefined && !isNaN(Number(mrpVal)) && Number(mrpVal) >= 50) res.mrp = Number(mrpVal);
            }
            if (!res.image && (obj.imageUrl || obj.mainImage || obj.primaryImage)) {
              const img = obj.imageUrl || obj.mainImage || obj.primaryImage;
              if (typeof img === 'string' && img.startsWith('http')) res.image = img;
            }
            if (!res.rating && (obj.averageRating ?? obj.avgRating)) {
              const r = Number(obj.averageRating ?? obj.avgRating);
              if (!isNaN(r) && r >= 1 && r <= 5) res.rating = Math.round(r * 10) / 10;
            }
            if (!res.ratings_count && (obj.ratingCount ?? obj.ratingsCount)) {
              const rc = Number(obj.ratingCount ?? obj.ratingsCount);
              if (!isNaN(rc) && rc > 0) res.ratings_count = rc;
            }
            if (!res.written_reviews_count && obj.reviewCount !== undefined) {
              const wc = Number(obj.reviewCount);
              if (!isNaN(wc) && wc >= 0) res.written_reviews_count = wc;
            }
            if (!res.reviews && (Array.isArray(obj.reviews) || Array.isArray(obj.userReviews))) {
              const rawRevList = Array.isArray(obj.reviews) ? obj.reviews : obj.userReviews;
              const extractedRev: Array<{ review_text: string; rating?: number; reviewer_name?: string; date?: string }> = [];
              for (const item of rawRevList) {
                if (!item || typeof item !== 'object') continue;
                const txt = item.reviewText || item.text || item.comment || item.reviewBody;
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
              if (extractedRev.length > 0) res.reviews = extractedRev;
            }
            for (const key of Object.keys(obj)) {
              if (typeof obj[key] === 'object' && obj[key] !== null) findInObject(obj[key], depth + 1);
            }
          };
          findInObject(pageProps);
        }
      } catch {
        // Fall back to DOM parsing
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
   * Layer 3: Parses OpenGraph, Twitter, and standard HTML meta tags regardless of attribute ordering.
   */
  public parseMetaTags(htmlChunk: string): Record<string, string> {
    const tags: Record<string, string> = {};

    const metaRegex = /<meta\b([^>]+)>/gi;
    let match: RegExpExecArray | null;
    while ((match = metaRegex.exec(htmlChunk)) !== null) {
      const attrs = match[1];
      const keyMatch = attrs.match(/(?:name|property|itemprop)\s*=\s*["']([^"']+)["']/i);
      const valMatch = attrs.match(/content\s*=\s*["']([^"']*)["']/i);
      if (keyMatch && valMatch) {
        tags[keyMatch[1].toLowerCase()] = decodeHtmlEntities(valMatch[1]).trim();
      }
    }

    const titleMatch = htmlChunk.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch) {
      tags['title'] = decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim();
    }

    return tags;
  }

  /**
   * Layer 4: Extracts prices strictly from scoped semantic microdata and verified BuyBox/PDP selectors.
   * Never scans arbitrary page lines, filter dropdowns (e.g. "Under ₹500"), EMI hints, or promotions.
   */
  public parseDomPrices(htmlChunk: string, hostname = ''): {
    price?: number;
    mrp?: number;
    effective_offer_price?: number;
    unavailable?: boolean;
  } {
    const res: { price?: number; mrp?: number; effective_offer_price?: number; unavailable?: boolean } = {};
    const hostLower = hostname.toLowerCase();

    const parseAmount = (raw?: string): number | undefined => {
      if (!raw) return undefined;
      const val = parseFloat(raw.replace(/,/g, '').trim());
      return !isNaN(val) && val >= 50 && val <= 10000000 ? Math.round(val * 100) / 100 : undefined;
    };

    // 1. Semantic microdata: itemprop="price"
    const itempropPriceMatch = htmlChunk.match(/itemprop=["']price["'][^>]*?content=["']([\d,]+(?:\.\d+)?)["']/i) ||
                               htmlChunk.match(/itemprop=["']price["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i);
    if (itempropPriceMatch) {
      const val = parseAmount(itempropPriceMatch[1]);
      if (val !== undefined) res.price = val;
    }

    // 2. Amazon scoped BuyBox check (avoids sidebar/ad/filter dropdown ₹500 leakage)
    if (hostLower.includes('amazon') || (!hostLower && (htmlChunk.includes('id="productTitle"') || htmlChunk.includes('priceToPay') || htmlChunk.includes('a-price-whole')))) {
      const coreRegion =
        htmlChunk.match(/id=["']corePriceDisplay_desktop_feature_div["'][\s\S]{0,6000}/i)?.[0] ||
        htmlChunk.match(/id=["']corePrice_feature_div["'][\s\S]{0,6000}/i)?.[0] ||
        htmlChunk.match(/id=["']apex_desktop["'][\s\S]{0,6000}/i)?.[0] ||
        '';

      const amazonPriceContainer = coreRegion || (htmlChunk.includes('priceToPay') ? htmlChunk : '');
      const amazonScopedMatch =
        amazonPriceContainer.match(/class=["'][^"']*?priceToPay[^"']*?["'][^>]*>[\s\S]{0,400}?a-price-whole[^>]*>([\d,]+)</i) ||
        amazonPriceContainer.match(/class=["'][^"']*?priceToPay[^"']*?["'][^>]*>[\s\S]{0,250}?a-offscreen[^>]*>\s*₹?\s*([\d,]+(?:\.\d+)?)/i) ||
        amazonPriceContainer.match(/class=["'][^"']*?apexPriceToPay[^"']*?["'][^>]*>[\s\S]{0,250}?a-offscreen[^>]*>\s*₹?\s*([\d,]+(?:\.\d+)?)/i) ||
        amazonPriceContainer.match(/<span\s+class=["'][^"']*?a-price-whole[^"']*?["'][^>]*>([\d,]+)<\/span>/i) ||
        coreRegion.match(/<span\s+class=["'][^"']*?a-offscreen[^"']*?["'][^>]*>\s*₹?\s*([\d,]+(?:\.\d+)?)/i) ||
        htmlChunk.match(/id=["'](?:priceblock_ourprice|priceblock_dealprice|priceblock_saleprice)["'][^>]*>\s*₹?\s*([\d,]+(?:\.\d+)?)/i);

      if (amazonScopedMatch && !res.price) {
        const val = parseAmount(amazonScopedMatch[1]);
        if (val !== undefined) res.price = val;
      }

      const mrpScope = coreRegion || htmlChunk.match(/id=["'](?:corePrice|apex_desktop)[\s\S]{0,4000}/i)?.[0] || (htmlChunk.includes('basisPrice') ? htmlChunk : '');
      const amazonMrpMatch =
        mrpScope.match(/class=["'][^"']*?basisPrice[^"']*?["'][\s\S]{0,400}?a-offscreen[^>]*>\s*₹?\s*([\d,]+(?:\.\d+)?)/i) ||
        mrpScope.match(/class=["'][^"']*?a-text-price[^"']*?["'][\s\S]{0,250}?a-offscreen[^>]*>\s*₹?\s*([\d,]+(?:\.\d+)?)/i);
      if (amazonMrpMatch && !res.mrp) {
        const val = parseAmount(amazonMrpMatch[1]);
        if (val !== undefined) res.mrp = val;
      }

      // Detect Amazon Out of Stock / Unavailable when no BuyBox price exists
      const buyboxAvail = htmlChunk.match(/id=["'](?:availability|outOfStock|outOfStockBuyBox_feature_div)["'][\s\S]{0,1200}/i)?.[0] || '';
      if (
        !res.price &&
        (/id=["']outOfStock(?:BuyBox_feature_div)?["']/i.test(htmlChunk) ||
          /Currently unavailable|Out of Stock|We don't know when or if this item will be back/i.test(buyboxAvail))
      ) {
        res.unavailable = true;
      }
      if (hostLower.includes('amazon') || res.price !== undefined || res.mrp !== undefined || res.unavailable) {
        return res;
      }
    }

    // 3. Flipkart scoped DOM selectors
    if (hostLower.includes('flipkart') || htmlChunk.includes('__INITIAL_STATE__') || !hostLower) {
      const ppdMatch = htmlChunk.match(/["']ppd["']\s*:\s*\{([^}]+)\}/);
      if (ppdMatch) {
        const block = ppdMatch[1];
        const fspMatch = block.match(/["']fsp["']\s*:\s*["']?([\d,]+(?:\.\d+)?)/);
        const mrpMatch = block.match(/["']mrp["']\s*:\s*["']?([\d,]+(?:\.\d+)?)/);
        const nepMatch = block.match(/["']nepPrice["']\s*:\s*["']?([\d,]+(?:\.\d+)?)/);
        if (fspMatch && !res.price) res.price = parseAmount(fspMatch[1]);
        if (mrpMatch && !res.mrp) res.mrp = parseAmount(mrpMatch[1]);
        if (nepMatch) res.effective_offer_price = parseAmount(nepMatch[1]);
      }

      const flipkartPriceMatch = htmlChunk.match(/class=["'][^"']*?(?:Nx9bqj\s+CxhGGd|Nx9bqj|_30jeq3\s+_16Jk6d|_30jeq3)[^"']*?["'][^>]*>\s*₹?\s*([\d,]+)/i);
      if (flipkartPriceMatch && !res.price) res.price = parseAmount(flipkartPriceMatch[1]);
      const flipkartMrpMatch = htmlChunk.match(/class=["'][^"']*?(?:yRaY8j\s+A6\+E6v|yRaY8j|_3I9_wc)[^"']*?["'][^>]*>\s*₹?\s*([\d,]+)/i);
      if (flipkartMrpMatch && !res.mrp) res.mrp = parseAmount(flipkartMrpMatch[1]);
      if (hostLower.includes('flipkart') || res.price !== undefined || res.mrp !== undefined) {
        return res;
      }
    }

    // 4. Myntra DOM fallback
    if (hostLower.includes('myntra') || htmlChunk.includes('pdp-price')) {
      const myntraPriceMatch = htmlChunk.match(/class=["'][^"']*?pdp-price[^"']*?["'][^>]*>\s*(?:<strong[^>]*>)?\s*₹?\s*([\d,]+)/i);
      if (myntraPriceMatch && !res.price) res.price = parseAmount(myntraPriceMatch[1]);
      const myntraMrpMatch = htmlChunk.match(/class=["'][^"']*?pdp-mrp[^"']*?["'][^>]*>\s*(?:<s[^>]*>)?\s*₹?\s*([\d,]+)/i);
      if (myntraMrpMatch && !res.mrp) res.mrp = parseAmount(myntraMrpMatch[1]);
    }

    // 5. AJIO DOM fallback
    if (hostLower.includes('ajio') || !hostLower) {
      const ajioPriceMatch = htmlChunk.match(/class=["'][^"']*?prod-sp[^"']*?["'][^>]*>\s*₹?\s*([\d,]+)/i);
      if (ajioPriceMatch && !res.price) res.price = parseAmount(ajioPriceMatch[1]);
      const ajioMrpMatch = htmlChunk.match(/class=["'][^"']*?prod-cp[^"']*?["'][^>]*>\s*₹?\s*([\d,]+)/i);
      if (ajioMrpMatch && !res.mrp) res.mrp = parseAmount(ajioMrpMatch[1]);
    }

    // 6. Decathlon DOM fallback
    if (hostLower.includes('decathlon') || !hostLower) {
      const decathlonPriceMatch = htmlChunk.match(/class=["'][^"']*?(?:selling-price|pdp-price)[^"']*?["'][^>]*>₹?\s*([\d,]+)/i) ||
                                  htmlChunk.match(/₹\s*([\d,]+)\s*(?:<[^>]+>\s*)*MRP\s*₹\s*([\d,]+)/i);
      if (decathlonPriceMatch && !res.price) {
        const val = parseAmount(decathlonPriceMatch[1]);
        if (val !== undefined) res.price = val;
        if (decathlonPriceMatch[2] && !res.mrp) {
          const mrpVal = parseAmount(decathlonPriceMatch[2]);
          if (mrpVal !== undefined && (!val || mrpVal >= val)) res.mrp = mrpVal;
        }
      }
      const decathlonMrpMatch = htmlChunk.match(/class=["'][^"']*?(?:cross-price|strike-price)[^"']*?["'][^>]*>₹?\s*([\d,]+)/i) ||
                                htmlChunk.match(/data-testid=["']mrp["'][^>]*>₹?\s*([\d,]+)/i);
      if (decathlonMrpMatch && !res.mrp) res.mrp = parseAmount(decathlonMrpMatch[1]);
    }

    // 7. Croma / Adidas scoped DOM fallback
    if (hostLower.includes('croma') || !hostLower) {
      const cromaPriceMatch = htmlChunk.match(/class=["'][^"']*?(?:cp-price|new-price|final-price)[^"']*?["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i);
      if (cromaPriceMatch && !res.price) res.price = parseAmount(cromaPriceMatch[1]);
      const cromaMrpMatch = htmlChunk.match(/class=["'][^"']*?(?:old-price|strike-price)[^"']*?["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i);
      if (cromaMrpMatch && !res.mrp) res.mrp = parseAmount(cromaMrpMatch[1]);
    }
    if (hostLower.includes('adidas') || !hostLower) {
      const adidasPriceMatch = htmlChunk.match(/class=["'][^"']*?gl-price-item--sale[^"']*?["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i) ||
                               htmlChunk.match(/class=["'][^"']*?gl-price-item[^"']*?["'][^>]*>₹?([\d,]+(?:\.\d+)?)/i);
      if (adidasPriceMatch && !res.price) res.price = parseAmount(adidasPriceMatch[1]);
    }

    return res;
  }

  /**
   * Extracts real marketplace DOM details: breadcrumbs/category, seller/fulfillment,
   * feature bullets/description, specification tables, and separate ratings vs written review counts.
   */
  public parseDomProductDetails(htmlChunk: string, hostname = ''): {
    brand?: string;
    category?: string;
    description?: string;
    seller?: string;
    fulfillment?: string;
    specs?: Record<string, string>;
    rating?: number;
    ratings_count?: number;
    written_reviews_count?: number;
    availability?: string;
  } {
    const out: {
      brand?: string;
      category?: string;
      description?: string;
      seller?: string;
      fulfillment?: string;
      specs?: Record<string, string>;
      rating?: number;
      ratings_count?: number;
      written_reviews_count?: number;
      availability?: string;
    } = {};
    const specs: Record<string, string> = {};
    const hostLower = hostname.toLowerCase();

    // Breadcrumbs / Category
    if (hostLower.includes('amazon') || htmlChunk.includes('wayfinding-breadcrumbs')) {
      const crumbDiv = htmlChunk.match(/id=["']wayfinding-breadcrumbs_feature_div["'][\s\S]*?<\/div>/i)?.[0];
      if (crumbDiv) {
        const crumbs = Array.from(crumbDiv.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi))
          .map((m) => decodeHtmlEntities(m[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        if (crumbs.length > 0) {
          out.category = crumbs[crumbs.length - 1];
        }
      }

      // Seller & Fulfillment on Amazon
      const merchantDiv =
        htmlChunk.match(/id=["']merchant-info["'][\s\S]*?<\/div>/i)?.[0] ||
        htmlChunk.match(/id=["']offer-display-features["'][\s\S]{0,4000}/i)?.[0] ||
        htmlChunk.match(/id=["']tabular-buybox["'][\s\S]{0,4000}/i)?.[0] ||
        '';

      const sellerMatch =
        htmlChunk.match(/id=["']sellerProfileTriggerId["'][^>]*>([^<]+)<\/a>/i) ||
        merchantDiv.match(/Sold by[\s\S]{0,260}?<a[^>]*>([^<]+)<\/a>/i) ||
        merchantDiv.match(/Sold by\s*:?\s*(?:<[^>]+>\s*)*<span[^>]*class=["'][^"']*tabular-buybox-text[^"']*["'][^>]*>(?:<[^>]+>\s*)*([^<]+)/i) ||
        merchantDiv.match(/Sold by\s*:?\s*<span[^>]*>([^<]+)<\/span>/i);
      if (sellerMatch && sellerMatch[1]) {
        const s = decodeHtmlEntities(sellerMatch[1]).replace(/\s+/g, ' ').trim();
        if (s && s.length <= 80 && !/^(amazon|returns|policy|details)$/i.test(s)) out.seller = s;
      }

      if (
        /Fulfilled by Amazon/i.test(htmlChunk) ||
        /Ships from[\s\S]{0,120}?Amazon/i.test(merchantDiv) ||
        htmlChunk.includes('amazon.in/gp/help/customer/display.html?nodeId=200904360')
      ) {
        out.fulfillment = 'Fulfilled by Amazon (FBA Warehouse)';
      }

      // Feature bullets -> description
      const bulletBlock = htmlChunk.match(/id=["']feature-bullets["'][\s\S]*?<\/ul>/i)?.[0];
      if (bulletBlock) {
        const bullets = Array.from(bulletBlock.matchAll(/<span\s+class=["']a-list-item["'][^>]*>([\s\S]*?)<\/span>/gi))
          .map((m) => decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim())
          .filter((b) => b.length > 8 && !/^Make sure this fits/i.test(b));
        if (bullets.length > 0) {
          out.description = bullets.slice(0, 4).join(' • ').slice(0, 700);
        }
      }

      // Amazon technical spec tables + detailBullets_feature_div + productFactsDesktopExpander
      const addSpecPair = (rawKey: string, rawVal: string) => {
        const cleanK = decodeHtmlEntities(rawKey.replace(/<[^>]+>/g, ' '))
          .replace(/[\u200E\u200F\u202A-\u202E]/g, '')
          .replace(/[:\s]+$/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        const cleanV = decodeHtmlEntities(rawVal.replace(/<[^>]+>/g, ' '))
          .replace(/[\u200E\u200F\u202A-\u202E]/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (
          cleanK &&
          cleanV &&
          cleanK.length >= 2 &&
          cleanK.length < 70 &&
          cleanV.length >= 1 &&
          cleanV.length < 220 &&
          !/^(customer reviews|best sellers rank)$/i.test(cleanK) &&
          Object.keys(specs).length < 24
        ) {
          specs[cleanK] = cleanV;
        }
      };

      const techTables =
        htmlChunk.match(
          /<table[^>]+(?:id=["'](?:productDetails_techSpec_section_1|productDetails_techSpec_section_2|productDetails_detailBullets_sections1|productDetails_db_sections)["']|class=["'][^"']*?prodDetTable[^"']*?["'])[^>]*>[\s\S]*?<\/table>/gi
        ) || [];
      for (const tbl of techTables) {
        for (const row of tbl.matchAll(/<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/gi)) {
          addSpecPair(row[1], row[2]);
        }
      }

      const detailBulletsDiv =
        htmlChunk.match(/id=["']detailBullets_feature_div["'][\s\S]*?<\/ul>/i)?.[0] || '';
      if (detailBulletsDiv) {
        for (const li of detailBulletsDiv.matchAll(
          /<span[^>]+class=["']a-text-bold["'][^>]*>([\s\S]*?)<\/span>\s*<span[^>]*>([\s\S]*?)<\/span>/gi
        )) {
          addSpecPair(li[1], li[2]);
        }
      }

      const factsBlock =
        htmlChunk.match(/id=["']productFactsDesktopExpander["'][\s\S]*?(?=<\/div>\s*<\/div>\s*<\/div>|id=["']feature-bullets["'])/i)?.[0] || '';
      if (factsBlock) {
        for (const row of factsBlock.matchAll(
          /<div[^>]+class=["'][^"']*product-facts-detail[^"']*["'][^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/gi
        )) {
          addSpecPair(row[1], row[2]);
        }
        if (!out.description) {
          const factBullets = Array.from(factsBlock.matchAll(/<ul[^>]*>[\s\S]*?<\/ul>/gi))
            .flatMap((ul) => Array.from(ul[0].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)))
            .map((m) => decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim())
            .filter((b) => b.length > 10);
          if (factBullets.length > 0) {
            out.description = factBullets.slice(0, 4).join(' • ').slice(0, 700);
          }
        }
      }
      if (!out.description) {
        const prodDescMatch = htmlChunk.match(/<div[^>]+id=["']productDescription["'][^>]*>([\s\S]*?)<\/div>/i);
        const cleanDesc = decodeHtmlEntities((prodDescMatch?.[1] || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
        if (cleanDesc.length > 20 && !/^productDescription/i.test(cleanDesc)) {
          out.description = cleanDesc.slice(0, 700);
        }
      }

      // Description / bullet statutory extraction fallback (Country of Origin, Net Quantity, Model, Manufacturer, Packer, Importer)
      if (out.description) {
        const descPatterns: Array<[string, RegExp]> = [
          ['Country of Origin', /Country of Origin\s*[:\-]\s*([A-Za-z][A-Za-z\s]{1,40})(?:\s*[•|.;]|$)/i],
          ['Manufacturer', /Manufacturer\s*[:\-]\s*([^•|;]{3,100})(?:\s*[•|;]|$)/i],
          ['Packer', /Packer\s*[:\-]\s*([^•|;]{3,100})(?:\s*[•|;]|$)/i],
          ['Importer', /Importer\s*[:\-]\s*([^•|;]{3,100})(?:\s*[•|;]|$)/i],
          ['Net Quantity', /(?:Net\s*Quantity|Item\s*Weight|Net\s*Weight|Net\s*Contents)\s*[:\-]\s*([^•|;]{2,60})(?:\s*[•|;]|$)/i],
          ['Item model number', /(?:Model\s*(?:Number|No\.?|Name)|Part\s*Number|Style\s*Code)\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\-_\/.]{2,40})/i],
        ];
        for (const [label, rx] of descPatterns) {
          if (!specs[label]) {
            const dm = out.description.match(rx);
            if (dm?.[1]) addSpecPair(label, dm[1]);
          }
        }
      }

      // Written reviews count (strictly distinct from ratings count)
      const writtenMatch =
        htmlChunk.match(/data-hook=["']cr-filter-info-review-rating-count["'][^>]*>([\s\S]*?)<\/div>/i)?.[1]?.match(/([0-9,]+)\s*with\s*reviews/i) ||
        htmlChunk.match(/([0-9,]+)\s*with\s*reviews/i);
      if (writtenMatch) {
        const wc = parseInt(writtenMatch[1].replace(/,/g, ''), 10);
        if (!isNaN(wc) && wc >= 0) out.written_reviews_count = wc;
      }

      // Brand byline on Amazon ("Visit the Casio Store" / "Brand: Sony")
      const bylineMatch = htmlChunk.match(/<a[^>]+id=["']bylineInfo["'][^>]*>([\s\S]*?)<\/a>/i);
      if (bylineMatch?.[1]) {
        const rawByline = decodeHtmlEntities(bylineMatch[1].replace(/<[^>]+>/g, ' '))
          .replace(/^Visit the\s+/i, '')
          .replace(/\s+Store$/i, '')
          .replace(/^Brand:\s*/i, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (rawByline && rawByline.length < 50) {
          out.brand = rawByline;
        }
      }

      const availDiv = htmlChunk.match(/id=["']availability["'][\s\S]{0,600}/i)?.[0] || '';
      if (/id=["']outOfStock(?:BuyBox_feature_div)?["']/i.test(htmlChunk) || /Currently unavailable|Out of Stock|We don't know when/i.test(availDiv)) {
        out.availability = 'OUT_OF_STOCK';
      } else if (/\bIn stock\b/i.test(availDiv)) {
        out.availability = 'IN_STOCK';
      }
    }

    // Flipkart DOM Seller, Ratings vs Written Counts
    if (hostLower.includes('flipkart')) {
      const fkSellerMatch =
        htmlChunk.match(/id=["']sellerName["'][\s\S]{0,200}?<span[^>]*>([^<]+)<\/span>/i) ||
        htmlChunk.match(/class=["'][^"']*?(?:_3enT-a|yeLeUj|cvCpHS)[^"']*?["'][^>]*>([^<]+)</i) ||
        htmlChunk.match(/"sellerName"\s*:\s*"([^"]{2,80})"/i);
      if (fkSellerMatch && fkSellerMatch[1]) {
        const cleanFkSeller = decodeHtmlEntities(fkSellerMatch[1]).replace(/\s+/g, ' ').trim();
        if (cleanFkSeller && !/^see other sellers$/i.test(cleanFkSeller)) {
          out.seller = cleanFkSeller;
        }
      }
      if (htmlChunk.includes('F-Assured') || htmlChunk.includes('plus-badge')) {
        out.fulfillment = 'Flipkart Assured (F-Assured Warehouse)';
      }

      const fkCountBlock = htmlChunk.match(/class=["'][^"']*?(?:_2_R_DZ|Wphh3N)[^"']*?["'][^>]*>([\s\S]{0,300}?)<\/span>\s*<\/span>/i)?.[0] || '';
      const fkRatings = fkCountBlock.match(/([0-9,]+)\s*Ratings/i);
      const fkReviews = fkCountBlock.match(/([0-9,]+)\s*Reviews/i);
      if (fkRatings) out.ratings_count = parseInt(fkRatings[1].replace(/,/g, ''), 10);
      if (fkReviews) out.written_reviews_count = parseInt(fkReviews[1].replace(/,/g, ''), 10);
    }

    // Ratings fallback across Amazon / Flipkart DOM
    const ratingMatch =
      htmlChunk.match(/id=["']acrPopover["'][^>]*?title=["']([0-9.]+)\s*out of/i) ||
      htmlChunk.match(/class=["'][^"']*?a-icon-star[^"']*?["'][^>]*><span[^>]*>([0-9.]+)\s*out of/i) ||
      htmlChunk.match(/class=["'][^"']*?(?:_3LWZlK|XQDdHH)[^"']*?["'][^>]*>([0-9.]+)/i);
    if (ratingMatch) {
      const rv = parseFloat(ratingMatch[1]);
      if (!isNaN(rv) && rv >= 1 && rv <= 5) out.rating = Math.round(rv * 10) / 10;
    }

    if (!out.ratings_count) {
      const countMatch =
        htmlChunk.match(/id=["']acrCustomerReviewText["'][^>]*>([0-9,]+)/i) ||
        htmlChunk.match(/data-hook=["']total-review-count["'][^>]*>([0-9,]+)/i);
      if (countMatch) {
        const rc = parseInt(countMatch[1].replace(/,/g, ''), 10);
        if (!isNaN(rc) && rc > 0) out.ratings_count = rc;
      }
    }

    if (Object.keys(specs).length > 0) out.specs = specs;
    return out;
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

  /**
   * Extracts anonymized customer review photo records (max 6) with review association and source metadata
   * from SSR HTML (Amazon, Flipkart, Decathlon, Myntra, generic review tiles).
   * Strictly excludes listing gallery assets, avatars, icons, sprites, and buyer names.
   */
  public parseDomReviewImagesWithMetadata(
    htmlChunk: string,
    excludeAssetKeys: Set<string> = new Set<string>(),
    platformName = 'Marketplace'
  ): ReviewImageRecord[] {
    if (!htmlChunk || typeof htmlChunk !== 'string') return [];
    const byKey = new Map<string, ReviewImageRecord>();

    const normalizeAndAdd = (
      rawUrl: string | undefined,
      source: string,
      meta?: { rating?: number | null; review_snippet?: string | null; verified_purchase?: boolean | null }
    ) => {
      if (!rawUrl || byKey.size >= 6) return;
      const clean = decodeHtmlEntities(rawUrl).trim();
      const lower = clean.toLowerCase();
      if (
        !/^https?:\/\//i.test(clean) ||
        lower.includes('avatar') ||
        lower.includes('profile') ||
        lower.includes('sprite') ||
        lower.includes('pixel') ||
        lower.includes('transparent') ||
        lower.includes('icon') ||
        lower.includes('badge') ||
        lower.includes('logo') ||
        lower.includes('.svg') ||
        lower.includes('play-button') ||
        lower.includes('/videos/')
      ) {
        return;
      }
      const upgraded = clean
        .replace(/\._[A-Z0-9_,]+_?\./, '._SL1000_.')
        .replace(/\/image\/\d+\/\d+\//, '/image/832/832/');
      const key = canonicalImageAssetKey(upgraded);
      if (!key || excludeAssetKeys.has(key) || byKey.has(key)) {
        return;
      }
      byKey.set(key, {
        image_url: upgraded,
        source,
        rating: meta?.rating ?? null,
        review_snippet: meta?.review_snippet ? meta.review_snippet.slice(0, 140) : null,
        verified_purchase: meta?.verified_purchase ?? null,
      });
    };

    const stripTags = (raw: string) =>
      decodeHtmlEntities(raw.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

    const extractImgsFromBlock = (
      block: string,
      source: string,
      meta?: { rating?: number | null; review_snippet?: string | null; verified_purchase?: boolean | null }
    ) => {
      for (const m of block.matchAll(
        /<img[^>]*?(?:data-old-hires|data-a-hires|data-image-src|data-src|src)=["'](https?:\/\/[^"']+)["']/gi
      )) {
        if (byKey.size >= 6) break;
        normalizeAndAdd(m[1], source, meta);
      }
      for (const lm of block.matchAll(/data-lazyimagesource=["'](https?:\/\/[^"']+)["']/gi)) {
        if (byKey.size >= 6) break;
        normalizeAndAdd(lm[1], source, meta);
      }
      for (const mm of block.matchAll(
        /<[^>]+data-mediatype=["']IMAGE["'][^>]*?data-(?:url|thumbnailurl)=["'](https?:\/\/[^"']+)["']/gi
      )) {
        if (byKey.size >= 6) break;
        normalizeAndAdd(mm[1], source, meta);
      }
      for (const mmRev of block.matchAll(
        /<[^>]+data-(?:url|thumbnailurl)=["'](https?:\/\/[^"']+)["'][^>]*?data-mediatype=["']IMAGE["']/gi
      )) {
        if (byKey.size >= 6) break;
        normalizeAndAdd(mmRev[1], source, meta);
      }
      for (const sm of block.matchAll(/<img[^>]*?srcset=["']([^"']+)["']/gi)) {
        if (byKey.size >= 6) break;
        const candidates = sm[1]
          .split(',')
          .map((part) => part.trim().split(/\s+/)[0])
          .filter((u) => /^https?:\/\//i.test(u));
        if (candidates.length > 0) {
          normalizeAndAdd(candidates[candidates.length - 1], source, meta);
        }
      }
      for (const bm of block.matchAll(/background-image\s*:\s*url\((?:&quot;|["'])?(https?:\/\/[^)"'&]+)(?:&quot;|["'])?\)/gi)) {
        if (byKey.size >= 6) break;
        normalizeAndAdd(bm[1], source, meta);
      }
    };

    // 1. Amazon inline customer review cards first (preserving star rating & snippet, never capturing reviewer names)
    const amazonBlocks = htmlChunk.split(/data-hook=["']review["']|<div[^>]+id=["']customer_review-[^"']+["']/i);
    for (let i = 1; i < amazonBlocks.length && byKey.size < 6; i++) {
      const blk = amazonBlocks[i].slice(0, 7500);
      const rateM = blk.match(/review-star-rating[^>]*>(?:<[^>]+>\s*)*([\d\.]+)\s*out of\s*5/i) ||
                    blk.match(/a-icon-alt[^>]*>\s*([\d\.]+)\s*out of\s*5/i);
      const bodyM = blk.match(/data-hook=["']review-body["'][^>]*>(?:<[^>]+>\s*)*([\s\S]*?)<\/span>/i) ||
                    blk.match(/data-hook=["']reviewText["'][^>]*>([\s\S]*?)<\/span>/i);
      const isVerified = /Verified Purchase/i.test(blk);
      extractImgsFromBlock(blk, `${platformName} Review Photo`, {
        rating: rateM ? parseFloat(rateM[1]) : null,
        review_snippet: bodyM?.[1] ? stripTags(bodyM[1]) : null,
        verified_purchase: isVerified,
      });
    }

    // 1b. Amazon "Reviews with images" strip & cr-media-carousel (handles data-mediatype="IMAGE" / data-url / data-lazyimagesource)
    if (byKey.size < 6) {
      const medleyIdx = htmlChunk.search(/id=["']reviewsMedley["']|data-hook=["']reviews-medley-widget["']|cr-media-carousel_customer-reviews/i);
      const medleyScope = medleyIdx !== -1 ? htmlChunk.slice(medleyIdx, medleyIdx + 900000) : htmlChunk;
      for (const cm of medleyScope.matchAll(
        /<[^>]+(?:cm_cr_image_carousel|data-mediatype=["']IMAGE["']|data-lazyimagesource=|ReviewMediaList|review-image-tile)[^>]*>/gi
      )) {
        if (byKey.size >= 6) break;
        const tag = cm[0];
        if (/data-mediatype=["']VIDEO["']/i.test(tag)) continue;
        const urlM =
          tag.match(/data-lazyimagesource=["'](https?:\/\/[^"']+)["']/i) ||
          tag.match(/data-url=["'](https?:\/\/[^"']+)["']/i) ||
          tag.match(/data-thumbnailurl=["'](https?:\/\/[^"']+)["']/i);
        if (urlM?.[1]) {
          normalizeAndAdd(urlM[1], `${platformName} Review Gallery`);
        }
      }
      if (byKey.size < 6) {
        const amzGalleryContainer =
          medleyScope.match(
            /(?:id=["'](?:cm-cr-dp-review-images|reviews-image-gallery|cr-media-gallery-popover)["']|data-hook=["'](?:cm-cr-dp-review-images|cr-media-carousel|review-image-tile-gallery|ReviewMediaList)["'])[\s\S]{0,120000}/i
          )?.[0] || '';
        if (amzGalleryContainer) {
          extractImgsFromBlock(amzGalleryContainer, `${platformName} Review Gallery`);
        }
      }
    }

    const amzTiles =
      htmlChunk.match(
        /<[^>]+(?:data-hook=["'](?:review-image-tile|cm-cr-dp-review-image-tile|cmps-review-image-tile|cr-media-thumbnail)["']|class=["'][^"']*(?:review-image-tile-section|cr-lightbox-image-thumbnail|cr-media-thumbnail)[^"']*["'])[^>]*>[\s\S]{0,1600}/gi
      ) || [];
    for (const tile of amzTiles) {
      if (byKey.size >= 6) break;
      extractImgsFromBlock(tile, `${platformName} Review Photo`);
    }

    // 2. Flipkart customer review containers & review-image blobs (rukminim.../blobio/)
    const fkImageBlocks =
      htmlChunk.match(
        /<div[^>]*?class=["'][^"']*?(?:tbc-review|_1PBCrt|_2nMSwS|Be4x5X|_6K-7Co)[^"']*?["'][^>]*>[\s\S]{0,3200}/gi
      ) || [];
    for (const fkb of fkImageBlocks) {
      if (byKey.size >= 6) break;
      extractImgsFromBlock(fkb, `${platformName} Review Photo`);
    }
    const fkBlocks = htmlChunk.split(
      /<div[^>]*?class=["'][^"']*?(?:_27M-vq|_2wzgFH|EPCmJX|_16PBlm|RcXBOT|_2nMSwS|_1PBCrt|Be4x5X)[^"']*?["']/i
    );
    for (let i = 1; i < fkBlocks.length && byKey.size < 6; i++) {
      const blk = fkBlocks[i].slice(0, 6000);
      const rateM = blk.match(/class=["'][^"']*?(?:XQDdHH|_3LWZlK)[^"']*?["'][^>]*>([\d\.]+)/i);
      const textM = blk.match(/class=["'][^"']*?(?:ZmyHeo|t-ZTKy)[^"']*?["'][^>]*>([\s\S]*?)<\/div>/i);
      const isVerified = /Certified Buyer/i.test(blk);
      extractImgsFromBlock(blk, `${platformName} Review Photo`, {
        rating: rateM ? parseFloat(rateM[1]) : null,
        review_snippet: textM?.[1] ? stripTags(textM[1]) : null,
        verified_purchase: isVerified,
      });
    }

    // 3. Embedded JSON / Amazon a-state review photo URLs (only when clearly keyed as review/buyer media)
    for (const m of htmlChunk.matchAll(
      /"(?:reviewImages|reviewPhotos|buyerImages|reviewMediaUrls|customerMedia|ugcImages|customerImages|mediaList)"\s*:\s*\[([^\]]{0,8000})\]/gi
    )) {
      for (const u of m[1].matchAll(/"(https?:\/\/[^"]+)"/g)) {
        if (byKey.size >= 6) break;
        normalizeAndAdd(u[1], `${platformName} Review Media`);
      }
    }
    if (byKey.size < 6) {
      for (const sm of htmlChunk.matchAll(
        /<script[^>]+type=["']a-state["'][^>]*?(?:reviews-image-gallery|cr-media|review-image)[^>]*>([\s\S]*?)<\/script>/gi
      )) {
        for (const u of sm[1].matchAll(/"(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"/gi)) {
          if (byKey.size >= 6) break;
          normalizeAndAdd(u[1], `${platformName} Review Gallery`);
        }
      }
    }

    return Array.from(byKey.values()).slice(0, 6);
  }

  public parseDomReviewImages(htmlChunk: string, excludeAssetKeys: Set<string> = new Set<string>()): string[] {
    return this.parseDomReviewImagesWithMetadata(htmlChunk, excludeAssetKeys).map((r) => r.image_url);
  }
}

export const urlRetriever = new UrlRetrieverService();
export const urlRetrieverService = urlRetriever;
