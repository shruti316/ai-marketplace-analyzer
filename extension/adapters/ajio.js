// TrustSphere Marketplace Inspector - AJIO Adapter
(function () {
  'use strict';

  function parseNumber(str) {
    if (!str) return null;
    const cleaned = String(str).replace(/[^\d.]/g, '');
    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
  }

  function extractJsonLd() {
    try {
      const scripts = document.querySelectorAll('script[type="application/ld+json"]');
      for (const s of scripts) {
        const parsed = JSON.parse(s.textContent || '{}');
        if (parsed['@type'] === 'Product' || (Array.isArray(parsed) && parsed.some(p => p['@type'] === 'Product'))) {
          return Array.isArray(parsed) ? parsed.find(p => p['@type'] === 'Product') : parsed;
        }
      }
    } catch (_) {}
    return null;
  }

  window.AjioAdapter = {
    matches(url) {
      return /ajio\.com/i.test(url);
    },

    extract() {
      const jsonLd = extractJsonLd();

      // Title
      let title = '';
      const brandEl = document.querySelector('h2.brand-name') || document.querySelector('.prod-brand');
      const nameEl = document.querySelector('h1.prod-name') || document.querySelector('.prod-title') || document.querySelector('h1.product-title');
      if (brandEl && nameEl) {
        title = `${brandEl.textContent.trim()} ${nameEl.textContent.trim()}`;
      } else if (nameEl) {
        title = nameEl.textContent.trim();
      } else if (jsonLd && jsonLd.name) {
        title = jsonLd.name;
      } else {
        const metaTitle = document.querySelector('meta[property="og:title"]') || document.querySelector('meta[name="title"]');
        if (metaTitle && metaTitle.content) title = metaTitle.content.replace(/\s*\|\s*AJIO.*$/i, '').trim();
      }

      // Price
      let price = null;
      const priceEl = document.querySelector('span.prod-sp') || document.querySelector('.prod-discnt-price') || document.querySelector('span.sp-price') || document.querySelector('.price-info .price');
      if (priceEl) {
        price = parseNumber(priceEl.textContent);
      } else if (jsonLd && jsonLd.offers) {
        const offer = Array.isArray(jsonLd.offers) ? jsonLd.offers[0] : jsonLd.offers;
        price = parseNumber(offer.price);
      }

      // MRP
      let mrp = null;
      const mrpEl = document.querySelector('span.prod-cp') || document.querySelector('.prod-orig-price') || document.querySelector('span.mrp-price') || document.querySelector('.mrp');
      if (mrpEl) {
        mrp = parseNumber(mrpEl.textContent);
      }

      // Discount & Price Consistency Validation
      let discount = null;
      let isPriceInconsistent = false;
      let priceAnomalyReason = null;
      let extractionStatus = 'NOT_FOUND';

      if (price && mrp) {
        if (price > mrp) {
          isPriceInconsistent = true;
          priceAnomalyReason = `Selling price (₹${price}) exceeds claimed MRP (₹${mrp}). Inconsistent price relationship.`;
          discount = null; // Invariant: Never display negative discount!
          extractionStatus = 'INVALID_PRICE_DATA';
        } else {
          const discEl = document.querySelector('span.prod-disc') || document.querySelector('.discount-percent');
          if (discEl) {
            discount = parseNumber(discEl.textContent);
          } else {
            discount = Math.round(((mrp - price) / mrp) * 100);
          }
          extractionStatus = 'EXTRACTED';
        }
      } else if (price && !mrp) {
        discount = null; // Invariant: If MRP is unavailable, display discount as unavailable!
        extractionStatus = 'PARTIALLY_EXTRACTED';
      } else if (!price && mrp) {
        discount = null;
        extractionStatus = 'MANUAL_INPUT_REQUIRED';
      }

      // Images
      const images = [];
      const imgEls = document.querySelectorAll('.img-holder img, .slider-img img, .preview-image img, div[class*="image-container"] img');
      for (const el of imgEls) {
        if (images.length >= 5) break;
        let url = el.getAttribute('data-src') || el.src || '';
        if (url && !url.includes('data:image') && !images.includes(url)) {
          images.push(url);
        }
      }
      if (images.length === 0 && jsonLd && jsonLd.image) {
        const jImgs = Array.isArray(jsonLd.image) ? jsonLd.image : [jsonLd.image];
        images.push(...jImgs.slice(0, 5));
      }

      // Seller
      let seller = 'Reliance Retail Limited (AJIO Official)';
      const sellerEl = document.querySelector('.seller-info') || document.querySelector('.merchant-name');
      if (sellerEl) {
        seller = sellerEl.textContent.trim();
      }

      // Rating Summary
      let ratingScore = null;
      let ratingCount = 0;
      const ratingScoreEl = document.querySelector('.prod-rating-score') || document.querySelector('.avg-rating') || document.querySelector('span[class*="rating"]');
      if (ratingScoreEl) {
        ratingScore = parseNumber(ratingScoreEl.textContent);
      }
      const countEl = document.querySelector('.prod-rating-count') || document.querySelector('.total-ratings');
      if (countEl) {
        ratingCount = parseNumber(countEl.textContent) || 0;
      }

      // Reviews
      const reviews = [];
      const reviewBlocks = document.querySelectorAll(
        '.review-description, .customer-review-body, .prod-review-text, .customer-review, div[class*="review-card"], div[class*="review-item"], div[class*="reviewBlock"]'
      );

      for (const block of reviewBlocks) {
        let star = 5;
        const starEl = block.querySelector('[class*="star"], [class*="rating"]');
        if (starEl) {
          const num = parseNumber(starEl.textContent);
          if (num && num >= 1 && num <= 5) star = Math.round(num);
        }

        let reviewTitle = '';
        const titleEl = block.querySelector('.review-title, .review-heading, [class*="title"]');
        if (titleEl) {
          reviewTitle = titleEl.textContent.trim();
        }

        let text = '';
        const textEl = block.querySelector('.review-description, .customer-review-body, .prod-review-text, p[class*="text"], p[class*="comment"]') || block;
        if (textEl) {
          text = textEl.textContent.trim().replace(/^READ MORE$/i, '').trim();
        }

        let date = '';
        const dateEl = block.querySelector('.review-date, .date, [class*="date"]');
        if (dateEl) {
          date = dateEl.textContent.trim();
        }

        let author = 'AJIO Customer';
        const authorEl = block.querySelector('.reviewer-name, .customer-name, [class*="author"], [class*="name"]');
        if (authorEl && authorEl.textContent.trim().length > 1) {
          author = authorEl.textContent.trim();
        }

        const isVerified = Boolean(block.querySelector('[class*="verified"], [class*="certified"]')) || /verified/i.test(block.textContent);

        if (text && text.length > 3 && !/^(read more|verified|helpful)/i.test(text)) {
          reviews.push({
            rating: star,
            title: reviewTitle || undefined,
            text,
            date: date || new Date().toISOString().slice(0, 10),
            author,
            verified_purchase: isVerified,
            source: 'browser_extension'
          });
        }
      }

      // Identifier (SKU / Product Code)
      let identifier = '';
      const skuMatch = window.location.pathname.match(/\/p\/([a-zA-Z0-9_-]+)/i);
      if (skuMatch) identifier = skuMatch[1].replace(/_[a-zA-Z]+$/i, '');

      return {
        url: window.location.href,
        marketplace: 'AJIO',
        source: 'browser_extension',
        identifier,
        title,
        price,
        mrp,
        discount,
        is_price_inconsistent: isPriceInconsistent,
        price_anomaly_reason: priceAnomalyReason,
        price_extraction_status: extractionStatus,
        seller,
        ratingSummary: {
          score: ratingScore,
          count: ratingCount || reviews.length
        },
        images: images.filter(Boolean),
        reviews
      };
    }
  };
})();
