// TrustSphere Marketplace Inspector - Amazon India Adapter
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

  window.AmazonAdapter = {
    matches(url) {
      return /amazon\.in/i.test(url);
    },

    extract() {
      const jsonLd = extractJsonLd();

      // Title
      let title = '';
      const titleEl = document.querySelector('#productTitle') || document.querySelector('h1.a-size-large');
      if (titleEl) {
        title = titleEl.textContent.trim();
      } else if (jsonLd && jsonLd.name) {
        title = jsonLd.name;
      } else {
        const metaTitle = document.querySelector('meta[name="title"]');
        if (metaTitle) title = metaTitle.content.trim();
      }

      // Price
      let price = null;
      const priceEl =
        document.querySelector('.priceToPay span.a-offscreen') ||
        document.querySelector('#corePriceDisplay_desktop_feature_div .a-price-whole') ||
        document.querySelector('#priceblock_ourprice') ||
        document.querySelector('#priceblock_dealprice') ||
        document.querySelector('span.a-price span.a-offscreen');
      if (priceEl) {
        price = parseNumber(priceEl.textContent);
      } else if (jsonLd && jsonLd.offers) {
        const offer = Array.isArray(jsonLd.offers) ? jsonLd.offers[0] : jsonLd.offers;
        price = parseNumber(offer.price);
      }

      // MRP
      let mrp = null;
      const mrpEl =
        document.querySelector('.basisPrice span.a-offscreen') ||
        document.querySelector('span[data-a-strike="true"] span.a-offscreen') ||
        document.querySelector('.a-text-price span.a-offscreen') ||
        document.querySelector('#priceblock_saleprice_td + tr strike');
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
          const discountEl = document.querySelector('.savingsPercentage');
          if (discountEl) {
            discount = parseNumber(discountEl.textContent);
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

      // Images (up to 5)
      const images = [];
      const landingImg = document.querySelector('#landingImage') || document.querySelector('#imgBlkFront');
      if (landingImg) {
        const dynImg = landingImg.getAttribute('data-a-dynamic-image');
        if (dynImg) {
          try {
            const parsed = JSON.parse(dynImg);
            const sorted = Object.keys(parsed).sort((a, b) => {
              const dimA = parsed[a][0] * parsed[a][1];
              const dimB = parsed[b][0] * parsed[b][1];
              return dimB - dimA;
            });
            images.push(...sorted.slice(0, 6));
          } catch (_) {}
        }
        if (images.length === 0 && landingImg.src) {
          images.push(landingImg.src);
        }
      }
      // Fallback secondary thumbnails (up to 6 distinct gallery images)
      const thumbEls = document.querySelectorAll('#altImages ul li.imageThumbnail img, #altImages ul li img');
      for (const thumb of thumbEls) {
        if (images.length >= 6) break;
        let src = thumb.src || '';
        if (src && !src.includes('pixel') && !src.includes('sprite')) {
          // Replace Amazon thumbnail dimensions to get high-res
          const hires = src.replace(/\._[A-Z0-9_,]+_\./, '._AC_SL1500_.');
          if (!images.includes(hires) && !images.includes(src)) {
            images.push(hires);
          }
        }
      }
      if (images.length === 0 && jsonLd && jsonLd.image) {
        const jImgs = Array.isArray(jsonLd.image) ? jsonLd.image : [jsonLd.image];
        images.push(...jImgs.slice(0, 6));
      }

      // Seller
      let seller = '';
      const sellerEl =
        document.querySelector('#sellerProfileTriggerId') ||
        document.querySelector('#merchant-info a') ||
        document.querySelector('#tabular-buybox .tabular-buybox-text:has(a) a');
      if (sellerEl) {
        seller = sellerEl.textContent.trim();
      } else {
        const merchantInfo = document.querySelector('#merchant-info');
        if (merchantInfo) {
          const mText = merchantInfo.textContent.trim();
          const match = mText.match(/(?:Sold by|Ships from and sold by)\s+([^.]+)/i);
          if (match && match[1]) seller = match[1].trim();
        }
      }

      // Rating Summary
      let ratingScore = null;
      const ratingEl = document.querySelector('#acrPopover span.a-size-base') || document.querySelector('.a-icon-star span.a-icon-alt');
      if (ratingEl) {
        ratingScore = parseNumber(ratingEl.textContent);
      }
      let ratingCount = 0;
      const countEl = document.querySelector('#acrCustomerReviewText');
      if (countEl) {
        ratingCount = parseNumber(countEl.textContent) || 0;
      }

      // Reviews extraction from visible DOM
      const reviews = [];
      const reviewBlocks = document.querySelectorAll('[data-hook="review"], .review, #cm-cr-dp-review-list .a-section.review');
      for (const block of reviewBlocks) {
        // Rating
        let star = 5;
        const starEl = block.querySelector('[data-hook="review-star-rating"] span, .a-icon-alt');
        if (starEl) {
          const match = starEl.textContent.match(/(\d+(?:\.\d+)?)/);
          if (match) star = Math.round(parseFloat(match[1]));
        }

        // Review Title
        let reviewTitle = '';
        const titleEl = block.querySelector('[data-hook="review-title"] span, [data-hook="review-title"], .review-title');
        if (titleEl) {
          reviewTitle = titleEl.textContent.trim();
          if (reviewTitle.toLowerCase().includes('reviewed in') || reviewTitle.toLowerCase().includes('stars')) {
            reviewTitle = '';
          }
        }

        // Review Text
        let text = '';
        const bodyEl = block.querySelector('[data-hook="review-body"] span, .review-text-content span, [data-hook="review-collapsed"] span');
        if (bodyEl) {
          text = bodyEl.textContent.trim();
        }

        // Review Date
        let date = '';
        const dateEl = block.querySelector('[data-hook="review-date"]');
        if (dateEl) {
          date = dateEl.textContent.trim();
        }

        // Reviewer Name
        let author = '';
        const authorEl = block.querySelector('.a-profile-name');
        if (authorEl) {
          author = authorEl.textContent.trim();
        }

        // Verified purchase
        const isVerified = Boolean(block.querySelector('[data-hook="avp-badge"]')) || /verified purchase/i.test(block.textContent);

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

      // Anonymized buyer review photos (max 6; never associate reviewer/buyer names with photos; listing exclusion enforced centrally by backend)
      const reviewImageSet = new Set();
      const reviewImageKeys = new Set();
      const addCandidateReviewUrl = (rawSrc) => {
        if (!rawSrc || reviewImageSet.size >= 6) return;
        const clean = String(rawSrc).trim();
        const lowerSrc = clean.toLowerCase();
        if (
          !/^https?:\/\//i.test(clean) ||
          lowerSrc.includes('avatar') ||
          lowerSrc.includes('profile') ||
          lowerSrc.includes('sprite') ||
          lowerSrc.includes('pixel') ||
          lowerSrc.includes('transparent') ||
          lowerSrc.includes('icon')
        ) {
          return;
        }
        const hiresReview = clean.replace(/\._[A-Z0-9_,]+_?\./, '._SL1000_.');
        const assetKey = hiresReview.replace(/\._[A-Z0-9_,]+_\./, '.').split('?')[0].toLowerCase();
        if (reviewImageKeys.has(assetKey)) return;
        reviewImageKeys.add(assetKey);
        reviewImageSet.add(hiresReview);
      };

      const reviewImgEls = document.querySelectorAll(
        'img[data-hook="review-image-tile"], img[data-hook*="review-image"], .review-image-tile-section img, #cm-cr-dp-review-images img, [data-hook="cm-cr-dp-review-images"] img, [data-hook="cr-media-carousel"] img, .cr-lightbox-image-thumbnail img, [data-hook="review"] img'
      );
      for (const rImg of reviewImgEls) {
        if (reviewImageSet.size >= 6) break;
        const rawSrc =
          rImg.getAttribute('data-old-hires') ||
          rImg.getAttribute('data-a-hires') ||
          rImg.getAttribute('data-image-src') ||
          rImg.getAttribute('data-src') ||
          rImg.getAttribute('src') ||
          rImg.src ||
          '';
        addCandidateReviewUrl(rawSrc);
      }
      if (reviewImageSet.size < 6) {
        const mediaNodes = document.querySelectorAll(
          '[data-mediatype="IMAGE"][data-url], [data-mediatype="IMAGE"][data-thumbnailurl], [data-lazyimagesource], [data-csa-c-slot-id*="cm_cr_image_carousel"][data-url]'
        );
        for (const el of mediaNodes) {
          if (reviewImageSet.size >= 6) break;
          const rawUrl = el.getAttribute('data-lazyimagesource') || el.getAttribute('data-url') || el.getAttribute('data-thumbnailurl') || '';
          addCandidateReviewUrl(rawUrl);
        }
      }
      if (reviewImageSet.size < 6) {
        const bgEls = document.querySelectorAll(
          '#cm-cr-dp-review-images [style*="background-image"], .cr-media-carousel [style*="background-image"], .cr-lightbox-image-thumbnail [style*="background-image"]'
        );
        for (const el of bgEls) {
          if (reviewImageSet.size >= 6) break;
          const styleStr = el.getAttribute('style') || '';
          const m = styleStr.match(/url\(["']?(https?:\/\/[^)"']+)["']?\)/i);
          if (m && m[1]) addCandidateReviewUrl(m[1]);
        }
      }

      // Extract ASIN / Identifier
      let identifier = '';
      const asinMatch = window.location.pathname.match(/\/dp\/([A-Z0-9]{10})/i) || window.location.pathname.match(/\/product\/([A-Z0-9]{10})/i);
      if (asinMatch) identifier = asinMatch[1];

      return {
        url: window.location.href,
        marketplace: 'Amazon India',
        source: 'browser_extension',
        identifier,
        title,
        price,
        mrp,
        discount,
        is_price_inconsistent: isPriceInconsistent,
        price_anomaly_reason: priceAnomalyReason,
        price_extraction_status: extractionStatus,
        seller: seller || 'Amazon Retail / Marketplace Seller',
        ratingSummary: {
          score: ratingScore,
          count: ratingCount
        },
        images: images.filter(Boolean),
        review_images: Array.from(reviewImageSet),
        reviews
      };
    }
  };
})();
