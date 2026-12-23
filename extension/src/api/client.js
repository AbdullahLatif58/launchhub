export function createApiClient({getConfig,ready=()=>{},onUnauthorized=async()=>{},onConfig=async()=>{}}){
  let refreshInFlight=null;
  async function refresh(config){
    if(!config.refreshToken)throw Object.assign(new Error('Your LaunchHub extension session expired. Sign in again to reconnect Chrome.'),{status:401});
    if(!refreshInFlight)refreshInFlight=(async()=>{
      const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
      try{
        const response=await fetch(`${config.baseUrl}/api/auth/extension/refresh`,{method:'POST',headers:{'X-LaunchHub':'1','Content-Type':'application/json'},body:JSON.stringify({refreshToken:config.refreshToken}),credentials:'omit',redirect:'error',signal:controller.signal});
        const payload=await response.json().catch(()=>({}));
        if(!response.ok){if(response.status===401)throw Object.assign(new Error(payload.error||'Your LaunchHub extension session expired. Sign in again to reconnect Chrome.'),{status:401});throw Object.assign(new Error('LaunchHub is temporarily unavailable. Reconnecting…'),{status:response.status});}
        const next={...config,token:payload.token,refreshToken:payload.refreshToken,runnerId:payload.runnerId||config.runnerId,expiresAt:payload.expiresAt||null};
        await onConfig(next);return next;
      }catch(error){if(error.name==='AbortError'||error instanceof TypeError)throw new Error('LaunchHub is temporarily unavailable. Reconnecting…');throw error;}
      finally{clearTimeout(timeout);refreshInFlight=null;}
    })();
    return refreshInFlight;
  }
  return async function request(path,{method='GET',body,raw=false}={}){
    await ready();
    let config=getConfig();
    if(!config)throw new Error('Open LaunchHub and sign in to connect the extension.');
    let authRetried=false,networkRetried=false,eventRetried=false;
    const idempotentEvent=method==='POST'&&/^\/api\/runs\/[^/]+\/events$/.test(path)&&typeof body?.eventId==='string';
    const idempotentSkip=method==='POST'&&/^\/api\/runs\/[^/]+\/control$/.test(path)&&body?.action==='resume'&&body?.resolution==='skip'&&Number.isInteger(body?.expectedIndex);
    const idempotentAuthState=method==='POST'&&/^\/api\/runs\/[^/]+\/auth\/state$/.test(path)&&typeof body?.transitionId==='string';
    const retryable=method==='GET'||path==='/api/runner/heartbeat'||idempotentEvent||idempotentSkip||idempotentAuthState||(path==='/api/runner/submit'&&typeof body?.requestId==='string');
    while(true){
      const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),20000);
      try{
        const response=await fetch(`${config.baseUrl}${path}`,{
          method,headers:{Authorization:`Bearer ${config.token}`,'X-LaunchHub':'1',...(body!==undefined?{'Content-Type':'application/json'}:{})},
          ...(body!==undefined?{body:JSON.stringify(body)}:{}),credentials:'omit',redirect:'error',signal:abort.signal,
        });
        if(response.status===401&&!authRetried){
          authRetried=true;
          try{config=await refresh(config);continue;}
          catch(error){if(error.status===401){await onUnauthorized();throw Object.assign(new Error('Your LaunchHub extension session expired. Sign in again to reconnect Chrome.'),{status:401});}throw error;}
        }
        if(!response.ok){let payload={};try{payload=await response.json();}catch{}throw Object.assign(new Error(payload.error||`The local server returned ${response.status}.`),{status:response.status,details:payload.details});}
        return raw?response:response.json();
      }catch(error){
        if((idempotentEvent||idempotentSkip||idempotentAuthState)&&!eventRetried&&[408,429,500,502,503,504].includes(error.status)){
          eventRetried=true;await new Promise(resolve=>setTimeout(resolve,120));continue;
        }
        if(error.name==='AbortError'||error instanceof TypeError){
          if(retryable&&!networkRetried){networkRetried=true;await new Promise(resolve=>setTimeout(resolve,250));continue;}
          throw new Error('LaunchHub is temporarily unavailable. Reconnecting…');
        }
        throw error;
      }
      finally{clearTimeout(timeout);}
    }
  };
}
