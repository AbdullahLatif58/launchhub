import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {CONNECTION_KEY,USER_KEY} from '../src/auth/session.js';

function event(){const listeners=[];return {listeners,addListener(fn){listeners.push(fn);},emit(...args){for(const fn of listeners)fn(...args);}};}
function chromeFixture(saved={}){
  const local={...structuredClone(saved)},session={};
  const messages=event();
  const chrome={
    runtime:{id:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',getManifest:()=>({version:'2.1.0'}),getURL:path=>`chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/${path}`,onMessage:messages,onInstalled:event(),onStartup:event()},
    storage:{local:{async get(key){return{[key]:structuredClone(local[key])};},async set(value){Object.assign(local,structuredClone(value));},async remove(key){delete local[key];},async setAccessLevel(){}},session:{async get(key){return{[key]:structuredClone(session[key])};},async set(value){Object.assign(session,structuredClone(value));},async remove(key){delete session[key];},async setAccessLevel(){}}},
    alarms:{async create(){},onAlarm:event()},sidePanel:{async setPanelBehavior(){}},
    debugger:{onEvent:event(),onDetach:event(),async sendCommand(){return{};}},
    tabs:{onCreated:event(),onUpdated:event(),onRemoved:event(),async query(){return[];},async create(){return{id:1}},async update(){return{};},async get(){return{id:1,url:'http://127.0.0.1:3000'}}},
  };
  return {chrome,local,session,messages};
}
async function waitForWorker(){await new Promise(resolve=>setTimeout(resolve,0));}
async function loadWorker(fixture,fetchImpl,senderOverride={}){
  globalThis.chrome=fixture.chrome;globalThis.fetch=fetchImpl;
  await import(`../src/background/service-worker.js?auth-fixture=${Date.now()}-${Math.random()}`);
  await waitForWorker();
  return async message=>new Promise(resolve=>fixture.messages.listeners.at(-1)(message,{id:fixture.chrome.runtime.id,url:fixture.chrome.runtime.getURL('popup/panel.html'),...senderOverride},resolve));
}
function jsonResponse(value,status=200){return new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});}
async function panelHarness(chrome,senderOverride={}){
  chrome.runtime.sendMessage=message=>new Promise(resolve=>chrome.runtime.onMessage.listeners.at(-1)(message,{id:chrome.runtime.id,url:chrome.runtime.getURL('popup/panel.html'),...senderOverride},resolve));
  const script=await readFile(new URL('../src/popup/panel.js',import.meta.url),'utf8');
  const ids=[...new Set([...script.matchAll(/\$\('([^']+)'\)/g)].map(match=>match[1]))];
  const elements=Object.fromEntries(ids.map(id=>[id,{id,hidden:false,value:'',textContent:'',className:'',disabled:false,listeners:{},children:[],addEventListener(type,fn){this.listeners[type]=fn;},append(child){this.children.push(child);},replaceChildren(...children){this.children=children;}}]));
  vm.runInNewContext(script,{document:{getElementById:id=>elements[id]},chrome,setInterval:()=>0,clearInterval(){},console});
  await waitForWorker();
  return elements;
}

test('extension login persists a token and user, then restores the session on worker restart',async()=>{
  const previousChrome=globalThis.chrome,previousFetch=globalThis.fetch;
  try{
    const fixture=chromeFixture(),requests=[];
    const fetchImpl=async(url,options={})=>{
      requests.push({url:String(url),options});
      if(String(url).endsWith('/api/auth/extension/login'))return jsonResponse({token:'t'.repeat(48),refreshToken:'r'.repeat(48),runnerId:'runner-u1',expiresAt:new Date(Date.now()+1800000).toISOString(),user:{id:'u1',email:'client@example.com',username:'client'}});
      if(String(url).endsWith('/api/runner/heartbeat'))return jsonResponse({ok:true,run:null});
      if(String(url).endsWith('/api/extension/status'))return jsonResponse({user:{id:'u1',email:'client@example.com',username:'client'},queue:{status:'paused',effectiveStatus:'idle',counts:{}},activeRun:null,attention:[]});
      throw new Error(`Unexpected URL ${url}`);
    };
    const send=await loadWorker(fixture,fetchImpl);
    const loggedIn=await send({type:'EXTENSION_LOGIN',email:'client@example.com',password:'plaintext-password'});
    assert.equal(loggedIn.ok,true);assert.equal(loggedIn.authenticated,true);assert.equal(loggedIn.user.email,'client@example.com');
    assert.equal(fixture.local[CONNECTION_KEY].token,'t'.repeat(48));
    assert.equal(fixture.local[CONNECTION_KEY].refreshToken,'r'.repeat(48));assert.equal(fixture.local[CONNECTION_KEY].runnerId,'runner-u1');
    assert.deepEqual(fixture.local[USER_KEY],{id:'u1',email:'client@example.com',username:'client'});
    assert.equal(JSON.stringify(fixture.local).includes('plaintext-password'),false);
    assert.equal(JSON.stringify(requests).includes('plaintext-password'),true,'password is only sent in the login request');

    const elements=await panelHarness(fixture.chrome);
    elements.email.value='client@example.com';elements.password.value='plaintext-password';
    await elements['login-form'].listeners.submit({preventDefault(){}});
    assert.equal(elements['auth-view'].hidden,true);
    assert.equal(elements['workspace-view'].hidden,false);
    assert.equal(elements['account-view'].hidden,false);
    assert.equal(elements['account-email'].textContent,'client@example.com');
    assert.equal(elements.password.value,'');

    const restored=chromeFixture(fixture.local),restoreRequests=[];
    const restoreFetch=async(url,options={})=>{
      restoreRequests.push({url:String(url),authorization:options.headers?.Authorization});
      if(String(url).endsWith('/api/runner/heartbeat'))return jsonResponse({ok:true,run:null});
      if(String(url).endsWith('/api/extension/status'))return jsonResponse({user:{id:'u1',email:'client@example.com',username:'client'},queue:{status:'paused',effectiveStatus:'idle',counts:{}},activeRun:null,attention:[]});
      throw new Error(`Unexpected URL ${url}`);
    };
    const restore=await loadWorker(restored,restoreFetch),status=await restore({type:'GET_EXTENSION_STATUS'});
    assert.equal(status.authenticated,true);assert.equal(status.user.email,'client@example.com');
    assert.ok(restoreRequests.some(request=>request.authorization===`Bearer ${'t'.repeat(48)}`));
  }finally{globalThis.chrome=previousChrome;globalThis.fetch=previousFetch;}
});

test('extension panel can log in when Chrome exposes its tab metadata',async()=>{
  const previousChrome=globalThis.chrome,previousFetch=globalThis.fetch;
  try{
    const fixture=chromeFixture(),sender={tab:{id:7,url:'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/popup/panel.html'}};
    const fetchImpl=async url=>{
      if(String(url).endsWith('/api/auth/extension/login'))return jsonResponse({token:'v'.repeat(48),refreshToken:'s'.repeat(48),runnerId:'runner-u2',expiresAt:new Date(Date.now()+1800000).toISOString(),user:{id:'u2',email:'panel@example.com',username:'panel'}});
      if(String(url).endsWith('/api/runner/heartbeat'))return jsonResponse({ok:true,run:null});
      if(String(url).endsWith('/api/extension/status'))return jsonResponse({user:{id:'u2',email:'panel@example.com',username:'panel'},queue:{status:'paused',effectiveStatus:'idle',counts:{}},activeRun:null,attention:[]});
      throw new Error(`Unexpected URL ${url}`);
    };
    await loadWorker(fixture,fetchImpl,sender);
    const elements=await panelHarness(fixture.chrome,sender);
    elements.email.value='panel@example.com';elements.password.value='temporary-password';
    await elements['login-form'].listeners.submit({preventDefault(){}});
    assert.equal(elements['auth-view'].hidden,true);
    assert.equal(elements['workspace-view'].hidden,false);
    assert.equal(elements['account-email'].textContent,'panel@example.com');
    assert.equal(elements.password.value,'');
  }finally{globalThis.chrome=previousChrome;globalThis.fetch=previousFetch;}
});

test('invalid extension credentials show the server error and do not persist a session',async()=>{
  const previousChrome=globalThis.chrome,previousFetch=globalThis.fetch;
  try{
    const fixture=chromeFixture();
    const send=await loadWorker(fixture,async url=>String(url).endsWith('/api/auth/extension/login')?jsonResponse({error:'Email or password is incorrect.'},401):jsonResponse({ok:true}));
    const elements=await panelHarness(fixture.chrome);
    elements.email.value='wrong@example.com';elements.password.value='incorrect-password';
    await elements['login-form'].listeners.submit({preventDefault(){}});
    assert.equal(elements['auth-view'].hidden,false);
    assert.equal(elements.notice.textContent,'Email or password is incorrect.');
    assert.equal(elements.password.value,'');
    assert.equal(fixture.local[CONNECTION_KEY],undefined);
    assert.equal(fixture.local[USER_KEY],undefined);
    assert.equal(JSON.stringify(fixture.local).includes('incorrect-password'),false);
    void send;
  }finally{globalThis.chrome=previousChrome;globalThis.fetch=previousFetch;}
});
