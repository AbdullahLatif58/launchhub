/* Only the local dashboard can send run/control messages to the extension. */
(() => {
  if (!['127.0.0.1', 'localhost'].includes(location.hostname) || location.protocol !== 'http:' || !['3000','3001'].includes(location.port)) return;
  if (window.top !== window) return;
  const canonicalOrigin=value=>{try{const url=new URL(value);return url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname)?`http://127.0.0.1:${url.port||'80'}`:url.origin}catch{return ''}};
  const allowed = new Set(['CONNECT_REQUEST','CONNECT','CONTROL','STATUS','FOCUS_RUN','QUEUE_WAKE']);
  window.addEventListener('message', async event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.source !== 'launchhub-dashboard' || !allowed.has(data.type)) return;
    if(data.type==='CONNECT_REQUEST'){
      try{
        const result=await chrome.runtime.sendMessage({type:'CONNECT_KEY'});
        if(!result?.ok)throw new Error(result?.error||'Could not prepare a secure extension session.');
        window.postMessage({source:'launchhub-extension',type:'CONNECT_KEY',publicKey:result.publicKey},location.origin);
      }catch(error){window.postMessage({source:'launchhub-extension',type:'ERROR',requestType:data.type,error:error.message},location.origin);}
      return;
    }
    const message = {type: data.type, runId: data.runId, action: data.action,
      resolution: data.resolution, expectedIndex:data.expectedIndex, serverApplied: data.serverApplied === true};
    if(typeof data.requestId==='string')message.requestId=data.requestId;
    if (data.type === 'CONNECT') {
      if (canonicalOrigin(data.baseUrl) !== canonicalOrigin(location.origin) || typeof data.encryptedToken !== 'string') return;
      message.baseUrl = data.baseUrl;
      message.encryptedToken = data.encryptedToken;
    }
    try {
      const result = await chrome.runtime.sendMessage(message);
      if (!result?.ok) throw new Error(result?.error || 'The extension did not respond. Reload it on chrome://extensions.');
      const type = data.type === 'CONNECT' ? 'CONNECTED' : 'STATUS';
      if(message.requestId)window.postMessage({source:'launchhub-extension',type:'COMMAND_RESULT',requestId:message.requestId,ok:true,result},location.origin);
      else window.postMessage({source: 'launchhub-extension', type, ...result}, location.origin);
    } catch (error) {
      if(message.requestId)window.postMessage({source:'launchhub-extension',type:'COMMAND_RESULT',requestId:message.requestId,ok:false,error:error.message},location.origin);
      else window.postMessage({source: 'launchhub-extension', type: 'ERROR', requestType: data.type,
        error: error.message}, location.origin);
    }
  });
})();
