import {pageTask} from './dom.js';
import {GOOGLE_ORIGIN, googleTask} from './google.js';
import {DEFAULT_AUTH_POLICY} from '../auth/state-machine.js';

export const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const BETTERLAUNCH_LOGO_CONFIRM_PRIMARY='xpath=//*[@id="headlessui-dialog-panel-_r_g_"]/div[3]/button[2]';

export class RunnerError extends Error {
  constructor(message, code = 'ACTION_FAILED', details = {}) {
    super(message); this.name = 'RunnerError'; this.code = code; this.details = details;
  }
}

export function isRecordedDecision(step) {
  return step.siteAction !== 'curateclick-pricing-select' && step.valueSource !== 'client' && (step.valueSource === 'recorded' || ['select','check','uncheck'].includes(step.op));
}

export function valueForStep(step, values = {}) {
  if (Number.isInteger(step.repeatIndex)) return values[step.fieldId]?.[step.repeatIndex];
  return isRecordedDecision(step) ? step.value : step.fieldId ? values[step.fieldId] : step.value;
}

export function stableSemanticStep(run,step){
  if(step?.id==='s2'&&step.op==='click'&&(()=>{try{return new URL(run.origin||run.startUrl).hostname.replace(/^www\./,'').toLowerCase()==='directree.io';}catch{return false;}})()){
    const target='xpath=/html/body/div[2]/div/div[2]/div/div[2]/button';
    const result={...step,op:'click',target,recordedTarget:target,recordedCommand:`uiv.page.click('${target}');`,siteAction:'directree-google-entry'};
    for(const key of ['authBlockId','authEntry','auth','authAfterTarget'])delete result[key];
    return result;
  }
  // Boolean controls are resolved by their recorded semantic label. Generated
  // IDs and positional selectors are not stable across website renders.
  if(step?.op==='setBoolean'&&typeof step.controlLabel==='string'&&step.controlLabel.trim())
    return {...step,recordedTarget:step.recordedTarget||step.target,target:`boolean=${step.controlLabel.trim()}`,stableTarget:true};
  if(!step?.fieldId||!step.target)return step;
  const fragile=/^id=_r_[\w-]+|^xpath=\/html\/body(?:\/|$)/i.test(step.target);
  if(!fragile)return step;
  const field=(run.fields||[]).find(item=>item.id===step.fieldId);
  if(!field?.label)return step;
  const target=field.type==='file'?`upload=${field.label}`:`input=${field.label}`;
  return {...step,recordedTarget:step.recordedTarget||step.target,target,stableTarget:true};
}

export async function verifyBooleanFields(driver,run,{allowMissing=false,timeout=3000}={}){
  const steps=(run.steps||[]).filter(step=>step.op==='setBoolean'&&(!step.when||run.values?.[step.when]===true));
  let verified=0,missing=0;
  for(const sourceStep of steps){
    const step=stableSemanticStep(run,sourceStep),expected=valueForStep(sourceStep,run.values||{});
    if(typeof expected!=='boolean')throw new RunnerError('A saved pricing option has no valid true or false value. Review the product details before continuing.','VALUE_REJECTED');
    const end=Date.now()+timeout;let seen=false,matched=false;
    while(Date.now()<end){
      driver.stopCheck?.();
      const found=await driver.find(step.target,{allowHiddenFile:true,fallbackTargets:step.fallbackTargets}).catch(()=>({context:null}));
      if(found?.context){
        const state=await driver.evaluate(found.context,{mode:'booleanState',target:step.target,controlLabel:step.controlLabel,fallbackTargets:step.fallbackTargets}).catch(()=>null);
        if(state?.ok){seen=true;if(state.checked===expected){matched=true;break;}}
      }
      await delay(120);
    }
    if(matched){verified++;continue;}
    if(!seen&&allowMissing){missing++;continue;}
    throw new RunnerError('The saved free plan or free trial selection does not match the website. Review the pricing checkboxes before finishing.','VALUE_REJECTED');
  }
  return {verified,missing,available:missing===0};
}

function sourceFor(tabId, sessionId) {
  return sessionId ? {tabId, sessionId} : {tabId};
}

function originOf(url) {
  try { return new URL(url).origin; } catch { return ''; }
}

export function isLocalServer(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname) &&
      !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash;
  } catch { return false; }
}

export function canonicalLocalServer(url){
  try{
    const parsed=new URL(url);
    if(parsed.protocol!=='http:'||!['127.0.0.1','localhost'].includes(parsed.hostname)||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash)return '';
    return `http://127.0.0.1${parsed.port?`:${parsed.port}`:''}`;
  }catch{return '';}
}

export class BrowserDriver {
  constructor(api = chrome) {
    this.chrome = api;
    this.tabs = new Map();
    this.owned = new Set();
    this.authTabIds = new Set();
    this.tabOrder = [];
    this.selectedTabId = null;
    this.lastSelection = null;
    this.origins = new Set();
    this.primaryOrigin = '';
    this.platformAuth = null;
    this.currentTabId = null;
    this.platformTabId = null;
    this.authReturnTabId = null;
    this.running = false;
    this.attaching = new Map();
    this.finishedGoogleTabs = new Set();
    this.stopCheck = () => {};
    this.onDetach = () => {};
  }

  configure(run, checkpoint) {
    this.running = true;
    this.finishedGoogleTabs.clear();
    this.lastSelection = null;
    this.primaryOrigin = run.origin || originOf(run.startUrl);
    this.platformAuth = run.platformAuth || null;
    this.origins = new Set([run.origin, ...(run.allowedOrigins || [])].filter(Boolean));
    if (!this.origins.size && run.startUrl) this.origins.add(originOf(run.startUrl));
    for (const step of run.steps || []) if (step.op === 'goto') this.origins.add(originOf(step.url || step.value));
    this.owned = new Set(checkpoint?.tabIds || (run.tabId ? [run.tabId] : []));
    this.authTabIds=new Set(checkpoint?.authTabIds||[]);
    // Slots never collapse when a recorded popup closes. A later tab=1 must
    // not silently become some different tab merely because slot 1 closed.
    this.tabOrder = [...(checkpoint?.tabOrder || checkpoint?.tabIds || (run.tabId ? [run.tabId] : []))];
    this.selectedTabId = checkpoint?.selectedTabId || null;
    this.currentTabId = checkpoint?.tabId || run.tabId || null;
    this.platformTabId=checkpoint?.platformTabId||run.tabId||this.currentTabId;
    this.authReturnTabId=checkpoint?.authReturnTabId||null;
  }

  allowed(url) { const origin=originOf(url); return origin!==GOOGLE_ORIGIN && this.origins.has(origin); }

  async send(source, method, params = {}) {
    return this.chrome.debugger.sendCommand(source, method, params);
  }

  async enableSession(tabId, sessionId) {
    const source = sourceFor(tabId, sessionId);
    await this.send(source, 'Runtime.enable');
    await this.send(source, 'Page.enable');
    await this.send(source, 'DOM.enable');
    await this.send(source, 'Page.setInterceptFileChooserDialog', {enabled: true});
    await this.send(source, 'Target.setAutoAttach', {
      autoAttach: true, waitForDebuggerOnStart: false, flatten: true,
      filter: [{type: 'iframe', exclude: false}, {exclude: true}]
    });
  }

  async attach(tabId, {googleOnly = false} = {}) {
    const existing = this.tabs.get(tabId);
    if (existing) {
      if (existing.googleOnly && !googleOnly) {
        const tab = await this.chrome.tabs.get(tabId);
        if (this.allowed(tab.url)) { await this.enableSession(tabId); existing.googleOnly=false; }
      }
      return;
    }
    if (this.attaching.has(tabId)) return this.attaching.get(tabId);
    const promise = (async () => {
      const tab = await this.chrome.tabs.get(tabId);
      if (googleOnly ? (!this.owned.has(tabId) || originOf(tab.url)!==GOOGLE_ORIGIN) : (tab.url !== 'about:blank' && !this.allowed(tab.url || tab.pendingUrl))) return;
      const state = {contexts: new Map(), sessions: new Map(), chooser: null, detached: false, googleOnly};
      this.tabs.set(tabId, state);
      try {
        // An attached session can survive a service-worker restart. A harmless
        // command proves this extension still owns it before attempting attach.
        try { await this.send({tabId}, 'Runtime.enable'); }
        catch { await this.chrome.debugger.attach({tabId}, '1.3'); }
        if (googleOnly) { await this.send({tabId},'Page.enable'); await this.send({tabId},'DOM.enable'); }
        else await this.enableSession(tabId);
      } catch (error) {
        this.tabs.delete(tabId);
        throw new RunnerError(`Chrome could not attach to the run tab: ${error.message}. Close DevTools for that tab and retry.`, 'ATTACH_FAILED');
      }
    })();
    this.attaching.set(tabId, promise);
    try { await promise; } finally { this.attaching.delete(tabId); }
  }

  async createTab() {
    const tab = await this.chrome.tabs.create({url: 'about:blank', active: true});
    this.owned.add(tab.id); this.currentTabId = tab.id;this.platformTabId=tab.id;
    if (!this.tabOrder.includes(tab.id)) this.tabOrder.push(tab.id);
    await this.attach(tab.id);
    return tab.id;
  }

  async ensureTab() {
    if (this.selectedTabId) {
      try { await this.chrome.tabs.get(this.selectedTabId); }
      catch { throw new RunnerError('The explicitly selected recording tab was closed. No replacement tab was created.', 'TAB_UNAVAILABLE'); }
      this.currentTabId = this.selectedTabId;
      await this.attach(this.selectedTabId);
      return this.selectedTabId;
    }
    if (this.currentTabId) {
      try {
        await this.chrome.tabs.get(this.currentTabId);
        await this.attach(this.currentTabId);
        return this.currentTabId;
      } catch { this.currentTabId = null; }
    }
    return this.createTab();
  }

  onCreated(tab) {
    if (!this.running) return;
    if (tab.openerTabId && this.owned.has(tab.openerTabId)) {
      this.owned.add(tab.id);
      if (!this.tabOrder.includes(tab.id)) this.tabOrder.push(tab.id);
      if(originOf(tab.url||tab.pendingUrl)===GOOGLE_ORIGIN)this.authTabIds.add(tab.id);
    }
  }

  onUpdated(tabId, changes, tab) {
    if (!this.running || !this.owned.has(tabId)) return;
    if(changes.url&&originOf(changes.url)===GOOGLE_ORIGIN)this.authTabIds.add(tabId);
    if (changes.url && this.allowed(changes.url)) {
      this.authReturnTabId=tabId;
      if(!this.selectedTabId||this.selectedTabId===tabId)this.currentTabId=tabId;
    }
    if (changes.status === 'complete' && this.allowed(tab.url)) this.attach(tabId).catch(() => {});
  }

  onRemoved(tabId) {
    this.owned.delete(tabId);this.authTabIds.delete(tabId); this.tabs.delete(tabId);
    if (this.currentTabId === tabId) this.currentTabId = [...this.owned].at(-1) || null;
  }

  handleDetach(source, reason) {
    if (!this.tabs.has(source.tabId)) return;
    this.tabs.delete(source.tabId);
    if (reason === 'canceled_by_user') this.onDetach(source.tabId, reason);
  }

  handleEvent(source, method, params) {
    const tab = this.tabs.get(source.tabId);
    if (!tab) return;
    const sid = source.sessionId || '';
    if (method === 'Runtime.executionContextCreated') {
      const c = params.context;
      if (c.auxData?.isDefault) tab.contexts.set(`${sid}:${c.id}`, {
        id: c.id, sessionId: sid || undefined, origin: c.origin,
        frameId: c.auxData.frameId, isDefault: true
      });
    }
    if (method === 'Runtime.executionContextDestroyed') tab.contexts.delete(`${sid}:${params.executionContextId}`);
    if (method === 'Runtime.executionContextsCleared') {
      for (const [key, c] of tab.contexts) if ((c.sessionId || '') === sid) tab.contexts.delete(key);
    }
    if (method === 'Target.attachedToTarget' && params.targetInfo?.type === 'iframe') {
      tab.sessions.set(params.sessionId, {parentSessionId: sid || undefined, frameId: params.targetInfo.targetId});
      this.enableSession(source.tabId, params.sessionId).catch(() => {});
    }
    if (method === 'Target.detachedFromTarget') {
      tab.sessions.delete(params.sessionId);
      for (const [key, c] of tab.contexts) if (c.sessionId === params.sessionId) tab.contexts.delete(key);
    }
    if (method === 'Page.fileChooserOpened') tab.chooser = {source, ...params, at: Date.now()};
    if (method === 'Page.javascriptDialogOpening') tab.dialog = {type: params.type, message: params.message, source};
    if (method === 'Page.javascriptDialogClosed') tab.dialog = null;
  }

  async contexts() {
    const result = [];
    const ids = this.selectedTabId ? [this.selectedTabId] :
      [this.currentTabId, ...[...this.owned].reverse()].filter((id, i, arr) => id && arr.indexOf(id) === i);
    for (const tabId of ids) {
      let tab;
      try { tab = await this.chrome.tabs.get(tabId); } catch { continue; }
      if (!this.allowed(tab.url || tab.pendingUrl)) continue;
      await this.attach(tabId);
      const contexts = [...(this.tabs.get(tabId)?.contexts.values() || [])];
      for (const c of contexts) {
        if (c.origin === GOOGLE_ORIGIN || (c.origin && c.origin !== '://' && !this.origins.has(c.origin))) continue;
        result.push({tabId, ...c});
      }
      // Some blank/loading pages have not emitted their default context yet.
      if (!contexts.length) result.push({tabId});
    }
    return result;
  }

  async contextsInTab(tabId){
    if(!tabId)return [];
    const tab=await this.chrome.tabs.get(tabId).catch(()=>null);
    if(!tab||!this.allowed(tab.url||tab.pendingUrl))return [];
    await this.attach(tabId);
    return [...(this.tabs.get(tabId)?.contexts.values()||[])]
      .filter(c=>!c.sessionId&&c.origin!==GOOGLE_ORIGIN&&(!c.origin||c.origin==='://'||this.origins.has(c.origin)))
      .map(c=>({tabId,...c}));
  }

  async findInTab(tabId,target){
    for(const context of await this.contextsInTab(tabId)){
      try{
        const result=await this.evaluate(context,{mode:'resolve',target});
        if(result?.invalidSelector)throw new RunnerError(result.reason,'INVALID_SELECTOR',{target});
        if(result?.found)return {context,result};
        if(result)return {context,result};
      }catch(error){if(error.code==='INVALID_SELECTOR')throw error;}
    }
    return {context:null,result:null};
  }

  async waitBetterLaunchGoogleButton(timeout=15000){
    const tabId=this.platformTabId;
    const selectors=[
      'xpath=/html/body/main/div/div/div/div[2]/div[3]/div[2]/div/div/div[2]/div/div/button',
      'xpath=//button[contains(normalize-space(.),"Continue with Google")]',
      'role=button:Continue with Google'
    ];
    const diagnostics=selectors.map(selector=>({selector,attempted:false,matchedElementCount:0}));
    const end=Date.now()+timeout;
    while(Date.now()<end){
      this.stopCheck();
      const tab=await this.chrome.tabs.get(tabId).catch(()=>null);
      if(!tab||!this.allowed(tab.url||tab.pendingUrl)||!/^https:\/\/(?:www\.)?betterlaunch\.co\//i.test(tab.url||'')){
        await delay(180);continue;
      }
      for(let index=0;index<selectors.length;index++){
        const selector=selectors[index],found=await this.findInTab(tabId,selector);
        diagnostics[index]={selector,attempted:true,matchedElementCount:Number(found.result?.matches||0),
          visible:Boolean(found.result?.visible),enabled:found.result?.disabled===false,tabId};
        if(found.context&&found.result?.visible&&!found.result?.disabled&&!found.result?.covered){
          console.info('[BetterLaunch step 2]',JSON.stringify({event:'button_resolved',tabId,attempts:diagnostics,matchedSelector:selector}));
          return {...found,matchedTarget:selector,tabId,attempts:diagnostics};
        }
      }
      await delay(180);
    }
    console.info('[BetterLaunch step 2]',JSON.stringify({event:'button_not_resolved',tabId,attempts:diagnostics}));
    throw new RunnerError('Continue with Google was not visible and enabled on this job’s BetterLaunch tab.','TARGET_NOT_FOUND',{target:selectors[0],tabId,attempts:diagnostics});
  }

  async hasAssociatedGoogleTab(parentTabId){
    if(!parentTabId)return false;
    for(const tabId of this.owned){
      const tab=await this.chrome.tabs.get(tabId).catch(()=>null);
      if((tabId===parentTabId||tab?.openerTabId===parentTabId)&&originOf(tab?.url||tab?.pendingUrl)===GOOGLE_ORIGIN)return true;
    }
    return false;
  }

  async waitForAssociatedGoogleTab(parentTabId,timeout=2200){
    const end=Date.now()+timeout;
    while(Date.now()<end){
      this.stopCheck();
      for(const tabId of this.owned){
        const tab=await this.chrome.tabs.get(tabId).catch(()=>null);
        if(tab?.openerTabId===parentTabId&&originOf(tab.url||tab.pendingUrl)===GOOGLE_ORIGIN)return tabId;
      }
      const parent=await this.chrome.tabs.get(parentTabId).catch(()=>null);
      if(originOf(parent?.url||parent?.pendingUrl)===GOOGLE_ORIGIN)return parentTabId;
      await delay(120);
    }
    return null;
  }

  async waitForAuthPageReady(timeout=this.platformAuth?.authenticationPolicy?.pageReadyTimeoutMs||DEFAULT_AUTH_POLICY.pageReadyTimeoutMs) {
    const end=Date.now()+timeout;
    while(Date.now()<end) {
      this.stopCheck();
      const contexts=(await this.contexts()).filter(context=>!context.sessionId);
      contexts.sort((a,b)=>Number(b.tabId===this.currentTabId)-Number(a.tabId===this.currentTabId));
      for(const context of contexts) {
        try {
          const tab=await this.chrome.tabs.get(context.tabId);
          if(tab.status==='loading')continue;
          const result=await this.evaluate(context,{mode:'authPageReady'});
          if(result?.ready){this.currentTabId=context.tabId;return context;}
        } catch {}
      }
      await delay(this.platformAuth?.authenticationPolicy?.observationIntervalMs||DEFAULT_AUTH_POLICY.observationIntervalMs);
    }
    return null;
  }

  async inspectSiteAuthentication({loginTargets=[]}={}) {
    const page=await this.waitForAuthPageReady();
    if(!page)return {status:'uncertain',context:null,evidence:'page-not-ready'};
    const contexts=(await this.contexts()).filter(context=>!context.sessionId);
    contexts.sort((a,b)=>Number(b.tabId===this.currentTabId)-Number(a.tabId===this.currentTabId));
    let loggedOut=null;
    for(const context of contexts) {
      try {
        const result=await this.evaluate(context,{mode:'authSessionState',loginTargets});
        if(result?.status==='authenticated'){this.currentTabId=context.tabId;return {context,...result};}
        if(result?.status==='logged-out'&&!loggedOut)loggedOut={context,...result};
      } catch {}
    }
    return loggedOut||{status:'uncertain',context:page,evidence:'no-reliable-session-indicator'};
  }

  async evaluate(context, payload, byValue = true) {
    const params = {expression: `(${pageTask.toString()})(${JSON.stringify(payload)})`,
      returnByValue: byValue, awaitPromise: true, userGesture: true};
    if (context.id !== undefined) params.contextId = context.id;
    const response = await this.send(sourceFor(context.tabId, context.sessionId), 'Runtime.evaluate', params);
    if (response.exceptionDetails) throw new RunnerError(response.exceptionDetails.text || 'Page operation failed.', 'DOM_ERROR');
    return byValue ? response.result?.value : response.result;
  }

  async find(target, {scroll = false, allowHiddenFile = false, fallbackTargets = []} = {}) {
    let last = null;
    for (const context of await this.contexts()) {
      try {
        const result = await this.evaluate(context, {mode: 'resolve', target, scroll, fallbackTargets});
        if (result?.invalidSelector) throw new RunnerError(result.reason, 'INVALID_SELECTOR', {target});
        if (result?.found) {
          last = result;
          if ((result.visible || (allowHiddenFile && result.type === 'file')) && !result.disabled && !result.covered) {
            this.currentTabId = context.tabId;
            return {context, result};
          }
        }
      } catch (error) {
        if (error.code === 'INVALID_SELECTOR') throw error;
        // A navigation can destroy a context between lookup and evaluation.
      }
    }
    return {context: null, result: last};
  }

  async googleEvaluate(tabId, payload, byValue = true) {
    const tab=await this.chrome.tabs.get(tabId);
    if (!this.owned.has(tabId) || originOf(tab.url)!==GOOGLE_ORIGIN) return null;
    await this.attach(tabId,{googleOnly:true});
    const reply=await this.send({tabId},'Runtime.evaluate',{
      expression:`(${googleTask.toString()})(${JSON.stringify({...payload,siteOrigin:this.primaryOrigin})})`,
      returnByValue:byValue,awaitPromise:true,userGesture:true
    });
    if (reply.exceptionDetails) return null;
    return byValue ? reply.result?.value : reply.result;
  }

  async googleStatus(email) {
    if (!email) return null;
    const googleTabs=[];
    for(const tabId of this.owned) {
      const tab=await this.chrome.tabs.get(tabId).catch(()=>null);
      if (originOf(tab?.url)===GOOGLE_ORIGIN) googleTabs.push(tabId);
    }
    // BetterLaunch retries can leave more than one run-owned OAuth tab. Prefer
    // only a tab opened by this job's platform tab, newest first; googleTask
    // still verifies the exact configured email and destination on that page.
    let candidates=googleTabs;
    if(googleTabs.length!==1&&this.primaryOrigin.replace('://www.', '://')==='https://betterlaunch.co'){
      const parent=this.authReturnTabId||this.platformTabId;
      const associated=[];
      for(const tabId of googleTabs){
        const tab=await this.chrome.tabs.get(tabId).catch(()=>null);
        if(tabId===parent||tab?.openerTabId===parent)associated.push(tabId);
      }
      const order=[...this.tabOrder].reverse();
      const rank=id=>{const index=order.indexOf(id);return index<0?Number.MAX_SAFE_INTEGER:index;};
      candidates=associated.sort((a,b)=>rank(a)-rank(b));
      if(!candidates.length)return null;
    }else if(googleTabs.length!==1)return null;
    for(const tabId of candidates){
      const result=await this.googleEvaluate(tabId,{mode:'inspect',email}).catch(()=>null);
      if(result)return {tabId,...result};
    }
    return null;
  }

  async hasGoogleTab(){
    for(const tabId of this.owned){
      const tab=await this.chrome.tabs.get(tabId).catch(()=>null);
      if(originOf(tab?.url||tab?.pendingUrl)===GOOGLE_ORIGIN)return true;
    }
    return false;
  }

  async siteIdentity(tabId=this.currentTabId){
    const emails=new Set();
    for(const context of (await this.contexts()).filter(item=>item.tabId===tabId)){
      try{for(const email of (await this.evaluate(context,{mode:'authIdentity'}))?.emails||[])emails.add(String(email).toLowerCase())}catch{}
    }
    return [...emails];
  }

  async inspectGoogle(email) {
    const result=await this.googleStatus(email);
    return result && ['account','continue','continue-absent'].includes(result.kind)?result:null;
  }

  async activateGoogle(email,expectedKind){
    const status=await this.googleStatus(email);
    if(!status||status.kind!==expectedKind||!['account','continue'].includes(expectedKind))return false;
    const target=await this.googleEvaluate(status.tabId,{mode:'element',email,expectedKind},false);
    if(!target?.objectId)return false;
    try{
      const box=await this.send({tabId:status.tabId},'DOM.getBoxModel',{objectId:target.objectId});
      const quad=box.model?.border;if(!quad||quad.length<8)return false;
      const point={x:(quad[0]+quad[2]+quad[4]+quad[6])/4,y:(quad[1]+quad[3]+quad[5]+quad[7])/4};
      await this.send({tabId:status.tabId},'Input.dispatchMouseEvent',{type:'mouseMoved',...point});
      await this.send({tabId:status.tabId},'Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
      await this.send({tabId:status.tabId},'Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
      return true;
    }finally{await this.send({tabId:status.tabId},'Runtime.releaseObject',{objectId:target.objectId}).catch(()=>{});}
  }

  async selectAssociatedGoogleTab(parentTabId,timeout=12000){
    const end=Date.now()+timeout;
    while(Date.now()<end){
      this.stopCheck();
      for(const tabId of this.owned){
        const tab=await this.chrome.tabs.get(tabId).catch(()=>null);
        const associated=tabId===parentTabId||tab?.openerTabId===parentTabId;
        if(!associated||originOf(tab?.url||tab?.pendingUrl)!==GOOGLE_ORIGIN)continue;
        await this.chrome.tabs.update(tabId,{active:true});
        this.authTabIds.add(tabId);this.authReturnTabId=parentTabId;this.currentTabId=tabId;
        return {tabId,parentTabId,associated:true,selected:true};
      }
      await delay(120);
    }
    return null;
  }

  async markGoogleReturned() {
    for(const tabId of this.authTabIds) {
      const tab=await this.chrome.tabs.get(tabId).catch(()=>null);
      if(originOf(tab?.url)===GOOGLE_ORIGIN)this.finishedGoogleTabs.add(tabId);
    }
    if(this.authReturnTabId&&this.allowed((await this.chrome.tabs.get(this.authReturnTabId).catch(()=>({url:''}))).url))this.currentTabId=this.authReturnTabId;
  }

  async humanState() {
    const findasaasAuthenticated=this.primaryOrigin==='https://findasaas.com' ? await this.findasaasSession() : null;
    for (const tabId of this.owned) {
      let tab;
      try { tab = await this.chrome.tabs.get(tabId); } catch { continue; }
      const u = tab.url || '';
      if (originOf(u)===GOOGLE_ORIGIN) {if(findasaasAuthenticated||this.finishedGoogleTabs.has(tabId))continue;return {reason: 'auth', tabId, url: GOOGLE_ORIGIN};}
      const attached = this.tabs.get(tabId);
      if (attached?.dialog) return {reason: 'dialog', tabId, url: u, message: attached.dialog.type};
      if (this.allowed(u)) {
        try {
          const context = [...(attached?.contexts.values() || [])].find(c => !c.sessionId) || {};
          const result = await this.evaluate({tabId, ...context}, {mode: 'challenge'});
          if (result?.blocking) return {reason: 'verification', tabId, url: u};
          const login = await this.evaluate({tabId, ...context}, {mode: 'loginForm'});
          if (login?.found) return {reason: 'auth', tabId, url: u, formUnambiguous: login.unambiguous};
        } catch {}
      }
    }
    return null;
  }

  async waitTarget(target, {timeout = 30000, allowHiddenFile = true, fallbackTargets = []} = {}) {
    const end = Date.now() + timeout;
    let result;
    let reacted = false;
    while (Date.now() < end) {
      this.stopCheck();
      result = await this.find(target, {scroll: true, allowHiddenFile, fallbackTargets});
      if (result.context) return result;
      if(!reacted&&target==='shipgrowth=available-slot'&&this.primaryOrigin==='https://shipgrowth.dev'){
        const queue=await this.find('shipgrowth=queue-dropdown',{scroll:false});
        if(queue.context&&!queue.result.expanded){reacted=true;await this.click(queue.context,'shipgrowth=queue-dropdown',queue.result);await delay(180);continue;}
      }
      // Recorded React Select option may be absent until the menu is opened.
      // The only recovery is to focus its corresponding recorded group and
      // send ArrowDown once; no guessed option is ever clicked.
      if (!reacted && /react-select-[\w-]+-option-\d+/.test(String(target))) {
        for (const context of await this.contexts()) {
          const state = await this.evaluate(context,{mode:'reactMenuState',target}).catch(()=>null);
          if (!state?.hasInput || state.open) continue;
          const focus = await this.evaluate(context,{mode:'reactFocus',target}).catch(()=>null);
          if (!focus?.focused) continue;
          reacted = true;
          const source = {tabId:context.tabId};
          await this.send(source,'Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40,nativeVirtualKeyCode:40});
          await this.send(source,'Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40,nativeVirtualKeyCode:40});
          await delay(180);
          break;
        }
        result = await this.find(target, {scroll: true, allowHiddenFile, fallbackTargets});
        if (result.context) return result;
      }
      if(!reacted && /^findasaas=category-option-[13]$/.test(String(target))) {
        const menu=await this.find('findasaas=category-input',{scroll:true});
        if(menu.context) {
          const state=await this.evaluate(menu.context,{mode:'findasaasGroupState',kind:'category'}).catch(()=>null);
          if(state?.ok&&!state.expanded) {reacted=true;await this.click(menu.context,'findasaas=category-input',menu.result);await delay(180);continue;}
        }
      }
      const human = await this.humanState();
      if (human) throw new RunnerError(human.reason === 'auth' ? 'Sign in on the opened website. The recording will continue after authentication.'
        : human.reason === 'dialog' ? 'The site opened a browser dialog. Handle it on the run tab to continue.'
          : 'Complete the website’s verification on the run tab to continue.', 'HUMAN_REQUIRED', human);
      await delay(250);
    }
    const detail = result?.result;
    const reason = detail?.disabled ? 'The target is disabled.' : detail?.covered ? 'Another element covers the target.' : detail && !detail.visible ? 'The target is hidden.' : 'The recorded target is absent.';
    throw new RunnerError(`${reason} No later steps were run.`, 'TARGET_NOT_FOUND', {target, matched: detail?.label, url: detail?.url,
      ...(this.lastSelection ? {lastSelectionTarget:this.lastSelection.target,lastSelectionLabel:this.lastSelection.label,lastSelectionVerified:true} : {})});
  }

  async frameOffset(context) {
    let sid = context.sessionId;
    let x = 0, y = 0;
    for (let depth = 0; sid && depth < 12; depth++) {
      const session = this.tabs.get(context.tabId)?.sessions.get(sid);
      if (!session) break;
      const parent = sourceFor(context.tabId, session.parentSessionId);
      const owner = await this.send(parent, 'DOM.getFrameOwner', {frameId: session.frameId});
      const box = await this.send(parent, 'DOM.getBoxModel', {backendNodeId: owner.backendNodeId});
      x += box.model.content[0]; y += box.model.content[1];
      sid = session.parentSessionId;
    }
    return {x, y};
  }

  async point(context, target, mode = 'element', extra = {}) {
    const object = await this.evaluate(context, {mode, target, ...extra}, false);
    if (!object?.objectId) throw new RunnerError('The target changed before it could be clicked.', 'TARGET_CHANGED');
    try {
      const response = await this.send(sourceFor(context.tabId, context.sessionId), 'DOM.getContentQuads', {objectId: object.objectId});
      const quad = response.quads?.find(q => Math.abs((q[2] - q[0]) * (q[7] - q[1]) - (q[3] - q[1]) * (q[6] - q[0])) > 1);
      if (!quad) throw new RunnerError('The recorded target has no clickable area.', 'TARGET_HIDDEN');
      const offset = await this.frameOffset(context);
      return {x: (quad[0] + quad[2] + quad[4] + quad[6]) / 4 + offset.x,
        y: (quad[1] + quad[3] + quad[5] + quad[7]) / 4 + offset.y};
    } finally {
      await this.send(sourceFor(context.tabId, context.sessionId), 'Runtime.releaseObject', {objectId: object.objectId}).catch(() => {});
    }
  }

  async click(context, target, metadata, hover = false, clickCount = 1, extra = {}) {
    const label = metadata?.label || '';
    if (!hover && /^(pay|purchase|buy now|subscribe)\b.*(?:[$€£]|usd\b|eur\b|checkout)/i.test(label)) {
      throw new RunnerError('This recorded click appears to charge money. No payment was made.', 'PAYMENT_REQUIRED', {label});
    }
    if (metadata?.type === 'file' && !metadata.visible) {
      const result = await this.evaluate(context, {mode: 'clickHiddenFile', target});
      if (!result?.ok) throw new RunnerError(result?.reason || 'File chooser could not open.', 'FILE_CHOOSER');
      return {fileChooser: true, transport: 'file input activation (native dialog intercepted)'};
    }
    if (metadata?.nativeOption && !hover) {
      const result = await this.evaluate(context,{mode:'clickOption',target});
      if (!result?.ok) throw new RunnerError(result?.reason || 'The recorded native option could not be selected.','VALUE_REJECTED');
      const verified = await this.verifySelection(context,target,undefined,'verifyOption');
      if (!verified) throw new RunnerError('The recorded native option did not remain selected.','VALUE_REJECTED');
      return {control:'native-option',selectionVerified:true,recordedOption:result.selected?.join(', '),
        transport:'recorded option → owning native select'};
    }
    const point = await this.point(context,target,'element',{...(/^(?:noonlaunch|findasaas|role|platform|any)=/.test(target)?{guardClick:true}:{}),...extra});
    const source = {tabId: context.tabId};
    await this.send(source, 'Input.dispatchMouseEvent', {type: 'mouseMoved', ...point});
    if (!hover) {
      for (let count = 1; count <= (clickCount === 2 ? 2 : 1); count++) {
        await this.send(source, 'Input.dispatchMouseEvent', {type: 'mousePressed', button: 'left', clickCount: count, ...point});
        await this.send(source, 'Input.dispatchMouseEvent', {type: 'mouseReleased', button: 'left', clickCount: count, ...point});
      }
    }
    if (!hover && (metadata?.nativeSelect || metadata?.type === 'select-one' || metadata?.type === 'select-multiple')) {
      const collapsedSingle = !metadata.multiple && metadata.type !== 'select-multiple' && !(metadata.selectSize > 1);
      // A native picker lives outside the page DOM. Its open UI must not eat
      // the next recorded click after selectOption updates the DOM value.
      // Listboxes do not open that picker; Escape would instead reach their
      // enclosing page/dialog and must not be sent for those controls.
      if (collapsedSingle) await this.closeNativePicker(context);
      return {transport:'trusted Chrome input',targetLabel:label,nativePickerClosed:collapsedSingle,
        note:collapsedSingle ? 'The recorded select click ran; its native picker was closed without changing the selected value.'
          : 'The recorded listbox click ran. No picker-closing key was sent.'};
    }
    if (!hover && metadata?.ariaOption) {
      const observation = await this.evaluate(context,{mode:'optionObservation',target}).catch(()=>({found:false}));
      return {transport:'trusted Chrome input',targetLabel:label,recordedOption:metadata.optionLabel,
        selectionObserved:observation?.selected==='true',optionMenuClosed:observation?.found===false,
        note:observation?.selected==='true'?'The exact recorded ARIA option reports selected.':'The exact recorded ARIA option was clicked; later steps and the configured success check verify the resulting form.'};
    }
    return {transport: 'trusted Chrome input', targetLabel: label};
  }

  async closeNativePicker(context) {
    const source={tabId:context.tabId};
    await this.send(source,'Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
    await this.send(source,'Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
  }

  async verifySelection(context,target,value,mode='verifyValue',type) {
    let current=context,stable=0;
    const end=Date.now()+3000;
    while(Date.now()<end) {
      this.stopCheck();
      let result;
        try { result=await this.evaluate(current,{mode,target,value,type}); }
      catch {
        const replacement=(await this.contexts()).find(c=>c.tabId===context.tabId && (!context.frameId || c.frameId===context.frameId));
        if(replacement)current=replacement;
      }
      stable=result?.ok?stable+1:0;
      if(stable>=2)return true;
      await delay(150);
    }
    return false;
  }

  async verifyCheckboxState(context,target,checked,{timeout=3000}={}){
    let current=context;const end=Date.now()+timeout;
    while(Date.now()<end){
      this.stopCheck();
      try{
        const result=await this.evaluate(current,{mode:'check',target,checked});
        if(result?.ok&&result.checked===checked)return true;
      }catch{
        const replacement=(await this.contexts()).find(c=>c.tabId===context.tabId&&(!context.frameId||c.frameId===context.frameId));
        if(replacement)current=replacement;
      }
      await delay(120);
    }
    return false;
  }

  async inspectLogin(signup=false,selectors=this.platformAuth?.selectors||{}) {
    const matches=[];let found=false;
    for(const context of await this.contexts()) {
      try {
        const tab = await this.chrome.tabs.get(context.tabId);
        if (originOf(tab.url) !== this.primaryOrigin || (context.origin && context.origin !== this.primaryOrigin)) continue;
        const result=await this.evaluate(context,{mode:'loginForm',signup,selectors});
        if(result?.found)found=true;
        if(result?.unambiguous)matches.push({context,result});
      }catch{}
    }
    return {found,unambiguous:matches.length===1,...(matches.length===1?matches[0]:{})};
  }

  async signIn(found,email,password,signup=false,selectors=this.platformAuth?.selectors||{}) {
    const context=found?.context;
    if(!found?.unambiguous || !context)throw new RunnerError('The website sign-in form is ambiguous. Sign in on the site.','SIGNIN_MANUAL');
    const tab=await this.chrome.tabs.get(context.tabId);
    const expectedOrigin=originOf(tab.url);
    if(expectedOrigin !== this.primaryOrigin || !this.allowed(tab.url) || (context.origin && context.origin!==expectedOrigin)) {
      throw new RunnerError('The sign-in form is outside this recording’s origin. No credentials were entered.','ORIGIN_BLOCKED');
    }
    const result=await this.evaluate(context,{mode:'fillLogin',email,password,expectedOrigin,signup,selectors});
    if(!result?.ok)throw new RunnerError(result?.reason || 'The website did not accept the sign-in fields.','SIGNIN_MANUAL');
    const point=await this.point(context,undefined,'loginButton',{expectedOrigin,signup,selectors});
    const source={tabId:context.tabId};
    await this.send(source,'Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    await this.send(source,'Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
    await this.send(source,'Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
    await this.settle(context.tabId,300);
    return {attempted:true};
  }

  async go(url) {
    if (!this.allowed(url)) throw new RunnerError('The navigation is outside this recording’s allowed origins.', 'ORIGIN_BLOCKED');
    const tabId = await this.ensureTab();
    const reply = await this.send({tabId}, 'Page.navigate', {url});
    if (reply?.errorText) throw new RunnerError(reply.errorText, 'NAVIGATION_FAILED');
    const deadline=Date.now()+20000;
    while(Date.now()<deadline){
      this.stopCheck();
      let tab;
      try{tab=await this.chrome.tabs.get(tabId);}catch{throw new RunnerError('Chrome closed the website tab before navigation finished.','TAB_UNAVAILABLE');}
      // A committed URL plus a ready document is sufficient. Chrome may
      // leave the tab metadata at "loading" after CDP navigation, especially
      // when navigating the runner's initial about:blank tab.
      if(tab.url&&tab.url!=='about:blank'&&this.allowed(tab.url)){
        await this.attach(tabId);
        const ready=await this.evaluate({tabId},{mode:'ready'}).catch(()=>null);
        if(ready?.ready)return {url:tab.url,tabId,transport:'recorded navigation'};
      }
      await delay(150);
    }
    throw new RunnerError('We could not open the website. Check your connection and try again.','NAVIGATION_TIMEOUT');
  }

  async switchTab(tabIndex) {
    if (!Number.isInteger(tabIndex) || tabIndex < -1) {
      throw new RunnerError('Recorded tab index must be >= -1.', 'TAB_UNAVAILABLE');
    }
    // UI.Vision tab=-1 means the last recorded tab. Never select an unrelated Chrome tab.
    const tabId = tabIndex === -1 ? this.tabOrder.at(-1) : this.tabOrder[tabIndex];
    if (!tabId || !this.owned.has(tabId)) {
      throw new RunnerError(`Recorded tab=${tabIndex} has not opened or was closed. Only tabs opened by this recording are eligible; no unrelated Chrome tab was selected. Check the preceding recorded popup/open step.`, 'TAB_UNAVAILABLE', {tabIndex});
    }
    let tab;
    try { tab = await this.chrome.tabs.get(tabId); }
    catch { throw new RunnerError(`Recorded tab=${tabIndex} was closed. No replacement tab or navigation was invented.`, 'TAB_UNAVAILABLE', {tabIndex}); }
    await this.chrome.tabs.update(tabId, {active: true});
    this.selectedTabId = tabId;
    this.currentTabId = tabId;
    // Focusing a recorded OAuth tab is permitted; page actions still enforce
    // the recording origins; only the restricted Google helper can use the OAuth page.
    if (tab.url === 'about:blank' || this.allowed(tab.url)) await this.attach(tabId);
    return {tabIndex, tabId, selectedRecordedTab: true, transport: 'recorded tab selection'};
  }

  async settle(tabId = this.currentTabId, minimum = 180) {
    await delay(minimum);
    const end = Date.now() + 15000;
    while (Date.now() < end) {
      this.stopCheck();
      try {
        const tab = await this.chrome.tabs.get(tabId);
        // Auth redirects are handled by the dedicated authentication step.
        if (tab.url!=='about:blank'&&!this.allowed(tab.url)) return;
        const result = await this.evaluate({tabId}, {mode: 'ready'});
        if (result?.ready) return;
      } catch {}
      await delay(150);
    }
  }

  async findasaasSession() {
    // Look only inside a run-owned top-level tab on the recorded site.
    for(const context of await this.contexts()) {
      if(context.sessionId)continue;
      const state=await this.evaluate(context,{mode:'findasaasSession'}).catch(()=>null);
      if(!state?.ok)continue;
      const challenge=await this.evaluate(context,{mode:'challenge'}).catch(()=>null);
      if(!challenge||challenge.blocking||this.tabs.get(context.tabId)?.dialog)continue;
      if(state.authenticated) {
        this.currentTabId=context.tabId;
        return {context,result:state};
      }
    }
    return null;
  }
  async startFindasaasSession(recordedUrl) {
    // Do not force /login before checking the user's actual session.
    if(recordedUrl!=='https://findasaas.com/login')throw new RunnerError('Unexpected FindASaaS login destination.','TARGET_CHANGED');
    await this.go('https://findasaas.com/');
    let session=await this.findasaasSession();
    if(!session?.result?.listingReady) {
      const attention=await this.humanState();
      if(attention&&attention.reason!=='auth')throw new RunnerError('Complete the website verification or dialog before retrying the session check.','HUMAN_REQUIRED',attention);
      if(attention?.url===GOOGLE_ORIGIN)return {handledBy:'existing-auth-flow',authenticated:false};
      // The supplied video establishes this protected dashboard URL. This
      // probe does not submit, create an account, or change existing data.
      await this.go('https://findasaas.com/dashboard');
      const deadline=Date.now()+12000;
      while(Date.now()<deadline) {
        this.stopCheck();
        session=await this.findasaasSession();
        if(session?.result?.listingReady)break;
        const url=await this.url();
        if(/^https:\/\/(?:www\.)?findasaas\.com\/(?:login|signup|sign-in|sign-up)(?:[/?#]|$)/.test(url)||url===GOOGLE_ORIGIN)break;
        const attention=await this.humanState();
        if(attention)break;
        await delay(250);
      }
    }
    if(session?.result?.listingReady) {
      await this.chrome.tabs.update(session.context.tabId,{active:true});
      this.currentTabId=session.context.tabId;
      return {handledBy:'verified-existing-session',authenticated:true,tabId:session.context.tabId};
    }
    // A dashboard redirect can land directly on /login; don't reload it.
    const current=await this.url();
    const human=await this.humanState();
    if(!human&&!/^https:\/\/(?:www\.)?findasaas\.com\/(?:login|signup|sign-in|sign-up)(?:[/?#]|$)/.test(current))throw new RunnerError('The FindASaaS dashboard did not expose a verified listing control or redirect to sign-in. Check the website; no forced login was attempted.','SESSION_UNCONFIRMED');
    return {handledBy:'session-checked-login-needed',authenticated:false};
  }
  async findasaasState(payload) {
    for(const context of await this.contexts()) {
      const result=await this.evaluate(context,payload).catch(()=>null);
      if(result?.ok)return {context,result};
    }
    return {context:null,result:null};
  }
  async verifyFindasaasGroup(kind,value,context,requireEmpty=false) {
    const end=Date.now()+5000;
    while(Date.now()<end){
      this.stopCheck();
      const state=await this.evaluate(context,{mode:'findasaasGroupState',kind,value}).catch(()=>null);
      if(state?.ok&&state.added&&(!requireEmpty||state.empty))return true;
      await delay(150);
    }
    return false;
  }
  async guardFindasaas(run,step) {
    if(!['first-save','seo-open','final-save'].includes(step.siteAction))return;
    let state=await this.findasaasState({mode:'findasaasSaveState'});
    if(step.siteAction==='seo-open') {
      const end=Date.now()+5000;
      while(state.context&&!state.result.rejected&&Date.now()<end){this.stopCheck();await delay(200);state=await this.findasaasState({mode:'findasaasSaveState'});}
    }
    if(!state.context)throw new RunnerError('The original FindASaaS new-listing form is no longer available. A previous save may have succeeded; check My listings before retrying.','SUBMISSION_UNCERTAIN');
    if(step.siteAction==='seo-open'&&!state.result.rejected)throw new RunnerError('The first save was not visibly rejected by form validation. Check My listings before proceeding; no second save was sent.','SUBMISSION_UNCERTAIN');
    if(step.siteAction==='seo-open') {
      const first=run.steps.findIndex(s=>s.siteAction==='first-save');
      if(!run.events.some(e=>e.kind==='step_completed'&&e.index===first))throw new RunnerError('The first recorded save has no confirmed dispatch. Inspect the listing before proceeding.','SUBMISSION_UNCERTAIN');
      return;
    }
    const options=run.steps.map((s,i)=>s.siteAction==='category-option'?i:-1).filter(i=>i>=0);
    const labels=options.map(i=>run.events.findLast(e=>e.kind==='step_completed'&&e.index===i&&e.details?.selectionVerified)?.details?.recordedOption);
    if(labels.length!==2||labels.some(x=>!x)||new Set(labels).size!==2)throw new RunnerError('Both recorded category selections must be verified before saving.','VALUE_REJECTED');
    for(const label of labels)if(!(await this.findasaasState({mode:'findasaasGroupState',kind:'category',value:label})).result?.added)throw new RunnerError('A recorded category is no longer selected. Check the form before saving.','VALUE_REJECTED');
    for(const id of ['findasaas_tag_1','findasaas_tag_2','findasaas_tag_3'])if(!(await this.findasaasState({mode:'findasaasGroupState',kind:'tag',value:run.values[id]})).result?.added)throw new RunnerError('A required client tag is missing. Check the form before saving.','VALUE_REJECTED');
    if(step.siteAction==='final-save') {
      const gateIndex=run.steps.findIndex(s=>s.siteAction==='seo-open');
      if(!run.events.some(e=>e.kind==='step_completed'&&e.index===gateIndex&&e.details?.firstSaveRejected===true))throw new RunnerError('The first save must be confirmed rejected before the final save.','SUBMISSION_UNCERTAIN');
    }
  }
  async choosePlatformOptions(step,value,context) {
    const items=Array.isArray(value)?value:[value];
    const spec=step.choice||{};
    let opened=false;
    const openHuntsOptions={
      'openhunts-category':['APIs & Integrations','AR/VR','Artificial Intelligence','Blockchain & Crypto','Business Analytics','CMS & No-Code','Data Science & Analytics','Databases','Design Tools','Developer Tools','DevOps & Cloud','E-commerce','Education Tech','Finance & FinTech','Gaming Tech','Graphics & Illustration','Green Tech','Hardware','Health Tech','Internet of Things (IoT)','Machine Learning','Marketing Tools','Mobile Development','Natural Language Processing','Open Source','Platforms','Productivity','Prototyping','Robotics','SaaS','Sales Tools'],
      'openhunts-platform':['Web','Mobile','Desktop','API','Other'],
      'openhunts-pricing':['Free','Freemium','Paid'],
    };
    if(openHuntsOptions[spec.kind]){
      if(items.some(item=>!openHuntsOptions[spec.kind].includes(item)))throw new RunnerError('The saved OpenHunts value is not one of the supported website options.','VALUE_REJECTED');
      if(spec.kind==='openhunts-category'&&(items.length<1||items.length>3))throw new RunnerError('Choose between one and three supported OpenHunts categories.','VALUE_REJECTED');
      if(spec.kind==='openhunts-platform'&&!items.length)throw new RunnerError('Choose at least one supported OpenHunts platform.','VALUE_REJECTED');
      if(spec.kind==='openhunts-pricing'&&items.length!==1)throw new RunnerError('Choose exactly one OpenHunts pricing model.','VALUE_REJECTED');
    }
    for(const item of items) {
      if(typeof item!=='string'||!item.trim())throw new RunnerError('Enter the exact website option label.','VALUE_REJECTED');
      let query={mode:'platformChoice',kind:spec.kind,scope:spec.scope,target:spec.optionTargets?.[item]||step.target,value:item};
      let state=await this.evaluate(context,query);
      if(!state?.found&&!opened&&spec.openTarget){
        const trigger=await this.waitTarget(spec.openTarget,{timeout:8000});
        await this.click(trigger.context,spec.openTarget,trigger.result);
        opened=true;
        state=await this.evaluate(context,query);
      }
      if(!state?.found&&spec.optionFallbackTargets?.[item]){
        query={...query,target:spec.optionFallbackTargets[item]};
        state=await this.evaluate(context,query);
      }
      if(spec.kind==='findasaas-category'&&(await this.evaluate(context,{mode:'findasaasGroupState',kind:'category',value:item}))?.added)continue;
      if(state?.selected)continue;
      if(!state?.found&&spec.open){
        const trigger=await this.waitTarget(step.target,{timeout:8000});
        await this.click(trigger.context,step.target,trigger.result);
      }
      if(!state?.found&&spec.search&&spec.kind!=='findasaas-category'){
        const search=await this.waitTarget(step.target,{timeout:8000});
        await this.evaluate(search.context,{mode:'fill',target:step.target,value:item});
      }
      if(spec.kind==='tiny-date'&&!state?.found){
        for(let i=0;i<12&&!state?.found;i++) {
          this.stopCheck();
          const more=await this.find('any=role=button:Next Page||role=link:Next Page',{scroll:true});
          if(!more.context)break;
          const before=await this.evaluate(context,{mode:'tinyCalendar'});
          await this.click(more.context,'any=role=button:Next Page||role=link:Next Page',more.result);
          const deadline=Date.now()+3500;
          while(Date.now()<deadline) {
            this.stopCheck();
            const after=await this.evaluate(context,{mode:'tinyCalendar'}).catch(()=>null);
            if(after&&after.page!==before?.page)break;
            await delay(120);
          }
          state=await this.evaluate(context,query).catch(()=>null);
        }
      }
      const end=Date.now()+6500;
      while(!state?.found&&Date.now()<end){this.stopCheck();state=await this.evaluate(context,query);if(!state?.found)await delay(150);}
      if(!state?.found&&spec.allowCustom){
        const search=await this.waitTarget(step.target,{timeout:3000});
        await this.evaluate(search.context,{mode:'fill',target:step.target,value:item});
        await this.send(sourceFor(context.tabId,context.sessionId),'Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
        await this.send(sourceFor(context.tabId,context.sessionId),'Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
        continue;
      }
      if(!state?.found||state.disabled)throw new RunnerError('The supplied option is absent, ambiguous, or unavailable.','VALUE_REJECTED');
      const point=await this.point(context,undefined,'platformChoice',{...query,element:true});
      const source=sourceFor(context.tabId,context.sessionId);
      await this.send(source,'Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
      await this.send(source,'Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
      if(spec.kind==='findasaas-category'&&!await this.verifyFindasaasGroup('category',item,context))throw new RunnerError('The website did not retain the selected category.','VALUE_REJECTED');
      if((state.stateKnown||spec.verifySelected)&&!spec.navigation&&spec.kind!=='findasaas-category') {
        const until=Date.now()+2500;
        let after;
        do{this.stopCheck();after=await this.evaluate(context,query).catch(()=>null);if(after?.selected)break;await delay(120);}while(Date.now()<until);
        if(!after?.selected)throw new RunnerError('The website did not retain the selected option.','VALUE_REJECTED');
      }
    }
    if(openHuntsOptions[spec.kind]){
      const groupKind=spec.kind;
      const state=await this.evaluate(context,{mode:'openhuntsGroupState',kind:groupKind});
      if(!state?.ok)throw new RunnerError('OpenHunts selection state could not be verified.','VALUE_REJECTED');
      const wanted=items.map(item=>item.toLocaleLowerCase('en-US'));
      const selected=(state.labels||[]).map(label=>String(label).trim().toLocaleLowerCase('en-US'));
      if(groupKind==='openhunts-category'&&(selected.length<1||selected.length>3||wanted.some(label=>!selected.includes(label))))throw new RunnerError('OpenHunts must retain one to three requested categories.','VALUE_REJECTED');
      if(groupKind==='openhunts-platform'&&(!selected.length||wanted.some(label=>!selected.includes(label))))throw new RunnerError('OpenHunts did not retain the requested platform types.','VALUE_REJECTED');
      if(groupKind==='openhunts-pricing'&&(selected.length!==1||!selected.includes(wanted[0])))throw new RunnerError('OpenHunts did not retain exactly the requested pricing model.','VALUE_REJECTED');
    }
    return {selectionVerified:true};
  }

  async submitAndVerify(step,context) {
    if(step.siteAction==='openhunts-submit'){
      const gate=await this.evaluate(context,{mode:'openhuntsSubmitGate'});
      if(!gate?.ok||!gate.requiredValid||!gate.freePackageSelected||!gate.weekSelected||!gate.weekAvailable)throw new RunnerError('OpenHunts final submission is blocked until required fields, the Free $0 package, and an available week are verified.','VALUE_REJECTED');
    }
    if(step.siteAction==='findasaas-create'){
      const validation=await this.evaluate(context,{mode:'formValidation',target:step.target});
      if(validation?.invalid?.length)throw new RunnerError('FindASaaS validation is blocking '+validation.invalid.join(', ')+'.','VALUE_REJECTED');
      if(validation?.error)throw new RunnerError('FindASaaS shows a form or upload error. Check the highlighted field.','VALUE_REJECTED');
    }
    const existing=step.receiptTarget&&await this.find(step.receiptTarget);
    if(existing?.context)throw new RunnerError('A matching receipt is already visible. Check the existing submission.','SUBMISSION_UNCERTAIN');
    const fresh=await this.waitTarget(step.target,{timeout:5000,allowHiddenFile:false});
    await this.click(fresh.context,step.target,fresh.result);
    const end=Date.now()+20000;
    while(Date.now()<end) {
      this.stopCheck();
      if(step.receiptTarget&&(await this.find(step.receiptTarget)).context)return {submissionReceived:true};
      if((await this.receipt()).found)return {submissionReceived:true};
      if(step.siteAction==='findasaas-create') {
        if((await this.find('findasaas=listing-created')).context)return {submissionReceived:true};
        const validation=await this.evaluate(context,{mode:'formValidation',target:step.target}).catch(()=>null);
        if(validation?.error||validation?.invalid?.length)throw new RunnerError('FindASaaS refused the save. Check the form and image errors.','VALUE_REJECTED');
      }
      await delay(250);
    }
    throw new RunnerError('The submit button was clicked but the site did not show a recognized receipt. Check the listing before retrying.','SUBMISSION_UNCERTAIN');
  }

  async scanOpenHuntsFreeWeeks(context){
    let state=await this.evaluate(context,{mode:'openhuntsFreeSlotState'});
    if(!state?.ok)throw new RunnerError('OpenHunts free-slot detection could not identify the Free $0 package.','OPENHUNTS_SLOT_DETECTION',{reason:state?.reason||'free_package_missing'});
    if(!state.packageSelected){const pkg=await this.waitTarget('openhunts=free-package',{timeout:5000});await this.click(pkg.context,'openhunts=free-package',pkg.result);}
    state=await this.evaluate(context,{mode:'openhuntsFreeSlotState'});
    if(!state?.packageSelected)throw new RunnerError('OpenHunts did not retain the Free $0 package selection.','VALUE_REJECTED');
    if(!state.triggerOpen){const trigger=await this.waitTarget('openhunts=free-week-trigger',{timeout:8000});await this.click(trigger.context,'openhunts=free-week-trigger',trigger.result);}
    const collected=new Map();let stableBottom=0,lastSize=-1;
    for(let i=0;i<40;i++){
      this.stopCheck();state=await this.evaluate(context,{mode:'openhuntsFreeSlotState'});
      if(!state?.ok||!state.weekState?.ok)throw new RunnerError('OpenHunts Select week dropdown failed to load; availability was not determined.','OPENHUNTS_SLOT_DETECTION',{reason:state?.weekState?.reason||'dropdown_load_failed'});
      for(const option of state.weekState.options||[])if(option.label)collected.set(option.label,option);
      if(state.weekState.atBottom){stableBottom=collected.size===lastSize?stableBottom+1:0;if(stableBottom>=2)break;}
      lastSize=collected.size;
      await this.evaluate(context,{mode:'openhuntsFreeSlotState',action:'scroll'});
      await delay(180);
    }
    if(!state?.weekState?.atBottom)throw new RunnerError('OpenHunts week list did not finish loading after bounded scrolling.','OPENHUNTS_SLOT_DETECTION',{reason:'week_list_not_exhausted'});
    const available=[...collected.values()].filter(option=>!option.disabled&&!option.full);
    if(!collected.size)throw new RunnerError('OpenHunts week dropdown loaded no options; availability was not determined.','OPENHUNTS_SLOT_DETECTION',{reason:'empty_week_dropdown'});
    if(!available.length)throw new RunnerError('No free slots currently available.','NO_FREE_SLOT');
    const dateValue=label=>{const dateMatch=String(label).match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:,?\s+\d{4})?|\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/);return dateMatch?Date.parse(dateMatch[0]):NaN;};
    const dated=available.map(option=>({option,date:dateValue(option.label)}));
    if(dated.some(item=>!Number.isFinite(item.date)))throw new RunnerError('OpenHunts showed available weeks but their order could not be verified.','OPENHUNTS_SLOT_DETECTION',{reason:'week_order_unverified'});
    dated.sort((a,b)=>a.date-b.date);
    const earliest=dated[0].option;
    const target=`openhunts=free-option:${encodeURIComponent(earliest.label)}`;
    const option=await this.waitTarget(target,{timeout:5000});
    await this.click(option.context,target,option.result);
    const end=Date.now()+5000;
    while(Date.now()<end){this.stopCheck();state=await this.evaluate(context,{mode:'openhuntsFreeSlotState'});if(state?.selectedWeek?.label===earliest.label)return {freePackageVerified:true,selectionVerified:true,freeSlotsAvailable:true,scheduledWeek:earliest.label};await delay(120);}
    throw new RunnerError('OpenHunts did not retain the selected free launch week.','VALUE_REJECTED');
  }

  async execute(step, value, found, fetchAsset) {
    if(isRecordedDecision(step))value=step.value;
    if(step.siteAction==='free-slot-scan')return this.scanOpenHuntsFreeWeeks(found.context);
    if(step.siteAction==='betterlaunch-open-form'){
      const existing=await this.find('betterlaunch=product-form');
      if(existing.context)return {productFormVerified:true,alreadyOpen:true};
      const submit=await this.waitTarget('betterlaunch=submit-product',{timeout:20000});
      await this.click(submit.context,'betterlaunch=submit-product',submit.result);
      await this.waitTarget('betterlaunch=product-form',{timeout:30000});
      return {productFormVerified:true,openedVia:'Submit a product'};
    }
    if(step.siteAction==='betterlaunch-logo-dialog'){
      if(found?.betterLaunchLogoApplied)return {logoApplied:true,confirmationAlreadyComplete:true};
      const state=found?.betterLaunchLogoPending?await this.waitBetterLaunchLogoReady():await this.betterLaunchLogoState();
      if(state.alreadyApplied)return {logoApplied:true,confirmationAlreadyComplete:true};
      if(!state.dialogVisible||!state.previewVisible||!state.confirmVisible)throw new RunnerError('BetterLaunch did not show a verifiable logo preview and confirmation dialog.','UPLOAD_REJECTED');
      return {logoPreviewVerified:true,confirmationDialogReady:true};
    }
    if(step.siteAction==='betterlaunch-logo-confirm'){
      if(found?.betterLaunchLogoApplied)return {logoApplied:true,confirmationAlreadyComplete:true};
      let state=await this.waitBetterLaunchLogoReady();
      if(state.alreadyApplied)return {logoApplied:true,confirmationAlreadyComplete:true};
      const confirmation=await this.waitTarget('betterlaunch=logo-confirm',{timeout:5000});
      await this.click(confirmation.context,'betterlaunch=logo-confirm',confirmation.result);
      const end=Date.now()+15000;
      while(Date.now()<end){
        this.stopCheck();state=await this.betterLaunchLogoState();
        if(state.error)throw new RunnerError('BetterLaunch rejected the product logo.','UPLOAD_REJECTED');
        if(!state.dialogVisible&&state.logoApplied)return {logoApplied:true,confirmationVerified:true};
        await delay(200);
      }
      throw new RunnerError('BetterLaunch logo confirmation was clicked, but the applied logo could not be verified.','UPLOAD_REJECTED');
    }
    if(step.op==='goto'&&step.siteAction==='noonlaunch-open-submit'){
      const form=await this.find('noonlaunch=product-website');
      if(form.context)return {productFormVerified:true,alreadyOpen:true};
      await this.waitTarget('noonlaunch=session',{timeout:30000});
      const ready=await this.find('noonlaunch=product-website');
      if(ready.context)return {productFormVerified:true,alreadyOpen:true};
      const link=await this.find('noonlaunch=submit-link',{scroll:true});
      if(link.context){
        await this.click(link.context,'noonlaunch=submit-link',link.result);
        try{await this.waitTarget('noonlaunch=product-website',{timeout:10000});return {productFormVerified:true,openedVia:'Submit product'};}
        catch(error){if(error.code!=='TARGET_NOT_FOUND')throw error;}
      }
      const navigation=await this.go(step.url);
      await this.waitTarget('noonlaunch=product-website',{timeout:30000});
      return {...navigation,productFormVerified:true};
    }
    if (step.op === 'goto') return step.siteAction==='findasaas-session-start' ? this.startFindasaasSession(step.recordedUrl||step.url) : this.go(step.url || step.value);
    if (step.op === 'switchTab') return this.switchTab(step.tabIndex);
    if(step.siteAction==='tiny-open-launch'){
      if((await this.find('role=heading:Choose a Launch Date')).context)return {alreadyOpen:true};
      const launch=await this.waitTarget(step.target,{timeout:15000});
      await this.click(launch.context,step.target,launch.result);
      await this.waitTarget('role=heading:Choose a Launch Date',{timeout:20000});
      return {launchScreenVerified:true};
    }
    if(step.siteAction==='website-review')throw new RunnerError(step.reason,'WEBSITE_REVIEW',{target:step.target});
    if(step.siteAction==='tiny-onboarding'){
      const current=await this.waitTarget(step.target,{timeout:20000});
      const handle=await this.find('id=handle');
      if(handle.context) {
        const existing=await this.evaluate(handle.context,{mode:'readValue',target:'id=handle'});
        if(typeof value==='string'&&value.trim()){
          const filled=await this.evaluate(handle.context,{mode:'fill',target:'id=handle',value});
          if(!filled?.ok)throw new RunnerError('TinyLaunch did not accept the maker handle.','VALUE_REJECTED',{target:'id=handle'});
        }else if(!String(existing?.value||'').trim())throw new RunnerError('Enter your maker handle on TinyLaunch, then resume the submission.','HUMAN_REQUIRED',{target:'id=handle'});
        const submit=await this.waitTarget('role=button:Continue|Save Profile|Create Profile|Complete Profile',{timeout:12000});
        await this.click(submit.context,'role=button:Continue|Save Profile|Create Profile|Complete Profile',submit.result);
      }
      if(!(await this.find('id=url')).context){
        const link=await this.waitTarget('role=link:Create New Product',{timeout:15000}).catch(error=>{if(error.code!=='TARGET_NOT_FOUND')throw error;return null;});
        if(link)await this.click(link.context,'role=link:Create New Product',link.result);
      }
      await this.waitTarget('id=url',{timeout:20000});
      return {productFormVerified:!!current.context};
    }
    if (step.op === 'wait') {
      if (step.target) { await this.waitTarget(step.target, {timeout: step.milliseconds || 30000}); return {waitedFor: step.target}; }
      const ms = Math.max(0, Math.min(Number(step.milliseconds ?? step.value ?? 1000), 300000));
      const end = Date.now() + ms;
      while (Date.now() < end) { this.stopCheck(); await delay(Math.min(250, end - Date.now())); }
      return {waitedMs: ms};
    }
    if (step.op === 'log') return {message: step.message || step.value || 'Recorded log step.'};
    if (step.op === 'type' && !step.target) {
      const tabId = await this.ensureTab();
      const tab = await this.chrome.tabs.get(tabId);
      if (!this.allowed(tab.url)) throw new RunnerError('The focused tab is outside this recording’s website. No text was entered.', 'ORIGIN_BLOCKED');
      await this.send({tabId}, 'Input.insertText', {text: String(value ?? '')});
      return {transport: 'trusted Chrome text input'};
    }
    if(step.siteAction==='tag-add'&&found?.alreadyAddedTag)return {valueVerified:true,handledBy:'existing-tag'};
    const match = found || await this.waitTarget(step.target);
    const {context, result: metadata} = match;
    if(step.expectedType && (metadata.type!==step.expectedType || (metadata.matches!==undefined&&metadata.matches!==1)))throw new RunnerError('The recorded field no longer matches the expected input type.','TARGET_CHANGED');
    if(step.op==='chooseOptions')return this.choosePlatformOptions(step,value,context);
    if(['confirmed-submit','findasaas-create','openhunts-submit'].includes(step.siteAction))return this.submitAndVerify(step,context);
    if(step.siteAction==='noonlaunch-product-next'){
      await this.click(context,step.target,metadata);
      await this.waitTarget('noonlaunch=plan',{timeout:20000});
      return {launchScreenVerified:true};
    }
    if(step.siteAction==='noonlaunch-next'){
      await this.click(context,step.target,metadata);
      await this.waitTarget('noonlaunch=free-plan',{timeout:30000});
      return {launchScreenVerified:true};
    }
    if(step.siteAction==='shipgrowth-analyze'){
      if(!(await this.waitTarget('shipgrowth=session',{timeout:15000})).context)throw new RunnerError('ShipGrowth sign-in is not verified. Complete Google sign-in before analyzing.','AUTH_INCOMPLETE');
      const fresh=await this.waitTarget('shipgrowth=analyze',{timeout:15000});
      await this.click(fresh.context,step.target,fresh.result);
      await this.waitTarget('shipgrowth=queue-dropdown',{timeout:120000});
      return {analysisCompleted:true};
    }
    if(step.siteAction==='shipgrowth-open'){
      if(!metadata.expanded)await this.click(context,step.target,metadata);
      return {queueOpened:true};
    }
    if(step.siteAction==='shipgrowth-slot'){
      const label=metadata.optionLabel||metadata.label;
      await this.click(context,step.target,metadata);
      const end=Date.now()+5000;
      while(Date.now()<end){this.stopCheck();const state=await this.evaluate(context,{mode:'resolve',target:'shipgrowth=queue-dropdown'}).catch(()=>null);if(state?.found&&(state.slotText||state.label)&&label&&(state.slotText||state.label).replace(/\s+/g,' ').trim()===label.replace(/\s+/g,' ').trim())return {selectionVerified:true,scheduledSlot:label};await delay(150);}
      throw new RunnerError('The selected free date was not retained.','VALUE_REJECTED');
    }
    if(step.siteAction==='shipgrowth-publish'){
      if((await this.receipt())?.found)throw new RunnerError('A submission receipt is already visible. Check the existing listing before sending another submission.','SUBMISSION_UNCERTAIN');
      // Resolve the enabled free-card Submit again immediately before dispatch.
      const submit=await this.waitTarget('shipgrowth=free-publish',{timeout:15000});
      await this.click(submit.context,'shipgrowth=free-publish',submit.result);
      const end=Date.now()+45000;
      while(Date.now()<end){this.stopCheck();const receipt=await this.receipt();if(receipt?.found)return {submissionReceived:true,confirmationText:receipt.confirmationText};await delay(500);}
      throw new RunnerError('Free submission was clicked but no known receipt was observed. Check the website before retrying.','SUBMISSION_UNCERTAIN');
    }
    if(step.siteAction==='curateclick-pricing-focus'){
      if(!metadata.nativeSelect||metadata.matches!==1)throw new RunnerError('CurateClick pricing control changed.','TARGET_CHANGED');
      const result=await this.evaluate(context,{mode:'focus',target:step.target});
      if(!result?.ok)throw new RunnerError('Pricing control could not be focused.','TARGET_CHANGED');
      return {control:'native-select',nativePickerClosed:true};
    }
    if(['curateclick-category','curateclick-pricing-select'].includes(step.siteAction)) {
      if(metadata.matches!==1||!metadata.nativeSelect)throw new RunnerError('The CurateClick category control is not an unambiguous native select. Select the requested category on the website and confirm this step.','TARGET_CHANGED');
      if(typeof value!=='string'||!value.trim())throw new RunnerError('Enter the exact CurateClick category label.','VALUE_REJECTED');
      // Native selects must not open the OS menu before programmatic selection.
      const selected=await this.evaluate(context,{mode:'select',target:step.target,value:value.trim()});
      if(!selected?.ok||!await this.verifySelection(context,step.target,value.trim()))throw new RunnerError(selected?.reason||'The category was not retained.','VALUE_REJECTED');
      return {control:'native-select',selectionVerified:true,valueVerified:true};
    }
    if(step.siteAction==='category-option') {
      if(!metadata.ariaOption||!metadata.optionLabel||metadata.matches!==1)throw new RunnerError('The recorded category option is not uniquely identified.','TARGET_CHANGED');
      const label=metadata.optionLabel;
      const before=await this.evaluate(context,{mode:'findasaasGroupState',kind:'category',value:label});
      if(!before?.ok)throw new RunnerError('The category control could not be verified.','TARGET_CHANGED');
      if(!before.added)await this.click(context,step.target,metadata);
      if(!await this.verifyFindasaasGroup('category',label,context))throw new RunnerError('The site did not retain the recorded category.','VALUE_REJECTED');
      return {selectionVerified:true,recordedOption:label,alreadySet:before.added};
    }
    if(['tag-fill','tag-add'].includes(step.siteAction)) {
      const before=await this.evaluate(context,{mode:'findasaasGroupState',kind:'tag',value});
      if(!before?.ok||typeof value!=='string'||!value.trim())throw new RunnerError('The tag group or client tag could not be verified.','VALUE_REJECTED');
      if(before.added&&before.empty)return {valueVerified:true,alreadySet:true,handledBy:'existing-tag'};
      if(step.siteAction==='tag-add') {
        if(before.value.trim()!==value.trim())throw new RunnerError('The tag input does not contain the expected client value.','VALUE_REJECTED');
        await this.click(context,step.target,metadata);
        if(!await this.verifyFindasaasGroup('tag',value,context,true))throw new RunnerError('The site did not confirm that the client tag was added.','VALUE_REJECTED');
        return {valueVerified:true,handledBy:'verified-tag-add'};
      }
    }
    if (step.op==='setBoolean') {
      const before=await this.evaluate(context,{mode:'booleanState',target:step.target,controlLabel:step.controlLabel,fallbackTargets:step.fallbackTargets});
      if(!before?.ok||typeof value!=='boolean')throw new RunnerError('The pricing checkbox could not be identified.','VALUE_REJECTED');
      if(before.checked!==value)await this.click(context,step.target,metadata,false,1,{fallbackTargets:step.fallbackTargets});
      const end=Date.now()+3000;
      while(Date.now()<end){this.stopCheck();const after=await this.evaluate(context,{mode:'booleanState',target:step.target,controlLabel:step.controlLabel,fallbackTargets:step.fallbackTargets}).catch(()=>null);if(after?.ok&&after.checked===value)return {valueVerified:true,control:'boolean',alreadySet:before.checked===value};await delay(120);}
      throw new RunnerError('The pricing checkbox did not keep the requested state.','VALUE_REJECTED');
    }
    if (step.op==='featureList') {
      if(!Array.isArray(value)||value.length>10||value.some(v=>typeof v!=='string'||!v.trim())||new Set(value).size!==value.length)throw new RunnerError('Supply up to ten distinct text features.','VALUE_REJECTED');
      // Perform the second original click before adding the requested values.
      await this.click(context,step.target,metadata);
      for(const item of value){
        this.stopCheck();
        const current=await this.waitTarget(step.target,{timeout:5000});
        const ctx=current.context;
        const state=await this.evaluate(ctx,{mode:'featureState',target:step.target,value:item});
        if(!state?.ok)throw new RunnerError(state?.reason||'Key Features could not be verified.','VALUE_REJECTED');
        if(state.added)continue; // safe retry: never add the same visible chip twice
        if(!state.empty)throw new RunnerError('Key Features contains uncommitted text. Check it before retrying.','VALUE_REJECTED');
        const filled=await this.evaluate(ctx,{mode:'fill',target:step.target,value:item});
        if(!filled?.ok)throw new RunnerError('The feature text did not persist.','VALUE_REJECTED');
        const focused=await this.evaluate(ctx,{mode:'featureState',target:step.target,value:item});
        if(!focused?.ok||!focused.focused)throw new RunnerError('Feature input lost focus before Add.','TARGET_CHANGED');
        const source={tabId:ctx.tabId};
        await this.send(source,'Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13,text:'\r'});
        await this.send(source,'Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
        const end=Date.now()+5000;let confirmed=false;
        while(Date.now()<end){this.stopCheck();const after=await this.evaluate(ctx,{mode:'featureState',target:step.target,value:item}).catch(()=>null);if(after?.ok&&after.added&&after.empty){confirmed=true;break;}await delay(150);}
        if(!confirmed)throw new RunnerError('The site did not confirm the added feature. Inspect the form before retrying.','VALUE_REJECTED');
      }
      return {valueVerified:true,featureCount:value.length,control:'feature-list'};
    }
    if (step.op === 'click' || step.op === 'hover') {
      const isBetterLaunchEntry=step.id==='betterlaunch-login-entry'&&this.primaryOrigin.replace('://www.', '://')==='https://betterlaunch.co';
      const target=isBetterLaunchEntry&&found?.matchedTarget?found.matchedTarget:step.target;
      const result = await this.click(context, target, metadata, step.op === 'hover', step.clickCount);
      await this.settle(context.tabId);
      if(isBetterLaunchEntry){
        const googleTabId=await this.waitForAssociatedGoogleTab(context.tabId);
        const details={tabId:context.tabId,selectorAttempted:found?.attempts||[{selector:target,matchedElementCount:found?.result?.matches||1}],matchedSelector:target,matchedElementCount:found?.result?.matches||1,clickResult:result?.transport||'clicked',navigationOutcome:googleTabId?'google-tab-opened':'no-google-navigation-observed-yet',googleTabId};
        console.info('[BetterLaunch step 2]',JSON.stringify({event:'click_completed',...details}));
        return {...result,...details};
      }
      if(step.siteAction==='directree-google-entry'){
        const selected=await this.selectAssociatedGoogleTab(context.tabId);
        if(!selected)throw new RunnerError('Directree did not open a Google authentication tab associated with this submission.','AUTH_TAB_NOT_FOUND',{parentTabId:context.tabId});
        return {...result,...selected,handledBy:'shared-google-auth'};
      }
      return result;
    }
    if (step.op === 'fill' || step.op === 'select' || step.op === 'type') {
      if(step.op!=='select'){
        const existing=await this.evaluate(context,{mode:'verifyValue',target:step.target,value,type:metadata.type}).catch(()=>null);
        if(existing?.ok)return {control:'existing-value',valueVerified:true,alreadySet:true,targetLabel:metadata.label};
      }
      let result;
      if (step.op === 'type' || metadata.editable) {
        const focus = await this.evaluate(context, {mode: 'focus', target: step.target, selectAll: true});
        if (!focus?.ok) throw new RunnerError(focus?.reason || 'Input cannot be focused.', 'VALUE_REJECTED');
        await this.send({tabId: context.tabId}, 'Input.insertText', {text: String(value ?? '')});
        result = {ok: true, transport: 'trusted Chrome text input'};
      } else {
        result = await this.evaluate(context, {mode: step.op === 'select' ? 'select' : 'fill', target: step.target, value});
      }
      if (!result?.ok) throw new RunnerError(result?.reason || 'The site did not accept this field value.', 'VALUE_REJECTED', {options: result?.options});
      if(step.op==='select') {
        const verified=await this.verifySelection(context,step.target,value);
        if(!verified)throw new RunnerError('The exact recorded option did not persist after the select re-rendered. The recording stopped here.','VALUE_REJECTED');
        this.lastSelection={target:step.target,label:Array.isArray(value)?value.join(', '):String(value)};
        return {control:'native-select',valueVerified:true,selectionVerified:true,recordedOption:this.lastSelection.label,targetLabel:metadata.label};
      }
      const verified=await this.verifySelection(context,step.target,value,'verifyValue',metadata.type);
      if (!verified) throw new RunnerError('The entered value did not persist in the field after the website finished rendering. The recording stopped here.', 'VALUE_REJECTED');
      return {control: result.control || step.op, valueVerified: true, targetLabel: metadata.label};
    }
    if (step.op === 'check' || step.op === 'uncheck') {
      const checked = step.op === 'check';
      const before = await this.evaluate(context, {mode: 'check', target: step.target, checked});
      if (!before?.ok) throw new RunnerError(before?.reason || 'Checkbox target is invalid.', 'VALUE_REJECTED');
      if (before.shouldClick) await this.click(context, step.target, metadata);
      const retained=await this.verifyCheckboxState(context,step.target,checked);
      if (!retained) throw new RunnerError('The checkbox state did not persist after the website finished rendering.', 'VALUE_REJECTED');
      return {checked, alreadySet: !before.shouldClick};
    }
    if (step.op === 'upload') {
      if(step.siteAction==='betterlaunch-logo-upload'){
        if(found?.betterLaunchLogoApplied)return {uploadAssigned:true,logoApplied:true,alreadyApplied:true};
        const before=await this.betterLaunchLogoState();
        if(before.logoApplied)return {uploadAssigned:true,logoApplied:true,alreadyApplied:true};
        if(before.dialogVisible||before.files?.length){const state=await this.waitBetterLaunchLogoReady();return {uploadAssigned:true,logoPreviewVerified:true,confirmationDialogReady:true,alreadyPending:true,...await this.confirmBetterLaunchLogo(state)};}
        if(before.error)throw new RunnerError('BetterLaunch shows a logo upload error.','UPLOAD_REJECTED');
        const assets=Array.isArray(value)?value:[value],files=[];
        for(const asset of assets)files.push(await fetchAsset(asset));
        const assigned=await this.evaluate(context,{mode:'upload',target:step.target,files});
        if(!assigned?.ok)throw new RunnerError(assigned?.reason||'The BetterLaunch logo could not be assigned.','UPLOAD_REJECTED');
        const end=Date.now()+15000;
        while(Date.now()<end){
          this.stopCheck();
          const state=await this.betterLaunchLogoState();
          if(state.error)throw new RunnerError('BetterLaunch rejected the product logo.','UPLOAD_REJECTED');
          if(state.dialogVisible&&state.previewVisible&&state.confirmVisible)return {fileCount:files.length,uploadAssigned:true,logoPreviewVerified:true,confirmationDialogReady:true,...await this.confirmBetterLaunchLogo(state),transport:'saved product asset → existing Chrome file upload'};
          if(!state.dialogVisible&&state.logoApplied)return {fileCount:files.length,uploadAssigned:true,logoApplied:true,alreadyApplied:true,transport:'saved product asset → existing Chrome file upload'};
          await delay(250);
        }
        throw new RunnerError('BetterLaunch did not show the uploaded logo preview and confirmation dialog.','UPLOAD_REJECTED');
      }
      const assets = Array.isArray(value) ? value : [value];
      const files = [];
      for (const asset of assets) files.push(await fetchAsset(asset));
      const imagePayload={mode:'findasaasImageState',kind:step.imageKind,target:step.target};
      const before=step.siteAction==='findasaas-image-upload'?await this.evaluate(context,imagePayload).catch(()=>null):null;
      const result = await this.evaluate(context, {mode: 'upload', target: step.target, files});
      if (!result?.ok) throw new RunnerError(result?.reason || 'Files were not assigned to the input.', 'UPLOAD_REJECTED');
      if(step.siteAction!=='findasaas-image-upload')await delay(400);
      const expected = result.files;
      const retained = await this.evaluate(context, {mode: 'verifyFiles', target: step.target, files: expected}).catch(() => ({found: false}));
      if(step.siteAction==='findasaas-image-upload'&&(!retained?.ok||step.target.startsWith('findasaas='))){
        const end=Date.now()+15000;
        while(Date.now()<end){this.stopCheck();const after=await this.evaluate(context,imagePayload).catch(()=>null);if(after?.error)throw new RunnerError('FindASaaS rejected the '+step.imageKind+' upload.','UPLOAD_REJECTED');if(before?.ok&&after?.ok&&!after.pending&&after.images?.filter(src=>!before.images.includes(src)).length>=expected.length)return {fileCount:expected.length,uploadAssigned:true,uploadPersistenceVerified:true,note:'A new image preview was verified after the input reset.'};await delay(250);}
        throw new RunnerError('Image assignment occurred but no new preview or retained file could be verified. Inspect this image before retrying.','UPLOAD_REJECTED');
      }
      if (retained?.found !== false && !retained?.ok) {
        throw new RunnerError('The site reset the uploaded files. Inspect the run tab before retrying this upload.', 'UPLOAD_REJECTED');
      }
      const persistent = Boolean(retained?.ok);
      return {fileCount: expected.length, filesAssigned: expected.map(f => ({name: f.name, size: f.size})),
        inputReplaced: retained?.found === false, uploadAssigned: true, uploadPersistenceVerified: persistent,
        note: persistent ? 'The assigned FileList is still present.' : 'File bytes were assigned, but the site replaced the input. Upload acceptance is unverified until a later site success check.',
        transport: 'server bytes → File objects → native file input'};
    }
    throw new RunnerError(`Unsupported compiled operation: ${step.op}`, 'UNSUPPORTED_OPERATION');
  }

  async receipt() {
    for (const context of await this.contexts()) {
      try { const result=await this.evaluate(context,{mode:'receipt'});if(result?.found)return result; }
      catch { /* A navigation may replace the context before the receipt is read. */ }
    }
    return {found:false};
  }

  async betterLaunchOutcome(){
    const host=String(this.primaryOrigin||'').replace(/^https:\/\/(?:www\.)?/,'').toLowerCase();
    if(!['betterlaunch.co','betterlaunch.app'].includes(host))return null;
    for(const context of await this.contexts()){
      try{
        const result=await this.evaluate(context,{mode:'betterlaunchOutcome'});
        if(result?.outcome&&result.outcome!=='unknown')return result;
      }catch{}
    }
    return {outcome:'unknown',requiredAction:'inspect_website',url:await this.url()};
  }

  async betterLaunchLogoState(){
    const host=String(this.primaryOrigin||'').replace(/^https:\/\/(?:www\.)?/,'').toLowerCase();
    if(!['betterlaunch.co','betterlaunch.app'].includes(host))return {ok:false};
    for(const context of await this.contexts()){
      try{const result=await this.evaluate(context,{mode:'betterlaunchLogoState'});if(result?.ok)return {...result,context};}
      catch{}
    }
    return {ok:false,dialogVisible:false,previewVisible:false,confirmVisible:false,logoApplied:false};
  }

  async waitBetterLaunchLogoReady(timeout=15000){
    const end=Date.now()+timeout;
    while(Date.now()<end){
      this.stopCheck();
      const state=await this.betterLaunchLogoState();
      if(state.error)throw new RunnerError('BetterLaunch rejected the product logo.','UPLOAD_REJECTED');
      if(state.dialogVisible&&state.previewVisible&&state.confirmVisible)return state;
      if(!state.dialogVisible&&state.logoApplied)return {...state,alreadyApplied:true};
      await delay(200);
    }
    throw new RunnerError('BetterLaunch did not show a verifiable logo preview and confirmation dialog.','UPLOAD_REJECTED');
  }

  async confirmBetterLaunchLogo(state){
    if(state?.alreadyApplied||(!state?.dialogVisible&&state?.logoApplied))return {logoApplied:true,confirmationAlreadyComplete:true};
    if(!state?.dialogVisible||!state?.previewVisible||!state?.confirmVisible)throw new RunnerError('BetterLaunch did not show a verifiable logo preview and confirmation dialog.','UPLOAD_REJECTED');
    const confirmation=await this.waitTarget(BETTERLAUNCH_LOGO_CONFIRM_PRIMARY,{timeout:5000,fallbackTargets:['betterlaunch=logo-confirm']});
    await this.click(confirmation.context,BETTERLAUNCH_LOGO_CONFIRM_PRIMARY,confirmation.result);
    const end=Date.now()+15000;
    while(Date.now()<end){
      this.stopCheck();state=await this.betterLaunchLogoState();
      if(state.error)throw new RunnerError('BetterLaunch rejected the product logo.','UPLOAD_REJECTED');
      if(!state.dialogVisible&&state.logoApplied)return {logoApplied:true,confirmationVerified:true};
      await delay(200);
    }
    throw new RunnerError('BetterLaunch logo confirmation was clicked, but the applied logo could not be verified.','UPLOAD_REJECTED');
  }

  async success(rule) {
    if (!rule || !Object.values(rule).some(Boolean)) return {verified: false};
    for (const context of await this.contexts()) {
      try {
        const result = await this.evaluate(context, {mode: 'success', success: rule});
        if (result?.verified) return result;
      } catch {}
    }
    return {verified: false};
  }

  async url() {
    try {
      const raw=(await this.chrome.tabs.get(this.currentTabId)).url||'';
      if(originOf(raw)===GOOGLE_ORIGIN)return GOOGLE_ORIGIN;
      const url=new URL(raw);
      if(!this.allowed(raw))return url.protocol==='about:'?'about:blank':url.origin;
      if (/\/(?:auth|oauth2?|callback|login|sign-?in|signup|register)(?:\/|$)/i.test(url.pathname)) return url.origin+url.pathname;
      for(const key of [...url.searchParams.keys()])if(/token|secret|password|oauth|credential|^(?:code|state)$/i.test(key))url.searchParams.delete(key);
      if(/access_token|id_token|refresh_token|code=/.test(url.hash))url.hash='';
      return url.href;
    } catch { return ''; }
  }

  async detachAll() {
    this.running = false;
    const ids = [...this.tabs.keys()];
    this.tabs.clear();
    for (const tabId of ids) await this.chrome.debugger.detach({tabId}).catch(() => {});
  }
}
