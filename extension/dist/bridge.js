/* Only the local dashboard can send run/control messages to the extension. */
(() => {
  if (!['127.0.0.1', 'localhost'].includes(location.hostname) || location.protocol !== 'http:') return;
  if (window.top !== window) return;
  const allowed = new Set(['CONNECT', 'RUN', 'CONTROL', 'STATUS', 'FOCUS_RUN']);
  window.addEventListener('message', async event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.source !== 'launchhub-dashboard' || !allowed.has(data.type)) return;
    const message = {type: data.type, runId: data.runId, action: data.action,
      resolution: data.resolution, expectedIndex:data.expectedIndex, serverApplied: data.serverApplied === true};
    if (data.type === 'CONNECT') {
      if (data.baseUrl !== location.origin || typeof data.token !== 'string') return;
      message.baseUrl = data.baseUrl;
      message.token = data.token;
    }
    try {
      const result = await chrome.runtime.sendMessage(message);
      if (!result?.ok) throw new Error(result?.error || 'The extension did not respond. Reload it on chrome://extensions.');
      const type = data.type === 'CONNECT' ? 'CONNECTED' : data.type === 'RUN' ? 'RUN_STARTED' : 'STATUS';
      window.postMessage({source: 'launchhub-extension', type, ...result}, location.origin);
    } catch (error) {
      window.postMessage({source: 'launchhub-extension', type: 'ERROR', requestType: data.type,
        error: error.message}, location.origin);
    }
  });
})();
