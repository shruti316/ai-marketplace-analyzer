// TrustSphere Marketplace Inspector - Popup Script
document.addEventListener('DOMContentLoaded', async () => {
  const marketBadge = document.getElementById('marketBadge');
  const productPreview = document.getElementById('productPreview');
  const previewTitle = document.getElementById('previewTitle');
  const previewPrice = document.getElementById('previewPrice');
  const previewMrp = document.getElementById('previewMrp');
  const previewReviews = document.getElementById('previewReviews');
  const previewImages = document.getElementById('previewImages');
  const previewReviewImages = document.getElementById('previewReviewImages');
  const inspectBtn = document.getElementById('inspectBtn');
  const statusBox = document.getElementById('statusBox');
  const openOptions = document.getElementById('openOptions');

  let extractedPayload = null;

  openOptions.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });

  function showStatus(msg, type = 'error') {
    statusBox.textContent = msg;
    statusBox.className = `status-box status-${type}`;
    statusBox.style.display = 'block';
  }

  function hideStatus() {
    statusBox.style.display = 'none';
  }

  // Get current active tab
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    marketBadge.textContent = 'Cannot inspect active tab';
    return;
  }

  // Check if content script is loaded
  chrome.tabs.sendMessage(tab.id, { action: 'EXTRACT_PRODUCT' }, (response) => {
    if (chrome.runtime.lastError || !response) {
      marketBadge.textContent = 'Please refresh this marketplace product page';
      marketBadge.className = 'badge badge-unsupported';
      return;
    }

    if (!response.success) {
      marketBadge.textContent = response.message || 'Unsupported page';
      marketBadge.className = 'badge badge-unsupported';
      return;
    }

    extractedPayload = response.data;
    marketBadge.textContent = `${extractedPayload.marketplace} Detected ✓`;
    marketBadge.className = 'badge badge-detected';

    previewTitle.textContent = extractedPayload.title || 'Untitled Product';
    previewPrice.textContent = extractedPayload.price ? `₹${extractedPayload.price}` : 'N/A';
    previewMrp.textContent = extractedPayload.mrp ? `₹${extractedPayload.mrp}` : 'N/A';
    previewReviews.textContent = extractedPayload.reviews ? extractedPayload.reviews.length : 0;
    previewImages.textContent = extractedPayload.images ? extractedPayload.images.length : 0;
    if (previewReviewImages) {
      previewReviewImages.textContent = Array.isArray(extractedPayload.review_images) ? extractedPayload.review_images.length : 0;
    }

    productPreview.style.display = 'block';
    inspectBtn.disabled = false;
  });

  inspectBtn.addEventListener('click', async () => {
    if (!extractedPayload) return;

    inspectBtn.disabled = true;
    showStatus('Ingesting live product data and running AI models...', 'loading');

    // Load config
    chrome.storage.local.get(
      {
        apiUrl: 'http://localhost:5000',
        frontendUrl: 'http://localhost:3000',
        authToken: ''
      },
      async (config) => {
        const apiUrl = config.apiUrl.replace(/\/+$/, '');
        const frontendUrl = config.frontendUrl.replace(/\/+$/, '');
        const authToken = config.authToken.trim();

        if (!authToken) {
          inspectBtn.disabled = false;
          showStatus('Authentication token required. Click "Settings" above to configure your TrustSphere session token.', 'error');
          return;
        }

        try {
          const res = await fetch(`${apiUrl}/api/ingest`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${authToken}`
            },
            body: JSON.stringify(extractedPayload)
          });

          const json = await res.json();

          if (!res.ok || json.status === 'error' || !json.success) {
            const errCode = json.code || 'INGEST_FAILED';
            const errMsg = json.message || 'Investigation failed.';
            showStatus(`Error (${errCode}): ${errMsg}`, 'error');
            inspectBtn.disabled = false;
            return;
          }

          const invId = json.data?.id || json.data?.investigation_id || json.id;
          if (invId) {
            showStatus('Success! Opening investigation report...', 'loading');
            chrome.tabs.create({ url: `${frontendUrl}/investigate/${invId}` });
            window.close();
          } else {
            showStatus('Investigation created but ID missing from response.', 'error');
            inspectBtn.disabled = false;
          }
        } catch (netErr) {
          showStatus(`Network Error: Cannot connect to ${apiUrl}/api/ingest. Ensure backend server is running.`, 'error');
          inspectBtn.disabled = false;
        }
      }
    );
  });
});
