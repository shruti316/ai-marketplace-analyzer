// TrustSphere Marketplace Inspector - Flipkart Adapter
(function () {
  'use strict';

  function parseNumber(str) {
    if (!str) return null;
    const cleaned = String(str).replace(/[^\d.]/g, '');
    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
  }

  window.FlipkartAdapter = {
    matches(url) {
      return /flipkart\.com/i.test(url);
    },

    extract() {
      // Title
      let title = '';
      const titleEl = document.querySelector('h1.yhB1nd') || document.querySelector('span.B_NuCI') || document.querySelector('h1._6EBuvT');
      if (titleEl) {
        title = titleEl.textContent.trim();
      } else {
        const ogTitle = document.querySelector('meta[property="og:title"]');
        if (ogTitle) title = ogTitle.content.trim();
      }

      // Price
      let price = null;
      const priceEl = document.querySelector('div.Nx9bqj') || document.querySelector('div._30jeq3') || document.querySelector('div._16Jk6d');
      if (priceEl) {
        price = parseNumber(priceEl.textContent);
      }

      // MRP
      let mrp = null;
      const mrpEl = document.querySelector('div.yRaY8j') || document.querySelector('div._3I9_wc') || document.querySelector('div._2p6XSc');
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
          const discEl = document.querySelector('div.UkUFwK') || document.querySelector('div._3Ay6Sb');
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
      const mainImg = document.querySelector('img._53J4C-') || document.querySelector('img._396cs4') || document.querySelector('div._396QI4 img');
      if (mainImg && mainImg.src) {
        images.push(mainImg.src.replace(/\/image\/[0-9]+\/[0-9]+\//, '/image/832/832/'));
      }
      const thumbEls = document.querySelectorAll('ul._3GnUWp img, ul._10Ermr img, div._2_AcLJ img');
      for (const t of thumbEls) {
        if (images.length >= 6) break;
        let src = t.src || '';
        if (src && !src.includes('data:image')) {
          const hires = src.replace(/\/image\/[0-9]+\/[0-9]+\//, '/image/832/832/');
          if (!images.includes(hires)) images.push(hires);
        }
      }

      // Seller
      let seller = '';
      const sellerEl = document.querySelector('#sellerName span') || document.querySelector('div._1RLviY span') || document.querySelector('div.P3dC2i span');
      if (sellerEl) {
        seller = sellerEl.textContent.trim();
      }

      // Rating Summary
      let ratingScore = null;
      const ratingScoreEl = document.querySelector('div._3LWZlK') || document.querySelector('div.XQDdHH');
      if (ratingScoreEl) {
        ratingScore = parseNumber(ratingScoreEl.textContent);
      }

      // Reviews
      const reviews = [];
      const reviewBlocks = document.querySelectorAll('div._27M-vq, div._16PBlm, div.RcXBOT');
      for (const block of reviewBlocks) {
        let star = 5;
        const starEl = block.querySelector('div._3LWZlK, div.XQDdHH');
        if (starEl) {
          star = Math.round(parseNumber(starEl.textContent) || 5);
        }

        let reviewTitle = '';
        const titleEl = block.querySelector('p._2-N8zT, div.row > p._2-N8zT, div._2-N8zT');
        if (titleEl) {
          reviewTitle = titleEl.textContent.trim();
        }

        let text = '';
        const textEl = block.querySelector('div.t-ZTKy div div, div.ZmyHeo div div, div.t-ZTKy, div.ZmyHeo');
        if (textEl) {
          text = textEl.textContent.trim().replace(/READ MORE$/i, '').trim();
        }

        let date = '';
        const dateEl = block.querySelector('p._2sc7ZR, div._2sc7ZR');
        if (dateEl) {
          date = dateEl.textContent.trim();
        }

        let author = '';
        const authorEl = block.querySelector('p._2V3RWh, p._2sc7ZR._2V3RWh');
        if (authorEl) {
          author = authorEl.textContent.trim();
        }

        const isVerified = Boolean(block.querySelector('span._2mcDuH, span._1eF84H')) || /certified buyer/i.test(block.textContent);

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
      const addFkReviewUrl = (rawSrc) => {
        if (!rawSrc || reviewImageSet.size >= 6) return;
        const clean = String(rawSrc).trim();
        const lowerSrc = clean.toLowerCase();
        if (
          !/^https?:\/\//i.test(clean) ||
          lowerSrc.includes('sprite') ||
          lowerSrc.includes('icon') ||
          lowerSrc.includes('.svg')
        ) {
          return;
        }
        const hiresFk = clean.replace(/\/image\/\d+\/\d+\//, '/image/832/832/');
        const key = hiresFk.replace(/\/image\/\d+\/\d+\//, '/').split('?')[0].toLowerCase();
        if (reviewImageKeys.has(key)) return;
        reviewImageKeys.add(key);
        reviewImageSet.add(hiresFk);
      };

      const fkReviewImgs = document.querySelectorAll(
        'div._27M-vq img, div._16PBlm img, div.RcXBOT img, div._2nMSwS img, div._1PBCrt img, div.Be4x5X img, div._6K-7Co img'
      );
      for (const rImg of fkReviewImgs) {
        if (reviewImageSet.size >= 6) break;
        const rawSrc = rImg.getAttribute('data-src') || rImg.getAttribute('src') || rImg.src || '';
        addFkReviewUrl(rawSrc);
      }
      if (reviewImageSet.size < 6) {
        const bgEls = document.querySelectorAll(
          'div._2nMSwS [style*="background-image"], div._1PBCrt [style*="background-image"], div.Be4x5X [style*="background-image"], div._6K-7Co [style*="background-image"]'
        );
        for (const el of bgEls) {
          if (reviewImageSet.size >= 6) break;
          const styleStr = el.getAttribute('style') || '';
          const m = styleStr.match(/url\(["']?(https?:\/\/[^)"']+)["']?\)/i);
          if (m && m[1]) addFkReviewUrl(m[1]);
        }
      }

      // Identifier (FSN / pid)
      let identifier = '';
      const pidMatch = window.location.search.match(/[?&]pid=([A-Z0-9]+)/i);
      if (pidMatch) identifier = pidMatch[1];

      return {
        url: window.location.href,
        marketplace: 'Flipkart',
        source: 'browser_extension',
        identifier,
        title,
        price,
        mrp,
        discount,
        is_price_inconsistent: isPriceInconsistent,
        price_anomaly_reason: priceAnomalyReason,
        price_extraction_status: extractionStatus,
        seller: seller || 'Flipkart Marketplace Seller',
        ratingSummary: {
          score: ratingScore,
          count: reviews.length
        },
        images: images.filter(Boolean),
        review_images: Array.from(reviewImageSet),
        reviews
      };
    }
  };
})();
