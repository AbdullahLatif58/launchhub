import {BrowserDriver, RunnerError, delay, isLocalServer, canonicalLocalServer, isRecordedDecision, valueForStep, stableSemanticStep, verifyBooleanFields} from '../shared/browser.js';
import {createApiClient} from '../api/client.js';
import {CHECKPOINT_KEY,USER_KEY,loadConnection,clearConnection,connectionFor,saveConnection} from '../auth/session.js';
import {createCredentialRequest,openCredentialEnvelope,openSealedValue} from '../auth/credential-transport.js';
import {findAuthenticatedSiteTarget} from '../auth/site-readiness.js';
import {DEFAULT_AUTH_POLICY,isTerminalAuthState} from '../auth/state-machine.js';
import {GOOGLE_ORIGIN} from '../shared/google.js';

const VERSION = chrome.runtime.getManifest().version;
const terminal = new Set(['completed','verified','pending_verification','cancelled','skipped']);
const driver = new BrowserDriver(chrome);
let config = null;
let active = null;
let startingRunId = null;
let lastError = null;
let lastHeartbeat = 0;
let nextHeartbeatAt = 0;
let heartbeatFailures = 0;
let connected = false;
let pendingConnectionKey=null;
let cachedUser=null;
let runnerCheckpoint=null;
let startupRunId=null;
let submitInFlight=null;
let heartbeatInFlight=null;
let checkpointIdentityChecked=false;
const PENDING_SUBMIT_KEY='launchhubPendingSubmit';
function dispatchLog(event,details={}){
  console.info('[LaunchHub dispatch]',JSON.stringify({event,at:new Date().toISOString(),backendOrigin:config?.baseUrl||null,userId:config?.userId||cachedUser?.id||null,workspaceId:config?.userId||cachedUser?.id||null,runnerId:config?.runnerId||null,...details}));
}

const initialized = (async () => {
  await chrome.storage.local.setAccessLevel?.({accessLevel:'TRUSTED_CONTEXTS'});
  await chrome.storage.session.setAccessLevel?.({accessLevel:'TRUSTED_CONTEXTS'});
  const value = await loadConnection(chrome.storage.local);
  if (isLocalServer(value.baseUrl)) config = value;
  runnerCheckpoint=(await chrome.storage.local.get(CHECKPOINT_KEY))[CHECKPOINT_KEY]||null;
  if(!runnerCheckpoint){
    const legacy=(await chrome.storage.session.get(CHECKPOINT_KEY))[CHECKPOINT_KEY];
    if(legacy){runnerCheckpoint=legacy;await chrome.storage.local.set({[CHECKPOINT_KEY]:legacy});await chrome.storage.session.remove(CHECKPOINT_KEY);}
  }
  startupRunId=runnerCheckpoint?.runId||null;
  cachedUser=(await chrome.storage.local.get(USER_KEY))[USER_KEY]||null;
  await discardMismatchedCheckpoint(config?.userId||cachedUser?.id||null,config?.runnerId||null);
  await chrome.alarms.create('launchhub-heartbeat', {periodInMinutes: 0.5});
  await chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true}).catch(() => {});
})();
const api=createApiClient({getConfig:()=>config,ready:()=>initialized,onConfig:async next=>{config=next;await saveConnection(chrome.storage.local,next);},onUnauthorized:async()=>{config=null;cachedUser=null;connected=false;await clearConnection(chrome.storage.local);await chrome.storage.local.remove(USER_KEY);}});

async function heartbeat({force=false}={}) {
  await initialized;
  if (!config?.token) return;
  if(!checkpointIdentityChecked){await reconcileCheckpointIdentity(config.userId||cachedUser?.id||null,config.runnerId||null);if(!checkpointIdentityChecked){connected=false;return;}}
  if(!force&&Date.now()<nextHeartbeatAt)return;
  if(heartbeatInFlight)return heartbeatInFlight.then(result=>result?.response);
  const current=heartbeatInFlight=(async()=>{
    try{
      const response=await api('/api/runner/heartbeat',{method:'POST',body:{version:VERSION,extensionId:chrome.runtime.id,runnerId:config.runnerId,activeRunId:active?.runId||startingRunId||startupRunId||null}});
      connected=true;lastHeartbeat=Date.now();nextHeartbeatAt=0;heartbeatFailures=0;
      dispatchLog('extension_heartbeat_result',{localActiveRunId:active?.runId||null,startingRunId,startupRunId,serverRunId:response?.run?.id||null,queuePending:Boolean(response?.queuePending),stopRunId:response?.stopRunId||null,dispatchDiagnostics:response?.dispatchDiagnostics||null});
      if(response?.stopRunId){
        dispatchLog('server_cancel_reconcile',{stopRunId:response.stopRunId,matchedLocalActive:active?.runId===response.stopRunId,localActiveRunId:active?.runId||null,startingRunId,startupRunId});
        if(active?.runId===response.stopRunId){active.cancel=true;lastError=null;}
        else await clearCheckpointForRun(response.stopRunId);
      }
      let startId=null;
      if(response?.run&&!active&&!startingRunId){startId=response.run.id;startingRunId=startId;}
      return {response,startId};
    }catch(error){
      connected=false;heartbeatFailures++;nextHeartbeatAt=Date.now()+Math.min(30000,1000*2**Math.min(heartbeatFailures,5));
      dispatchLog('extension_heartbeat_error',{localActiveRunId:active?.runId||null,startingRunId,startupRunId,reason:error?.message||'heartbeat_failed'});
      return {response:null,startId:null,error};
    }
  })();
  let result;
  try{result=await current;}finally{if(heartbeatInFlight===current)heartbeatInFlight=null;}
  if(result?.startId){
    try{await startRun(result.startId,{reserved:true});}
    catch(error){
      const run=await getRun(result.startId).catch(()=>null);
      if(run&&['completed','verified','pending_verification','cancelled','skipped'].includes(run.status))await clearCheckpointForRun(result.startId);
      else lastError=error?.message||'Chrome could not start the queued submission.';
    }
  }
  return result?.response||undefined;
}

function authorizedDashboardOrigin(value){
  try{
    const url=new URL(value);
    return url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)&&['3000','3001'].includes(url.port);
  }catch{return false;}
}

async function checkpoint(patch) {
  const previous = (await chrome.storage.local.get(CHECKPOINT_KEY))[CHECKPOINT_KEY] || {};
  const next = {...previous, ...patch, userId:config?.userId||cachedUser?.id||null,runnerId:config?.runnerId||null,tabId: driver.currentTabId,
    tabIds: [...driver.owned],tabOrder:[...driver.tabOrder],authTabIds:[...driver.authTabIds],platformTabId:driver.platformTabId,authReturnTabId:driver.authReturnTabId,selectedTabId:driver.selectedTabId,
    updatedAt: new Date().toISOString()};
  runnerCheckpoint=next;
  await chrome.storage.local.set({[CHECKPOINT_KEY]: next});
  return next;
}

async function clearCheckpointForRun(runId){
  const saved=(await chrome.storage.local.get(CHECKPOINT_KEY))[CHECKPOINT_KEY];
  if(saved?.runId!==runId)return false;
  await chrome.storage.local.remove(CHECKPOINT_KEY);runnerCheckpoint=null;
  if(startupRunId===runId)startupRunId=null;
  return true;
}

async function discardMismatchedCheckpoint(userId,runnerId){
  const saved=(await chrome.storage.local.get(CHECKPOINT_KEY))[CHECKPOINT_KEY];
  const mismatch=Boolean(saved&&((saved.userId&&userId&&saved.userId!==userId)||(saved.runnerId&&runnerId&&saved.runnerId!==runnerId)));
  if(!mismatch)return false;
  await chrome.storage.local.remove(CHECKPOINT_KEY);runnerCheckpoint=null;startupRunId=null;
  return true;
}

async function reconcileCheckpointIdentity(userId,runnerId){
  const saved=(await chrome.storage.local.get(CHECKPOINT_KEY))[CHECKPOINT_KEY];
  if(!saved?.runId){checkpointIdentityChecked=true;return false;}
  if(await discardMismatchedCheckpoint(userId,runnerId)){checkpointIdentityChecked=true;return true;}
  if(saved.userId&&saved.runnerId){checkpointIdentityChecked=true;return false;}
  try{
    const run=await getRun(saved.runId);
    const belongsToAnotherAccount=Boolean(userId&&run?.ownerUserId!==userId);
    const belongsToAnotherRunner=Boolean(runnerId&&run?.runnerId&&run.runnerId!==runnerId);
    checkpointIdentityChecked=true;
    if(belongsToAnotherAccount||belongsToAnotherRunner){await clearCheckpointForRun(saved.runId);return true;}
  }catch(error){
    if([403,404].includes(error?.status)){checkpointIdentityChecked=true;await clearCheckpointForRun(saved.runId);return true;}
  }
  return false;
}

async function event(runId, kind, index, message, details = {}) {
  return api(`/api/runs/${encodeURIComponent(runId)}/events`, {method: 'POST', body: {
    eventId: crypto.randomUUID(), kind, index, message,
    tabId: driver.currentTabId, url: await driver.url(), details
  }});
}

async function setAuthState(run,state,{reason=null,provider=null,evidence=null,verifiedTarget=null}={}){
  const runId=active?.runId;if(!runId)return null;
  if(active.authState?.state==='AUTH_SUCCESS')return active.authState;
  const transitionId=crypto.randomUUID().replace(/-/g,'');
  const reasons=new Set(['account','consent','verification','callback','session','user','timeout','cancelled','provider','unknown']);
  const safeReason=reasons.has(reason)?reason:reason==='auth'?'user':'unknown';
  const safeProvider=['google','email-password'].includes(provider)?provider:null;
  const response=await api(`/api/runs/${encodeURIComponent(runId)}/auth/state`,{method:'POST',body:{transitionId,state,reason:safeReason,provider:safeProvider,evidence,verifiedTarget}});
  active.authState=response.authState;
  await checkpoint({authState:response.authState});
  dispatchLog('auth_state_changed',{runId,state:response.authState?.state,reason:response.authState?.reason,provider:response.authState?.provider,attempt:response.authState?.attempt});
  return response.authState;
}
async function ensureAuthRequired(run){
  if(!active.authState||active.authState.state==='AUTH_INITIALIZING')await setAuthState(run,'AUTH_CHECKING_SESSION',{reason:'session'});
  if(active.authState?.state==='AUTH_CHECKING_SESSION')await setAuthState(run,'AUTH_REQUIRED',{reason:'session'});
}

function authWaitingState(reason,googleState){
  if(reason==='verification'||googleState?.stage==='verification')return 'AUTH_WAITING_FOR_VERIFICATION';
  if(googleState?.stage==='consent'||googleState?.kind==='consent'||googleState?.kind==='continue')return 'AUTH_WAITING_FOR_CONSENT';
  if(googleState?.stage==='account'||googleState?.kind==='account')return 'AUTH_WAITING_FOR_ACCOUNT';
  if(reason==='auth'||googleState?.stage==='redirect')return 'AUTH_WAITING_FOR_REDIRECT';
  return 'AUTH_WAITING_FOR_VERIFICATION';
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
  if(active?.skipRequested)throw new RunnerError('The current step was skipped.','STEP_SKIPPED');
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

async function fetchAsset(value,runId) {
  if (!value || typeof value.assetId !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(value.assetId)) {
    throw new RunnerError('A file value must reference an uploaded server asset.', 'ASSET_MISSING');
  }
  const response = await api(`/api/assets/${encodeURIComponent(value.assetId)}?runId=${encodeURIComponent(runId||'')}`, {raw: true});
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
  if(signin.method!=='google' || !signin.email || !active || !step || !(step.authBlockId || step.authEntry || step.op==='auth')) return false;
  const googlePageOpen=await driver.hasGoogleTab();
  if(!googlePageOpen&&(active.authGateOrigin!==driver.primaryOrigin||!active.authGatePassed)){
    const state=await inspectBeforeAuthentication(run,step,step.authAfterTarget||run.platformAuth?.selectors?.ready);
    if(state.status==='authenticated'){await continueWithExistingSession(run,index,step.authAfterTarget||run.platformAuth?.selectors?.ready,state);return false;}
    if(state.status==='uncertain')throw uncertainAuthError();
  }
  const action=await driver.inspectGoogle(signin.email);
  if(!action) return false;
  if (signin.alreadyLoggedIn) return false;
  const state=await driver.googleStatus(signin.email).catch(()=>null);
  if(action.kind==='account'||state?.stage==='account'){
    await setAuthState(run,'AUTH_WAITING_FOR_ACCOUNT',{reason:'account',provider:'google'});
  }else if(action.kind==='continue'||state?.stage==='consent'){
    await setAuthState(run,'AUTH_WAITING_FOR_CONSENT',{reason:'consent',provider:'google'});
  }else if(state?.stage==='verification'){
    await setAuthState(run,'AUTH_WAITING_FOR_VERIFICATION',{reason:'verification',provider:'google'});
    return false;
  }else{
    await setAuthState(run,'AUTH_WAITING_FOR_REDIRECT',{reason:'callback',provider:'google'});
    return false;
  }
  const actionKey=`google:${action.kind}`;
  if(active.googleActions?.includes(actionKey))return false;
  if(!await driver.activateGoogle(signin.email,action.kind))return false;
  active.googleActions||=[];
  active.googleActions.push(actionKey);
  active.googleUsed=true;
  await checkpoint({googleActions:[...active.googleActions],googleUsed:true});
  await event(run.id,'info',index,action.kind==='account'?'Selected the configured Google account.':'Continued the expected Google sign-in.',{handledBy:'shared-google-auth',action:action.kind});
  return true;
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

function authTargetsFor(run,step) {
  const auth=step?.auth||{},selectors=run.platformAuth?.selectors||{};
  return {
    openLogin:selectors.openLogin||auth.openLogin,
    google:selectors.google||auth.google,
    loginButton:selectors.loginButton||auth.loginButton,
    signupButton:selectors.signupButton||auth.signupButton,
  };
}

async function inspectBeforeAuthentication(run,step,ready) {
  const selectors=authTargetsFor(run,step);
  let state=await findAuthenticatedSiteTarget(driver,ready,[],selectors);
  if(state.status==='uncertain'){
    await delay(run.platformAuth?.authenticationPolicy?.observationIntervalMs||DEFAULT_AUTH_POLICY.observationIntervalMs);
    state=await findAuthenticatedSiteTarget(driver,ready,[],selectors);
  }
  if(state.status==='logged-out'&&active){active.authGatePassed=true;active.authGateOrigin=driver.primaryOrigin;}
  return state;
}

async function directSubmissionUrl(run) {
  const candidates=[run.startUrl,...(run.steps||[]).filter(step=>step.op==='goto').map(step=>step.url||step.value)];
  for(const candidate of candidates){
    if(typeof candidate!=='string'||!/^https?:\/\//i.test(candidate)||!driver.allowed(candidate))continue;
    const path=new URL(candidate).pathname;
    if(!/\/(?:login|log-in|sign-in|signin|signup|sign-up|register)(?:\/|$)/i.test(path))return candidate;
  }
  return null;
}

async function continueWithExistingSession(run,index,ready,state) {
  // A verified platform callback clears transient auth/redirect errors for
  // every platform before the shared submission flow resumes.
  lastError=null;
  if(active)active.waitingFor=null;
  if(state?.context&&run.signin?.email)
    await verifySiteIdentity(run,state.context.tabId,ready);
  let target=ready?await driver.find(ready,{allowHiddenFile:true}):{context:null};
  if(!target?.context&&ready){
    const destination=await directSubmissionUrl(run);
    const policy={...DEFAULT_AUTH_POLICY,...run.platformAuth?.authenticationPolicy};
    if(destination){if(await driver.url()!==destination)await driver.go(destination);target=await driver.waitTarget(ready,{timeout:policy.callbackSettleTimeoutMs,allowHiddenFile:true}).catch(()=>({context:null}));}
  }
  if(ready&&!target?.context)throw new RunnerError('You are signed in, but the protected submission page did not open. Check the platform tab and resume.','SESSION_UNCONFIRMED',{target:ready});
  if(active.authState?.state!=='AUTH_SUCCESS'){
    if(!active.authState||active.authState.state==='AUTH_INITIALIZING')await setAuthState(run,'AUTH_CHECKING_SESSION',{reason:'session'});
    if(active.authState?.state==='AUTH_CHECKING_SESSION')await setAuthState(run,'AUTH_ALREADY_AUTHENTICATED',{reason:'session'});
    await setAuthState(run,'AUTH_VERIFYING_SESSION',{reason:'session',provider:run.signin?.method==='google'?'google':run.signin?.method==='email-password'?'email-password':null});
    await setAuthState(run,'AUTH_SUCCESS',{reason:'session',provider:run.signin?.method==='google'?'google':run.signin?.method==='email-password'?'email-password':null,evidence:'protected-target',verifiedTarget:state?.verifiedTarget||ready||target?.result?.target});
  }
  if(!active.authSkipLogged){
    active.authSkipLogged=true;
    active.authSkipMessagePending=true;
    await checkpoint({authSkipped:true});
  }
  await driver.markGoogleReturned();
  active.authObserved=true;
  return target;
}

function uncertainAuthError(){
  return new RunnerError('I could not verify whether you are signed in. Check the platform tab and selected account, then resume; LaunchHub has not started sign-in.','SESSION_UNCONFIRMED',{reason:'auth-status-uncertain'});
}

async function waitForHuman(run, stepIndex, target, reason = 'auth') {
  const message = reason === 'auth'
    ? 'Complete the requested account selection, consent, password, or security check in the opened Google tab. LaunchHub will verify the platform session and continue automatically.'
    : reason === 'dialog' ? 'Handle the website’s dialog on the run tab. The recording will continue from this step.'
      : 'Complete the website’s verification on the run tab. The recording will continue from this step.';
  await event(run.id, 'paused', stepIndex, message, {reason, automaticResume: true, sourceLine: run.steps[stepIndex]?.line});
  await checkpoint({runId: run.id, index: stepIndex, pending: false, reason, automaticResume: true});
  if (active) active.waitingFor = reason;
  if(reason==='auth')await ensureAuthRequired(run);
  let googleState=null;
  if(reason==='auth'&&run.signin?.method==='google')googleState=await driver.googleStatus(run.signin.email).catch(()=>null);
  if(reason==='auth')await setAuthState(run,authWaitingState(reason,googleState),{reason:googleState?.stage||reason,provider:run.signin?.method||null});
  const policy={...DEFAULT_AUTH_POLICY,...run.platformAuth?.authenticationPolicy};
  const deadline = Date.now() + policy.userInteractionTimeoutMs;
  let stable = 0;
  while (Date.now() < deadline) {
    checkStop();
    const serverRun = await getRun(run.id);
    if (serverRun.requiresRestart) throw new RunnerError('This saved run uses an older recording snapshot. Start a new run with the saved product data.', 'REQUIRES_RESTART');
    if (serverRun.status === 'cancelled' || serverRun.control === 'cancel') throw new RunnerError('Run cancelled.', 'CANCELLED');
    if (serverRun.control === 'pause') throw new RunnerError('Run paused.', 'PAUSED');
    const scoped=reason==='auth' ? await findasaasReady(target) : null;
    if (reason==='auth'&&!scoped) await tryGoogleSignin(run,stepIndex);
    if(reason==='auth'&&!scoped&&run.signin?.method==='google'){
      const observed=await driver.googleStatus(run.signin.email).catch(()=>null);
      if(observed?.kind==='account'||observed?.kind==='manual'&&observed?.stage){
        const nextState=authWaitingState('auth',observed);
        if(active.authState?.state!==nextState)await setAuthState(run,nextState,{reason:observed.stage||'account',provider:'google'});
      }
    }
    const human = scoped ? null : await driver.humanState();
    const match = scoped || (target ? await driver.find(target, {allowHiddenFile: true}) : null);
    if (!human && match?.context && (!['findasaas=new-listing','shipgrowth=session','noonlaunch=session'].includes(target)||scoped)) stable++; else stable = 0;
    if (stable >= 2) {
      const googleActions=active?.googleActions||[];
      if(reason==='auth'&&googleActions.some(key=>key.endsWith(':account'))&&!googleActions.some(key=>key.endsWith(':continue'))&&!active.googleContinueSkipped){
        active.googleContinueSkipped=true;
        await event(run.id,'info',stepIndex,'Google returned to the platform without showing the optional Continue screen; that recorded continuation was skipped.',{handledBy:'google-optional-continue-skipped'});
        await checkpoint({googleContinueSkipped:true});
      }
      await controlServer(run.id, 'resume');
      await event(run.id, 'started', stepIndex, 'The next recorded site target is available; continuing after the website step.', {reason});
      await checkpoint({automaticResume: false, reason: null});
      if (active) active.waitingFor = null;
      return match;
    }
    if (Date.now() - lastHeartbeat > 15000) await heartbeat();
    await delay(policy.observationIntervalMs);
  }
  if(reason==='auth')await setAuthState(run,'AUTH_TIMEOUT',{reason:'timeout',provider:run.signin?.method||null});
  throw new RunnerError('The website still needs your attention. Resume the saved run after completing the site step.', 'HUMAN_TIMEOUT', {reason});
}

async function tryEmailSignin(run, index, {strict=false}={}) {
  const signin = run.signin || {};
  if (signin.alreadyLoggedIn || signin.method !== 'email-password' || active?.signinAttempted) return false;
  const step=run.steps[index],ready=step?.authAfterTarget||run.platformAuth?.selectors?.ready||step?.auth?.ready;
  const session=await inspectBeforeAuthentication(run,step,ready);
  if(session.status==='authenticated'){await continueWithExistingSession(run,index,ready,session);return false;}
  if(session.status==='uncertain')throw uncertainAuthError();
  const selectors=run.platformAuth?.selectors||{};
  const form = await driver.inspectLogin(signin.mode==='signup',selectors);
  // Fetch only after the trusted helper finds one visible form on the recording origin.
  // Plaintext stays in this worker's memory and is not saved in extension storage or run state.
  if (!form.unambiguous) {active.signinNeedsManual=Boolean(form.found);return false;}
  active.signinAttempted = true;
  await checkpoint({signinAttempted: true});
  let password = '';
  try {
    const request=await createCredentialRequest();
    const envelope=await api(`/api/runs/${encodeURIComponent(run.id)}/credentials/consume`,{method:'POST',body:{publicKey:request.publicKey}});
    password=await openCredentialEnvelope(envelope,request.privateKey);
    if (!password) return false;
    await event(run.id, 'info', index, 'Filling the website’s visible email/password sign-in form and clicking its Sign in button once.', {handledBy:'email-password', sourceLine:run.steps[index]?.line});
    await driver.signIn(form, signin.email || '', password, signin.mode==='signup',selectors);
    return true;
  } catch {
    if(strict)throw new RunnerError('The website account form or temporary credential could not be used.', 'ACCOUNT_FORM_FAILED');
    // Transport errors can contain request fragments. Never store those for
    // a credential operation; recovery is manual and does not repeat login.
    await event(run.id, 'info', index, 'Automatic website sign-in could not be confirmed. Complete sign-in on the opened website; the password will not be retried.', {handledBy:'manual-signin'}).catch(() => {});
    return false;
  } finally { password = ''; }
}

async function verifySiteIdentity(run,tabId,target){
  const signin=run.signin||{};
  if(!signin.email)return;
  const emails=await driver.siteIdentity(tabId),selected=String(signin.email).trim().toLowerCase();
  if(emails.length&&!emails.includes(selected))throw new RunnerError('The website shows a different signed-in account. Switch to the selected account in the website tab, then resume.','PAUSED',{reason:'auth',target});
}

async function managedAuth(run,index) {
  const step=run.steps[index],profile=run.platformAuth,selectors=profile?.selectors||{},signin=run.signin||{};
  const authStartedAt=Date.now();
  const recordedGoogleStep=step.op==='auth'&&step.auth===true&&/yDmH0d|accounts\.google\.com/i.test(step.target||'');
  const auth=step.auth?{...step.auth}:profile?{}:recordedGoogleStep||step.authEntry||step.authBlockId||signin.method==='email-password'?{}:null;
  if(auth&&profile)Object.assign(auth,{probe:profile.loginUrl||auth.probe,signup:profile.signupUrl||auth.signup,ready:selectors.ready||auth.ready,openLogin:selectors.openLogin||auth.openLogin,google:selectors.google||auth.google});
  const ready=step.authAfterTarget || auth?.ready;
  const mode=signin.mode || (signin.alreadyLoggedIn?'session':signin.firstTime?'signup':signin.method==='existing'?'session':'login');
  const preferred=driver.primaryOrigin==='https://noonlaunch.com'?['noonlaunch=product-website']:[];
  const findAuthenticatedTarget=()=>findAuthenticatedSiteTarget(driver,ready,preferred,authTargetsFor(run,step));
  if(['AUTH_INITIALIZING','AUTH_TIMEOUT','AUTH_FAILED'].includes(active.authState?.state)||!active.authState)await setAuthState(run,'AUTH_CHECKING_SESSION',{reason:'session'});
  const googleInitiallyOpen=signin.method==='google'&&await driver.hasGoogleTab();
  let session=googleInitiallyOpen?{status:'logged-out',context:null,evidence:'google-provider-open'}:await inspectBeforeAuthentication(run,step,ready);
  if(session.status==='authenticated'){
    if(active.authState?.state==='AUTH_CHECKING_SESSION')await setAuthState(run,'AUTH_ALREADY_AUTHENTICATED',{reason:'session'});
    await continueWithExistingSession(run,index,ready,session);
    return;
  }
  if(session.status==='uncertain')throw uncertainAuthError();
  await ensureAuthRequired(run);
  if(active.authState?.state==='AUTH_CHECKING_SESSION')await setAuthState(run,'AUTH_REQUIRED',{reason:'session'});
  if(mode==='session')throw new RunnerError('This platform account requires an existing signed-in website session. Sign in on the platform tab, then resume.','SESSION_REQUIRED',{target:ready});
  if(!auth)throw new RunnerError('The protected submission page disappeared after authentication.','SESSION_UNCONFIRMED',{target:ready});
  const initialUrl=await driver.url();
  if(auth.initialProbe&&driver.allowed(initialUrl)&&new URL(initialUrl).pathname==='/'&&!active.googleActions?.length)await driver.go(auth.probe);
  const policy={...DEFAULT_AUTH_POLICY,...profile?.authenticationPolicy};
  const deadline=Date.now()+policy.loginInitiationTimeoutMs;
  let humanDeadline=null, paused=false, returning=false;
  const actions=active.googleActions ||= [];
  const remember=async key=>{actions.push(key);await checkpoint({googleActions:[...actions]});};
  const entry=step.authEntry&&step.target?step.target:(auth.google||'platform=google');
  while(Date.now()<(humanDeadline||deadline)) {
    checkStop();
    const googlePageOpen=signin.method==='google'&&await driver.hasGoogleTab();
    session=googlePageOpen?{status:'logged-out',context:null,evidence:'google-provider-open'}:await findAuthenticatedTarget();
    if(session.status==='authenticated'){
      await continueWithExistingSession(run,index,ready,session);
      if(paused){await controlServer(run.id,'resume');await event(run.id,'started',index,'Authentication verified on the submission page.');}
      return;
    }
    const human=googlePageOpen?{reason:'auth',url:GOOGLE_ORIGIN}:await driver.humanState();
    const url=await driver.url();
    const page=driver.allowed(url)?new URL(url):null;
    let google=googlePageOpen;try{google=google||new URL(human?.url||'').origin==='https://accounts.google.com';}catch{}
    if(session.status==='uncertain'&&!google){
      await delay(450);
      session=await findAuthenticatedTarget();
      if(session.status==='authenticated'){await continueWithExistingSession(run,index,ready,session);return;}
      // OAuth can return to the platform before React has restored its
      // protected dashboard. Give that verified Google flow a short settle
      // window so its redirect is not reported as a missing submission field.
      if(session.status==='uncertain'&&(active?.googleUsed||active?.signinAttempted)&&Date.now()-authStartedAt<policy.callbackSettleTimeoutMs)continue;
      if(session.status==='uncertain')throw uncertainAuthError();
    }
    let attention;
    if(google) {
      if(active.authState?.state==='AUTH_REQUIRED'||active.authState?.state==='AUTH_LOGIN_STARTED')await setAuthState(run,'AUTH_PROVIDER_DETECTED',{reason:'provider',provider:'google'});
      const googleState=await driver.googleStatus(signin.email).catch(()=>null);
      if(googleState?.stage)await setAuthState(run,authWaitingState('auth',googleState),{reason:googleState.stage,provider:'google'});
      if(mode==='session')throw new RunnerError('The selected mode requires an active website session.','SESSION_REQUIRED',{target:ready});
      if(!await tryGoogleSignin(run,index)) {
        const state=googleState||await driver.googleStatus(signin.email);
        if(state?.kind==='account')attention='Choose the configured account in the Google tab.';
        else if(state?.kind==='continue')attention='Review the Google access request in the Google tab.';
        else if(state?.kind==='manual'&&state.attention)attention=state.reason;
      }
    } else if(human?.reason==='verification'||human?.reason==='dialog') {
      attention=human.reason==='dialog'?'Handle the browser dialog in the run tab.':'Complete the website’s CAPTCHA or security verification in the run tab.';
    } else if(page) {
      const login=await driver.find(entry,{scroll:true});
      const authPath=/\/(?:login|sign-in|signup|sign-up|register|auth)(?:\/|$)/i.test(page.pathname);
      if(mode==='session'&&(authPath||login.context||human?.reason==='auth'))throw new RunnerError('The site requires sign-in. Choose Login required or Signup required and start again.','SESSION_REQUIRED',{target:ready});
      if(mode!=='session'){
        const dialogSignup=profile?.platformKey==='betterlaunch.co'&&Boolean(auth.openLogin);
        if(mode==='signup'&&auth.signup&&!dialogSignup&&!actions.includes('site-signup')){
          await setAuthState(run,'AUTH_LOGIN_STARTED',{reason:'provider',provider:signin.method||null});await remember('site-signup');await driver.go(auth.signup);continue;
        }
        if(signin.method==='email-password'){
          await tryEmailSignin(run,index,{strict:true});
          if(active.signinNeedsManual)attention='The website sign-in form is ambiguous. Complete sign-in on the website tab, then resume.';
        } else if(login.context&&!actions.includes('site-google')){
          await setAuthState(run,'AUTH_LOGIN_STARTED',{reason:'provider',provider:signin.method||null});
          await remember('site-google');
          await driver.click(login.context,entry,login.result);
        } else if(!login.context&&!authPath&&!actions.includes('site-google')&&auth.openLogin&&!actions.includes('site-login')){
          const trigger=await driver.find(auth.openLogin,{scroll:true});
          if(trigger.context){await setAuthState(run,'AUTH_LOGIN_STARTED',{reason:'provider',provider:signin.method||null});await remember('site-login');await driver.click(trigger.context,auth.openLogin,trigger.result);}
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
    await delay(policy.observationIntervalMs);
  }
  if(!paused)await setAuthState(run,'AUTH_TIMEOUT',{reason:'timeout',provider:signin.method||null});
  if(paused)throw new RunnerError('Verification is still pending in the run tab.','HUMAN_TIMEOUT',{reason:'auth',target:ready});
  throw new RunnerError('The website did not open the protected submission page or expose a supported account step.','SESSION_UNCONFIRMED',{target:ready});
}

async function authStep(run,index,step=run.steps[index]){
  await managedAuth(run,index);
  const block=run.authBlocks?.find(item=>item.id===step.authBlockId);
  const blockIds=new Set([...(block?.entryStepIds||[]),...(block?.authStepIds||[])]);
  const indices=run.steps.map((item,itemIndex)=>blockIds.has(item.id)?itemIndex:-1).filter(itemIndex=>itemIndex>=index).sort((a,b)=>a-b);
  const completedIndices=[index];
  for(const candidate of indices){
    if(candidate===index)continue;
    if(candidate!==completedIndices.at(-1)+1)break;
    completedIndices.push(candidate);
  }
  for(const stepIndex of completedIndices){
    const item=run.steps[stepIndex];
    await event(run.id,'step_started',stepIndex,`Authentication block step ${stepIndex+1} entered the shared auth engine.`,{sourceLine:item.line,op:'auth'});
    await event(run.id,'step_completed',stepIndex,active.authSkipMessagePending?'Existing platform session verified.':'Platform authentication verified by the shared auth engine.',{sourceLine:item.line,op:'auth',handledBy:'universal-auth-engine',authSkipped:Boolean(active.authSkipMessagePending),manual:false,dispatched:false});
    active.authSkipMessagePending=false;
    active.authObserved=true;
    await checkpoint({index:stepIndex+1,pending:false,reason:null,automaticResume:false,authObserved:true});
  }
}

async function prepare(run, index) {
  const step = run.steps[index];
  if (!step.target || ['goto', 'log', 'auth'].includes(step.op) || step.siteAction==='tiny-open-launch') return null;
  if(step.id==='betterlaunch-login-entry'&&driver.primaryOrigin.replace('://www.', '://')==='https://betterlaunch.co')return driver.waitBetterLaunchGoogleButton();
  if(step.siteAction==='betterlaunch-open-form'){
    const existing=await driver.find('betterlaunch=product-form');
    if(existing.context)return {betterLaunchFormAlreadyOpen:true};
  }
  if(['betterlaunch-logo-upload','betterlaunch-logo-dialog','betterlaunch-logo-confirm'].includes(step.siteAction)){
    const state=await driver.betterLaunchLogoState();
    if(!state.dialogVisible&&state.logoApplied)return {betterLaunchLogoApplied:true};
    // A retained FileList means the original upload assignment may already
    // have reached Chrome. Wait for its preview/confirmation instead of
    // assigning the same saved product logo again on retry.
    if(state.dialogVisible||state.files?.length)return {betterLaunchLogoPending:true};
  }
  if(step.siteAction==='tag-add') {
    const existing=await driver.findasaasState({mode:'findasaasGroupState',kind:'tag',value:valueForStep(step,run.values)});
    if(existing.result?.added&&existing.result?.empty)return {alreadyAddedTag:true};
  }
  const directreeStep9=driver.primaryOrigin.replace('www.','')==='https://directree.io'&&step.target==='xpath=/html/body/main/div/div[2]/div[6]/button/span';
  const timeout = step.op === 'wait' ? step.milliseconds || 30000 : step.timeout || (directreeStep9?120000:30000);
  try { return await driver.waitTarget(step.target, {timeout, allowHiddenFile: true,fallbackTargets:step.op==='setBoolean'?step.fallbackTargets:[]}); }
  catch (error) {
    if (error.code === 'HUMAN_REQUIRED') {
      if (error.details.reason === 'auth') {
        await tryEmailSignin(run, index);
      }
      await waitForHuman(run, index, step.target, error.details.reason);
      return driver.waitTarget(step.target, {timeout, allowHiddenFile: true,fallbackTargets:step.op==='setBoolean'?step.fallbackTargets:[]});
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
      step = stableSemanticStep(run,run.steps[index]);
      dispatched = false;
      if (!step) {
        const booleanSteps=run.steps.some(item=>item.op==='setBoolean');
        if(booleanSteps){
          const checked=await verifyBooleanFields(driver,run,{allowMissing:true,timeout:900});
          if(checked.missing&&!active.booleanPreSubmitVerified)throw new RunnerError('The saved pricing options could not be verified on the website. Review the free plan and free trial checkboxes before finishing.','VALUE_REJECTED');
        }
        const result = await driver.success(run.success);
        const receipt = await driver.receipt();
        const waitingForEmail = receipt.found && receipt.status === 'pending_verification';
        const betterLaunch=await driver.betterLaunchOutcome();
        if(betterLaunch&&['plan_selection_required','payment_required','product_created_draft','unknown'].includes(betterLaunch.outcome)){
          const labels={plan_selection_required:'BetterLaunch accepted the recorded steps and opened a plan-selection page. Choose a plan yourself, then recheck the outcome. LaunchHub will not select a paid plan.',payment_required:'BetterLaunch is requesting payment. Review the page yourself; LaunchHub will not authorize payment or repeat the submission.',product_created_draft:'BetterLaunch appears to have created a draft. Review the product in BetterLaunch before continuing.',unknown:'The recorded BetterLaunch steps finished, but the website outcome is unclear. Inspect BetterLaunch before retrying anything.'};
          const code=betterLaunch.outcome==='plan_selection_required'?'BETTERLAUNCH_PLAN_REQUIRED':betterLaunch.outcome==='payment_required'?'PAYMENT_REQUIRED':betterLaunch.outcome==='product_created_draft'?'BETTERLAUNCH_DRAFT_CREATED':'BETTERLAUNCH_OUTCOME_UNKNOWN';
          await event(runId,'paused',index,labels[betterLaunch.outcome],{code,reason:'needs_attention',outcome:betterLaunch.outcome,requiredAction:betterLaunch.requiredAction,url:betterLaunch.url});
          await checkpoint({runId,index,pending:false,reason:code,automaticResume:false});
          break;
        }
        if(betterLaunch?.outcome==='confirmed_failure'){
          await event(runId,'failed',index,'BetterLaunch showed a submission failure. Review the failure message and existing listing before trying again.',{code:'BETTERLAUNCH_CONFIRMED_FAILURE',reason:'needs_attention',outcome:betterLaunch.outcome,url:betterLaunch.url});
          await checkpoint({runId,index,pending:false,reason:'BETTERLAUNCH_CONFIRMED_FAILURE',automaticResume:false});
          break;
        }
        const kind = waitingForEmail ? 'pending_verification' : result.verified ? 'verified' : 'completed';
        await event(runId, kind, index,
          waitingForEmail ? 'The website accepted the submission but requires email verification before publication.'
            : result.verified ? 'All recorded steps completed and the configured success check matched.'
              : betterLaunch?.outcome==='submission_accepted'?'BetterLaunch accepted the product submission. Publication is not independently verified.'
                : run.events.some(e=>e.kind==='step_skipped')?'Recording ended with user-skipped steps. Publication has not been independently verified.':'All recorded steps completed. Publication has not been independently verified.',
          {...result,...(betterLaunch?{outcome:betterLaunch.outcome}:{}), ...(receipt.found ? {receiptType:receipt.receiptType,confirmationText:receipt.confirmationText} : {}),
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
      if(step.op==='auth'||step.authEntry||step.authBlockId||step.siteAction?.startsWith('platform-auth')||step.siteAction==='betterlaunch-login-entry'||['platform-login-entry','platform-google-entry'].includes(step.siteAction)){
        await authStep(run,index,step);continue;
      }
      const betterLaunchGoogleEntry=step.id==='betterlaunch-login-entry'&&driver.primaryOrigin.replace('://www.', '://')==='https://betterlaunch.co';
      const googleLoginEntry=betterLaunchGoogleEntry||step.siteAction==='directree-google-entry';
      if(googleLoginEntry){
        const googleAlreadyOpen=run.signin?.method==='google'&&(betterLaunchGoogleEntry?await driver.hasAssociatedGoogleTab(driver.platformTabId):await driver.hasGoogleTab());
        const loginTargets=[step.target,...(step.fallbackTargets||[])];
        const session=googleAlreadyOpen?{status:'uncertain',evidence:'job-associated-google-tab-open'}:await driver.inspectSiteAuthentication({loginTargets});
        if(googleAlreadyOpen||session.status==='authenticated'){
          await event(runId,'step_started',index,'The platform session is already open; the saved Google entry click was skipped.',{sourceLine:step.line,op:'click',target:step.target});
          await checkpoint({runId,index,pending:true,reason:null,automaticResume:false,op:'click'});
          await event(runId,'step_completed',index,'Google entry click was skipped because an existing platform session or run-owned Google tab was detected.',{sourceLine:step.line,op:'click',target:step.target,loginClickSkipped:true,handledBy:'shared-auth-precheck'});
          await checkpoint({index:index+1,pending:false,reason:null,automaticResume:false,op:null});
          continue;
        }
        // On BetterLaunch the visible, enabled CTA is itself an unambiguous
        // logged-out signal. Let the step-2 resolver prove it on the job tab;
        // an inconclusive session probe must not block that actual click.
        if(session.status==='uncertain'&&!betterLaunchGoogleEntry)throw uncertainAuthError();
      }
      const formOperation=['fill','select','type','upload','check','uncheck','setBoolean','chooseOptions','featureList'].includes(step.op);
      const authenticationRecording=step.authEntry||step.authBlockId||step.siteAction?.startsWith('platform-auth')||step.siteAction?.includes('login-entry')||step.siteAction?.includes('google-entry');
      const hasAuthentication=Boolean(run.platformAuth||run.authBlocks?.length||run.steps.some(item=>item.op==='auth'||item.authEntry||item.authBlockId||item.siteAction?.startsWith('platform-auth')));
      const skippedAuthentication=run.events?.some(item=>item.kind==='step_skipped'&&item.details?.op==='auth'&&item.index<index);
      if(skippedAuthentication&&hasAuthentication&&run.signin&&active.authState?.state!=='AUTH_SUCCESS'&&!authenticationRecording){
        await managedAuth(run,index);
        if(active.authState?.state!=='AUTH_SUCCESS')throw new RunnerError('Authentication must be verified before continuing after a skipped auth step.','AUTH_INCOMPLETE');
      }
      if(formOperation&&run.signin&&hasAuthentication&&!authenticationRecording&&active.authState?.state!=='AUTH_SUCCESS'){
        await managedAuth(run,index);
        if(active.authState?.state!=='AUTH_SUCCESS')throw new RunnerError('Authentication must be verified before website fields can be filled.','AUTH_INCOMPLETE');
      }
      if(step.siteAction&&['first-save','seo-open','final-save'].includes(step.siteAction))await driver.guardFindasaas(run,step);
      const found = await prepare(run, index);
      if (found?.authEntryHandled) continue;
      checkStop();
      const latest = await getRun(runId);
      if (latest.control === 'pause') throw new RunnerError('Run paused.', 'PAUSED');
      if (latest.status === 'cancelled' || latest.control === 'cancel') throw new RunnerError('Run cancelled.', 'CANCELLED');
      if (latest.cursor !== index) continue;
      if(['confirmed-submit','shipgrowth-publish'].includes(step.siteAction)&&run.steps.some(item=>item.op==='setBoolean')){
        await verifyBooleanFields(driver,run);
        active.booleanPreSubmitVerified=true;
        await checkpoint({booleanPreSubmitVerified:true});
      }
      await event(runId, 'step_started', index, `Running ${step.op} from source line ${step.line}.`,
        {sourceLine: step.line, op: step.op, target: step.target || null});
      await checkpoint({runId, index, pending: true, reason: null, automaticResume: false, op: step.op});
      dispatched = true;
      active.inFlight = true;
      const details = await driver.execute(step, value, found, asset=>fetchAsset(asset,run.id));
      checkStop();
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
    if(error.code==='STEP_SKIPPED'&&active?.runId===runId&&active.skipRequested&&latest&&latest.cursor>index){
      lastError=null;
      await checkpoint({runId,index:latest.cursor,pending:false,reason:null,automaticResume:false});
      return;
    }
    // The server may already have committed the action before its response was
    // lost. Reconcile from its cursor; never write a late failure over a newer
    // step and let the heartbeat restore the active run from that checkpoint.
    if(latest&&latest.cursor>index){
      lastError=null;
      await checkpoint({runId,index:latest.cursor,pending:false,reason:null,automaticResume:false});
      return;
    }
    const cursor = latest?.cursor ?? index;
    const pending = Boolean(dispatched && cursor <= index);
    let kind = ['PAUSED', 'HUMAN_TIMEOUT', 'REQUIRES_RESTART'].includes(error.code) ? 'paused' : error.code === 'CANCELLED' ? 'cancelled' : 'failed';
    if(active?.authState&&!isTerminalAuthState(active.authState.state)&&!['PAUSED','STEP_SKIPPED','REQUIRES_RESTART'].includes(error.code)){
      if(error.code==='CANCELLED')await setAuthState({id:runId},'AUTH_CANCELLED',{reason:'cancelled'}).catch(()=>{});
      else if(error.code!=='HUMAN_TIMEOUT')await setAuthState({id:runId},'AUTH_FAILED',{reason:'unknown',provider:latest?.signin?.method||null}).catch(()=>{});
    }
    if (latest?.status === 'cancelled') kind = 'cancelled';
    const message = kind === 'failed' && step ? `${latest?.recipeName||'Platform'}. Step ${cursor+1} failed after ${cursor} completed steps at ${error.details?.target||step.target||step.url||step.op} (source line ${step.line}). ${error.message}` : error.message;
    if((latest&&terminal.has(latest.status))||kind==='cancelled'||latest?.requiresRestart){
      lastError=null;
      await clearCheckpointForRun(runId);
    }else{
      lastError=message;
      await event(runId, kind, cursor, message, {sourceLine: step?.line, target: step?.target,
        op: step?.op, code: error.code || 'RUNNER_ERROR', uncertain: pending,
        completedCount:cursor,...(kind==='failed'&&step?{failedStepNumber:cursor+1}:{}),
        reason: error.code === 'HUMAN_TIMEOUT' ? error.details?.reason : kind === 'paused' ? 'user' : 'error',
        ...(error.details || {})}).catch(() => {});
      await checkpoint({runId, index: cursor, pending,reason:error.code||'RUNNER_ERROR',automaticResume:false});
    }
  } finally {
    const skipped=active?.runId===runId&&active.skipRequested;
    clearInterval(keepalive);
    await driver.detachAll();
    active = null;
    if(!skipped)await heartbeat({force:true});
  }
}

async function startRun(runId, {resumed = false,reserved = false} = {}) {
  await initialized;
  if (typeof runId !== 'string' || !runId) throw new Error('Choose a saved run first.');
  if(startingRunId){
    if(startingRunId===runId&&!reserved)return {runId,alreadyStarting:true};
    if(startingRunId!==runId||!reserved)throw new Error('A recording is already starting. Wait for its run tab.');
  }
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
  if(!reserved)startingRunId = runId;
  try {
    const run = await getRun(runId);
    assertRun(run);
    if (['completed', 'verified', 'pending_verification', 'cancelled','skipped'].includes(run.status)) throw new Error('This run has finished. Create a new run to submit different data.');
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
    await checkpoint({runId, index: run.cursor || 0, pending: false, automaticResume: false, reason: null, authState:same?.authState||run.authState,signinAttempted:Boolean(same?.signinAttempted),authObserved:Boolean(same?.authObserved),googleActions:[...(same?.googleActions||[])],googleUsed:Boolean(same?.googleUsed),googleContinueSkipped:Boolean(same?.googleContinueSkipped),booleanPreSubmitVerified:Boolean(same?.booleanPreSubmitVerified)});
    active = {runId, index: run.cursor || 0, pause: false, cancel: false, inFlight: false,authState:same?.authState||run.authState,signinAttempted:Boolean(same?.signinAttempted),authObserved:Boolean(same?.authObserved),googleActions:[...(same?.googleActions||[])],googleUsed:Boolean(same?.googleUsed),googleContinueSkipped:Boolean(same?.googleContinueSkipped),booleanPreSubmitVerified:Boolean(same?.booleanPreSubmitVerified)};
    lastError = null;
    await event(runId, 'started', run.cursor || 0, 'Chrome runner connected to the saved recording.', {version: VERSION});
    await heartbeat({force:true});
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
  if (typeof sender.url === 'string' && sender.url.startsWith(chrome.runtime.getURL(''))) return true;
  if (!sender.tab) return Boolean(sender.url?.startsWith(chrome.runtime.getURL('')));
  try {
    const u = new URL(sender.url || sender.tab.url);
    if (!authorizedDashboardOrigin(u.origin)) return false;
    // STATUS is read-only and must remain available before a saved connection
    // exists so the dashboard can detect disconnection and start CONNECT.
    return ['CONNECT_KEY','CONNECT','STATUS'].includes(message.type) || Boolean(config);
  } catch { return false; }
}

async function handleMessage(message, sender) {
  await initialized;
  if (!senderAllowed(sender, message)) throw new Error('Only the connected local dashboard or extension panel can control this runner.');
  if (message.type === 'CONNECT') {
    if (!authorizedDashboardOrigin(message.baseUrl) || typeof message.encryptedToken !== 'string' || !pendingConnectionKey || pendingConnectionKey.expiresAt<Date.now()) throw new Error('Invalid or expired secure extension session.');
    if (sender.tab && canonicalLocalServer(new URL(sender.url || sender.tab.url).origin) !== canonicalLocalServer(message.baseUrl)) throw new Error('The dashboard origin does not match the server.');
    let token='';
    try{token=await openSealedValue(message.encryptedToken,pendingConnectionKey.privateKey);}finally{pendingConnectionKey=null;}
    if(token.length<16)throw new Error('Invalid local server connection.');
    let connection;
    try{connection=JSON.parse(token);}catch{}
    if(!connection||typeof connection!=='object')connection={token};
    if(typeof connection.token!=='string'||connection.token.length<16)throw new Error('Invalid local server connection.');
    const runnerId=connection.runnerId||config?.runnerId||'',userId=connection.userId||config?.userId||cachedUser?.id||null;
    if(active&&(config?.baseUrl!==canonicalLocalServer(message.baseUrl)||config?.runnerId!==runnerId||config?.userId&&userId&&config.userId!==userId))throw new Error('Pause or finish the active submission before changing its server or account.');
    const refreshToken=connection.refreshToken||(runnerId&&runnerId===config?.runnerId?config.refreshToken||'':'');
    if(cachedUser?.id&&userId&&cachedUser.id!==userId){cachedUser=null;await chrome.storage.local.remove(USER_KEY);}
    config=connectionFor(message.baseUrl,connection.token,refreshToken,runnerId,connection.expiresAt||null,userId);token='';
    await saveConnection(chrome.storage.local,config);
    await reconcileCheckpointIdentity(userId,runnerId);
    await heartbeat({force:true});
    if (!connected) throw new Error('The extension could not authenticate to the local server. Refresh the dashboard.');
    dispatchLog('extension_connection_updated',{backendOrigin:config.baseUrl,userId:config.userId||cachedUser?.id||null,workspaceId:config.userId||cachedUser?.id||null,runnerId:config.runnerId||null});
    return {ok: true, version: VERSION, connected: true,baseUrl:config.baseUrl,userId:config.userId||cachedUser?.id||null,runnerId:config.runnerId||null};
  }
  if(message.type==='EXTENSION_LOGIN'){
    if(sender.tab&&!(typeof sender.url==='string'&&sender.url.startsWith(chrome.runtime.getURL(''))))throw new Error('Use the LaunchHub extension panel to sign in.');
    if(active)throw new Error('Pause or finish the active submission before changing the extension account.');
    const requestedBase=isLocalServer(message.baseUrl)?message.baseUrl:(isLocalServer(config?.baseUrl)?config.baseUrl:'http://127.0.0.1:3000');
    const baseUrl=canonicalLocalServer(requestedBase)||'http://127.0.0.1:3000';
    if(typeof message.email!=='string'||typeof message.password!=='string')throw new Error('Enter your email and password.');
    const email=message.email;
    let password=message.password,requestBody='';
    message.password='';
    try{
      requestBody=JSON.stringify({email,password});password='';
      const response=await fetch(`${baseUrl}/api/auth/extension/login`,{method:'POST',headers:{'X-LaunchHub':'1','Content-Type':'application/json'},body:requestBody,credentials:'omit',redirect:'error'});
      requestBody='';
      var body=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(body.error||'LaunchHub sign-in failed.');
    }finally{password='';requestBody='';message.password='';}
    if(typeof body.token!=='string'||body.token.length<32||typeof body.refreshToken!=='string'||typeof body.runnerId!=='string')throw new Error('LaunchHub returned an invalid extension session.');
    await discardMismatchedCheckpoint(body.user?.id||null,body.runnerId);
    config=connectionFor(baseUrl,body.token,body.refreshToken,body.runnerId,body.expiresAt,body.user?.id||null);cachedUser=body.user||null;
    await saveConnection(chrome.storage.local,config);
    if(cachedUser)await chrome.storage.local.set({[USER_KEY]:cachedUser});
    await heartbeat({force:true});
    if(!config?.token)throw new Error('The session could not be verified. Sign in again to reconnect Chrome.');
    return {ok:true,authenticated:true,version:VERSION,user:cachedUser,connected};
  }
  if(message.type==='EXTENSION_LOGOUT'){
    if(active)throw new Error('Pause or finish the active submission before logging out.');
    if(config?.token)await api('/api/auth/extension/logout',{method:'POST',body:{}}).catch(()=>{});
    await clearConnection(chrome.storage.local);await chrome.storage.local.remove(USER_KEY);cachedUser=null;config=connectionFor(config?.baseUrl||'http://127.0.0.1:3000','');connected=false;lastError=null;
    return {ok:true,version:VERSION};
  }
  if(message.type==='CONNECT_KEY'){
    if(!sender.tab)throw new Error('Open the LaunchHub dashboard before connecting Chrome.');
    pendingConnectionKey=await createCredentialRequest();
    const response={ok:true,publicKey:pendingConnectionKey.publicKey};
    pendingConnectionKey={...pendingConnectionKey,expiresAt:Date.now()+30_000};
    return response;
  }
  if (message.type === 'CONTROL') {
    if (!['pause', 'cancel', 'resume'].includes(message.action)) throw new Error('Unknown run control.');
    if (!message.serverApplied) await controlServer(message.runId, message.action, message.resolution,message.expectedIndex);
    if(message.action==='resume'&&message.resolution==='skip'){
      const executing=active?.runId===message.runId?active:null;
      if(executing&&executing.index<=message.expectedIndex){
        executing.skipRequested=true;lastError=null;
        if(executing.promise)await executing.promise;
      }
      if(active?.runId===message.runId)return {ok:true,version:VERSION,alreadyRunning:true};
      const latest=await getRun(message.runId);
      if(!terminal.has(latest.status)&&latest.cursor>message.expectedIndex){
        lastError=null;
        return {ok:true,version:VERSION,...await startRun(message.runId,{resumed:true})};
      }
      return {ok:true,version:VERSION};
    }
    if (active?.runId === message.runId) {
      const executing=active;
      if (message.action === 'cancel') {executing.cancel=true;lastError=null;if(executing.promise)await executing.promise;}
      if (message.action === 'pause') {executing.pause=true;if(executing.promise)await executing.promise;}
      if (message.action === 'resume') {executing.pause=false;executing.cancel=false;lastError=null;}
      return {ok: true, version: VERSION};
    }
    if(message.action==='cancel'){await clearCheckpointForRun(message.runId);lastError=null;}
    if (message.action === 'resume') {
      lastError=null;
      return {ok: true, version: VERSION, ...await startRun(message.runId, {resumed: true})};
    }
    return {ok: true, version: VERSION};
  }
  if (message.type === 'STATUS') {
    return {ok: true, version: VERSION, connected, baseUrl: config?.baseUrl || 'http://127.0.0.1:3000',userId:config?.userId||cachedUser?.id||null,runnerId:config?.runnerId||null,
      active: active ? {runId: active.runId, index: active.index, waitingFor: active.waitingFor} : null, lastError};
  }
  if (message.type === 'GET_EXTENSION_STATUS') {
    if(!config?.token)return {ok:true,authenticated:false,connected:false,baseUrl:config?.baseUrl||'http://127.0.0.1:3000',version:VERSION};
    if(Date.now()-lastHeartbeat>15000)await heartbeat();
    try{
      const status=await api('/api/extension/status');
      cachedUser=status.user||cachedUser;
      if(cachedUser)await chrome.storage.local.set({[USER_KEY]:cachedUser});
      dispatchLog('extension_status_response',{backendOrigin:config.baseUrl,userId:status.scope?.userId||cachedUser?.id||null,workspaceId:status.scope?.workspaceId||cachedUser?.id||null,runnerId:status.scope?.runnerId||config.runnerId||null,pendingJobCount:status.dispatchDiagnostics?.pendingJobCount??status.jobs?.filter(job=>job.status==='queued').length??0,eligibleJobCount:status.dispatchDiagnostics?.eligibleJobCount??null,excludedJobs:status.dispatchDiagnostics?.excludedJobs||[],activeJobIds:(status.jobs||[]).filter(job=>['active','dispatching'].includes(job.status)).map(job=>job.id),activeRunId:status.activeRun?.id||null});
      return {ok:true,authenticated:true,user:cachedUser,status,version:VERSION,connected,baseUrl:config.baseUrl,
        active:active?{runId:active.runId,index:active.index,waitingFor:active.waitingFor}:null,lastError};
    }catch(error){
      if(!config?.token)return {ok:true,authenticated:false,connected:false,baseUrl:config?.baseUrl||'http://127.0.0.1:3000',version:VERSION,error:error.message};
      throw error;
    }
  }
  if(message.type==='QUEUE_WAKE'){
    let status=await heartbeat({force:true});
    // A terminal run can finish between the dashboard queue write and the
    // extension wake. Retry briefly only when the server confirms runnable
    // queued work; server-side claims are atomic, so duplicate wakes are safe.
    for(let attempt=0;attempt<2&&status?.queuePending&&!active&&!startingRunId;attempt++){
      await delay(250);
      status=await heartbeat();
    }
    if(status)lastError=null;
    dispatchLog('queue_wake_result',{serverRunId:status?.run?.id||null,localActiveRunId:active?.runId||null,startingRunId,queuePending:Boolean(status?.queuePending),connected});
    return {ok:true,version:VERSION,connected,runId:status?.run?.id||null,queuePending:Boolean(status?.queuePending)};
  }
  if(message.type==='RUNNER_CATALOG')return {ok:true,...await api('/api/runner/catalog')};
  if(message.type==='RUNNER_VALIDATE')return {ok:true,validation:await api('/api/runner/validate',{method:'POST',body:message.input||{}})};
  if(message.type==='RUNNER_JOB_CONTROL'){
    if(!['cancel','skip-platform'].includes(message.action)||typeof message.jobId!=='string')throw new Error('Choose a valid queue action.');
    const result=await api(`/api/runner/jobs/${encodeURIComponent(message.jobId)}/${message.action}`,{method:'POST',body:{}});
    const executing=result.runId&&active?.runId===result.runId?active:null;
    if(executing){executing.cancel=true;if(executing.promise)await executing.promise;}
    else if(result.runId)await clearCheckpointForRun(result.runId);
    lastError=null;
    await heartbeat({force:true});
    return {ok:true,...result};
  }
  if(message.type==='RUNNER_SUBMIT'){
    if(submitInFlight)return await submitInFlight;
    const input={...(message.input||{})},keyBytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(input)))),key=[...keyBytes].map(value=>value.toString(16).padStart(2,'0')).join('');
    submitInFlight=(async()=>{
      const saved=(await chrome.storage.local.get(PENDING_SUBMIT_KEY))[PENDING_SUBMIT_KEY];
      const requestId=saved?.key===key&&typeof saved.requestId==='string'?saved.requestId:crypto.randomUUID();
      await chrome.storage.local.set({[PENDING_SUBMIT_KEY]:{key,requestId}});
      input.requestId=requestId;
      const result=await api('/api/runner/submit',{method:'POST',body:input});
      await chrome.storage.local.remove(PENDING_SUBMIT_KEY);
      if(result.run)await startRun(result.run.id);
      return {ok:true,...result,accepted:true,started:Boolean(result.run)};
    })();
    try{return await submitInFlight;}finally{submitInFlight=null;}
  }
  if (message.type === 'OPEN_DASHBOARD') {
    const url = config?.baseUrl || 'http://127.0.0.1:3000';
    const tabs = (await chrome.tabs.query({})).filter(tab => {try {return new URL(tab.url).origin === url;}catch{return false;}});
    if (tabs.length) await chrome.tabs.update(tabs[0].id, {active: true});
    else await chrome.tabs.create({url});
    return {ok: true};
  }
  if(message.type==='OPEN_SIGNUP'){
    const url=`${config?.baseUrl||'http://127.0.0.1:3000'}/signup`;
    await chrome.tabs.create({url});return {ok:true};
  }
  if (message.type === 'OPEN_QUEUE') {
    const url = `${config?.baseUrl || 'http://127.0.0.1:3000'}/queue`;
    const origin = new URL(url).origin;
    const tabs = (await chrome.tabs.query({})).filter(tab => {try {return new URL(tab.url).origin===origin&&new URL(tab.url).pathname==='/queue';}catch{return false;}});
    if (tabs.length) await chrome.tabs.update(tabs[0].id, {active: true});
    else await chrome.tabs.create({url});
    return {ok: true};
  }
  if(message.type==='OPEN_RUN'){
    if(typeof message.runId!=='string'||!message.runId)throw new Error('Choose a saved submission first.');
    const url=`${config?.baseUrl||'http://127.0.0.1:3000'}/runs/${encodeURIComponent(message.runId)}`;
    const origin=new URL(url).origin;
    const tabs=(await chrome.tabs.query({})).filter(tab=>{try{return new URL(tab.url).origin===origin&&new URL(tab.url).pathname===`/runs/${encodeURIComponent(message.runId)}`;}catch{return false;}});
    if(tabs.length)await chrome.tabs.update(tabs[0].id,{active:true});else await chrome.tabs.create({url});
    return {ok:true};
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
  handleMessage(message, sender).then(respond).catch(error=>{dispatchLog('extension_message_error',{messageType:message?.type||null,reason:error?.message||'message_failed',localActiveRunId:active?.runId||null,startingRunId});respond({ok:false,error:error.message,status:error.status||null,details:error.details||null});});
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
  if(config?.token)await reconcileCheckpointIdentity(config.userId||cachedUser?.id||null,config.runnerId||null);
  const recovered=(await chrome.storage.local.get(CHECKPOINT_KEY))[CHECKPOINT_KEY];
  if(config?.token&&recovered?.runId){
    const run=await getRun(recovered.runId).catch(()=>null);
    if(run?.requiresRestart||run&&['completed','verified','pending_verification','cancelled','skipped'].includes(run.status)){
      await clearCheckpointForRun(recovered.runId);
    }
    else if(run&&!['completed','verified','pending_verification','cancelled','skipped'].includes(run.status)){
      if(run.cursor>recovered.index)await checkpoint({...recovered,pending:false,index:run.cursor});
      if(run.status==='running'||run.activeStep)await event(run.id,'paused',run.cursor,'Chrome restarted. Inspect the website and current step before resuming.',{reason:'restart',uncertain:Boolean(run.activeStep||recovered.pending)}).catch(()=>{});
    }
    startupRunId=null;
  }
  await heartbeat();
});
