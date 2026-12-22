import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/app.mjs';
import {compileRecording} from '../server/src/shared/recording.js';
import {BrowserDriver,valueForStep} from '../extension/src/shared/browser.js';
import {configureFindASaaS,configureFindasaasSession,configureCurateclick} from '../server/platforms/adapters/site-updates.mjs';
const source=async name=>readFile(new URL(`../recordings/${name==='tinylaunch'?'archive/source':name}.uiv.txt`,import.meta.url),'utf8');
const compile=async name=>{const candidates=compileRecording(await source(name)).candidates;return name==='tinylaunch'?candidates.filter(x=>new URL(x.origin).hostname.replace(/^www\./,'')==='tinylaunch.com'):candidates;};
const hosts={nxgntools:'nxgntools.com',tinylaunch:'tinylaunch.com',alternativeto:'alternativeto.net',directree:'directree.io',findasaas:'findasaas.com',aipulse:'aipulse.fyi',curateclick:'curateclick.com'};
test('named files are independent editable recordings; every active command matches its original archived source',async()=>{
 const counts={nxgntools:109,tinylaunch:105,alternativeto:86,directree:11,findasaas:39,aipulse:25,curateclick:25};
 for(const [name,host] of Object.entries(hosts)){const c=await compile(name);assert.ok(c.every(x=>new URL(x.origin).hostname.replace(/^www\./,'')===host));assert.equal(c.reduce((n,r)=>n+r.steps.length,0),counts[name]);}
 for(const [name,archive] of Object.entries({nxgntools:'source',tinylaunch:'source',alternativeto:'additional-sites',directree:'directree-dec15',findasaas:'findasaas-dec15',aipulse:'new-sites'})){
  const c=await compile(name), raw=compileRecording(await source('archive/'+archive)).candidates.filter(x=>new URL(x.origin).hostname.replace(/^www\./,'')===hosts[name]);
  assert.deepEqual(c.map(x=>x.steps.map(s=>s.original)),raw.map(x=>x.steps.map(s=>s.original)));
 }
});
test('FindASaaS binds both auth lines to the new listing control and preserves all original commands',async()=>{
 const [r]=await compile('findasaas');assert.ok(configureFindASaaS(r));const original=r.steps.map(s=>s.original);assert.ok(configureFindasaasSession(r));assert.equal(configureFindasaasSession(r),false);assert.deepEqual(r.steps.map(s=>s.original),original);assert.equal(r.steps[0].siteAction,'findasaas-session-start');assert.equal(r.steps[4].target,'findasaas=new-listing');assert.ok(r.steps.slice(1,4).every(s=>s.authAfterTarget==='findasaas=new-listing'));assert.equal(r.authBlocks[0].afterTarget,'findasaas=new-listing');
});
function sessionDriver(loggedIn){
 let url='about:blank';const navigations=[];const driver=new BrowserDriver({tabs:{update:async()=>({})}});driver.configure({origin:'https://findasaas.com',steps:[]},{tabId:1,tabIds:[1]});
 driver.go=async next=>{navigations.push(next);url=next.endsWith('/dashboard')&&!loggedIn?'https://findasaas.com/login':next;};driver.url=async()=>url;driver.findasaasSession=async()=>url.endsWith('/dashboard')&&loggedIn?{context:{tabId:1},result:{listingReady:true}}:null;driver.humanState=async()=>null;return {driver,navigations};
}
test('FindASaaS existing authenticated session visits homepage and dashboard, never login',async()=>{
 const {driver,navigations}=sessionDriver(true);const result=await driver.startFindasaasSession('https://findasaas.com/login');assert.equal(result.authenticated,true);assert.deepEqual(navigations,['https://findasaas.com/','https://findasaas.com/dashboard']);
});
test('FindASaaS signed-out session follows the real protected-route redirect to login',async()=>{
 const {driver,navigations}=sessionDriver(false);const result=await driver.startFindasaasSession('https://findasaas.com/login');assert.equal(result.authenticated,false);assert.deepEqual(navigations,['https://findasaas.com/','https://findasaas.com/dashboard']);assert.equal(await driver.url(),'https://findasaas.com/login');
});
test('CurateClick retains all 25 commands, exact Google auth lines and recorded Freemium, with client category input',async()=>{
 const [r]=await compile('curateclick');const original=r.steps.map(s=>s.original);assert.ok(configureCurateclick(r));assert.deepEqual(r.steps.map(s=>s.original),original);assert.equal(r.steps.length,25);assert.equal(r.steps.filter(s=>s.op==='auth').length,2);assert.equal(r.steps[3].authAfterTarget,'linkText=Submit a product');assert.equal(valueForStep(r.steps[15],{curateclick_category:'Marketing'}),'Marketing');assert.equal(valueForStep(r.steps[19],{}),'Freemium');assert.equal(r.fields.find(f=>f.id==='curateclick_category').required,true);
});
test('CurateClick category execution selects only the requested value and verifies it',async()=>{
 const [r]=await compile('curateclick');configureCurateclick(r);const calls=[];const driver=new BrowserDriver({});driver.click=async(c,t)=>calls.push(['click',t]);driver.evaluate=async(c,p)=>{calls.push([p.mode,p.value]);return{ok:true};};driver.verifySelection=async(c,t,v)=>{calls.push(['verify',v]);return true};const context={tabId:1};const result=await driver.execute(r.steps[15],'Marketing',{context,result:{nativeSelect:true,matches:1}});assert.equal(result.selectionVerified,true);assert.deepEqual(calls,[['select','Marketing'],['verify','Marketing']]);await assert.rejects(driver.execute(r.steps[15],'Marketing',{context,result:{nativeSelect:false,matches:1}}),{code:'TARGET_CHANGED'});
});
test('fresh seeds include one CurateClick and opening an existing store preserves its recordings',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lh-v210-'));t.after(()=>rm(dir,{recursive:true,force:true}));const a=await createApp({dataDir:dir});const f=Object.values(a.store.data.recipes).find(r=>!r.archived&&r.origin.includes('findasaas'));const c=Object.values(a.store.data.recipes).find(r=>!r.archived&&r.origin.includes('curateclick'));assert.ok(c);assert.equal(Object.values(a.store.data.recipes).filter(r=>!r.archived&&r.origin.includes('curateclick')).length,1);const untouched=Object.values(a.store.data.recipes).filter(r=>![f.id,c.id].includes(r.id)).map(r=>structuredClone(r));
 await a.store.mutate(data=>{delete data.v210Seeded;delete data.recipes[c.id];const r=data.recipes[f.id];delete r.findasaasSessionV210;delete r.steps[0].siteAction;delete r.steps[0].recordedUrl;const historic=data.recipeVersions[`${r.id}:${r.revision-1}`];Object.assign(r,structuredClone(historic));delete r.findasaasSubmissionUpdated;delete r.findasaasSessionV210;const old=r.steps[4].recordedTarget;r.steps[4].target=old;delete r.steps[4].recordedTarget;for(const s of r.steps.slice(1,4))s.authAfterTarget=old;r.authBlocks[0].afterTarget=old;r.savedValues.f001='Existing draft';data.runs.old={id:'old',recipeId:r.id,status:'failed',cursor:2,steps:structuredClone(r.steps),events:[]};});
 const before=structuredClone(a.store.data);const b=await createApp({dataDir:dir});assert.deepEqual(b.store.data,before);assert.equal(b.store.data.recipes[f.id].savedValues.f001,'Existing draft');assert.equal(b.store.data.runs.old.requiresRestart,undefined);assert.equal(b.store.data.recipes[f.id].steps[4].target,before.recipes[f.id].steps[4].target);assert.deepEqual(Object.values(b.store.data.recipes).filter(r=>r.id!==f.id&&!r.origin.includes('curateclick')),untouched);assert.equal(Object.values(b.store.data.recipes).filter(r=>!r.archived&&r.origin.includes('curateclick')).length,0,'a recording removed from an existing store is not reseeded on restart');const after=structuredClone(b.store.data.recipes);const again=await createApp({dataDir:dir});assert.deepEqual(again.store.data.recipes,after);
});
