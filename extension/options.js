// TrustSphere Options Script
document.addEventListener('DOMContentLoaded', () => {
  const apiUrlInput = document.getElementById('apiUrl');
  const frontendUrlInput = document.getElementById('frontendUrl');
  const authTokenInput = document.getElementById('authToken');
  const saveBtn = document.getElementById('saveBtn');
  const statusEl = document.getElementById('status');

  // Load saved options
  chrome.storage.local.get(
    {
      apiUrl: 'http://localhost:5000',
      frontendUrl: 'http://localhost:3000',
      authToken: ''
    },
    (items) => {
      apiUrlInput.value = items.apiUrl;
      frontendUrlInput.value = items.frontendUrl;
      authTokenInput.value = items.authToken;
    }
  );

  saveBtn.addEventListener('click', () => {
    const apiUrl = apiUrlInput.value.trim().replace(/\/+$/, '') || 'http://localhost:5000';
    const frontendUrl = frontendUrlInput.value.trim().replace(/\/+$/, '') || 'http://localhost:3000';
    const authToken = authTokenInput.value.trim();

    chrome.storage.local.set(
      {
        apiUrl,
        frontendUrl,
        authToken
      },
      () => {
        statusEl.textContent = 'Settings saved successfully.';
        statusEl.className = 'success';
        setTimeout(() => {
          statusEl.textContent = '';
        }, 2500);
      }
    );
  });
});
