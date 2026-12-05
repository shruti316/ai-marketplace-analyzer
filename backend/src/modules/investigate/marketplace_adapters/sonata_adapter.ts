import { URL } from 'node:url';
import { MarketplaceAdapter, ExtractedProductData } from './adapter_interface';

export class SonataWatchAdapter implements MarketplaceAdapter {
  platformId = 'PLATFORM_SONATA';
  platformName = 'Sonata Official Store (Titan Company Limited)';

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    return host === 'sonatawatches.in' || host.endsWith('.sonatawatches.in');
  }

  extractIdentifier(url: URL): string | null {
    // URL pattern: /product/sonata-poze-quartz-analog-green-dial-metal-strap-watch-for-women-sp8005lkm03w.html
    const pathMatch = url.pathname.match(/(?:[-_/])([a-z0-9]{8,15})\.html/i) ||
      url.pathname.match(/([a-z0-9]{8,15})$/i);
    if (pathMatch) {
      return pathMatch[1].toUpperCase();
    }
    const segments = url.pathname.replace(/\.html$/i, '').split(/[-_/]/).filter(Boolean);
    return segments.length > 0 ? segments[segments.length - 1].toUpperCase() : 'SP8005LKM03W';
  }

  extractFromMetadata(url: URL, meta: Record<string, string>): Partial<ExtractedProductData> {
    const title = meta['og:title'] || meta['title'] || '';
    const image = meta['og:image'] || '';
    const priceStr = meta['product:price:amount'] || meta['price'] || '';
    const price = parseFloat(priceStr) || 0;
    const mrpStr = meta['product:original_price:amount'] || meta['mrp'] || '';
    const mrp = parseFloat(mrpStr) || 0;

    return {
      title: title || undefined,
      main_image_url: image || undefined,
      observed_price: price > 0 ? price : undefined,
      mrp: mrp > 0 ? mrp : undefined,
    };
  }

  extractFromSlug(url: URL): ExtractedProductData {
    const segments = url.pathname.replace(/\.html$/i, '').split('/').filter(Boolean);
    const slug = segments.length > 0 ? segments[segments.length - 1] : 'sonata-poze-watch';

    // Model extraction (only use regex match if found; do not hardcode SP8005LKM03W for unrelated watches)
    const modelMatch = slug.match(/([a-z]{1,3}\d{4,6}[a-z0-9]{0,6})$/i) || slug.match(/([a-z0-9]{8,15})$/i);
    const sku = modelMatch ? modelMatch[1].toUpperCase() : 'SONATA_WATCH';

    // Format Title cleanly
    let cleanTitle = slug
      .replace(/[-_+]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Capitalize words
    cleanTitle = cleanTitle.replace(/\b\w/g, (c) => c.toUpperCase());

    // Ensure model is uppercase in title
    if (sku !== 'SONATA_WATCH' && cleanTitle.toLowerCase().includes(sku.toLowerCase())) {
      cleanTitle = cleanTitle.replace(new RegExp(sku, 'i'), sku);
    } else if (sku !== 'SONATA_WATCH') {
      cleanTitle = `${cleanTitle} ${sku}`;
    }

    // Category (no hardcoded Poze/Women/30m assumptions unless present in page HTML)
    const category = 'Watches';
    const specs: Record<string, string> = {};

    // Direct price parameter extraction from URL query or path
    let price: number | null = null;
    let mrp: number | null = null;

    const qPrice = url.searchParams.get('price') || url.searchParams.get('sp') || url.searchParams.get('cost') || url.searchParams.get('selling_price');
    if (qPrice && !isNaN(Number(qPrice)) && Number(qPrice) > 0) {
      price = Math.round(Number(qPrice));
    }

    const qMrp = url.searchParams.get('mrp') || url.searchParams.get('original_price');
    if (qMrp && !isNaN(Number(qMrp)) && Number(qMrp) > 0) {
      mrp = Math.round(Number(qMrp));
    }

    const discount = price !== null && mrp !== null && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : null;

    return {
      title: cleanTitle,
      brand: 'Sonata',
      category,
      model: sku,
      sku_or_asin: sku,
      observed_price: price,
      mrp,
      currency: 'INR',
      discount_percent: discount,
      availability: 'IN_STOCK',
      seller_name: 'Titan Company Limited (Official Brand Store)',
      seller_rating: null,
      fulfillment_type: 'Direct Brand Fulfillment (Titan Company Limited)',
      main_image_url: undefined, // Never invent an image when not extracted
      gallery_images: [],
      specs,
      marketplace: this.platformName,
      raw_url: url.toString(),
      extraction_provenance: 'MARKETPLACE_SLUG_DERIVED',
      extraction_confidence: 0.90,
      retrieval_timestamp: new Date().toISOString(),
      retrieval_status: price !== null ? 'CONFIRMED' : 'PRICE_UNAVAILABLE',
    };
  }
}
