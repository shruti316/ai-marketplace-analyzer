// TrustSphere Marketplace Inspector - Myntra Adapter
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

  window.MyntraAdapter = {
    matches(url) {
      return /myntra\.com/i.test(url);
    },

    extract() {
      const jsonLd = extractJsonLd();

      // Title
      let title = '';
      const brandEl = document.querySelector('h1.pdp-title');
      const nameEl = document.querySelector('h1.pdp-name');
      if (brandEl && nameEl) {
        title = `${brandEl.textContent.trim()} ${nameEl.textContent.trim()}`;
      } else if (nameEl) {
        title = nameEl.textContent.trim();
      } else if (jsonLd && jsonLd.name) {
        title = jsonLd.name;
      }

      // Price
      let price = null;
      const priceEl = document.querySelector('span.pdp-price strong') || document.querySelector('span.pdp-price');
      if (priceEl) {
        price = parseNumber(priceEl.textContent);
      } else if (jsonLd && jsonLd.offers) {
        const offer = Array.isArray(jsonLd.offers) ? jsonLd.offers[0] : jsonLd.offers;
        price = parseNumber(offer.price);
      }

      // MRP
      let mrp = null;
      const mrpEl = document.querySelector('span.pdp-mrp s') || document.querySelector('span.pdp-mrp');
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
          const discEl = document.querySelector('span.pdp-discount');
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
      const imgEls = document.querySelectorAll('div.image-grid-image, div.image-grid-container img');
      for (const el of imgEls) {
        if (images.length >= 5) break;
        let url = '';
        if (el.style && el.style.backgroundImage) {
          const m = el.style.backgroundImage.match(/url\(["']?([^"']+)["']?\)/);
          if (m) url = m[1];
        } else if (el.src) {
          url = el.src;
        }
        if (url && !images.includes(url)) images.push(url);
      }
      if (images.length === 0 && jsonLd && jsonLd.image) {
        const jImgs = Array.isArray(jsonLd.image) ? jsonLd.image : [jsonLd.image];
        images.push(...jImgs.slice(0, 5));
      }

      // Seller
      let seller = '';
      if (brandEl) {
        seller = `${brandEl.textContent.trim()} Official / Authorized Distributor`;
      } else if (jsonLd && jsonLd.brand) {
        const b = typeof jsonLd.brand === 'object' ? jsonLd.brand.name : jsonLd.brand;
        seller = `${b} Brand Store`;
      }

      // Rating Summary
      let ratingScore = null;
      const ratingScoreEl = document.querySelector('div.index-overallRating div');
      if (ratingScoreEl) {
        ratingScore = parseNumber(ratingScoreEl.textContent);
      }

      // Reviews
      const reviews = [];
      const reviewBlocks = document.querySelectorAll('div.user-review-main, div.detailed-reviews-userReviewsContainer div.user-review-reviewTextWrapper');
      for (const block of reviewBlocks) {
        let star = 5;
        const starEl = block.querySelector('span.user-review-starRating, div.user-review-rating');
        if (starEl) {
          star = Math.round(parseNumber(starEl.textContent) || 5);
        }

        let reviewTitle = '';
        const titleEl = block.querySelector('div.user-review-reviewTitle, p.user-review-reviewTitle');
        if (titleEl) {
          reviewTitle = titleEl.textContent.trim();
        }

        let text = '';
        const textEl = block.querySelector('div.user-review-reviewTextWrapper, p.user-review-reviewText');
        if (textEl) {
          text = textEl.textContent.trim();
        }

        let date = '';
        const dateEl = block.querySelector('div.user-review-left span:last-child');
        if (dateEl) {
          date = dateEl.textContent.trim();
        }

        let author = '';
        const authorEl = block.querySelector('div.user-review-left span:first-child');
        if (authorEl) {
          author = authorEl.textContent.trim();
        }

        const isVerified = Boolean(block.querySelector('span.user-review-verified')) || /verified/i.test(block.textContent);

        if (text && text.length > 3) {
          reviews.push({
            rating: star,
            title: reviewTitle || undefined,
            text,
            date,
            author,
            verified_purchase: isVerified,
            source: 'browser_extension'
          });
        }
      }

      // Identifier
      let identifier = '';
      const idMatch = window.location.pathname.match(/\/(\d+)\/buy/i) || window.location.pathname.match(/\/(\d+)$/i);
      if (idMatch) identifier = idMatch[1];

      return {
        url: window.location.href,
        marketplace: 'Myntra',
        source: 'browser_extension',
        identifier,
        title,
        price,
        mrp,
        discount,
        is_price_inconsistent: isPriceInconsistent,
        price_anomaly_reason: priceAnomalyReason,
        price_extraction_status: extractionStatus,
        seller: seller || 'Myntra Fashion Marketplace',
        ratingSummary: {
          score: ratingScore,
          count: reviews.length
        },
        images: images.filter(Boolean),
        reviews
      };
    }
  };
})();
