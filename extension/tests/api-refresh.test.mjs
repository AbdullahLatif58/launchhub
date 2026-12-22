import test from 'node:test';
import assert from 'node:assert/strict';
import {createApiClient} from '../src/api/client.js';

const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});

test('expired access credentials rotate securely and retry the original request once',async()=>{
  const original=globalThis.fetch,requests=[],saved=[];let config={baseUrl:'http://127.0.0.1:3000',token:'expired-access-token',refreshToken:'refresh-token',runnerId:'runner-1'};
  globalThis.fetch=async(url,options)=>{
    requests.push({url,authorization:options.headers.Authorization,body:options.body});
    if(url.endsWith('/api/auth/extension/refresh'))return json({token:'new-access-token',refreshToken:'next-refresh-token',runnerId:'runner-1',expiresAt:new Date(Date.now()+1000).toISOString()});
    if(options.headers.Authorization==='Bearer expired-access-token')return json({error:'expired'},401);
    return json({ok:true});
  };
  try{
    const api=createApiClient({getConfig:()=>config,onConfig:async next=>{config=next;saved.push(next);}});
    assert.deepEqual(await api('/api/extension/status'),{ok:true});
    assert.equal(requests.length,3);assert.equal(requests[1].url.endsWith('/api/auth/extension/refresh'),true);
    assert.equal(requests[2].authorization,'Bearer new-access-token');assert.equal(config.refreshToken,'next-refresh-token');assert.equal(saved.length,1);
  }finally{globalThis.fetch=original;}
});

test('a network failure during refresh preserves the saved session for recovery',async()=>{
  const original=globalThis.fetch;let cleared=0;const config={baseUrl:'http://127.0.0.1:3000',token:'expired-access-token',refreshToken:'refresh-token',runnerId:'runner-1'};
  globalThis.fetch=async url=>url.endsWith('/api/auth/extension/refresh')?Promise.reject(new TypeError('offline')):json({error:'expired'},401);
  try{
    const api=createApiClient({getConfig:()=>config,onUnauthorized:async()=>{cleared++;}});
    await assert.rejects(api('/api/extension/status'),/reconnecting/i);
    assert.equal(cleared,0);
  }finally{globalThis.fetch=original;}
});
