// TrustSphere Marketplace Inspector - Decathlon Adapter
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

  window.DecathlonAdapter = {
    matches(url) {
      return /decathlon\.in/i.test(url);
    },

    extract() {
      const jsonLd = extractJsonLd();

      // Title
      let title = '';
      const titleEl = document.querySelector('h1.product-title') || document.querySelector('h1[data-testid="product-title"]') || document.querySelector('h1');
      if (titleEl) {
        title = titleEl.textContent.trim();
      } else if (jsonLd && jsonLd.name) {
        title = jsonLd.name;
      } else {
        const metaTitle = document.querySelector('meta[property="og:title"]') || document.querySelector('meta[name="title"]');
        if (metaTitle && metaTitle.content) title = metaTitle.content.replace(/\s*\|\s*Decathlon.*$/i, '').trim();
      }

      // Price
      let price = null;
      const priceEl = document.querySelector('span.current-price') || document.querySelector('span[data-testid="price"]') || document.querySelector('.price-current') || document.querySelector('.price');
      if (priceEl) {
        price = parseNumber(priceEl.textContent);
      } else if (jsonLd && jsonLd.offers) {
        const offer = Array.isArray(jsonLd.offers) ? jsonLd.offers[0] : jsonLd.offers;
        price = parseNumber(offer.price);
      }

      // MRP
      let mrp = null;
      const mrpEl = document.querySelector('span.cross-price') || document.querySelector('span[data-testid="mrp"]') || document.querySelector('.strike-price') || document.querySelector('.mrp');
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
          const discEl = document.querySelector('span.discount-tag') || document.querySelector('.percentage-off') || document.querySelector('[data-testid="discount"]');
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
      const imgEls = document.querySelectorAll('img[data-testid="product-image"], .gallery img, .carousel-cell img, img[class*="product"]');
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
      let seller = 'Decathlon Sports India Official';
      const sellerEl = document.querySelector('.seller-info') || document.querySelector('.sold-by');
      if (sellerEl) {
        seller = sellerEl.textContent.trim();
      }

      // Rating Summary
      let ratingScore = null;
      let ratingCount = 0;
      const ratingScoreEl = document.querySelector('.bv-rating-ratio') || document.querySelector('.avg-rating') || document.querySelector('[data-testid="rating"]');
      if (ratingScoreEl) {
        ratingScore = parseNumber(ratingScoreEl.textContent);
      }
      const countEl = document.querySelector('.bv-rating-count') || document.querySelector('.total-reviews') || document.querySelector('[data-testid="reviews-count"]');
      if (countEl) {
        ratingCount = parseNumber(countEl.textContent) || 0;
      }

      // Reviews (Decathlon SvelteKit PDP Review Cards & Legacy BazaarVoice Containers)
      const reviews = [];
      const seenReviewKeys = new Set();
      const reviewBlocks = document.querySelectorAll(
        '#reviews article, section#reviews [data-test-id*="review-card"], section#reviews [data-test-id*="review-item"], .bv-content-summary-body-text, div.review__item, .customer-review-text, div[class*="review-card"], div[class*="reviewItem"], .bv-content-item'
      );

      for (const block of reviewBlocks) {
        let star = 5;
        const starEl = block.querySelector('.bv-rating-ratio, [class*="rating"], [class*="star"], [aria-label*="out of 5"]');
        if (starEl) {
          const num = parseNumber(starEl.getAttribute('aria-label') || starEl.textContent);
          if (num && num >= 1 && num <= 5) star = Math.round(num);
        }

        let reviewTitle = '';
        const titleEl = block.querySelector('.bv-content-title, .review-title, h3, h4, [class*="title"]');
        if (titleEl) {
          reviewTitle = titleEl.textContent.trim();
        }

        let text = '';
        const textEl = block.querySelector('.bv-content-summary-body-text, .review__item-body, .review-text, p[class*="comment"], p') || block;
        if (textEl) {
          text = textEl.textContent.trim();
        }

        let date = '';
        const dateEl = block.querySelector('.bv-content-datetime, .review-date, time, [class*="date"]');
        if (dateEl) {
          date = dateEl.getAttribute('datetime') || dateEl.textContent.trim();
        }

        let author = 'Decathlon Athlete / Buyer';
        const authorEl = block.querySelector('.bv-author, .reviewer-name, [class*="author"]');
        if (authorEl && authorEl.textContent.trim().length > 1) {
          author = authorEl.textContent.trim();
        }

        const isVerified = Boolean(block.querySelector('[class*="verified"], [class*="certified"], .bv-badge-verified')) || /verified/i.test(block.textContent);
        const dedupeKey = `${author}::${text}`.toLowerCase();

        if (text && text.length > 3 && !/^(read more|verified|helpful)/i.test(text) && !seenReviewKeys.has(dedupeKey)) {
          seenReviewKeys.add(dedupeKey);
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
      const idMatch = window.location.pathname.match(/\/p\/([a-zA-Z0-9_-]+)/i);
      if (idMatch) identifier = idMatch[1];

      return {
        url: window.location.href,
        marketplace: 'Decathlon',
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
