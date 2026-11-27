// TrustSphere Marketplace Inspector - Content Script
(function () {
  'use strict';

  function getActiveAdapter() {
    const href = window.location.href;
    if (window.AmazonAdapter && window.AmazonAdapter.matches(href)) {
      return window.AmazonAdapter;
    }
    if (window.FlipkartAdapter && window.FlipkartAdapter.matches(href)) {
      return window.FlipkartAdapter;
    }
    if (window.MyntraAdapter && window.MyntraAdapter.matches(href)) {
      return window.MyntraAdapter;
    }
    if (window.AjioAdapter && window.AjioAdapter.matches(href)) {
      return window.AjioAdapter;
    }
    if (window.CromaAdapter && window.CromaAdapter.matches(href)) {
      return window.CromaAdapter;
    }
    if (window.DecathlonAdapter && window.DecathlonAdapter.matches(href)) {
      return window.DecathlonAdapter;
    }
    return null;
  }

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'EXTRACT_PRODUCT') {
      const adapter = getActiveAdapter();
      if (!adapter) {
        sendResponse({
          success: false,
          error: 'UNSUPPORTED_MARKETPLACE',
          message: 'TrustSphere currently supports Amazon India, Flipkart, Myntra, AJIO, Croma, and Decathlon.'
        });
        return true;
      }

      try {
        const payload = adapter.extract();
        sendResponse({
          success: true,
          data: payload
        });
      } catch (err) {
        sendResponse({
          success: false,
          error: 'EXTRACTION_ERROR',
          message: err.message
        });
      }
      return true;
    }

    if (request.action === 'PING') {
      sendResponse({ success: true, active: !!getActiveAdapter() });
      return true;
    }
  });
})();
