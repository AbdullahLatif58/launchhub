import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createApp} from '../../server/app.mjs';
import {BrowserDriver,RunnerError,delay} from '../src/browser.js';

// Actual server and service worker state machine; deliberately simulated
// navigation, site controls and Google callback. Tests all dispatch indices,
// not live site DOM acceptance or publication.
test('FindASaaS reuses a session or resumes after Google callback; CurateClick continues after first-use confirmation',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lh-v210-controller-'));const app=await createApp({dataDir:dir});
 app.server.listen(0,'127.0.0.1');await once(app.server,'listening');const base=`http://127.0.0.1:${app.server.address().port}`;
 const bus=()=>({listeners:[],addListener(f){this.listeners.push(f);}});const messages=bus(),stored={};
 const previous=globalThis.chrome;globalThis.chrome={runtime:{id:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',getManifest:()=>({version:'2.1.0'}),getURL:p=>`chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/${p}`,onMessage:messages,onInstalled:bus(),onStartup:bus()},storage:{local:{async get(k){return{[k]:structuredClone(stored[k])}},async set(v){Object.assign(stored,structuredClone(v))}}},alarms:{async create(){},onAlarm:bus()},sidePanel:{async setPanelBehavior(){}},tabs:{onCreated:bus(),onUpdated:bus(),onRemoved:bus(),async update(){return{};}},debugger:{onEvent:bus(),onDetach:bus()}};
 const proto=BrowserDriver.prototype,originals=new Map(),replace=(name,f)=>{originals.set(name,proto[name]);proto[name]=f;};
 let session=true,signup=false,stage=null,url='about:blank',site='',navigations=[],actions=[],google=[],dispatched=[];
 const match=target=>({context:{tabId:1},result:{found:true,visible:true,covered:false,disabled:false,label:target,matches:1}});
 replace('ensureTab',async function(){this.currentTabId=1;this.owned.add(1);return 1});replace('detachAll',async function(){this.running=false});
 replace('go',async function(next){navigations.push(next);url=next.endsWith('/dashboard')&&!session?'https://findasaas.com/login':next;return {url};});replace('url',async()=>url);
 replace('findasaasSession',async()=>site==='findasaas'&&session&&url.endsWith('/dashboard')?{context:{tabId:1},result:{listingReady:true,authenticated:true}}:null);
 replace('humanState',async()=>stage?{reason:'auth',url:'https://accounts.google.com'}:null);
 replace('inspectGoogle',async email=>{assert.equal(email,'client@example.test');return stage?{kind:stage,tabId:2}:null});
 replace('clickGoogle',async(action,email)=>{assert.equal(email,'client@example.test');google.push(action.kind);if(action.kind==='account'&&signup){stage='continue';return true;}stage=null;session=true;url=site==='findasaas'?'https://findasaas.com/dashboard':'https://curateclick.com/';return true;});
 replace('find',async target=>{if(target==='findasaas=new-listing'||target==='linkText=Submit a product')return session?match(target):{context:null};return stage?{context:null}:match(target);});
 replace('waitTarget',async target=>{if(stage)throw new RunnerError('auth','HUMAN_REQUIRED',{reason:'auth'});return match(target)});
 replace('findasaasState',async()=>({result:{ok:true,added:false}}));replace('guardFindasaas',async()=>{});replace('success',async()=>({verified:false}));replace('receipt',async()=>({found:false}));
 const realExecute=proto.execute;
 replace('execute',async function(step,value,found,fetchAsset){dispatched.push(step.original);if(step.op==='goto')return realExecute.call(this,step,value,found,fetchAsset);actions.push(step.target);if(step.authEntry){assert.equal(session,false);stage='account';}if(step.target==='findasaas=new-listing'){assert.equal(session,true);url='https://findasaas.com/dashboard/listings/new';}return {fixture:true};});
 const headers={'X-LaunchHub':'1','Content-Type':'application/json','X-LaunchHub-Operator':app.operatorToken,Authorization:`Bearer ${app.store.data.bridgeToken}`};
 const api=async(path,body)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});const v=await r.json();assert.ok(r.ok,JSON.stringify(v));return v};
 const send=message=>new Promise(resolve=>messages.listeners[0](message,{id:chrome.runtime.id,url:base+'/',tab:{id:99,url:base+'/'}},resolve));
 try{
  await import(`../src/background.js?fixture=${Date.now()}`);assert.equal((await send({type:'CONNECT',baseUrl:base,token:app.store.data.bridgeToken})).ok,true);
  // Replay the historical session adapter against its corresponding mock UI.
  await app.store.mutate(data=>{
    const active=Object.values(data.recipes).find(r=>r.findasaasSubmissionUpdated);
    data.recipes[active.id]=structuredClone(data.recipeVersions[`${active.id}:${active.revision-1}`]);
  });
  const asset=await api('/api/assets',{name:'fixture.png',type:'image/png',data:'aGVsbG8='});
  for(const setup of [{site:'findasaas',session:true,signup:false},{site:'findasaas',session:false,signup:false},{site:'findasaas',session:false,signup:true},{site:'curateclick',session:false,signup:true}]){
   ({site,session,signup}=setup);stage=null;url='about:blank';navigations=[];actions=[];google=[];dispatched=[];
   const recipe=Object.values(app.store.data.recipes).find(r=>!r.archived&&r.origin.includes(site));
   const values=Object.fromEntries(recipe.fields.filter(f=>f.type!=='fixed').map(f=>[f.id,f.type==='file'?{assetId:asset.id}:f.type==='url'?'https://example.test':f.id.startsWith('findasaas_tag_')?f.id:f.options?.length?f.options[1]?.value||f.options[0].value:'Fixture data']));
   const signin={alreadyLoggedIn:setup.session,method:setup.session?'existing':'google',email:setup.session?'':'client@example.test',firstTime:setup.signup};
   const made=await api('/api/runs',{recipeId:recipe.id,values,signin});const started=await send({type:'RUN',runId:made.run.id});assert.ok(started.ok,started.error);
   let run;for(let i=0;i<240;i++){run=await api('/api/runs/'+made.run.id);if(['completed','failed','verified'].includes(run.status))break;await delay(50);}
   assert.equal(run.status,'completed',run.lastError);assert.equal(run.cursor,recipe.steps.length);assert.equal(run.events.filter(e=>e.kind==='step_completed').length,recipe.steps.length);
   assert.deepEqual(google,setup.session?[]:setup.signup?['account','continue']:['account']);
   if(site==='findasaas'){assert.deepEqual(navigations,['https://findasaas.com/','https://findasaas.com/dashboard']);assert.equal(actions.includes(recipe.steps[1].target),!setup.session);assert.ok(actions.includes('findasaas=new-listing'));assert.ok(actions.includes('id=name'));}
   assert.equal(actions.at(-1),recipe.steps.at(-1).target);assert.equal(dispatched.at(-1),recipe.steps.at(-1).original);
   // Wait for finally/heartbeat to release the extension's run lock.
   for(let i=0;i<50;i++){const status=await send({type:'STATUS'});if(!status.active)break;await delay(40);}
  }
 }finally{for(const [name,f] of originals)proto[name]=f;globalThis.chrome=previous;app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));await rm(dir,{recursive:true,force:true});}
});
