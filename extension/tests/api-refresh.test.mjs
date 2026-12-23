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

test('an event acknowledgement retries a transient server failure with the same idempotency key',async()=>{
  const original=globalThis.fetch,requests=[];let attempts=0;
  globalThis.fetch=async(_url,options)=>{
    requests.push(JSON.parse(options.body));
    if(++attempts===1)return json({error:'temporary'},503);
    return json({ok:true});
  };
  try{
    const api=createApiClient({getConfig:()=>({baseUrl:'http://127.0.0.1:3000',token:'runner-token'})});
    const payload={eventId:'stable-event-id',kind:'step_completed',index:2};
    assert.deepEqual(await api('/api/runs/run-1/events',{method:'POST',body:payload}),{ok:true});
    assert.equal(attempts,2);assert.deepEqual(requests,[payload,payload]);
  }finally{globalThis.fetch=original;}
});

test('skip control retries are safe with the same expected step index',async()=>{
  const original=globalThis.fetch,requests=[];let attempts=0;
  globalThis.fetch=async(_url,options)=>{requests.push(JSON.parse(options.body));return ++attempts===1?json({error:'temporary'},503):json({cursor:3});};
  try{
    const api=createApiClient({getConfig:()=>({baseUrl:'http://127.0.0.1:3000',token:'runner-token'})});
    const body={action:'resume',resolution:'skip',expectedIndex:2};
    assert.deepEqual(await api('/api/runs/run-1/control',{method:'POST',body}),{cursor:3});
    assert.equal(attempts,2);assert.deepEqual(requests,[body,body]);
  }finally{globalThis.fetch=original;}
});

test('backend auth-state acknowledgement retries the same transition without replaying a browser action',async()=>{
  const original=globalThis.fetch,requests=[];let attempts=0;
  globalThis.fetch=async(_url,options)=>{requests.push(JSON.parse(options.body));return ++attempts===1?json({error:'temporary'},503):json({authState:{state:'AUTH_WAITING_FOR_REDIRECT'}});};
  try{
    const api=createApiClient({getConfig:()=>({baseUrl:'http://127.0.0.1:3000',token:'runner-token'})});
    const body={transitionId:'auth-transition-0001',state:'AUTH_WAITING_FOR_REDIRECT',provider:'google',reason:'callback'};
    assert.equal((await api('/api/runs/run-1/auth/state',{method:'POST',body})).authState.state,'AUTH_WAITING_FOR_REDIRECT');
    assert.equal(attempts,2);assert.deepEqual(requests,[body,body]);
  }finally{globalThis.fetch=original;}
});
