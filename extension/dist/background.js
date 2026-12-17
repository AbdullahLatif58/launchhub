import {BrowserDriver, RunnerError, delay, isLocalServer, isRecordedDecision, valueForStep} from './browser.js';

const VERSION = chrome.runtime.getManifest().version;
const CONFIG_KEY = 'launchhubConnection';
const CHECKPOINT_KEY = 'launchhubCheckpoint';
const driver = new BrowserDriver(chrome);
let config = null;
let active = null;
let startingRunId = null;
let lastError = null;
let lastHeartbeat = 0;
let connected = false;

const initialized = (async () => {
  const saved = await chrome.storage.local.get(CONFIG_KEY);
  const value = saved[CONFIG_KEY];
  if (value && isLocalServer(value.baseUrl) && typeof value.token === 'string') config = value;
  await chrome.alarms.create('launchhub-heartbeat', {periodInMinutes: 0.5});
  await chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true}).catch(() => {});
})();

async function api(path, {method = 'GET', body, raw = false} = {}) {
  await initialized;
  if (!config) throw new Error('Open the LaunchHub dashboard once to connect the extension.');
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 20000);
  try {
    const response = await fetch(`${config.baseUrl}${path}`, {
      method, headers: {Authorization: `Bearer ${config.token}`, 'X-LaunchHub': '1',
        ...(body !== undefined ? {'Content-Type': 'application/json'} : {})},
      ...(body !== undefined ? {body: JSON.stringify(body)} : {}),
      credentials: 'omit', redirect: 'error', signal: abort.signal
    });
    if (!response.ok) {
      let error;
      try { error = (await response.json()).error; } catch {}
      throw new Error(error || `The local server returned ${response.status}.`);
    }
    return raw ? response : response.json();
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('The local server did not respond in 20 seconds.');
    throw error;
  } finally { clearTimeout(timeout); }
}

async function heartbeat() {
  await initialized;
  if (!config) return;
  try {
    await api('/api/runner/heartbeat', {method: 'POST', body: {
      version: VERSION, extensionId: chrome.runtime.id, activeRunId: active?.runId || null
    }});
    connected = true; lastHeartbeat = Date.now();
  } catch { connected = false; }
}

async function checkpoint(patch) {
  const previous = (await chrome.storage.local.get(CHECKPOINT_KEY))[CHECKPOINT_KEY] || {};
  const next = {...previous, ...patch, tabId: driver.currentTabId,
    tabIds: [...driver.owned], tabOrder: [...driver.tabOrder], selectedTabId: driver.selectedTabId,
    updatedAt: new Date().toISOString()};
  await chrome.storage.local.set({[CHECKPOINT_KEY]: next});
  return next;
}

async function event(runId, kind, index, message, details = {}) {
  return api(`/api/runs/${encodeURIComponent(runId)}/events`, {method: 'POST', body: {
    eventId: crypto.randomUUID(), kind, index, message,
    tabId: driver.currentTabId, url: await driver.url(), details
  }});
}

function unwrapRun(value) { return value?.run || value; }
async function getRun(runId) { return unwrapRun(await api(`/api/runs/${encodeURIComponent(runId)}`)); }

async function controlServer(runId, action, resolution, expectedIndex) {
  return unwrapRun(await api(`/api/runs/${encodeURIComponent(runId)}/control`, {
    method: 'POST', body: {action, ...(resolution ? {resolution} : {}), ...(Number.isInteger(expectedIndex)?{expectedIndex}:{})}
  }));
}

function checkStop() {
  if (active?.restartRequired) throw new RunnerError('This saved run uses an older recording snapshot. Start a new run with the saved product data.', 'REQUIRES_RESTART');
  if (active?.cancel) throw new RunnerError('Run cancelled.', 'CANCELLED');
  if (active?.pause && !active.inFlight) throw new RunnerError('Run paused.', 'PAUSED');
}
driver.stopCheck = checkStop;
driver.onDetach = () => {
  if (active) { active.pause = true; lastError = 'Chrome debugging was stopped. Resume only after checking the run tab.'; }
};

function assertRun(run) {
  if (run?.requiresRestart) throw new RunnerError('This saved run uses an older recording snapshot. Start a new run with the saved product data.', 'REQUIRES_RESTART');
  if (!run || !Array.isArray(run.steps) || !run.steps.length) throw new Error('This run has no compiled recording steps.');
  if (!run.values || typeof run.values !== 'object') throw new Error('The run has no input snapshot.');
  const supported = new Set(['chooseOptions','goto', 'click', 'fill', 'select', 'upload', 'check', 'uncheck', 'wait', 'hover', 'type', 'log', 'auth', 'switchTab', 'setBoolean', 'featureList']);
  for (const step of run.steps) {
    if (!supported.has(step.op)) throw new Error(`Unsupported operation ${step.op} at source line ${step.line}. Nothing was started.`);
    if (step.fieldId && !isRecordedDecision(step) && !Object.hasOwn(run.values, step.fieldId)) throw new Error(`Missing data for ${step.fieldId} at source line ${step.line}. Nothing was started.`);
  }
}

async function fetchAsset(value) {
  if (!value || typeof value.assetId !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(value.assetId)) {
    throw new RunnerError('A file value must reference an uploaded server asset.', 'ASSET_MISSING');
  }
  const response = await api(`/api/assets/${encodeURIComponent(value.assetId)}`, {raw: true});
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > 20 * 1024 * 1024) throw new RunnerError('An asset exceeds the 20 MB upload limit.', 'ASSET_TOO_LARGE');
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  let name = value.name || 'upload';
  try { if (response.headers.get('X-Asset-Name')) name = decodeURIComponent(response.headers.get('X-Asset-Name')); } catch {}
  return {name: name.split(/[\\/]/).at(-1), type: response.headers.get('Content-Type') || value.type || 'application/octet-stream',
    data: btoa(binary), size: bytes.length};
}

async function tryGoogleSignin(run,index) {
  const signin=run.signin || {};
  const step=run.steps[index];
  if(signin.method!=='google' || !signin.email || !active || !step || !(step.authBlockId || step.op==='auth')) return false;
  const action=await driver.inspectGoogle(signin.email);
  if(!action) return false;
  if (signin.alreadyLoggedIn) return false;
  if(action.kind==='continue'&&(!signin.mode&&step.siteAction!=='platform-auth'&&signin.firstTime===false&&driver.primaryOrigin!=='https://noonlaunch.com'))return false;
  const key=`${step.authBlockId || 'recorded-auth'}:${action.kind}`;
  const actions=active.googleActions ||= [];
  if(actions.includes(key)) return false;
  checkStop();
  // Persist before dispatch. The same account/Continue is never blindly
  // clicked again after a timeout, lost acknowledgement or worker restart.
  actions.push(key);
  await checkpoint({googleActions:[...actions]});
  try {
    const clicked=await driver.clickGoogle(action,signin.email);
    if(!clicked){
      // For NoonLaunch, a transient Google render can invalidate the element
      // before any input is sent. Retry only this proven non-dispatched case.
      if(driver.primaryOrigin==='https://noonlaunch.com'){actions.splice(actions.indexOf(key),1);await checkpoint({googleActions:[...actions]});}
      return false;
    }
    active.googleUsed=true;
    await checkpoint({googleUsed:true});
    await event(run.id,'info',index,action.kind==='account'
      ? 'Selected the Google account matching the email supplied for this run.'
      : 'Clicked the verified basic Google sign-in Continue button for the requested account and website.',
      {handledBy:'google-email-match',googleAction:action.kind,sourceLine:step.line});
    return true;
  } catch(error) {
    if(['PAUSED','CANCELLED','REQUIRES_RESTART'].includes(error?.code)) throw error;
    await event(run.id,'info',index,'Google sign-in could not be confirmed. Finish on the opened Google page; the action will not be repeated automatically.',{handledBy:'google-manual-recovery'}).catch(()=>{});
    return false;
  }
}

// FindASaaS readiness must be proven by the authenticated dashboard, not
// a brittle XPath or a lingering OAuth tab. No unrelated tabs are accessed.
async function findasaasReady(target) {
  if((target==='shipgrowth=session'&&driver.primaryOrigin==='https://shipgrowth.dev')||(target==='noonlaunch=session'&&driver.primaryOrigin==='https://noonlaunch.com')){const match=await driver.find(target);return match?.context?match:null;}
  if(target!=='findasaas=new-listing')return null;
  const session=await driver.findasaasSession();
  if(!session?.result?.listingReady)return null;
  const match=await driver.find(target,{allowHiddenFile:true});
  if(!match?.context||match.context.tabId!==session.context.tabId)return null;
  return match;
}

async function waitForHuman(run, stepIndex, target, reason = 'auth') {
  const message = reason === 'auth'
    ? (run.signin?.method==='google' && run.signin?.email ? 'Checking Google for your requested account and sign-in confirmation. If verification or another action is required, complete it in the opened tab.' : 'Complete sign-in on the opened website. LaunchHub will continue automatically when the next recorded site target is available.')
    : reason === 'dialog' ? 'Handle the website’s dialog on the run tab. The recording will continue from this step.'
      : 'Complete the website’s verification on the run tab. The recording will continue from this step.';
  await event(run.id, 'paused', stepIndex, message, {reason, automaticResume: true, sourceLine: run.steps[stepIndex]?.line});
  await checkpoint({runId: run.id, index: stepIndex, pending: false, reason, automaticResume: true});
  if (active) active.waitingFor = reason;
  const deadline = Date.now() + 10 * 60 * 1000;
  let stable = 0;
  while (Date.now() < deadline) {
    checkStop();
    const serverRun = await getRun(run.id);
    if (serverRun.requiresRestart) throw new RunnerError('This saved run uses an older recording snapshot. Start a new run with the saved product data.', 'REQUIRES_RESTART');
    if (serverRun.status === 'cancelled' || serverRun.control === 'cancel') throw new RunnerError('Run cancelled.', 'CANCELLED');
    if (serverRun.control === 'pause') throw new RunnerError('Run paused.', 'PAUSED');
    const scoped=reason==='auth' ? await findasaasReady(target) : null;
    if (reason==='auth'&&!scoped) await tryGoogleSignin(run,stepIndex);
    const human = scoped ? null : await driver.humanState();
    const match = scoped || (target ? await driver.find(target, {allowHiddenFile: true}) : null);
    if (!human && match?.context && (!['findasaas=new-listing','shipgrowth=session','noonlaunch=session'].includes(target)||scoped)) stable++; else stable = 0;
    if (stable >= 2) {
      await controlServer(run.id, 'resume');
      await event(run.id, 'started', stepIndex, 'The next recorded site target is available; continuing after the website step.', {reason});
      await checkpoint({automaticResume: false, reason: null});
      if (active) active.waitingFor = null;
      return match;
    }
    if (Date.now() - lastHeartbeat > 15000) await heartbeat();
    await delay(1000);
  }
  throw new RunnerError('The website still needs your attention. Resume the saved run after completing the site step.', 'HUMAN_TIMEOUT', {reason});
}

async function tryEmailSignin(run, index, {strict=false}={}) {
  const signin = run.signin || {};
  if (signin.alreadyLoggedIn || signin.method !== 'email-password' || active?.signinAttempted) return false;
  const form = await driver.inspectLogin(signin.mode==='signup');
  // The one-use secret is fetched only after the trusted helper identifies
  // one visible form on the recording origin. No page or run receives it.
  if (!form.unambiguous) return false;
  active.signinAttempted = true;
  await checkpoint({signinAttempted: true});
  let password = '';
  try {
    const credential = await api(`/api/runs/${encodeURIComponent(run.id)}/credentials`);
    password = typeof credential.password === 'string' ? credential.password : '';
    credential.password = '';
    if (!password) return false;
    await event(run.id, 'info', index, 'Filling the website’s visible email/password sign-in form and clicking its Sign in button once.', {handledBy:'email-password', sourceLine:run.steps[index]?.line});
    await driver.signIn(form, signin.email || '', password, signin.mode==='signup');
    return true;
  } catch {
    if(strict)throw new RunnerError('The website account form or temporary credential could not be used.', 'ACCOUNT_FORM_FAILED');
    // Transport errors can contain request fragments. Never store those for
    // a credential operation; recovery is manual and does not repeat login.
    await event(run.id, 'info', index, 'Automatic website sign-in could not be confirmed. Complete sign-in on the opened website; the password will not be retried.', {handledBy:'manual-signin'}).catch(() => {});
    return false;
  } finally { password = ''; }
}

async function handleAuthEntry(run, index) {
  const step = run.steps[index];
  if (!step.authEntry || !step.authAfterTarget) return false;
  let scoped = await findasaasReady(step.authAfterTarget);
  if(step.authAfterTarget==='shipgrowth=session'&&!scoped){for(let attempt=0;attempt<5&&!scoped;attempt++){checkStop();await delay(400);scoped=await findasaasReady(step.authAfterTarget);}}
  let allowed = Boolean(scoped || run.signin?.alreadyLoggedIn || active?.signinAttempted || active?.authObserved);
  // A recorded entry click may already have opened Google before the next
  // entry line. Wait for the real post-auth target, not a vanished login button.
  const pendingGoogle=!scoped&&(await driver.humanState())?.url === 'https://accounts.google.com';
  if (pendingGoogle) {
    await waitForHuman(run,index,step.authAfterTarget,'auth');
    active.authObserved=true;
    await checkpoint({authObserved:true});
    allowed=true;
  }
  const beforeAttempt = Boolean(active?.signinAttempted);
  if(!scoped)await tryEmailSignin(run, index);
  const signinStarted = !beforeAttempt && active?.signinAttempted;
  if (signinStarted || (active?.signinAttempted && (await driver.humanState())?.reason === 'auth')) {
    await waitForHuman(run, index, step.authAfterTarget, 'auth');
    allowed = true;
  }
  if (!allowed || (!scoped&&await driver.humanState())) return false;
  const next = scoped || await driver.find(step.authAfterTarget, {allowHiddenFile: true});
  if(['findasaas=new-listing','shipgrowth=session','noonlaunch=session'].includes(step.authAfterTarget)&&!await findasaasReady(step.authAfterTarget))return false;
  if (!next.context) return false;
  checkStop();
  await event(run.id, 'step_started', index, `Checking recorded sign-in entry at source line ${step.line}.`, {sourceLine:step.line,op:step.op,target:step.target});
  await event(run.id, 'step_completed', index,
    'The authenticated site target is already visible. This recorded sign-in entry was handled by the existing session.',
    {sourceLine:step.line,op:step.op,target:step.target,handledBy:active?.googleUsed?'google-email-match':'existing-session',manual:false,dispatched:false});
  await checkpoint({index:index+1,pending:false,reason:null,automaticResume:false});
  return true;
}

async function managedAuth(run,index) {
  const step=run.steps[index], auth=step.auth, signin=run.signin||{};
  const ready=step.authAfterTarget || auth?.ready;
  const mode=signin.mode || (signin.alreadyLoggedIn?'session':signin.firstTime?'signup':signin.method==='existing'?'session':'login');
  const result=await driver.find(ready,{allowHiddenFile:true});
  if(result.context){await driver.markGoogleReturned();return;}
  if(!auth)throw new RunnerError('The protected submission page disappeared after authentication.','SESSION_UNCONFIRMED',{target:ready});
  const initialUrl=await driver.url();
  if(auth.initialProbe&&driver.allowed(initialUrl)&&new URL(initialUrl).pathname==='/'&&!active.googleActions?.length)await driver.go(auth.probe);
  const deadline=Date.now()+32000;
  let humanDeadline=null, paused=false, returning=false;
  const actions=active.googleActions ||= [];
  const remember=async key=>{actions.push(key);await checkpoint({googleActions:[...actions]});};
  const entry=auth.google||'platform=google';
  while(Date.now()<(humanDeadline||deadline)) {
    checkStop();
    const match=await driver.find(ready,{allowHiddenFile:true});
    if(match.context){
      await driver.markGoogleReturned();
      if(paused){await controlServer(run.id,'resume');await event(run.id,'started',index,'Authentication verified on the submission page.');}
      return;
    }
    const human=await driver.humanState();
    const url=await driver.url();
    const page=driver.allowed(url)?new URL(url):null;
    const google=human?.url==='https://accounts.google.com';
    let attention;
    if(google) {
      if(mode==='session')throw new RunnerError('The selected mode requires an active website session.','SESSION_REQUIRED',{target:ready});
      if(!await tryGoogleSignin(run,index)) {
        const state=await driver.googleStatus(signin.email);
        if(state?.kind==='manual'&&state.attention)attention=state.reason;
      }
    } else if(human?.reason==='verification'||human?.reason==='dialog') {
      attention=human.reason==='dialog'?'Handle the browser dialog in the run tab.':'Complete the website’s CAPTCHA or security verification in the run tab.';
    } else if(page) {
      const login=await driver.find(entry,{scroll:true});
      const authPath=/\/(?:login|sign-in|signup|sign-up|register|auth)(?:\/|$)/i.test(page.pathname);
      if(mode==='session'&&(authPath||login.context||human?.reason==='auth'))throw new RunnerError('The site requires sign-in. Choose Login required or Signup required and start again.','SESSION_REQUIRED',{target:ready});
      if(mode!=='session'){
        if(mode==='signup'&&auth.signup&&!actions.includes('site-signup')){
          await remember('site-signup');await driver.go(auth.signup);continue;
        }
        if(signin.method==='email-password'){
          await tryEmailSignin(run,index,{strict:true});
        } else if(login.context&&!actions.includes('site-google')){
          await remember('site-google');
          await driver.click(login.context,entry,login.result);
        } else if(!login.context&&!authPath&&!actions.includes('site-google')&&auth.openLogin&&!actions.includes('site-login')){
          const trigger=await driver.find(auth.openLogin,{scroll:true});
          if(trigger.context){await remember('site-login');await driver.click(trigger.context,auth.openLogin,trigger.result);}
        }
      }
      if((actions.includes('site-google')||active.signinAttempted)&&!returning&&!authPath&&!login.context&&page.pathname!==new URL(auth.probe).pathname) {
        returning=true;
        await driver.go(auth.probe);
      }
    }
    if(attention&&!paused) {
      paused=true;
      humanDeadline=Date.now()+10*60*1000;
      await event(run.id,'paused',index,attention,{reason:'auth',automaticResume:true,target:ready});
      await checkpoint({runId:run.id,index,pending:false,reason:'auth',automaticResume:true});
    }
    if(paused) {
      const latest=await getRun(run.id);
      if(latest.control==='cancel'||latest.status==='cancelled')throw new RunnerError('Run cancelled.','CANCELLED');
      if(latest.control==='pause')throw new RunnerError('Run paused.','PAUSED');
    }
    await delay(250);
  }
  if(paused)throw new RunnerError('Verification is still pending in the run tab.','HUMAN_TIMEOUT',{reason:'auth',target:ready});
  throw new RunnerError('The website did not open the protected submission page or expose a supported account step.','SESSION_UNCONFIRMED',{target:ready});
}

async function authStep(run, index) {
  const step = run.steps[index];
  if(['platform-auth','platform-auth-check'].includes(step.siteAction)){
    await managedAuth(run,index);
    await event(run.id,'step_started',index,`Authentication step at source line ${step.line}.`,{sourceLine:step.line,op:'auth',target:step.target});
    await event(run.id,'step_completed',index,'Protected submission page verified.',{sourceLine:step.line,op:'auth',target:step.target});
    await checkpoint({index:index+1,pending:false,automaticResume:false,reason:null});
    return;
  }
  const nextAction = run.steps.slice(index + 1).find(s => s.op !== 'auth');
  const next = step.authAfterTarget ? {target:step.authAfterTarget} : nextAction?.op === 'goto' ? {target: 'css=body'} : run.steps.slice(index + 1).find(s => s.op !== 'auth' && s.target);
  if (!next) throw new RunnerError('This authentication fragment has no following site target to verify. Add the remaining recording.', 'AUTH_INCOMPLETE');
  const scoped=await findasaasReady(next.target);
  if(!scoped)await tryEmailSignin(run, index);
  const human = scoped ? null : await driver.humanState();
  let available = scoped || await driver.find(next.target, {allowHiddenFile: true});
  if (human || !available.context || (['findasaas=new-listing','shipgrowth=session','noonlaunch=session'].includes(next.target)&&!scoped)) available = await waitForHuman(run, index, next.target, 'auth');
  checkStop();
  await event(run.id, 'step_started', index, `Authentication step at source line ${step.line}.`, {sourceLine: step.line, op: 'auth', manual: !active?.googleUsed});
  await event(run.id, 'step_completed', index, 'Authentication is complete; the next recorded site target is present. Google account selection uses the supplied email, never a positional account XPath.',
    {sourceLine: step.line, op: 'auth', manual: !active?.googleUsed, handledBy:active?.googleUsed?'google-email-match':'authenticated-session', nextTarget: next.target});
  active.authObserved = true;
  await checkpoint({index: index + 1, pending: false, reason: null, automaticResume: false, authObserved:true});
}

async function prepare(run, index) {
  const step = run.steps[index];
  if (!step.target || ['goto', 'log', 'auth'].includes(step.op) || step.siteAction==='tiny-open-launch') return null;
  if(step.siteAction==='tag-add') {
    const existing=await driver.findasaasState({mode:'findasaasGroupState',kind:'tag',value:valueForStep(step,run.values)});
    if(existing.result?.added&&existing.result?.empty)return {alreadyAddedTag:true};
  }
  const directreeStep9=driver.primaryOrigin.replace('www.','')==='https://directree.io'&&step.target==='xpath=/html/body/main/div/div[2]/div[6]/button/span';
  const timeout = step.op === 'wait' ? step.milliseconds || 30000 : step.timeout || (directreeStep9?120000:30000);
  try { return await driver.waitTarget(step.target, {timeout, allowHiddenFile: true}); }
  catch (error) {
    if (error.code === 'HUMAN_REQUIRED') {
      if (error.details.reason === 'auth') {
        await tryEmailSignin(run, index);
        if (step.authEntry && step.authAfterTarget) {
          await waitForHuman(run,index,step.authAfterTarget,'auth');
          active.authObserved=true;
          await checkpoint({authObserved:true});
          if (await handleAuthEntry(run,index)) return {authEntryHandled:true};
          throw new RunnerError('The recorded post-authentication target changed. Check the website tab.','AUTH_INCOMPLETE');
        }
      }
      await waitForHuman(run, index, step.target, error.details.reason);
      return driver.waitTarget(step.target, {timeout, allowHiddenFile: true});
    }
    if(step.siteAction==='shipgrowth-slot'&&error.code!=='HUMAN_REQUIRED')throw new RunnerError('No available free slot could be verified. Check the queue before retrying.','NO_FREE_SLOT');
    throw error;
  }
}

async function runLoop(runId) {
  let index = 0;
  let dispatched = false;
  let step = null;
  const keepalive = setInterval(() => heartbeat(), 20000);
  try {
    while (true) {
      checkStop();
      const run = await getRun(runId);
      if (run.requiresRestart) throw new RunnerError('This saved run uses an older recording snapshot. Start a new run with the saved product data.', 'REQUIRES_RESTART');
      if (run.status === 'cancelled' || run.control === 'cancel') throw new RunnerError('Run cancelled.', 'CANCELLED');
      if (run.control === 'pause') throw new RunnerError('Run paused.', 'PAUSED');
      if (run.status === 'paused' && run.pauseReason !== 'auth' && active?.waitingFor !== 'verification' && active?.waitingFor !== 'dialog') {
        throw new RunnerError('Run paused on the server.', 'PAUSED');
      }
      index = run.cursor || 0;
      active.index = index;
      step = run.steps[index];
      dispatched = false;
      if (!step) {
        const result = await driver.success(run.success);
        const receipt = await driver.receipt();
        const waitingForEmail = receipt.found && receipt.status === 'pending_verification';
        const kind = waitingForEmail ? 'pending_verification' : result.verified ? 'verified' : 'completed';
        await event(runId, kind, index,
          waitingForEmail ? 'The website accepted the submission but requires email verification before publication.'
            : result.verified ? 'All recorded steps completed and the configured success check matched.'
              : run.events.some(e=>e.kind==='step_skipped')?'Recording ended with user-skipped steps. Publication has not been independently verified.':'All recorded steps completed. Publication has not been independently verified.',
          {...result, ...(receipt.found ? {receiptType:receipt.receiptType,confirmationText:receipt.confirmationText} : {}),
            ...(result.verified && !waitingForEmail ? {evidence:`Every configured success check matched at ${result.url}.`} : {})});
        await checkpoint({runId: null, index, pending: false, reason: null, automaticResume: false});
        break;
      }
      const value = valueForStep(step,run.values);
      if ((step.when && run.values[step.when]!==true) || (step.optional && (value==null || value==='' || Array.isArray(value)&&value.length===0))) {
        await event(runId,'step_started',index,'Optional field has no supplied value.',{sourceLine:step.line,target:step.target});
        await event(runId,'step_completed',index,'Optional field was left blank.',{sourceLine:step.line,target:step.target});
        await checkpoint({index:index+1,pending:false,automaticResume:false});
        continue;
      }
      if (step.paidChoice && !/^free$/i.test(run.values[step.paidChoice]||''))throw new RunnerError('Continue the selected paid plan on the website to review the checkout.','PAYMENT_REQUIRED',{target:step.target});
      if (step.op === 'auth') { await authStep(run, index); continue; }
      if (await handleAuthEntry(run, index)) continue;
      if(step.siteAction&&['first-save','seo-open','final-save'].includes(step.siteAction))await driver.guardFindasaas(run,step);
      const found = await prepare(run, index);
      if (found?.authEntryHandled) continue;
      checkStop();
      const latest = await getRun(runId);
      if (latest.control === 'pause') throw new RunnerError('Run paused.', 'PAUSED');
      if (latest.status === 'cancelled' || latest.control === 'cancel') throw new RunnerError('Run cancelled.', 'CANCELLED');
      if (latest.cursor !== index) continue;
      await event(runId, 'step_started', index, `Running ${step.op} from source line ${step.line}.`,
        {sourceLine: step.line, op: step.op, target: step.target || null});
      await checkpoint({runId, index, pending: true, reason: null, automaticResume: false, op: step.op});
      dispatched = true;
      active.inFlight = true;
      const details = await driver.execute(step, value, found, fetchAsset);
      // Completion is persisted before advancing. If the acknowledgement is
      // lost, inspect the server cursor; never repeat an action to recover it.
      try {
        await event(runId, 'step_completed', index, `${step.op} completed at source line ${step.line}.`,
          {sourceLine: step.line, op: step.op, target: step.target || null, ...details,...(step.siteAction==='seo-open'?{firstSaveRejected:true}:{})});
      } catch (error) {
        const remote = await getRun(runId).catch(() => null);
        if (!remote || remote.cursor <= index) throw new RunnerError('The action ran, but the server could not save its completion. Inspect the run tab before retrying or marking this step done.', 'CHECKPOINT_UNCERTAIN');
      }
      dispatched = false;
      active.inFlight = false;
      await checkpoint({index: index + 1, pending: false, op: null});
      if (active?.pause) throw new RunnerError('Run paused after the current step.', 'PAUSED');
    }
    lastError = null;
  } catch (error) {
    const latest = await getRun(runId).catch(() => null);
    const cursor = latest?.cursor ?? index;
    const pending = Boolean(dispatched && cursor <= index);
    let kind = ['PAUSED', 'HUMAN_TIMEOUT', 'REQUIRES_RESTART'].includes(error.code) ? 'paused' : error.code === 'CANCELLED' ? 'cancelled' : 'failed';
    if (latest?.status === 'cancelled') kind = 'cancelled';
    const message = kind === 'failed' && step ? `${latest?.recipeName||'Platform'}. Step ${cursor+1} failed after ${cursor} completed steps at ${error.details?.target||step.target||step.url||step.op} (source line ${step.line}). ${error.message}` : error.message;
    lastError = message;
    if (!latest?.requiresRestart && (kind !== 'cancelled' || latest?.status !== 'cancelled')) {
      await event(runId, kind, cursor, message, {sourceLine: step?.line, target: step?.target,
        op: step?.op, code: error.code || 'RUNNER_ERROR', uncertain: pending,
        completedCount:cursor,...(kind==='failed'&&step?{failedStepNumber:cursor+1}:{}),
        reason: error.code === 'HUMAN_TIMEOUT' ? error.details?.reason : kind === 'paused' ? 'user' : 'error',
        ...(error.details || {})}).catch(() => {});
    }
    await checkpoint({runId: kind === 'cancelled' || latest?.requiresRestart ? null : runId, index: cursor, pending,
      reason: error.code || 'RUNNER_ERROR', automaticResume: false});
  } finally {
    clearInterval(keepalive);
    await driver.detachAll();
    active = null;
    await heartbeat();
  }
}

async function startRun(runId, {resumed = false} = {}) {
  await initialized;
  if (typeof runId !== 'string' || !runId) throw new Error('Choose a saved run first.');
  if (startingRunId) throw new Error('A recording is already starting. Wait for its run tab.');
  if (active) {
    const previous = await getRun(active.runId).catch(() => null);
    if (previous?.requiresRestart) {
      active.restartRequired = true;
      await active.promise;
    }
  }
  if (active) {
    if (active.runId === runId) return {runId, alreadyRunning: true};
    throw new Error('Another recording is running. Pause or cancel it before starting this one.');
  }
  startingRunId = runId;
  try {
    const run = await getRun(runId);
    assertRun(run);
    if (['completed', 'verified', 'pending_verification', 'cancelled'].includes(run.status)) throw new Error('This run has finished. Create a new run to submit different data.');
    const saved = (await chrome.storage.local.get(CHECKPOINT_KEY))[CHECKPOINT_KEY];
    const same = saved?.runId === runId ? saved : null;
    if (run.cursor > 0 && run.steps.some(s => s.op === 'switchTab') && !same?.tabOrder?.length) {
      throw new Error('The saved tab-slot mapping for this recording is unavailable, for example after removing the extension. Inspect the site before starting a new run; existing Chrome tabs will not be guessed.');
    }
    const pendingIndex = run.activeStep?.index ?? run.pendingIndex;
    if ((Number.isInteger(pendingIndex) && pendingIndex >= run.cursor) ||
        (!resumed && same?.pending && same.index >= run.cursor)) {
      await event(runId, 'paused', run.cursor, 'A previous action may already have run. Check the site, then choose Retry this step or Mark step done.', {reason: 'uncertain', uncertain: true});
      throw new Error('This run has an unconfirmed previous action. Use the run’s recovery controls in the dashboard.');
    }
    if (run.status === 'failed' || run.status === 'paused') throw new Error('Resume this run from its recovery controls first.');
    driver.configure(run, same);
    await driver.ensureTab();
    await checkpoint({runId, index: run.cursor || 0, pending: false, automaticResume: false, reason: null, signinAttempted:Boolean(same?.signinAttempted),authObserved:Boolean(same?.authObserved),googleActions:[...(same?.googleActions||[])],googleUsed:Boolean(same?.googleUsed)});
    active = {runId, index: run.cursor || 0, pause: false, cancel: false, inFlight: false, signinAttempted:Boolean(same?.signinAttempted),authObserved:Boolean(same?.authObserved),googleActions:[...(same?.googleActions||[])],googleUsed:Boolean(same?.googleUsed)};
    lastError = null;
    await event(runId, 'started', run.cursor || 0, 'Chrome runner connected to the saved recording.', {version: VERSION});
    await heartbeat();
    active.promise = runLoop(runId);
    return {runId, tabId: driver.currentTabId};
  } catch (error) {
    active = null;
    await driver.detachAll();
    throw error;
  } finally { startingRunId = null; }
}

function senderAllowed(sender, message) {
  if (sender.id !== chrome.runtime.id) return false;
  if (!sender.tab) return Boolean(sender.url?.startsWith(chrome.runtime.getURL('')));
  try {
    const u = new URL(sender.url || sender.tab.url);
    if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(u.hostname)) return false;
    return message.type === 'CONNECT' || Boolean(config && u.origin === config.baseUrl);
  } catch { return false; }
}

async function handleMessage(message, sender) {
  await initialized;
  if (!senderAllowed(sender, message)) throw new Error('Only the connected local dashboard or extension panel can control this runner.');
  if (message.type === 'CONNECT') {
    if (!isLocalServer(message.baseUrl) || typeof message.token !== 'string' || message.token.length < 16) throw new Error('Invalid local server connection.');
    if (sender.tab && new URL(sender.url || sender.tab.url).origin !== message.baseUrl) throw new Error('The dashboard origin does not match the server.');
    if (active && config?.baseUrl !== message.baseUrl) throw new Error('Stop the active recording before connecting another server.');
    config = {baseUrl: message.baseUrl, token: message.token};
    await chrome.storage.local.set({[CONFIG_KEY]: config});
    await heartbeat();
    if (!connected) throw new Error('The extension could not authenticate to the local server. Refresh the dashboard.');
    return {ok: true, version: VERSION, connected: true};
  }
  if (message.type === 'RUN') return {ok: true, version: VERSION, ...await startRun(message.runId)};
  if (message.type === 'CONTROL') {
    if (!['pause', 'cancel', 'resume'].includes(message.action)) throw new Error('Unknown run control.');
    if(message.resolution==='skip'&&active?.runId===message.runId) {
      if(active.inFlight||active.waitingFor)throw new Error('Wait for the current action to stop before skipping.');
      active.pause=true;await active.promise;
    }
    if (!message.serverApplied) await controlServer(message.runId, message.action, message.resolution,message.expectedIndex);
    if (active?.runId === message.runId) {
      if (message.action === 'cancel') active.cancel = true;
      if (message.action === 'pause') active.pause = true;
      if (message.action === 'resume') { active.pause = false; active.cancel = false; }
      return {ok: true, version: VERSION};
    }
    if (message.action === 'resume') {
      return {ok: true, version: VERSION, ...await startRun(message.runId, {resumed: true})};
    }
    return {ok: true, version: VERSION};
  }
  if (message.type === 'STATUS') {
    return {ok: true, version: VERSION, connected, baseUrl: config?.baseUrl || 'http://127.0.0.1:3000',
      active: active ? {runId: active.runId, index: active.index, waitingFor: active.waitingFor} : null, lastError};
  }
  if (message.type === 'GET_STATE') {
    await heartbeat();
    const state = await api('/api/state');
    delete state.bridgeToken;
    return {ok: true, state, version: VERSION, connected, baseUrl: config.baseUrl,
      active: active ? {runId: active.runId, index: active.index, waitingFor: active.waitingFor} : null, lastError};
  }
  if (message.type === 'OPEN_DASHBOARD') {
    const url = config?.baseUrl || 'http://127.0.0.1:3000';
    const tabs = (await chrome.tabs.query({})).filter(tab => {try {return new URL(tab.url).origin === url;}catch{return false;}});
    if (tabs.length) await chrome.tabs.update(tabs[0].id, {active: true});
    else await chrome.tabs.create({url});
    return {ok: true};
  }
  if (message.type === 'FOCUS_RUN') {
    const run = await getRun(message.runId);
    const id = active?.runId === message.runId ? driver.currentTabId : run.tabId;
    if (!id) throw new Error('This run has no open browser tab.');
    await chrome.tabs.update(id, {active: true});
    return {ok: true};
  }
  throw new Error('Unknown runner message.');
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  handleMessage(message, sender).then(respond).catch(error => respond({ok: false, error: error.message}));
  return true;
});
chrome.debugger.onEvent.addListener((...args) => driver.handleEvent(...args));
chrome.debugger.onDetach.addListener((...args) => driver.handleDetach(...args));
chrome.tabs.onCreated.addListener(tab => driver.onCreated(tab));
chrome.tabs.onUpdated.addListener((...args) => driver.onUpdated(...args));
chrome.tabs.onRemoved.addListener(tabId => driver.onRemoved(tabId));
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'launchhub-heartbeat') heartbeat(); });
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true}).catch(() => {});
});
chrome.runtime.onStartup.addListener(() => heartbeat());

initialized.then(async () => {
  await heartbeat();
  const saved = (await chrome.storage.local.get(CHECKPOINT_KEY))[CHECKPOINT_KEY];
  if (!saved?.runId || !config) return;
  const run = await getRun(saved.runId).catch(() => null);
  if (run?.requiresRestart) {
    await chrome.storage.local.set({[CHECKPOINT_KEY]:{runId:null,index:run.cursor,pending:false,reason:'REQUIRES_RESTART',automaticResume:false}});
    return;
  }
  if (!run || ['completed', 'verified', 'pending_verification', 'cancelled'].includes(run.status)) return;
  if (run.cursor > saved.index) {
    await chrome.storage.local.set({[CHECKPOINT_KEY]: {...saved, pending: false, index: run.cursor}});
  }
  if (run.status === 'running' || run.activeStep) {
    await event(run.id, 'paused', run.cursor, 'Chrome’s runner restarted. The cursor is saved; inspect any pending action before resuming.',
      {reason: 'restart', uncertain: Boolean(run.activeStep || saved.pending)}).catch(() => {});
  }
});
