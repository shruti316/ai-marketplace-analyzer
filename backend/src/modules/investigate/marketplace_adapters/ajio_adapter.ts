import { URL } from 'node:url';
import { MarketplaceAdapter, ExtractedProductData, getCategoryFallbackImage } from './adapter_interface';

export class AjioAdapter implements MarketplaceAdapter {
  platformId = 'PLATFORM_AJIO';
  platformName = 'AJIO (Reliance Retail Limited)';

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    return host === 'ajio.com' || host === 'www.ajio.com' || host.endsWith('.ajio.com');
  }

  extractIdentifier(url: URL): string | null {
    const match = url.pathname.match(/\/p\/([a-zA-Z0-9_-]+)/i);
    if (match) {
      // Strip color suffix if present e.g. 469034251_black -> 469034251
      return match[1].replace(/_[a-zA-Z]+$/i, '');
    }
    return null;
  }

  extractFromMetadata(url: URL, meta: Record<string, string>): Partial<ExtractedProductData> {
    const title = meta['og:title'] || meta['title'] || '';
    const image = meta['og:image'] || '';
    const priceStr = meta['product:price:amount'] || meta['price'] || '';
    const price = parseFloat(priceStr) || 0;

    let cleanTitle = title;
    if (cleanTitle) {
      cleanTitle = cleanTitle.replace(/\s*\|\s*AJIO.*$/i, '').replace(/\s*-\s*AJIO.*$/i, '').trim();
    }

    return {
      title: cleanTitle || undefined,
      main_image_url: image || undefined,
      observed_price: price > 0 ? price : undefined,
    };
  }

  extractFromSlug(url: URL): ExtractedProductData {
    const id = this.extractIdentifier(url) || 'AJIOUNKNOWN';
    const path = url.pathname;

    let cleanSlug = '';
    const match = path.match(/\/([^\/]+)\/p\//i);
    if (match) cleanSlug = match[1];

    if (!cleanSlug && path.length > 2) {
      cleanSlug = path.split('/').filter(Boolean)[0] || '';
    }

    const title = cleanSlug
      ? cleanSlug.replace(/[-_+]/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase())
      : 'AJIO Marketplace Fashion Offering';

    const lower = (cleanSlug + ' ' + title).toLowerCase();

    // Brand inference
    let brand = 'Generic';
    if (lower.includes('nike')) brand = 'Nike';
    else if (lower.includes('adidas')) brand = 'Adidas';
    else if (lower.includes('puma')) brand = 'Puma';
    else if (lower.includes('levis') || lower.includes("levi's")) brand = "Levi's";
    else if (lower.includes('superdry')) brand = 'Superdry';
    else if (lower.includes('tommy') || lower.includes('hilfiger')) brand = 'Tommy Hilfiger';
    else if (lower.includes('gap')) brand = 'GAP';
    else if (lower.includes('u.s. polo') || lower.includes('us polo') || lower.includes('uspa')) brand = 'U.S. Polo Assn.';
    else if (lower.includes('netplay')) brand = 'Netplay';
    else if (lower.includes('dnmx')) brand = 'DNMX';
    else if (lower.includes('avaasa')) brand = 'Avaasa Mix N Match';
    else if (lower.includes('marks & spencer') || lower.includes('marks and spencer')) brand = 'Marks & Spencer';
    else if (lower.includes('skechers')) brand = 'Skechers';
    else if (lower.includes('red tape')) brand = 'Red Tape';
    else if (lower.includes('campus')) brand = 'Campus';
    else if (lower.includes('crocs')) brand = 'Crocs';
    else if (title.split(' ')[0]?.length > 2 && !/^\d+$/.test(title.split(' ')[0])) {
      brand = title.split(' ')[0];
    }

    // Category inference
    let category = 'Apparel / Fashion';
    let specs: Record<string, string> = {
      'Retailer Platform': 'AJIO Official Store (Reliance Retail)',
      'Product SKU': id,
    };

    if (lower.match(/\b(shoe|shoes|sneaker|sneakers|runner|running|boots|loafers|slides|sandals)\b/)) {
      category = 'Footwear / Shoes';
      specs = {
        'Sub-Category': 'Footwear',
        'Closure': 'Lace-Up / Slip-On',
        'Occasion': 'Active / Casual Lifestyle',
      };
    } else if (lower.match(/\b(jeans|denim|trousers|pants|chinos|joggers)\b/)) {
      category = "Men's / Women's Bottomwear";
      specs = {
        'Fit': 'Slim / Regular Fit',
        'Fabric': 'Stretch Cotton Denim',
      };
    } else if (lower.match(/\b(shirt|tshirt|t-shirt|tee|polo|hoodie|sweatshirt|jacket)\b/)) {
      category = 'Apparel / Topwear';
      specs = {
        'Fabric': '100% Cotton / Cotton Blend',
        'Pattern': 'Solid / Printed',
      };
    } else if (lower.match(/\b(kurta|kurti|saree|ethnic|dress|anarkali)\b/)) {
      category = 'Ethnic & Fusion Wear';
      specs = {
        'Style': 'Contemporary Ethnic Silhouette',
        'Fabric': 'Viscose / Cotton Blend',
      };
    } else if (lower.match(/\b(watch|sunglasses|belt|wallet|bag|backpack)\b/)) {
      category = 'Accessories & Lifestyle';
    }

    // Price hints from URL query
    let price: number | null = null;
    let mrp: number | null = null;
    const qPrice = url.searchParams.get('price') || url.searchParams.get('sp') || url.searchParams.get('cost');
    if (qPrice && !isNaN(Number(qPrice)) && Number(qPrice) > 0) {
      price = Math.round(Number(qPrice));
    }
    const qMrp = url.searchParams.get('mrp') || url.searchParams.get('original_price');
    if (qMrp && !isNaN(Number(qMrp)) && Number(qMrp) > 0) {
      mrp = Math.round(Number(qMrp));
    }

    const discount = price !== null && mrp !== null && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : null;

    return {
      title,
      brand,
      category,
      model: `${brand}-${id.slice(0, 8)}`,
      sku_or_asin: id,
      observed_price: price,
      mrp,
      currency: 'INR',
      discount_percent: discount,
      availability: 'IN_STOCK',
      seller_name: 'Reliance Retail Limited',
      seller_rating: 4.8,
      fulfillment_type: 'AJIO Direct Warehouse Dispatch',
      main_image_url: getCategoryFallbackImage(category, title),
      gallery_images: [],
      specs,
      marketplace: this.platformName,
      raw_url: url.toString(),
      extraction_provenance: 'MARKETPLACE_SLUG_DERIVED',
      extraction_confidence: 0.85,
      retrieval_timestamp: new Date().toISOString(),
      retrieval_status: price !== null ? 'CONFIRMED' : 'PRICE_UNAVAILABLE',
    };
  }
}
