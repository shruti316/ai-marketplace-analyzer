// TrustSphere Marketplace Inspector - Croma Adapter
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

  window.CromaAdapter = {
    matches(url) {
      return /croma\.com/i.test(url);
    },

    extract() {
      const jsonLd = extractJsonLd();

      // Title
      let title = '';
      const titleEl = document.querySelector('h1.pd-title') || document.querySelector('h1.product-title') || document.querySelector('.pdp-title') || document.querySelector('h1');
      if (titleEl) {
        title = titleEl.textContent.trim();
      } else if (jsonLd && jsonLd.name) {
        title = jsonLd.name;
      } else {
        const metaTitle = document.querySelector('meta[property="og:title"]') || document.querySelector('meta[name="title"]');
        if (metaTitle && metaTitle.content) title = metaTitle.content.replace(/\s*\|\s*Croma.*$/i, '').trim();
      }

      // Price
      let price = null;
      const priceEl = document.querySelector('span.amount') || document.querySelector('span.new-price') || document.querySelector('span.pd-price') || document.querySelector('.price-box span.price');
      if (priceEl) {
        price = parseNumber(priceEl.textContent);
      } else if (jsonLd && jsonLd.offers) {
        const offer = Array.isArray(jsonLd.offers) ? jsonLd.offers[0] : jsonLd.offers;
        price = parseNumber(offer.price);
      }

      // MRP
      let mrp = null;
      const mrpEl = document.querySelector('span.old-price') || document.querySelector('span.strike') || document.querySelector('.mrp-text') || document.querySelector('span.mrp');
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
          const discEl = document.querySelector('span.discount') || document.querySelector('span.percent-off') || document.querySelector('.discount-tag');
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
      const imgEls = document.querySelectorAll('.product-image img, .pdp-image img, .thumbnail-img img, .main-image img, img[class*="product"]');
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
      let seller = 'Infiniti Retail Limited (Croma Official)';
      const sellerEl = document.querySelector('.seller-info') || document.querySelector('.sold-by');
      if (sellerEl) {
        seller = sellerEl.textContent.trim();
      }

      // Rating Summary
      let ratingScore = null;
      let ratingCount = 0;
      const ratingScoreEl = document.querySelector('.rating-star') || document.querySelector('.rating-value') || document.querySelector('.avg-rating');
      if (ratingScoreEl) {
        ratingScore = parseNumber(ratingScoreEl.textContent);
      }
      const countEl = document.querySelector('.rating-count') || document.querySelector('.review-count');
      if (countEl) {
        ratingCount = parseNumber(countEl.textContent) || 0;
      }

      // Reviews
      const reviews = [];
      const reviewBlocks = document.querySelectorAll(
        '.cp-review-item, .review-comment, .review-desc, .review-text, div[class*="review-item"], div[class*="reviewCard"], div[class*="customer-review"]'
      );

      for (const block of reviewBlocks) {
        let star = 5;
        const starEl = block.querySelector('[class*="star"], [class*="rating"]');
        if (starEl) {
          const num = parseNumber(starEl.textContent);
          if (num && num >= 1 && num <= 5) star = Math.round(num);
        }

        let reviewTitle = '';
        const titleEl = block.querySelector('.review-title, .review-head, [class*="title"]');
        if (titleEl) {
          reviewTitle = titleEl.textContent.trim();
        }

        let text = '';
        const textEl = block.querySelector('.review-desc, .review-comment, .review-text, p[class*="text"], p[class*="comment"]') || block;
        if (textEl) {
          text = textEl.textContent.trim();
        }

        let date = '';
        const dateEl = block.querySelector('.review-date, .date-stamp, [class*="date"]');
        if (dateEl) {
          date = dateEl.textContent.trim();
        }

        let author = 'Croma Customer';
        const authorEl = block.querySelector('.user-name, .reviewer-name, .author-name, [class*="author"]');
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

      // Identifier
      let identifier = '';
      const idMatch = window.location.pathname.match(/\/p\/(\d+)/i) || window.location.pathname.match(/\/([0-9]{5,})/i);
      if (idMatch) identifier = idMatch[1];

      return {
        url: window.location.href,
        marketplace: 'Croma',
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
