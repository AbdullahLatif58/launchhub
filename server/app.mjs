import {patchFourSites} from './platforms/adapters/sites/four-fixes.mjs';
import {patchLateSites} from './platforms/adapters/sites/late-fixes.mjs';
import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { Store } from './store.mjs';
import {PrismaWorkspaceDatabase} from './workspace/prisma-database.mjs';
import {isPostgresConfigured} from './db/prisma.mjs';
import {PlatformWorkflowService, controlWorkflow} from './platforms/workflows/service.mjs';
import {analyzePlatformRequirements} from './platforms/requirements/analyzer.mjs';
import {UseCaseService} from './use-cases/service.mjs';
import {createPlatformAdapter} from './platforms/adapters/registry.mjs';
import {getPrisma} from './db/prisma.mjs';
import {publicDatabaseError} from './db/errors.mjs';
import {PlatformAccountService} from './platforms/auth/accounts.mjs';
import {isSyntheticPlatformRecipe} from './platforms/is-synthetic.mjs';
import {encryptCredentialForExtension} from './platforms/auth/credential-transport.mjs';
import {platformAuthConfiguration,createPlatformAuthAdapter,platformKeyForRecipe} from './platforms/auth/platform-adapters.mjs';
import {applyAuthTransition,initialAuthState,isTerminalAuthState} from '../extension/src/auth/state-machine.js';
import {createAppSession,currentUser,createExtensionToken,createExtensionHandoff,refreshExtensionToken,extensionUser,touchExtensionRunner,revokeAppSession,revokeExtensionToken,SESSION_COOKIE,setCookie,clearCookie} from './auth/sessions.mjs';
import {hashPassword,verifyPassword,validateCredentials,validateSignupInput,validateUsername} from './auth/passwords.mjs';
import {startGoogleAuth,finishGoogleAuth} from './auth/google-oauth.mjs';
import { fieldMetadata, mappingKey, mapProduct, productFieldCatalog } from './workspace/fields.mjs';
import { resolveAssetReference, hasAssetReference } from './workspace/assets.mjs';
import { compileRecording } from './src/shared/recording.js';
import { expandRecordedRepeats } from './recordings/repeaters.mjs';
import { normalizeSignin, temporaryCredentials } from './signin.mjs';
import { configureAIPulse, configureFindASaaS, configureFindasaasSession, configureCurateclick, fixAIPulsePricing, fixAIPulseSteps15to18, validPrice } from './platforms/adapters/site-updates.mjs';

import {patchCurateclick,patchCurateclickFinal,normalizeCurateTags} from './platforms/adapters/sites/curateclick.mjs';
import {configureNoonlaunch,patchNoonlaunchSession} from './platforms/adapters/sites/noonlaunch.mjs';
import {configureShipgrowth,patchShipgrowthAuth} from './platforms/adapters/sites/shipgrowth.mjs';
import {patchFindasaas,patchFindasaasSubmission} from './platforms/adapters/sites/findasaas.mjs';

import {submissionPlatforms,configureSubmissionPlatform,fixBetterLaunchWorkflow,fixBetterLaunchWorkflowV224,stripBetterLaunchOriginalSubmit} from './platforms/adapters/sites/submission-platforms.mjs';
import {fixBetterLaunchFinalAction,fixDirectreeSharedGoogleAuth,fixFindasaasAuthRecovery,configureCurateclickFreeSlots,fixOpenHuntsSubmission,fixSubmissionExecutionV1,fixTryLaunchActionSelectors,fixGoogleExecutionSequenceV1,fixBetterLaunchGoogleEntryV2,fixDirectreeStep2ClickV2} from './platforms/adapters/sites/targeted-workflow-fixes.mjs';
import {syncRecordingToPrisma,syncRevisionToPrisma} from './recordings/prisma-recordings.mjs';

export const VERSION = '2.1.0';
const COMPILER_VERSION = 2;
// Next compiles route modules into .next; resolve project files from the running project.
export const ROOT = existsSync(join(process.cwd(),'recordings','archive','source.uiv.txt')) ? process.cwd() : resolve(dirname(fileURLToPath(import.meta.url)), '..');
const now = () => new Date().toISOString();
const copy = value => structuredClone(value);
function canonicalLocalOrigin(value){
  try{
    const url=new URL(value);
    if(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))return `http://127.0.0.1:${url.port||'80'}`;
    return url.origin;
  }catch{return String(value||'');}
}
const terminal = new Set(['completed', 'verified', 'pending_verification', 'cancelled', 'skipped']);
const eventKinds = new Set(['started','step_started','step_completed','paused','failed','completed','verified','pending_verification','cancelled','info']);
const media = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.ico':'image/x-icon', '.json':'application/json; charset=utf-8', '.txt':'text/plain; charset=utf-8' };
const httpError = (status, message, details) => Object.assign(new Error(message), { status, details });
function check(condition, status, message, details) { if (!condition) throw httpError(status, message, details); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function safeText(value, limit = 2000) { return typeof value === 'string' ? value.slice(0, limit) : ''; }
function tokenMatches(value, expected) {
  const a = Buffer.from(value || ''), b = Buffer.from(expected || '');
  return a.length === b.length && timingSafeEqual(a, b);
}
function cleanDetails(details) {
  if (!object(details)) return undefined;
  // Restrict diagnostic payloads; never echo supplied form values, tokens or file bytes.
  const result = {};
  for (const key of ['reason','target','operation','evidence','title','note','selector','result','fileCount','handledBy','pending','sourceLine','op','manual','authSkipped','authSkippedVerified','authStepId','valueVerified','uncertain','dispatched','uploadAssigned','uploadPersistenceVerified','inputReplaced','code','targetLabel','transport','nextTarget','automaticResume','tabIndex','selectedRecordedTab','lastSelectionTarget','lastSelectionLabel','lastSelectionVerified','nativePickerClosed','selectionVerified','recordedOption','selectionObserved','optionMenuClosed','completedCount','failedStepNumber','screenshot','confirmationText','receiptType','firstSaveRejected','outcome','requiredAction','googleEmail','logoPreviewVerified','confirmationDialogReady','logoApplied','logoValidationClear','logoChecklistChecked','confirmationVerified','alreadyApplied','alreadyPending','requestedWhileActive','mayHavePartiallyCompleted','freeSlotsAvailable','scheduledWeek']) {
    const value = details[key];
    if (typeof value === 'string') result[key] = value.slice(0, key === 'screenshot' ? 2_000_000 : 4000);
    else if (typeof value === 'number' || typeof value === 'boolean') result[key] = value;
  }
  return result;
}
async function bodyJson(req, limit = 2_000_000) {
  check((req.headers['content-type'] || '').startsWith('application/json'), 415, 'Use application/json.');
  let size = 0; const parts = [];
  for await (const part of req) {
    size += part.length;
    check(size <= limit, 413, 'Request is too large.');
    parts.push(part);
  }
  try { const body = JSON.parse(Buffer.concat(parts).toString('utf8')); check(object(body),400,'Expected a JSON object.'); return body; }
  catch (error) { if (error.status) throw error; throw httpError(400, 'Invalid JSON.'); }
}
function json(res, value, status = 200) {
  res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' });
  res.end(JSON.stringify(value));
}
function getRecipe(data, id, includeArchived = false) {
  const recipe = data.recipes[id];
  check(recipe && (includeArchived || !recipe.archived),404,'Recording not found.');
  return recipe;
}
function getRun(data, id) { const run = data.runs[id]; check(run,404,'Run not found.'); return run; }
function recipeSummary(recipe) {
  return { id:recipe.id, name:recipe.name, origin:recipe.origin, startUrl:recipe.startUrl, stepCount:recipe.steps.length, fieldCount:recipe.fields.length, revision:recipe.revision, freeSlots:recipe.freeSlots||null,freeSlotsMessage:recipe.freeSlotsMessage||null,createdAt:recipe.createdAt, updatedAt:recipe.updatedAt };
}
function isLaunchLlamaCatalogEntry(recipe) {
  return recipe.submissionPlatform === true &&
    new URL(recipe.origin).hostname.replace(/^www\./,'') === 'tools.launchllama.co';
}
function activePlatformCatalog(data){
  const latest=new Map();
  for(const recipe of Object.values(data.recipes))if(!recipe.archived&&!isLaunchLlamaCatalogEntry(recipe)&&!isSyntheticPlatformRecipe(recipe))latest.set(platformKeyForRecipe(recipe),recipe);
  return [...latest.entries()].filter(([key])=>key).map(([platformKey,recipe])=>{
    const config=platformAuthConfiguration(recipe);
    return {id:recipe.id,platformKey,name:recipe.name,origin:recipe.origin,authModes:['session',...config.supportedMethods],loginUrl:config.loginUrl,signupUrl:config.signupUrl};
  }).sort((a,b)=>a.name.localeCompare(b.name));
}
function currentStep(run) {
  const step=run.steps[run.cursor];
  return step ? {number:run.cursor+1,action:step.op} : null;
}
function newestRunFirst(a,b) {
  const timestamp=run=>String(run.createdAt||run.updatedAt||run.startedAt||'');
  return timestamp(b).localeCompare(timestamp(a));
}
function clientExecutionMessage(value){
  const message=safeText(value,900);
  if(/xpath|css=|id=|text=|selector|locator|source\s+line|no element|stack trace|execution context|protocol error|uncaught exception/i.test(message))return 'We could not find a required field on the website. Review the open tab and your product details.';
  if(/timeout|timed out|navigation failed|net::err_/i.test(message))return 'The website did not respond in time. Check the open tab, then resume when it is ready.';
  return message;
}
function clientQueueError(value){
  if(!value)return null;
  const message=safeText(value,900);
  if(/xpath|css=|id=|text=|selector|locator|source\s+line|no element|stack trace|execution context|protocol error|uncaught exception/i.test(message))return 'A required website field could not be found. Review the open website tab and your saved product details.';
  if(/prisma|database|postgres|sql error|internal server|\b500\b/i.test(message))return 'LaunchHub could not finish this step because of a temporary service problem. Refresh the queue and retry when the service is available.';
  return message;
}
function clientError(run) {
  if(!run.lastError)return null;
  if(run.requiresRestart)return 'Start a new submission to use the updated platform configuration.';
  const event=run.events.at(-1);
  if(event?.kind==='paused'&&/^BETTERLAUNCH_|^PAYMENT_REQUIRED$/.test(event.details?.code||''))return clientExecutionMessage(event.message);
  if(event&&['failed','paused'].includes(event.kind)&&(run.steps[run.cursor]?.phase||run.steps[run.cursor]?.siteAction?.startsWith('platform-auth')||['auth','verification','dialog'].includes(run.pauseReason)))return clientExecutionMessage(event.message);
  if(event?.kind==='failed'&&event.details?.failedStepNumber)return clientExecutionMessage(event.message);
  if(run.pauseReason==='auth'||run.pauseReason==='credentials')return 'Website sign-in needs attention in the opened tab.';
  if(run.events.at(-1)?.details?.code==='NO_FREE_SLOT')return 'No available free slot could be verified. Check the queue before retrying.';
  if(run.cursor>=run.steps.length)return 'The final result needs to be checked on the website.';
  return `Step ${run.cursor+1} could not finish. Open the website tab to check its state.`;
}
function canSkip(run) {
  const step=run.steps[run.cursor];
  return !!step&&!run.requiresRestart&&['ready','running','paused','failed'].includes(run.status)&&
    (!run.activeStep||run.activeStep.index===run.cursor)&&
    !['PAYMENT_REQUIRED','SUBMISSION_UNCERTAIN'].includes(run.events.at(-1)?.details?.code);
}
function runSummary(run) {
  const signin=run.signin?{mode:run.signin.mode,alreadyLoggedIn:run.signin.alreadyLoggedIn,method:run.signin.method,email:''}:null;
  return { skippedCount:run.events.filter(e=>e.kind==='step_skipped').length,canSkip:canSkip(run), id:run.id, recipeId:run.recipeId, recipeName:run.recipeName, status:run.status, cursor:run.cursor, totalSteps:run.steps.length, stepCount:run.steps.length, currentStep:currentStep(run), createdAt:run.createdAt, updatedAt:run.updatedAt, lastError:clientError(run), activeStep:run.activeStep?{index:run.activeStep.index,startedAt:run.activeStep.startedAt}:null, pendingIndex:run.activeStep?.index, pauseReason:run.pauseReason, control:run.control, tabId:run.tabId, resultUrl:run.resultUrl,confirmationText:run.confirmationText||null,signin,authState:run.authState||null,requiresRestart:!!run.requiresRestart };
}
function clientRecipe(recipe) {
  return {...recipeSummary(recipe),formProfile:recipe.formProfile||null,layout:recipe.layout||(recipe.formProfile==='aipulse-v140'?'single':'grid'),signinRequired:recipe.signinRequired!==false,signinMethods:recipe.signinMethods,fields:recipe.fields.map(f=>{const {id,label,type,required,multiple,maxItems,maxFileBytes,allowBlankRows,mustAccept,help,fixedValue,defaultValue,widget,options,visibleWhen,transform,validation}=f;return {id,label,type,required,multiple,maxItems,maxFileBytes,allowBlankRows,mustAccept,help,fixedValue,defaultValue,widget,options,visibleWhen,transform,validation,productKey:mappingKey(f,recipe)}}),savedValues:copy(recipe.savedValues),valuesSavedAt:recipe.valuesSavedAt||null,signinPreferences:copy(recipe.signinPreferences||null)};
}
function clientRun(run) {
  const labels={started:'Submission started.',paused:'Submission paused.',failed:'The current step could not finish.',completed:'Submission steps completed.',verified:'Configured website result verified.',pending_verification:'Submission received; email verification required.',cancelled:'Submission cancelled.',info:'Submission status updated.'};
  return {...runSummary(run),events:run.events.map(({eventId,index,kind,at,details})=>({eventId,index,kind,message:details?.authSkipped?'Already signed in. Continuing to submission.':kind==='step_started'?`Step ${index+1} started.`:kind==='step_completed'?`Step ${index+1} completed.`:kind==='step_skipped'?`Step ${index+1} skipped by user.`:labels[kind]||'Submission status updated.',at}))};
}
function fullRecipe(data, recipe) {
  const source = data.sources[recipe.sourceId];
  return { ...copy(recipe), source:source.source, normalizedSource:source.normalizedSource, audit:source.audit, adjustments:source.adjustments, sourceHash:source.hash, actionCount:source.actionCount };
}
function compile(source, name) {
  check(typeof source === 'string' && source.trim(),400,'Paste a UI.Vision recording first.');
  check(source.length <= 1_000_000,413,'Recording exceeds 1 MB.');
  const recordingName=safeText(name,160)||'Recording';
  const compiled=compileRecording(source,{name:recordingName});
  const isBetterLaunch=compiled.candidates?.some(candidate=>{
    try{return new URL(candidate.origin||candidate.startUrl).hostname.replace(/^www\./,'').toLowerCase()==='betterlaunch.co';}catch{return false;}
  });
  if(!isBetterLaunch)return compiled;
  const sanitized=stripBetterLaunchOriginalSubmit(compiled.source??source);
  return sanitized===(compiled.source??source)?compiled:compileRecording(sanitized,{name:recordingName});
}
function addCompiled(data, result, candidateIds, seeded = false) {
  check(!result.errors?.length,422,'Some recording lines are unsupported. Fix the listed lines before saving.',result.errors);
  const selected = result.candidates.filter(c => !candidateIds || candidateIds.includes(c.id));
  check(selected.length > 0,422,'Select at least one recorded attempt.');
  if (candidateIds) check(candidateIds.every(id => result.candidates.some(c => c.id === id)),400,'Unknown recorded attempt.');
  const hash = createHash('sha256').update(result.source).digest('hex');
  const sourceId = `source_${hash.slice(0,24)}`;
  data.sources[sourceId] ||= { id:sourceId, hash, source:result.source, normalizedSource:result.normalizedSource, audit:result.audit, adjustments:result.adjustments, actionCount:result.actionCount, createdAt:now() };
  return selected.map(candidate => {
    const existing = Object.values(data.recipes).find(r => r.sourceId === sourceId && r.candidateId === candidate.id && !r.archived);
    if (existing) return fullRecipe(data, existing);
    const recipe = { ...copy(candidate), compilerVersion:COMPILER_VERSION, candidateId:candidate.id, id:`recipe_${randomUUID()}`, sourceId, sourceHash:hash, revision:1, createdAt:now(), updatedAt:now(), savedValues:{}, valuesSavedAt:null, patches:[], success:null, seeded };
    if(!seeded) {
      configureAIPulse(recipe);fixAIPulsePricing(recipe);
      configureFindASaaS(recipe);configureFindasaasSession(recipe);
      configureCurateclick(recipe);patchCurateclick(recipe);patchFindasaas(recipe);patchCurateclickFinal(recipe);configureShipgrowth(recipe);patchShipgrowthAuth(recipe);configureNoonlaunch(recipe);patchLateSites(recipe);patchFourSites(recipe);patchNoonlaunchSession(recipe);patchFindasaasSubmission(recipe);
    }
    data.recipes[recipe.id] = recipe;
    return fullRecipe(data, recipe);
  });
}
export function normalizeValues(data, recipe, values, required = true, {assetDirectory,userId,allowAnyOwner=false} = {}) {
  check(object(values),400,'Product values must be an object.');
  const result = {}, missing = [];
  for (const field of recipe.fields) {
    if(field.type==='fixed')continue;
    let value = values[field.id] === undefined && required ? field.defaultValue : values[field.id];
    const absent = value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
    if (absent) {
      if (required && field.required !== false) missing.push(field.label);
      else if (required) result[field.id] = field.type === 'file' || field.type === 'select' || field.type==='list' ? [] : field.type === 'boolean' ? (field.defaultValue??false) : '';
      continue;
    }
    if(required&&recipe.formProfile==='curateclick-v210'&&field.target==='id=_r_h_-tags'){const tags=normalizeCurateTags(value);check(tags!==null,422,'Use up to 3 comma-separated lowercase tags with hyphens between words.');value=tags;}
    if(field.validation?.maxLength!==undefined && typeof value==='string')check(value.length<=field.validation.maxLength,422,`${field.label} is too long.`);
    if(required&&field.validation?.minLength!==undefined&&typeof value==='string')check(value.trim().length>=field.validation.minLength,422,`${field.label} is too short.`);
    if(field.options?.length && ['dropdown','radio','multiselect'].includes(field.widget)) {
      const selected=Array.isArray(value)?value:[value];
      check(selected.every(v=>field.options.some(o=>o.value===v)),422,`Choose a configured option for ${field.label}.`);
    }
    if (required && field.mustAccept) check(value===true,422,`Accept ${field.label.replace(/^I accept /,'')} to continue.`);
    if (field.type==='list'&&field.widget==='multiselect') {
      check(Array.isArray(value)&&value.length<=(field.maxItems||100)&&new Set(value).size===value.length,422,`Choose up to ${field.maxItems||100} distinct options for ${field.label}.`);
      result[field.id]=copy(value);
    } else if(field.type==='number') {
      check(validPrice(value),422,`${field.label} must be a non-negative number with up to two decimal places.`);
      result[field.id]=value.trim();
    } else if(field.type==='email') {
      check(typeof value==='string'&&value.length<=320&&(!required||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())),422,`Enter a valid email for ${field.label}.`);
      result[field.id]=value.trim();
    } else if (field.type === 'list' && field.allowBlankRows) {
      check(Array.isArray(value)&&value.length<=10&&value.every(v=>typeof v==='string'&&v.length<=5000),422,'Key Features accepts up to ten text entries.');
      const items=value.map(v=>v.trim()).filter(Boolean);
      check(!required||new Set(items).size===items.length,422,'Enter distinct key features.');
      result[field.id]=required?items:[...value];
    } else if (field.type === 'list') {
      check(Array.isArray(value) && value.length>=1 && value.length<=Math.min(field.maxItems||10,10),422,`${field.label} needs 1–10 separate entries.`);
      check(value.every(v=>typeof v==='string'&&v.length<=5000&&(!required||v.trim())),422,`Every entry for ${field.label} must contain text.`);
      result[field.id]=[...value];
    } else if (field.type === 'file') {
      const files = (Array.isArray(value) ? value : [value]).map(file => {
        return resolveAssetReference(data,file,{directory:assetDirectory,field,userId,allowAnyOwner});
      });
      check(files.length <= (field.multiple===false?1:field.maxItems||20),422,`Too many files for ${field.label}.`);
      result[field.id] = Array.isArray(value) ? files : files[0];
    } else if (field.type === 'select' && Array.isArray(value)) {
      check(value.length <= 100 && value.every(v => typeof v === 'string' && v.length <= 10_000),422,`${field.label} must contain text option values.`);
      result[field.id] = copy(value);
    } else if (field.type === 'boolean') {
      check(typeof value === 'boolean' || ['true','false','on','off','1','0'].includes(value),422,`Choose yes or no for ${field.label}.`);
      result[field.id] = typeof value === 'boolean' ? value : ['true','on','1'].includes(value);
    } else {
      check(typeof value === 'string' && value.length <= 100_000,422,`${field.label} must be text under 100,000 characters.`);
      if (required && field.type === 'url') {
        let parsed; try { parsed = new URL(value); } catch { /* report below */ }
        check(parsed && ['http:','https:'].includes(parsed.protocol),422,`Enter a full http:// or https:// URL for ${field.label}.`);
      }
      result[field.id] = value;
    }
  }
  if(required&&recipe.formProfile==='findasaas-v150'&&recipe.findasaasSubmissionUpdated) {
    const tags=[1,2,3].map(i=>result[`findasaas_tag_${i}`]).filter(Boolean);
    check(new Set(tags.map(v=>v.trim().toLowerCase())).size===tags.length,422,'Enter distinct FindASaaS tags.');
  }
  if(required&&recipe.formProfile==='findasaas-v150'&&!recipe.findasaasSubmissionUpdated) {
    const tags=[1,2,3].map(i=>String(result[`findasaas_tag_${i}`]||'').trim());
    check(tags.every(Boolean)&&new Set(tags.map(v=>v.toLowerCase())).size===3,422,'Enter three distinct FindASaaS tags.');
    tags.forEach((v,i)=>{result[`findasaas_tag_${i+1}`]=v;});
  }
  if(required&&recipe.formProfile==='tinylaunch-submission'&&result.schedule) {
    if(!result.launchDate)missing.push('Launch date');
    if(typeof result.tier!=='string'||!result.tier)missing.push('Launch tier');
  }
  check(!missing.length,422,`Add your data: ${missing.join(', ')}.`,{fields:missing});
  return result;
}
function appendInfo(run, message, details) {
  run.events.push({ eventId:randomUUID(),kind:'info',index:run.cursor,message,details,at:now() });
  run.updatedAt = now();
}

export async function createApp({ dataDir = process.env.LAUNCHHUB_DATA_DIR || join(ROOT,'data'), seed = true } = {}) {
  if(!isPostgresConfigured()&&process.env.NODE_ENV!=='test'&&process.env.NODE_TEST_CONTEXT===undefined)throw new Error('RWLA_DATABASE_URL is required for LaunchHub runtime storage. SQLite and JSON stores are reserved for isolated tests and migration tools.');
  const store = await new Store(dataDir).init();
  const operatorKeyPath=join(store.directory,'operator.key');
  try { await writeFile(operatorKeyPath,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'}); }
  catch(error) { if(error.code!=='EEXIST')throw error; }
  const operatorToken=(await readFile(operatorKeyPath,'utf8')).trim();
  check(/^[a-f0-9]{64}$/.test(operatorToken),500,'Invalid local operator key.');
  const credentials=temporaryCredentials();
  // This object is only used by the isolated, unauthenticated test harness. SaaS
  // runner state lives on ExtensionSession rows and is always scoped by runnerId.
  const runner = { lastSeen:null,userId:null,extensionId:null,activeRunId:null,version:null };
  const interruptedLegacyRuns=Object.values(store.data.runs).filter(run=>run.status==='running'&&!run.queueJobId);
  if(interruptedLegacyRuns.length)await store.mutate(data=>{
    for(const run of interruptedLegacyRuns){
      const current=data.runs[run.id];if(!current||current.status!=='running')continue;
      current.status='paused';current.control='pause';current.pauseReason='restart';
      current.lastError='LaunchHub restarted during this submission. Inspect the website and current step before resuming.';
      appendInfo(current,current.lastError);
    }
  });
  // Legacy seeds and in-place upgrades are only valid for a brand new store.
  // Existing recording definitions are not reseeded or rewritten on startup.
  // Unowned legacy runs are paused above because this process has no runner checkpoint.
  const freshStoreAtStartup = Object.keys(store.data.recipes).length === 0 &&
    Object.keys(store.data.runs).length === 0 && Object.keys(store.data.sources).length === 0;
  if (seed && freshStoreAtStartup) {
  if(Object.values(store.data.recipes).some(recipe=>recipe.compilerVersion!==COMPILER_VERSION)) {
    try { await writeFile(join(store.directory,'store.before-v1.1.0.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'}); }
    catch(error) { if(error.code!=='EEXIST')throw error; }
    await store.mutate(data=>{
      const compiledSources=new Map();
      for(const recipe of Object.values(data.recipes)) {
        if(recipe.compilerVersion===COMPILER_VERSION)continue;
        const source=data.sources[recipe.sourceId];
        let compiled=compiledSources.get(recipe.sourceId);
        if(!compiled){compiled=compile(source.source,recipe.recordingName||recipe.name);compiledSources.set(recipe.sourceId,compiled);}
        const candidate=compiled.candidates.find(c=>c.id===recipe.candidateId);
        check(!compiled.errors.length&&candidate,500,'An existing recording needs operator review before upgrade.');
        const oldFields=recipe.fields;
        const newValues={};
        for(const field of candidate.fields) {
          const old=oldFields.find(f=>f.id===field.id&&f.target===field.target)||oldFields.find(f=>f.target===field.target&&f.type===field.type);
          if(old){field.label=old.label;field.required=old.required;if(Object.hasOwn(recipe.savedValues||{},old.id))newValues[field.id]=recipe.savedValues[old.id];}
        }
        for(const patch of recipe.patches||[]) {const step=candidate.steps.find(s=>s.id===patch.stepId);if(step?.target&&patch.target)step.target=patch.target;}
        recipe.steps=copy(candidate.steps);recipe.fields=copy(candidate.fields);recipe.warnings=copy(candidate.warnings);recipe.authBlocks=copy(candidate.authBlocks||[]);recipe.bindingVersion=2;
        recipe.savedValues=newValues;recipe.compilerVersion=COMPILER_VERSION;recipe.revision++;recipe.updatedAt=now();
        for(const run of Object.values(data.runs)) if(run.recipeId===recipe.id&&!terminal.has(run.status)) {
          run.requiresRestart=true;run.status='paused';run.control='pause';run.pauseReason='recording-upgrade';
          run.lastError='This run used the previous dropdown bindings. Start a new run with your saved product data to use the corrected recorded choices.';
          appendInfo(run,run.lastError);
        }
      }
    });
  }
  if (seed && !store.data.seeded) {
    const source = await readFile(join(ROOT,'recordings','archive','source.uiv.txt'),'utf8');
    const compiled = compile(source, 'Your recording');
    await store.mutate(data => { addCompiled(data,compiled,null,true); data.seeded=true; });
  }
  if (seed && !store.data.additionalSeeded) {
    const source = await readFile(join(ROOT,'recordings','archive','additional-sites.uiv.txt'),'utf8');
    const compiled = compile(source, 'Your additional recordings');
    await store.mutate(data => { addCompiled(data,compiled,null,true); data.additionalSeeded=true; });
  }
  // Separate source file contributed by the user: FindASaaS and AI Pulse.
  // An existing v1.1 data store receives these without changing existing recipes.
  if (seed && !store.data.newSitesSeeded) {
    const source = await readFile(join(ROOT,'recordings','archive','new-sites.uiv.txt'),'utf8');
    const compiled = compile(source, 'Your new recordings');
    await store.mutate(data => { addCompiled(data,compiled,null,true); data.newSitesSeeded=true; });
  }
  // Versioned seed update. Preserve historical sources, runs, and user values.
  if(seed && !store.data.v140Seeded) {
    const source=await readFile(join(ROOT,'recordings','archive','directree-dec15.uiv.txt'),'utf8');
    const compiled=compile(source,'Directree December 15');
    check(!compiled.errors.length&&compiled.candidates.length===1&&compiled.candidates[0].steps.length===11,500,'The new Directree recording is incomplete.');
    try { await writeFile(join(store.directory,'store.before-v1.4.0.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'}); }
    catch(error){if(error.code!=='EEXIST')throw error;}
    await store.mutate(data=>{
      const old=Object.values(data.recipes).filter(r=>r.seeded&&!r.archived&&new URL(r.origin).hostname.replace(/^www\./,'')==='directree.io');
      const previous=old.slice().reverse().find(r=>Object.keys(r.savedValues||{}).length)||old.at(-1);
      const fresh=addCompiled(data,compiled,null,true)[0];
      const next=data.recipes[fresh.id];
      next.name='Directree';
      next.allowedOrigins=['https://www.directree.io','https://directree.io'];
      if(previous){
        for(const field of next.fields){const before=previous.fields.find(f=>f.target===field.target);if(before&&Object.hasOwn(previous.savedValues||{},before.id))next.savedValues[field.id]=copy(previous.savedValues[before.id]);}
        next.valuesSavedAt=previous.valuesSavedAt||null;next.signinPreferences=copy(previous.signinPreferences||null);
      }
      const updated=new Set();
      for(const r of old){if(r.id===next.id)continue;r.archived=true;r.replacementRecipeId=next.id;r.updatedAt=now();updated.add(r.id);}
      for(const r of Object.values(data.recipes))if(!r.archived&&configureAIPulse(r)){r.updatedAt=now();updated.add(r.id);}
      for(const run of Object.values(data.runs))if(updated.has(run.recipeId)&&!terminal.has(run.status)){
        run.requiresRestart=true;run.status='paused';run.control='pause';run.pauseReason='recording-upgrade';run.lastError='Start a new submission with the updated recording. Check for an existing listing before retrying.';appendInfo(run,run.lastError);
      }
      data.v140Seeded=true;
    });
  }
  // Fresh FindASaaS only; preserve earlier sources and prior run snapshots.
  if(seed && !store.data.v150Seeded) {
    const source=await readFile(join(ROOT,'recordings','archive','findasaas-dec15.uiv.txt'),'utf8');
    const compiled=compile(source,'FindASaaS December 15');
    check(!compiled.errors.length&&compiled.candidates.length===1&&compiled.candidates[0].steps.length===39,500,'The new FindASaaS recording is incomplete.');
    try { await writeFile(join(store.directory,'store.before-v1.5.0.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'}); }
    catch(error){if(error.code!=='EEXIST')throw error;}
    await store.mutate(data=>{
      const old=Object.values(data.recipes).filter(r=>r.seeded&&!r.archived&&new URL(r.origin).hostname.replace(/^www\./,'')==='findasaas.com');
      const previous=old.slice().reverse().find(r=>Object.keys(r.savedValues||{}).length)||old.at(-1);
      const fresh=addCompiled(data,compiled,null,true)[0];
      const next=data.recipes[fresh.id];next.name='FindASaaS';
      check(configureFindASaaS(next),500,'The fresh FindASaaS fields did not match their source.');
      if(previous){
        for(const field of next.fields){
          // The old shared tag field was not a recorded tag value. Do not infer
          // three different tags from it. All overlapping text/assets migrate.
          if(field.id.startsWith('findasaas_tag_'))continue;
          const before=previous.fields.find(f=>f.target===field.target&&f.type===field.type)||previous.fields.find(f=>f.target===field.target&&['text','textarea'].includes(f.type)&&['text','textarea'].includes(field.type));
          if(before&&Object.hasOwn(previous.savedValues||{},before.id))next.savedValues[field.id]=copy(previous.savedValues[before.id]);
        }
        next.valuesSavedAt=previous.valuesSavedAt||null;next.signinPreferences=copy(previous.signinPreferences||null);
      }
      const updated=new Set();
      for(const r of old){if(r.id===next.id)continue;r.archived=true;r.replacementRecipeId=next.id;r.updatedAt=now();updated.add(r.id);}
      for(const run of Object.values(data.runs))if(updated.has(run.recipeId)&&!terminal.has(run.status)){
        run.requiresRestart=true;run.status='paused';run.control='pause';run.pauseReason='recording-upgrade';run.lastError='Start a new FindASaaS submission with the updated recording. Check for an existing listing first.';appendInfo(run,run.lastError);
      }
      data.v150Seeded=true;
    });
  }
  // Upgrade only the two AI Pulse checkbox bindings, not the source recording.
  if(seed && Object.values(store.data.recipes).some(r=>!r.archived&&r.formProfile==='aipulse-v140'&&(!r.aiPulsePricingFixed||!r.aiPulseCanonicalBindingsV211||!r.aiPulseFinalBooleanCheckV212))) {
    try { await writeFile(join(store.directory,'store.before-v2.0.0.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'}); }
    catch(error){if(error.code!=='EEXIST')throw error;}
    await store.mutate(data=>{
      const updated=new Set();
      for(const recipe of Object.values(data.recipes))if(!recipe.archived&&fixAIPulsePricing(recipe)){recipe.updatedAt=now();updated.add(recipe.id);}
      for(const run of Object.values(data.runs))if(updated.has(run.recipeId)&&!terminal.has(run.status)){
        run.requiresRestart=true;run.status='paused';run.control='pause';run.pauseReason='recording-upgrade';run.lastError='AI Pulse pricing bindings changed. Check for an existing listing before starting again.';appendInfo(run,run.lastError);
      }
    });
  }
  // Update only AI Pulse steps 15–18. Snapshot the old revision before the
  // Store mutation so JSON/PostgreSQL recording rows and checksums sync from
  // the same durable versioned data on this write.
  if(seed && Object.values(store.data.recipes).some(r=>!r.archived&&r.formProfile==='aipulse-v140'&&!r.aiPulseSteps15to18V213)) {
    try { await writeFile(join(store.directory,'store.before-aipulse-steps-15-18-v2.1.1.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'}); }
    catch(error){if(error.code!=='EEXIST')throw error;}
    await store.mutate(data=>{
      for(const recipe of Object.values(data.recipes)) {
        if(recipe.archived||recipe.formProfile!=='aipulse-v140'||recipe.aiPulseSteps15to18V213)continue;
        const previous=copy(recipe);
        if(!fixAIPulseSteps15to18(recipe))continue;
        data.recipeVersions ||= {};
        data.recipeVersions[`${recipe.id}:${previous.revision}`] ||= previous;
        recipe.updatedAt=now();
      }
    });
  }
  // v2.1: preserve recipe IDs/values, add CurateClick exactly once, and
  // version only the FindASaaS session bindings. Archived source stays intact.
  if(seed && !store.data.v210Seeded) {
    const source=await readFile(join(ROOT,'recordings','curateclick.uiv.txt'),'utf8');
    const compiled=compile(source,'CurateClick');
    check(!compiled.errors.length&&compiled.candidates.length===1&&compiled.candidates[0].steps.length===25,500,'CurateClick recording is incomplete.');
    try { await writeFile(join(store.directory,'store.before-v2.1.0.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'}); }
    catch(error){if(error.code!=='EEXIST')throw error;}
    await store.mutate(data=>{
      const prior=Object.values(data.recipes).find(r=>!r.archived&&new URL(r.origin).hostname.replace(/^www\./,'')==='curateclick.com');
      if(!prior){const fresh=addCompiled(data,compiled,null,true)[0];check(configureCurateclick(data.recipes[fresh.id]),500,'CurateClick fields did not match the supplied recording.');}
      const updated=new Set();
      for(const recipe of Object.values(data.recipes)) {
        if(recipe.archived)continue;
        const old=copy(recipe);
        if(!recipe.findasaasSubmissionUpdated&&configureFindasaasSession(recipe)) {
          data.recipeVersions ||= {};data.recipeVersions[`${recipe.id}:${old.revision}`] ||= old;
          recipe.updatedAt=now();updated.add(recipe.id);
        }
      }
      for(const run of Object.values(data.runs))if(updated.has(run.recipeId)&&!terminal.has(run.status)){
        run.requiresRestart=true;run.status='paused';run.control='pause';run.pauseReason='recording-upgrade';run.lastError='FindASaaS session recovery changed. Check for existing listing before starting a new submission.';appendInfo(run,run.lastError);
      }
      data.v210Seeded=true;
    });
  }
  if(seed && Object.values(store.data.recipes).some(r=>!r.archived&&((r.formProfile==='curateclick-v210'&&!r.curateclickPatched)||(r.formProfile==='findasaas-v150'&&!r.findasaasPatched)))) {
    try {await writeFile(join(store.directory,'store.before-targeted-fixes.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'});} catch(error){if(error.code!=='EEXIST')throw error;}
    await store.mutate(data=>{
      const updated=new Set();
      for(const r of Object.values(data.recipes)){if(r.archived)continue;const old=copy(r);if(patchCurateclick(r)||patchFindasaas(r)){data.recipeVersions ||= {};data.recipeVersions[`${r.id}:${old.revision}`] ||= old;r.updatedAt=now();updated.add(r.id);}}
      for(const run of Object.values(data.runs))if(updated.has(run.recipeId)&&!terminal.has(run.status)){run.requiresRestart=true;run.status='paused';run.control='pause';run.pauseReason='recording-upgrade';run.lastError='Targeted recording update: check for an existing listing before starting a new submission.';appendInfo(run,run.lastError);}
    });
  }
  if(seed && (!store.data.shipgrowthSeeded || Object.values(store.data.recipes).some(r=>!r.archived&&r.curateclickPatched&&!r.curateclickFinal))) {
    const source=await readFile(join(ROOT,'recordings','shipgrowth.uiv.txt'),'utf8');
    const compiled=compile(source,'ShipGrowth');
    await store.mutate(data=>{
      if(!data.shipgrowthSeeded){const prior=Object.values(data.recipes).find(r=>!r.archived&&r.origin==='https://shipgrowth.dev');if(!prior){const fresh=addCompiled(data,compiled,null,true)[0];check(configureShipgrowth(data.recipes[fresh.id]),500,'ShipGrowth recording mismatch.');}data.shipgrowthSeeded=true;}
      for(const r of Object.values(data.recipes)){if(r.archived)continue;const old=copy(r);if(!patchCurateclickFinal(r))continue;data.recipeVersions ||= {};data.recipeVersions[`${r.id}:${old.revision}`] ||= old;r.updatedAt=now();for(const run of Object.values(data.runs))if(run.recipeId===r.id&&!terminal.has(run.status)){run.requiresRestart=true;run.status='paused';run.control='pause';run.pauseReason='recording-upgrade';run.lastError='Start a new CurateClick submission with validated tags and pricing.';}}
    });
  }
  if(seed && (!store.data.noonlaunchSeeded || Object.values(store.data.recipes).some(r=>!r.archived&&r.shipgrowthConfigured&&!r.shipgrowthAuthPatched))) {
    const compiled=compile(await readFile(join(ROOT,'recordings','noonlaunch.uiv.txt'),'utf8'),'NoonLaunch');
    await store.mutate(data=>{
      if(!data.noonlaunchSeeded){if(!Object.values(data.recipes).some(r=>!r.archived&&r.origin==='https://noonlaunch.com')){const fresh=addCompiled(data,compiled,null,true)[0];check(configureNoonlaunch(data.recipes[fresh.id]),500,'NoonLaunch recording mismatch.');}data.noonlaunchSeeded=true;}
      for(const r of Object.values(data.recipes)){if(r.archived)continue;const old=copy(r);if(!patchShipgrowthAuth(r))continue;data.recipeVersions ||= {};data.recipeVersions[`${r.id}:${old.revision}`] ||= old;r.updatedAt=now();for(const run of Object.values(data.runs))if(run.recipeId===r.id&&!terminal.has(run.status)){run.requiresRestart=true;run.status='paused';run.control='pause';run.pauseReason='recording-upgrade';run.lastError='Start a new ShipGrowth submission after checking your existing listing.';}}
    });
  }
  if(seed && Object.values(store.data.recipes).some(r=>!r.archived&&!r.lateSitesPatched&&(r.noonlaunchConfigured||r.shipgrowthAuthPatched))){
    await store.mutate(data=>{for(const r of Object.values(data.recipes)){if(r.archived)continue;const old=copy(r);if(!patchLateSites(r))continue;data.recipeVersions ||= {};data.recipeVersions[`${r.id}:${old.revision}`] ||= old;r.updatedAt=now();for(const run of Object.values(data.runs))if(run.recipeId===r.id&&!terminal.has(run.status)){run.requiresRestart=true;run.status='paused';run.control='pause';run.pauseReason='recording-upgrade';run.lastError='Start a fresh submission using the updated recording.';}}});
  }
  if(seed && Object.values(store.data.recipes).some(r=>!r.archived&&!r.fourSitesPatched&&['directree.io','curateclick.com','noonlaunch.com','shipgrowth.dev'].includes(new URL(r.origin).hostname.replace(/^www\./,'')))){
    await store.mutate(data=>{for(const r of Object.values(data.recipes)){if(r.archived)continue;const old=copy(r);if(!patchFourSites(r))continue;data.recipeVersions ||= {};data.recipeVersions[`${r.id}:${old.revision}`] ||= old;r.updatedAt=now();for(const run of Object.values(data.runs))if(run.recipeId===r.id&&!terminal.has(run.status)){run.requiresRestart=true;run.status='paused';run.control='pause';run.pauseReason='recording-upgrade';run.lastError='Start a fresh submission using the updated recording.';}}});
  }
  if(seed && !store.data.submissionPlatformsSeeded) {
    const sources = new Map();
    for(const spec of submissionPlatforms) {
      const raw=spec.id==='betterlaunch'?'betterlaunch.uiv.txt':null;
      const source=raw ? await readFile(join(ROOT,'recordings',raw),'utf8') : `uiv.goto('${spec.origin}/');`;
      const compiled=compile(source.replace(/^uiv\.page\.click\(''\);\r?$/gm,''),spec.name);
      check(!compiled.errors.length&&compiled.candidates.length===1,500,`Cannot load ${spec.name} platform source.`);
      sources.set(spec.id,compiled);
    }
    await store.mutate(data=>{
      for(const recipe of Object.values(data.recipes)){
        if(recipe.archived)continue;
        const previous=copy(recipe);
        if(!patchNoonlaunchSession(recipe)&&!patchFindasaasSubmission(recipe))continue;
        data.recipeVersions ||= {};
        data.recipeVersions[`${recipe.id}:${previous.revision}`] ||= previous;
        recipe.updatedAt=now();
        for(const run of Object.values(data.runs)) {
          if(run.recipeId!==recipe.id||terminal.has(run.status))continue;
          run.requiresRestart=true;
          run.status='paused';
          run.control='pause';
          run.pauseReason='recording-upgrade';
          run.lastError='Start a fresh submission using the updated recording.';
          appendInfo(run,run.lastError);
        }
      }
      for(const spec of submissionPlatforms) {
        const fresh=addCompiled(data,sources.get(spec.id),null,true)[0];
        configureSubmissionPlatform(data.recipes[fresh.id],spec);
      }
      data.submissionPlatformsSeeded=true;
    });
  }
  }
  // BetterLaunch is the only submission recipe upgraded in-place here. Its
  // stable step IDs let the migration remove only the known original submit.
  if(seed && Object.values(store.data.recipes).some(recipe=>!recipe.archived&&recipe.formProfile==='betterlaunch-submission'&&!recipe.betterLaunchWorkflowV2)) {
    try { await writeFile(join(store.directory,'store.before-betterlaunch-workflow-v2.2.0.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'}); }
    catch(error){if(error.code!=='EEXIST')throw error;}
    const source=compile(await readFile(join(ROOT,'recordings','betterlaunch.uiv.txt'),'utf8'),'BetterLaunch');
    check(!source.errors.length&&source.candidates.length===1,500,'BetterLaunch source recording is incomplete.');
    const sourceHash=createHash('sha256').update(source.source).digest('hex');
    const sourceId=`source_${sourceHash.slice(0,24)}`;
    await store.mutate(data=>{
      data.sources[sourceId] ||= {id:sourceId,hash:sourceHash,source:source.source,normalizedSource:source.normalizedSource,audit:source.audit,adjustments:source.adjustments,actionCount:source.actionCount,createdAt:now()};
      for(const recipe of Object.values(data.recipes)) {
        if(recipe.archived||recipe.formProfile!=='betterlaunch-submission'||recipe.betterLaunchWorkflowV2)continue;
        const previous=copy(recipe);
        if(!fixBetterLaunchWorkflow(recipe))continue;
        data.recipeVersions ||= {};
        data.recipeVersions[`${recipe.id}:${previous.revision}`] ||= previous;
        recipe.sourceId=sourceId;
        recipe.sourceHash=sourceHash;
        recipe.updatedAt=now();
        for(const run of Object.values(data.runs)) {
          if(run.recipeId!==recipe.id||terminal.has(run.status))continue;
          run.requiresRestart=true;
          run.status='paused';
          run.control='pause';
          run.pauseReason='recording-upgrade';
          run.lastError='BetterLaunch recording changed. Check the website before starting a new submission.';
          appendInfo(run,run.lastError);
        }
      }
    });
  }
  if(seed&&Object.values(store.data.recipes).some(recipe=>!recipe.archived&&recipe.formProfile==='betterlaunch-submission'&&!recipe.betterLaunchWorkflowV224)){
    try{await writeFile(join(store.directory,'store.before-betterlaunch-google-auth-v224.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'});}
    catch(error){if(error.code!=='EEXIST')throw error;}
    await store.mutate(data=>{
      for(const recipe of Object.values(data.recipes)){
        if(recipe.archived||recipe.formProfile!=='betterlaunch-submission'||recipe.betterLaunchWorkflowV224)continue;
        const previous=copy(recipe);
        if(!fixBetterLaunchWorkflowV224(recipe))continue;
        data.recipeVersions||={};
        data.recipeVersions[`${recipe.id}:${previous.revision}`]||=previous;
        recipe.updatedAt=now();
        for(const run of Object.values(data.runs))if(run.recipeId===recipe.id&&!terminal.has(run.status)){
          run.requiresRestart=true;run.status='paused';run.control='pause';run.pauseReason='recording-upgrade';
          run.lastError='BetterLaunch recording changed. Check the website before starting a new submission.';
          appendInfo(run,run.lastError);
        }
      }
    });
  }
  const hasScopedWorkflowUpdate=Object.values(store.data.recipes).some(recipe=>!recipe.archived&&(
    recipe.formProfile==='betterlaunch-submission'&&!recipe.betterLaunchVerifiedFinalV221||
    recipe.formProfile==='findasaas-v150'&&!recipe.findasaasAuthRecoveryV221||
    new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()==='directree.io'&&recipe.steps?.length===11&&recipe.steps?.[1]?.target==='xpath=/html/body/div[2]/div/div[2]/div/div[2]/button'&&!recipe.directreeSharedGoogleV221||
    new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()==='curateclick.com'&&!recipe.curateclickFreeSlotsV221||
    new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()==='openhunts.com'&&!recipe.openHuntsSubmissionV1||
    new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()==='trylaunch.ai'&&!recipe.tryLaunchActionSelectorsV1||
    new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()==='directree.io'&&recipe.steps?.length===11&&recipe.steps?.[1]?.target==='xpath=/html/body/div[2]/div/div[2]/div/div[2]/button'&&!recipe.directreeExecutionV1||
    recipe.formProfile==='betterlaunch-submission'&&!recipe.betterLaunchGoogleExecutionV1||
    new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()==='directree.io'&&recipe.steps?.length===11&&(!recipe.directreeGoogleExecutionV1||!recipe.directreeStep2ClickV2)||
    ['noonlaunch.com','tinystartups.com','tinylaunch.com','trylaunch.ai'].includes(new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase())&&!recipe.submissionExecutionV1
  ));
  if(seed&&hasScopedWorkflowUpdate){
    if(Object.values(store.data.recipes).some(recipe=>!recipe.archived&&(recipe.formProfile==='betterlaunch-submission'&&!recipe.betterLaunchGoogleExecutionV1||new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()==='directree.io'&&recipe.steps?.length===11&&(!recipe.directreeGoogleExecutionV1||!recipe.directreeStep2ClickV2)))){
      try{await writeFile(join(store.directory,'store.before-google-execution-sequence-v1.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'});}
      catch(error){if(error.code!=='EEXIST')throw error;}
    }
    if(Object.values(store.data.recipes).some(recipe=>!recipe.archived&&(new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()==='directree.io'&&recipe.steps?.length===11&&recipe.steps?.[1]?.target==='xpath=/html/body/div[2]/div/div[2]/div/div[2]/button'&&!recipe.directreeExecutionV1||['noonlaunch.com','tinystartups.com','tinylaunch.com','trylaunch.ai'].includes(new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase())&&!recipe.submissionExecutionV1))){
      try{await writeFile(join(store.directory,'store.before-submission-execution-v1.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'});}
      catch(error){if(error.code!=='EEXIST')throw error;}
    }
    if(Object.values(store.data.recipes).some(recipe=>!recipe.archived&&new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()==='openhunts.com'&&!recipe.openHuntsSubmissionV1)){
      try{await writeFile(join(store.directory,'store.before-openhunts-submission-v1.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'});}
      catch(error){if(error.code!=='EEXIST')throw error;}
    }
    if(Object.values(store.data.recipes).some(recipe=>!recipe.archived&&new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()==='trylaunch.ai'&&!recipe.tryLaunchActionSelectorsV1)){
      try{await writeFile(join(store.directory,'store.before-trylaunch-action-selectors-v1.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'});}
      catch(error){if(error.code!=='EEXIST')throw error;}
    }
    try{await writeFile(join(store.directory,'store.before-targeted-platform-workflows-v2.2.1.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'});}
    catch(error){if(error.code!=='EEXIST')throw error;}
    await store.mutate(data=>{
      const changedRecordings=new Set();
      for(const recipe of Object.values(data.recipes)){
        if(recipe.archived)continue;
        const previous=copy(recipe);
        const changed=fixGoogleExecutionSequenceV1(recipe)||fixDirectreeStep2ClickV2(recipe)||fixBetterLaunchFinalAction(recipe)||fixFindasaasAuthRecovery(recipe)||fixDirectreeSharedGoogleAuth(recipe)||configureCurateclickFreeSlots(recipe)||fixOpenHuntsSubmission(recipe)||fixSubmissionExecutionV1(recipe)||fixTryLaunchActionSelectors(recipe);
        if(!changed)continue;
        data.recipeVersions||={};
        data.recipeVersions[`${recipe.id}:${previous.revision}`]||=previous;
        recipe.updatedAt=now();
        if(recipe.formProfile!=='curateclick-v210')changedRecordings.add(recipe.id);
      }
      for(const run of Object.values(data.runs))if(changedRecordings.has(run.recipeId)&&!terminal.has(run.status)){
        run.requiresRestart=true;run.status='paused';run.control='pause';run.pauseReason='recording-upgrade';
        run.lastError='The platform recording was updated. Inspect the website, then start a new submission with the saved product data.';
        appendInfo(run,run.lastError);
      }
    });
  }
  if(seed&&isPostgresConfigured()){
    const prisma=await getPrisma();
    for(const recipe of Object.values(store.data.recipes)){
      if(recipe.archived||new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()!=='directree.io'||!recipe.directreeStep2ClickV2)continue;
      const previous=store.data.recipeVersions?.[`${recipe.id}:${Number(recipe.revision)-1}`];
      if(previous)await syncRevisionToPrisma(prisma,recipe.id,previous);
      await syncRecordingToPrisma(prisma,recipe);
    }
  }
  // BetterLaunch step 2 only: repair the active click selector without changing
  // any other operation or replaying older workflow migrations.
  if(seed&&Object.values(store.data.recipes).some(recipe=>!recipe.archived&&recipe.formProfile==='betterlaunch-submission'&&!recipe.betterLaunchGoogleEntryV2)){
    try{await writeFile(join(store.directory,'store.before-betterlaunch-google-entry-v2.json'),JSON.stringify(store.data,null,2),{mode:0o600,flag:'wx'});}
    catch(error){if(error.code!=='EEXIST')throw error;}
    const changed=[];
    await store.mutate(data=>{
      data.recipeVersions||={};
      for(const recipe of Object.values(data.recipes)){
        if(recipe.archived||recipe.formProfile!=='betterlaunch-submission'||recipe.betterLaunchGoogleEntryV2)continue;
        const previous=copy(recipe);
        if(!fixBetterLaunchGoogleEntryV2(recipe))continue;
        data.recipeVersions[`${recipe.id}:${previous.revision}`]||=previous;
        recipe.updatedAt=now();
        changed.push({recipe:copy(recipe),previous});
      }
    });
    if(changed.length&&isPostgresConfigured()){
      const prisma=await getPrisma();
      for(const item of changed){
        await syncRevisionToPrisma(prisma,item.recipe.id,item.previous);
        await syncRecordingToPrisma(prisma,item.recipe);
      }
    }
  }
  let workspace=null;
  async function getWorkspace(){if(!workspace)workspace=(async()=>{if(isPostgresConfigured())return PrismaWorkspaceDatabase.open(store.directory,ROOT);const {WorkspaceDatabase}=await import('./workspace/database.mjs');return new WorkspaceDatabase(store.directory,ROOT);})().catch(error=>{workspace=null;throw error;});return workspace;}
  function dispatchLog(event,details={}){
    console.info('[LaunchHub dispatch]',JSON.stringify({event,at:now(),...details}));
  }
  async function currentRunnerSession(prisma,userId){
    if(!prisma||!userId)return null;
    const time=new Date();
    return prisma.extensionSession.findFirst({where:{userId,expiresAt:{gt:time},lastSeen:{gt:new Date(time.getTime()-45_000)}},orderBy:[{lastSeen:'desc'},{createdAt:'desc'}],select:{id:true,userId:true,runnerId:true,lastSeen:true}});
  }
  async function currentRunnerId(prisma,userId){
    if(!prisma)return 'local-runner';
    return (await currentRunnerSession(prisma,userId))?.runnerId||null;
  }
  async function dispatchDiagnostics(db,userId,runnerId,backendOrigin){
    const diagnostics=typeof db.runnerQueueDiagnostics==='function'
      ?await db.runnerQueueDiagnostics(userId,runnerId,store.data.recipes)
      :await (async()=>{
        const [queue,listing]=await Promise.all([db.queueState(userId,runnerId),db.listJobs(new URL('http://localhost/api/workspace/jobs?limit=500'),store.data.runs,userId,runnerId)]);
        const pending=listing.items.filter(job=>job.status==='queued'),busy=listing.items.find(job=>['active','dispatching'].includes(job.status));
        const excludedJobs=[];let eligibleJobCount=0;
        for(const job of pending){const recipe=store.data.recipes[job.recipeId],reason=!runnerId?'runner_identity_missing':job.runnerId&&job.runnerId!==runnerId?'runner_id_mismatch':job.workflowId&&job.status!=='queued'?'workflow_not_queued':!recipe?'recipe_missing':recipe.archived?'recipe_archived':recipe.revision!==job.recipeRevision?'recipe_revision_changed':queue.manualPaused?'queue_manually_paused':queue.status!=='running'?`queue_${queue.status}`:busy?`runner_busy:${busy.id}`:null;if(reason)excludedJobs.push({jobId:job.id,reason,jobRunnerId:job.runnerId});else eligibleJobCount++;}
        return {pendingJobCount:pending.length,eligibleJobCount,activeJobId:busy?.id||null,queueStatus:queue.status,manualPaused:queue.manualPaused,excludedJobs};
      })();
    // This app has a user-scoped workspace rather than a separate workspace table.
    return {...diagnostics,userId:userId||null,workspaceId:userId||'legacy-shared',runnerId:runnerId||null,backendOrigin};
  }
  async function createRun(body,queueJobId,metadata={}){
    check(body.password===undefined&&body.credentials===undefined,400,'Use the temporary credentials endpoint for a website password.');
    let signin=normalizeSignin(body.signin);
        const run=await store.mutate(data=>{
          const recipe=getRecipe(data,body.recipeId);
          if(body.expectedRevision!==undefined)check(recipe.revision===body.expectedRevision,409,'The recipe changed before dispatch.');
          const values=normalizeValues(data,recipe,body.values,true,{assetDirectory:store.directory,userId:metadata.userId,allowAnyOwner:metadata.allowAnyOwner});
          if(signin.mode&&recipe.signinMethods&&signin.mode!=='session')check(recipe.signinMethods.includes(signin.method),422,'This website does not support that sign-in method.');
          if(recipe.signinRequired===false)signin={alreadyLoggedIn:true,method:'existing',email:''};
          if(['findasaas-v150','curateclick-v210','shipgrowth-v210','noonlaunch-v210'].includes(recipe.formProfile)&&signin.firstTime===undefined)signin={...signin,firstTime:false};
          let steps;
          try {steps=expandRecordedRepeats(recipe,values);}catch(error){throw httpError(422,error.message);}
          const authConfigured=recipe.signinRequired!==false&&Boolean(recipe.signinMethods?.length||steps.some(step=>step.op==='auth'||step.authEntry||step.authBlockId||step.siteAction?.startsWith('platform-auth')));
          const run={id:`run_${randomUUID()}`,compilerVersion:COMPILER_VERSION,bindingVersion:2,recipeId:recipe.id,recipeName:recipe.name,recipeRevision:recipe.revision,sourceHash:recipe.sourceHash,origin:recipe.origin,startUrl:recipe.startUrl,allowedOrigins:recipe.allowedOrigins||[recipe.origin],steps,fields:copy(recipe.fields),authBlocks:copy(recipe.authBlocks||[]),values,signin,success:copy(recipe.success),authState:authConfigured?initialAuthState():null,status:'ready',cursor:0,activeStep:null,pendingIndex:null,control:null,pauseReason:null,events:[],createdAt:now(),updatedAt:now()};
          if(queueJobId)run.queueJobId=queueJobId;
          if(metadata.userId)run.ownerUserId=metadata.userId;
          if(metadata.runnerId)run.runnerId=metadata.runnerId;
          if(metadata.platformAccountId)run.platformAccountId=metadata.platformAccountId;
          if(metadata.platformAuth){run.platformAuth=copy(metadata.platformAuth);run.authState ||= initialAuthState();}
          if(metadata.workflowBatchId)run.workflowBatchId=metadata.workflowBatchId;
          data.runs[run.id]=run;return run;
        });
    return run;
  }
  function workflowService(db,userId,accountService,runnerId=null){
    return new PlatformWorkflowService({database:db,recipes:store.data.recipes,userId,runnerId,resolveAccount:accountService?(args=>accountService.resolve(args.userId,args.id,args.platformId)):null,validateValues:(recipe,values,product)=>normalizeValues(store.data,recipe,values,true,{assetDirectory:store.directory,userId:product?.userId||userId,allowAnyOwner:!userId})});
  }
  async function startWorkspaceJob(db,jobId,userId,runnerId,workflowId,diagnosticContext={}){
    const claimScope={userId:userId||null,workspaceId:userId||'legacy-shared',runnerId:runnerId||null,workflowId:workflowId||null,jobId:jobId||null,...diagnosticContext};
    dispatchLog('job_claim_started',claimScope);
    let claim;
    try{claim=await db.claim(jobId,store.data.runs,store.data.recipes,{userId,runnerId,workflowId});}
    catch(error){dispatchLog('job_claim_result',{...claimScope,jobId:error.details?.jobId||jobId||null,result:'excluded',reason:error.details?.reason||error.message||'claim_failed'});throw error;}
    dispatchLog('job_claim_result',{...claimScope,jobId:claim.id,result:'claimed',attemptCount:claim.attemptCount,executionOwner:claim.executionOwner||runnerId||null});
    try{
      const run=await createRun({recipeId:claim.recipeId||claim.recipe_id,values:claim.values,signin:claim.signin,expectedRevision:claim.recipeRevision||claim.recipe_revision},claim.id,{userId:claim.userId||userId,runnerId:claim.runnerId||runnerId,platformAccountId:claim.platformAccountId,platformAuth:claim.platformAuth,workflowBatchId:claim.workflowBatchId||claim.workflowId||workflowId});
      await db.link(claim.id,run);dispatchLog('job_run_linked',{...claimScope,jobId:claim.id,runId:run.id,status:'active'});return run;
    }catch(error){dispatchLog('job_run_link_failed',{...claimScope,jobId:claim.id,reason:error.message||'run_creation_failed'});await db.attention(claim.id,'Run creation interrupted or rejected. Review history before attempting again.');throw error;}
  }
  async function dispatchWorkflow(db,workflow,userId,runnerId,backendOrigin,source){
    if(!userId)return {run:null,queue:null,dispatchDiagnostics:null};
    const before=await db.queueState(userId,runnerId);
    const beforeDiagnostics=await dispatchDiagnostics(db,userId,runnerId,backendOrigin);
    const context={backendOrigin,source,workflowId:workflow.id};
    dispatchLog('workflow_dispatch_check',{...context,userId,workspaceId:userId,runnerId:runnerId||null,jobIds:workflow.entries.map(entry=>entry.jobId).filter(Boolean),pendingJobCount:beforeDiagnostics.pendingJobCount,eligibleJobCount:beforeDiagnostics.eligibleJobCount,excludedJobs:beforeDiagnostics.excludedJobs});
    if(before.manualPaused){dispatchLog('workflow_dispatch_skipped',{...context,userId,workspaceId:userId,runnerId:runnerId||null,reason:'queue_manually_paused'});return {run:null,queue:before,dispatchDiagnostics:{before:beforeDiagnostics,claimResult:{result:'excluded',reason:'queue_manually_paused'}}};}
    await db.setQueueState(userId,'running',{runnerId,manual:false});
    const first=workflow.entries.find(entry=>entry.status==='queued'&&entry.jobId);
    let run=null,claimResult={result:'not_attempted',reason:first?(runnerId?null:'runner_identity_missing'):'no_queued_workflow_entry',jobId:first?.jobId||null};
    if(first&&runnerId){
      try{run=await startWorkspaceJob(db,first.jobId,userId,runnerId,workflow.id,context);claimResult={result:'claimed',jobId:run.queueJobId,runId:run.id};}
      catch(error){claimResult={result:'excluded',jobId:error.details?.jobId||first.jobId,reason:error.details?.reason||error.message||'claim_failed'};if(error.status!==409)throw error;}
    }
    const queue=await db.queueState(userId,runnerId),afterDiagnostics=await dispatchDiagnostics(db,userId,runnerId,backendOrigin);
    dispatchLog('workflow_dispatch_result',{...context,userId,workspaceId:userId,runnerId:runnerId||null,claimResult,pendingJobCount:afterDiagnostics.pendingJobCount,eligibleJobCount:afterDiagnostics.eligibleJobCount,excludedJobs:afterDiagnostics.excludedJobs});
    return {run,queue,dispatchDiagnostics:{before:beforeDiagnostics,after:afterDiagnostics,claimResult}};
  }
  async function applyQueueJobAction(db,id,userId,action,runnerId){
    const result=action==='cancel'?await db.cancel(id,userId,store.data.runs,runnerId):await db.skipPlatform(id,userId,store.data.runs,runnerId);
    const runId=result.runId;
    if(runId)await store.mutate(data=>{
      const run=data.runs[runId]||Object.values(data.runs).find(item=>item.queueJobId===id);
      if(!run||terminal.has(run.status))return;
      run.status=action==='cancel'?'cancelled':'skipped';run.control='cancel';run.activeStep=null;run.pendingIndex=null;run.pauseReason=null;run.lastError=null;run.completedAt=now();
      appendInfo(run,action==='cancel'?'Cancelled by user.':'User explicitly skipped this platform. Its submission was not verified.');
    });
    if(runId)credentials.clear(runId);
    return result;
  }
  async function retryWorkflowEntry(db,batchId,platformId,body,userId,accountService){
    const current=await db.getWorkflow(batchId,store.data.runs,userId),entry=current.entries.find(item=>item.platformId===platformId);
    check(entry,404,'Platform workflow entry not found.');check(entry.status==='failed',409,'Only a failed platform can be retried.');
    const recipe=getRecipe(store.data,platformId),product=await db.getProduct(current.productId,userId),adapter=createPlatformAdapter(recipe,{validateValues:(r,values,p)=>normalizeValues(store.data,r,values,true,{assetDirectory:store.directory,userId:p?.userId||userId,allowAnyOwner:!userId})}),validation=adapter.validateProduct(product,{overrides:body.platformOverrides?.[platformId]||{}}),errors=[...validation.errors];
    let signin,platformAccountId=null,platformAuth=null;
    if(accountService){
      try{
        const selected=body.googleAccountId||body.accountIds?.google||body.accountIds?.[platformId],account=selected?await accountService.resolve(userId,selected,platformKeyForRecipe(recipe)):null;
        if(!account)throw new Error(`Choose a configured ${recipe.name} account before retrying this platform.`);
        const auth=createPlatformAuthAdapter(recipe),flow=body.flows?.[platformId]||(account.authMode==='session'?'session':'login');
        const plan=flow==='signup'?await auth.signup(account):flow==='session'?await auth.useSession(account):await auth.login(account);
        signin=plan.signin;platformAuth=plan.configuration;platformAccountId=account.id;
      }catch(error){errors.push(error.message||'The selected platform account is unavailable.');}
    }else{
      try{signin=recipe.signinRequired===false?{mode:'session',alreadyLoggedIn:true,method:'existing',email:''}:normalizeSignin(body.signin);}catch(error){errors.push(error.message);}
      if(!errors.length&&signin.mode&&signin.mode!=='session'&&recipe.signinMethods&&!recipe.signinMethods.includes(signin.method))errors.push(`This platform does not support ${signin.method} sign-in.`);
    }
    if(errors.length)return db.replaceWorkflowEntry(batchId,platformId,{status:'failed',errors},userId);
    return db.replaceWorkflowEntry(batchId,platformId,{status:'queued',errors:[],job:{id:randomUUID(),recipe,productId:current.productId,values:validation.values,signin,platformAccountId,platformAuth,userId}},userId);
  }
  // Both the original Node regression server and Next route handler use this exact handler.
  async function handle(req,res,port) {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    try {
      const validHosts = new Set([`127.0.0.1:${port}`,`localhost:${port}`,`[::1]:${port}`]);
      check(validHosts.has(req.headers.host),403,'This server only accepts its local address.');
      const requestHost=String(req.headers.host||'');
      const baseUrl = `http://${requestHost.replace(/^localhost(?=:|$)/i,'127.0.0.1')}`;
      const url = new URL(req.url,baseUrl);
      const origin = req.headers.origin;
      const extensionOrigin = origin && /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
      const localOrigin = !origin || canonicalLocalOrigin(origin) === baseUrl;
      check(extensionOrigin || localOrigin,403,'Access from another website is not allowed.');
      const oauthCallback=url.pathname==='/api/auth/google/callback';
      check(req.headers['sec-fetch-site'] !== 'cross-site' || extensionOrigin || oauthCallback,403,'Cross-site access is not allowed.');
      if (extensionOrigin) {
        res.setHeader('Access-Control-Allow-Origin',origin);
        res.setHeader('Vary','Origin');
        res.setHeader('Access-Control-Allow-Methods','GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers','Authorization,Content-Type,X-LaunchHub');
        res.setHeader('Access-Control-Expose-Headers','Content-Disposition,X-Asset-Name');
      }
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      const bearer = (req.headers.authorization || '').replace(/^Bearer /,'');
      const method = req.method, path = decodeURIComponent(url.pathname);
      const prisma=isPostgresConfigured()?await getPrisma():null;
      const authenticatedUser=prisma?await currentUser(prisma,req):null;
      const extensionAccount=prisma?await extensionUser(prisma,bearer):null;
      const requestUser=authenticatedUser||extensionAccount;
      const platformAccounts=prisma?new PlatformAccountService(prisma):null;
      const planPlatformAccount=async(recipe,accountId,requestedFlow)=>{
        check(platformAccounts&&requestUser,401,'Sign in to use a platform account.');
        const account=accountId?await platformAccounts.resolve(requestUser.id,accountId,platformKeyForRecipe(recipe)):null;
        check(account,422,`Choose a configured ${recipe.name} account before starting this platform.`);
        const auth=createPlatformAuthAdapter(recipe),flow=requestedFlow||(account.authMode==='session'?'session':'login');
        check(['session','login','signup'].includes(flow),422,'Choose a platform session, login, or signup flow.');
        try{return flow==='session'?await auth.useSession(account):flow==='signup'?await auth.signup(account):await auth.login(account);}
        catch(error){throw httpError(error.status||422,error.message||'The selected platform account cannot use this authentication flow.');}
      };
      const authorizedRunner = prisma?!!extensionAccount:tokenMatches(bearer,store.data.bridgeToken);
      const authorizedOperator=tokenMatches(req.headers['x-launchhub-operator'],operatorToken);
      const requireOperator=()=>check(authorizedOperator,403,'Recording management is available from the operator command line.');
      const runResponse=run=>authorizedOperator||authorizedRunner?copy(run):clientRun(run);
      const assertRunAccess=run=>{if(requestUser&&!authorizedOperator){check(requestUser.id===run.ownerUserId,404,'Run not found.');if(extensionAccount)check(run.runnerId===extensionAccount.runnerId,404,'Run not found.');}};
      const publicAuthRoutes=new Set(['/api/auth/signup','/api/auth/login','/api/auth/extension/login','/api/auth/extension/refresh','/api/auth/google/start','/api/auth/google/callback','/api/auth/me']);
      if(prisma&&path.startsWith('/api/')&&path!=='/api/health'&&!publicAuthRoutes.has(path)&&path!=='/api/auth/extension')check(authenticatedUser||extensionAccount||authorizedOperator,401,'Sign in to LaunchHub to continue.');
      if(path==='/api/auth/extension'&&method==='POST')check(authenticatedUser,401,'Sign in to LaunchHub to connect the browser extension.');
      if (extensionOrigin&&!['/api/auth/extension/login','/api/auth/extension/refresh'].includes(path)) check(authorizedRunner,401,'Open the dashboard to connect this extension.');
      if (!['GET','HEAD'].includes(method)) check(req.headers['x-launchhub'] === '1',403,'Missing LaunchHub request header.');
      await store.settled();

      if (method === 'GET' && path === '/api/health') return json(res,{ok:true,version:VERSION});
      if(path==='/api/auth/signup'&&method==='POST'){
        check(prisma,503,'Account signup requires RWLA PostgreSQL.');
        const body=await bodyJson(req),signup=validateSignupInput(body);
        let user;
        try{user=await prisma.user.create({data:{username:signup.username,email:signup.email,passwordHash:await hashPassword(signup.password)},select:{id:true,email:true,username:true}});}
        catch(error){if(error?.code==='P2002')throw httpError(409,'An account with this email already exists.');throw error;}
        return json(res,{user},201);
      }
      if(path==='/api/auth/login'&&method==='POST'){
        check(prisma,503,'Account login requires RWLA PostgreSQL.');
        const body=await bodyJson(req);check(typeof body.email==='string'&&typeof body.password==='string'&&body.password.length<=1024,422,'Enter your email and password.');
        const user=await prisma.user.findUnique({where:{email:body.email.trim().toLowerCase()}});
        check(user?.passwordHash&&await verifyPassword(body.password,user.passwordHash),401,'Email or password is incorrect.');
        const session=await createAppSession(prisma,user.id);setCookie(res,req,SESSION_COOKIE,session.token);return json(res,{user:{id:user.id,email:user.email,username:user.username||user.email.split('@')[0]}});
      }
      if(path==='/api/auth/extension/login'&&method==='POST'){
        check(prisma,503,'Extension login requires RWLA PostgreSQL.');
        const body=await bodyJson(req);check(typeof body.email==='string'&&typeof body.password==='string'&&body.password.length<=1024,422,'Enter your email and password.');
        const email=body.email.trim().toLowerCase();check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=320,422,'Enter a valid email address.');
        const user=await prisma.user.findUnique({where:{email}});
        check(user?.passwordHash&&await verifyPassword(body.password,user.passwordHash),401,'Email or password is incorrect.');
        return json(res,{...(await createExtensionToken(prisma,user.id)),user:{id:user.id,email:user.email,username:user.username||user.email.split('@')[0]}},201);
      }
      if(path==='/api/auth/extension/refresh'&&method==='POST'){
        check(prisma,503,'Extension session refresh requires RWLA PostgreSQL.');
        const body=await bodyJson(req),rotated=await refreshExtensionToken(prisma,body.refreshToken);
        check(rotated,401,'Your LaunchHub extension session expired. Sign in again to reconnect Chrome.');
        return json(res,rotated);
      }
      if(path==='/api/auth/extension/logout'&&method==='POST'){
        check(prisma&&extensionAccount,401,'Your LaunchHub extension session has expired.');await revokeExtensionToken(prisma,bearer);
        return json(res,{loggedOut:true});
      }
      if(path==='/api/auth/logout'&&method==='POST'){
        check(prisma&&authenticatedUser,401,'Sign in to LaunchHub to continue.');await revokeAppSession(prisma,req);clearCookie(res,req,SESSION_COOKIE);return json(res,{loggedOut:true});
      }
      if(path==='/api/auth/profile'&&method==='PUT'){
        check(prisma&&authenticatedUser,401,'Sign in to LaunchHub to continue.');const body=await bodyJson(req),username=validateUsername(body.username);
        const user=await prisma.user.update({where:{id:authenticatedUser.id},data:{username},select:{id:true,email:true,username:true}});return json(res,{user});
      }
      if(path==='/api/auth/google/start'&&method==='GET')return startGoogleAuth(req,res,url.searchParams.get('mode'));
      if(path==='/api/auth/google/callback'&&method==='GET'){
        check(prisma,503,'Google login requires RWLA PostgreSQL.');
        try{return await finishGoogleAuth(req,res,prisma);}catch(error){const target=new URL('/login',baseUrl);target.searchParams.set('error',error.message||'Google sign-in failed.');res.writeHead(303,{Location:target.pathname+target.search,'Cache-Control':'no-store'});res.end();return;}
      }
      if(path==='/api/auth/me'&&method==='GET')return json(res,{user:authenticatedUser});
      if(path==='/api/auth/extension'&&method==='POST')return json(res,await createExtensionHandoff(prisma,authenticatedUser.id),201);
      if(path==='/api/platform-accounts'&&method==='GET'){
        check(prisma&&authenticatedUser,401,'Sign in to manage platform accounts.');
        const items=await platformAccounts.list(authenticatedUser.id);
        const platforms=activePlatformCatalog(store.data);
        return json(res,{items,googleAccounts:items.filter(item=>item.platformId==='google'),platforms});
      }
      const platformAccountMatch=path.match(/^\/api\/platform-accounts\/([a-zA-Z0-9_-]+)$/);
      const defaultGoogleMatch=path.match(/^\/api\/platform-accounts\/([a-zA-Z0-9_-]+)\/default$/);
      if(defaultGoogleMatch&&method==='PATCH'){
        check(prisma&&authenticatedUser,401,'Sign in to manage platform accounts.');
        return json(res,await platformAccounts.setDefault(authenticatedUser.id,defaultGoogleMatch[1]));
      }
      if(platformAccountMatch&&method==='PUT'){
        check(prisma&&authenticatedUser,401,'Sign in to manage platform accounts.');
        const existing=await platformAccounts.get(authenticatedUser.id,platformAccountMatch[1]);check(existing,404,'Platform account not found.');
        const body=await bodyJson(req);
        if(existing.platformId==='google'){
          check(body.authMode===undefined||body.authMode==='google',422,'Saved Google email preferences use Google sign-in.');
          return json(res,await platformAccounts.save(authenticatedUser.id,'google',{...body,authMode:'google'},existing.id));
        }
        const recipe=Object.values(store.data.recipes).find(item=>!item.archived&&!isLaunchLlamaCatalogEntry(item)&&!isSyntheticPlatformRecipe(item)&&platformKeyForRecipe(item)===existing.platformId);check(recipe,404,'Platform not found.');
        const mode=body.authMode||existing.authMode,config=platformAuthConfiguration(recipe);
        check(mode==='session'||config.supportedMethods.includes(mode),422,`${recipe.name} does not support ${mode==='google'?'Google':'email/password'} authentication in its saved recording.`);
        return json(res,await platformAccounts.save(authenticatedUser.id,existing.platformId,body,existing.id));
      }
      if(platformAccountMatch&&method==='DELETE'){
        check(prisma&&authenticatedUser,401,'Sign in to manage platform accounts.');
        return json(res,await platformAccounts.remove(authenticatedUser.id,platformAccountMatch[1]));
      }
      if(path==='/api/platform-accounts'&&method==='POST'){
        check(prisma&&authenticatedUser,401,'Sign in to manage platform accounts.');
        const body=await bodyJson(req);
        if(body.platformId==='google'){
          check(body.authMode==='google',422,'Saved Google email preferences use Google sign-in.');
          return json(res,await platformAccounts.save(authenticatedUser.id,'google',body),201);
        }
        const recipe=Object.values(store.data.recipes).find(item=>!item.archived&&!isLaunchLlamaCatalogEntry(item)&&!isSyntheticPlatformRecipe(item)&&platformKeyForRecipe(item)===body.platformId);check(recipe,404,'Platform not found.');
        const config=platformAuthConfiguration(recipe);check(body.authMode==='session'||config.supportedMethods.includes(body.authMode),422,`${recipe.name} does not support this authentication method in its saved recording.`);
        return json(res,await platformAccounts.save(authenticatedUser.id,platformKeyForRecipe(recipe),body),201);
      }
      if (method === 'GET' && path === '/api/state') {
        const runnerFreshAfter=new Date(Date.now()-45_000);
        const runnerInfo=prisma&&requestUser
          ? await prisma.extensionSession.findFirst({where:{userId:requestUser.id,expiresAt:{gt:new Date()},lastSeen:{gt:runnerFreshAfter}},orderBy:[{lastSeen:'desc'},{createdAt:'desc'}],select:{id:true,userId:true,runnerId:true,version:true,activeRunId:true,lastSeen:true}})
          : runner;
        const runnerConnected=Boolean(runnerInfo?.lastSeen&&Date.now()-new Date(runnerInfo.lastSeen).getTime()<45_000);
        const scope={userId:requestUser?.id||null,workspaceId:requestUser?.id||'legacy-shared',runnerId:runnerConnected?runnerInfo.runnerId||null:null,sessionId:runnerConnected?runnerInfo.id||null:null,backendOrigin:baseUrl};
        dispatchLog('dashboard_state_response',{...scope,runnerConnected,activeRunId:runnerConnected?runnerInfo.activeRunId||null:null});
        return json(res,{
          version:VERSION,baseUrl,scope,...(isPostgresConfigured()?{}:{bridgeToken:store.data.bridgeToken}),user:authenticatedUser||extensionAccount,
          recipes:Object.values(store.data.recipes).filter(r=>!r.archived&&!isLaunchLlamaCatalogEntry(r)&&!isSyntheticPlatformRecipe(r)).map(recipeSummary),
          runs:Object.values(store.data.runs).filter(run=>(!requestUser||run.ownerUserId===requestUser.id)&&(!extensionAccount||run.runnerId===extensionAccount.runnerId)).sort(newestRunFirst).slice(0,100).map(runSummary),
          runner:{connected:runnerConnected,runnerId:runnerConnected?runnerInfo.runnerId||null:null,version:runnerConnected?runnerInfo.version:null,...(runnerConnected?{activeRunId:runnerInfo.activeRunId||null}:{})},
        });
      }
      if(path==='/api/runner/catalog'&&method==='GET'){
        check(prisma&&extensionAccount,401,'Sign in to LaunchHub to load your saved products.');
        const db=await getWorkspace(),[productPage,accounts]=await Promise.all([
          db.listProducts(new URL('http://localhost/api/workspace/products?limit=100'),extensionAccount.id),
          platformAccounts.list(extensionAccount.id),
        ]);
        return json(res,{products:productPage.items,googleAccounts:accounts.filter(item=>item.platformId==='google'),platforms:activePlatformCatalog(store.data)});
      }
      if(path==='/api/runner/validate'&&method==='POST'){
        check(prisma&&extensionAccount,401,'Sign in to LaunchHub to validate a submission.');
        const body=await bodyJson(req),db=await getWorkspace(),service=workflowService(db,extensionAccount.id,platformAccounts,extensionAccount.runnerId);
        return json(res,await service.validate({productId:body.productId,platformIds:body.platformIds,googleAccountId:body.googleAccountId,accountIds:body.accountIds,platformOverrides:body.platformOverrides,userId:extensionAccount.id}));
      }
      if(path==='/api/runner/submit'&&method==='POST'){
        check(prisma&&extensionAccount,401,'Sign in to LaunchHub to start a submission.');
        const body=await bodyJson(req);check(body.password===undefined&&body.credentials===undefined,400,'Passwords cannot be sent from the submission form.');
        const db=await getWorkspace(),runnerId=extensionAccount.runnerId,service=workflowService(db,extensionAccount.id,platformAccounts,runnerId);
        const workflow=await service.execute({productId:body.productId,platformIds:body.platformIds,googleAccountId:body.googleAccountId,platformOverrides:body.platformOverrides,userId:extensionAccount.id,requestId:body.requestId});
        const dispatched=await dispatchWorkflow(db,workflow,extensionAccount.id,runnerId,baseUrl,'extension_submit');
        return json(res,{workflow,run:dispatched.run?runSummary(dispatched.run):null,queue:dispatched.queue,dispatchDiagnostics:dispatched.dispatchDiagnostics},201);
      }
      if(path==='/api/extension/status'&&method==='GET'){
        check(prisma&&extensionAccount,401,'Connect the extension to an authenticated LaunchHub account.');
        const runnerId=extensionAccount.runnerId;
        const db=await getWorkspace();
        const jobs=await db.listJobs(new URL('http://localhost/api/workspace/jobs?limit=100'),store.data.runs,extensionAccount.id,runnerId);
        const queue=await db.queueState(extensionAccount.id,runnerId);
        const activeJob=jobs.items.find(job=>['active','dispatching'].includes(job.status))||jobs.items.find(job=>job.status==='attention'&&job.runId&&['paused','failed'].includes(job.runStatus||''));
        const run=activeJob?.runId&&store.data.runs[activeJob.runId];
        const recentRuns=Object.values(store.data.runs).filter(item=>item.ownerUserId===extensionAccount.id&&item.runnerId===runnerId).sort(newestRunFirst).slice(0,5).map(runSummary);
        const session=await prisma.extensionSession.findFirst({where:{userId:extensionAccount.id,runnerId,expiresAt:{gt:new Date()}},select:{id:true,userId:true,runnerId:true,lastSeen:true,version:true}});
        const runnerConnected=Boolean(session?.lastSeen&&Date.now()-new Date(session.lastSeen).getTime()<45_000);
        const visibleJobs=jobs.items.map(job=>({...job,error:clientQueueError(job.error),run:job.runId&&store.data.runs[job.runId]?runSummary(store.data.runs[job.runId]):null}));
        const diagnostics=await dispatchDiagnostics(db,extensionAccount.id,runnerId,baseUrl);
        const scope={userId:extensionAccount.id,workspaceId:extensionAccount.id,runnerId,sessionId:session?.id||null,backendOrigin:baseUrl};
        dispatchLog('extension_status_response',{...scope,pendingJobCount:diagnostics.pendingJobCount,eligibleJobCount:diagnostics.eligibleJobCount,excludedJobs:diagnostics.excludedJobs,activeJobId:diagnostics.activeJobId});
        return json(res,{user:extensionAccount,runner:{connected:runnerConnected,runnerId,sessionId:session?.id||null,version:session?.version||null},scope,queue,jobs:visibleJobs,activeRun:run?runSummary(run):null,recentRuns,dispatchDiagnostics:diagnostics,attention:visibleJobs.filter(job=>job.status==='attention').slice(0,5).map(job=>({id:job.id,recipeName:job.recipeName,error:'Review this submission before resuming it.'}))});
      }
      const runnerJobMatch=path.match(/^\/api\/runner\/jobs\/([a-zA-Z0-9_-]+)\/(cancel|skip-platform)$/);
      if(runnerJobMatch&&method==='POST'){
        check(prisma&&extensionAccount,401,'Sign in to manage submissions.');
        const db=await getWorkspace();
        return json(res,await applyQueueJobAction(db,runnerJobMatch[1],extensionAccount.id,runnerJobMatch[2],extensionAccount.runnerId));
      }
      if(path==='/api/requirements/analyze'&&method==='POST'){
        const body=await bodyJson(req);
        const selectedIds=Array.isArray(body.platformIds)?body.platformIds:[];
        const recipes=selectedIds.map(id=>store.data.recipes[id]).filter(Boolean);
        return json(res,analyzePlatformRequirements({
          product:body.product||{},
          recipes,
          accountIds:body.accountIds||{},
          platformOverrides:body.platformOverrides||{},
          requireAccounts:Boolean(body.requireAccounts),
          loginMechanism:body.loginMechanism||'',
        }));
      }
      if(path==='/api/use-cases'&&method==='GET'){
        const svc=new UseCaseService({prisma,store,userId:authenticatedUser?.id});
        return json(res,{items:await svc.list()});
      }
      if(path==='/api/use-cases'&&method==='POST'){
        const svc=new UseCaseService({prisma,store,userId:authenticatedUser?.id});
        return json(res,await svc.save(await bodyJson(req)),201);
      }
      const useCaseMatch=path.match(/^\/api\/use-cases\/([a-zA-Z0-9_-]+)$/);
      if(useCaseMatch&&method==='GET'){
        const svc=new UseCaseService({prisma,store,userId:authenticatedUser?.id});
        const item=await svc.get(useCaseMatch[1]);
        check(item,404,'Use case not found.');
        return json(res,item);
      }
      if(useCaseMatch&&method==='PUT'){
        const svc=new UseCaseService({prisma,store,userId:authenticatedUser?.id});
        return json(res,await svc.save(await bodyJson(req),useCaseMatch[1]));
      }
      if(useCaseMatch&&method==='DELETE'){
        const svc=new UseCaseService({prisma,store});
        return json(res,await svc.remove(useCaseMatch[1]));
      }
      // The recorder's versioned snapshots retain their exact v1 JSON structure.
      // Workspace records use RWLA PostgreSQL when configured, SQLite for local tests.
      if(path.startsWith('/api/workspace/')) {
        check(!extensionOrigin,403,'Workspace management belongs to the local dashboard.');
        const db=await getWorkspace();
        if(path==='/api/workspace/queue/state'&&method==='GET'){
          const runnerId=extensionAccount?.runnerId||await currentRunnerId(prisma,requestUser?.id);
          await db.listJobs(new URL('http://localhost/api/workspace/jobs?limit=100'),store.data.runs,requestUser?.id,runnerId);
          const queue=await db.queueState(requestUser?.id,runnerId),diagnostics=await dispatchDiagnostics(db,requestUser?.id,runnerId,baseUrl),scope={userId:requestUser?.id||null,workspaceId:requestUser?.id||'legacy-shared',runnerId:runnerId||null,backendOrigin:baseUrl};
          dispatchLog('dashboard_queue_state_response',{...scope,pendingJobCount:diagnostics.pendingJobCount,eligibleJobCount:diagnostics.eligibleJobCount,excludedJobs:diagnostics.excludedJobs,activeJobId:diagnostics.activeJobId});
          return json(res,{...queue,runnerId,scope,dispatchDiagnostics:diagnostics});
        }
        if(path==='/api/workspace/queue/control'&&method==='POST'){
          const body=await bodyJson(req);check(['start','resume','pause'].includes(body.action),400,'Queue action must be start, pause or resume.');
          const runnerId=extensionAccount?.runnerId||await currentRunnerId(prisma,requestUser?.id);
          return json(res,await db.setQueueState(requestUser?.id,body.action==='pause'?'paused':'running',{manual:true,runnerId}));
        }
        if(path==='/api/workspace/product-fields'&&method==='GET')return json(res,{fields:productFieldCatalog(store.data.recipes)});
        if(path==='/api/workspace/products'&&method==='GET')return json(res,await db.listProducts(url,requestUser?.id));
        if(path==='/api/workspace/products'&&method==='POST')return json(res,await db.saveProduct(await bodyJson(req),undefined,requestUser?.id),201);
        const productMatch=path.match(/^\/api\/workspace\/products\/([a-zA-Z0-9_-]+)$/);
        if(productMatch&&method==='GET')return json(res,await db.getProduct(productMatch[1],requestUser?.id));
        if(productMatch&&method==='PUT'){await db.getProduct(productMatch[1],requestUser?.id);return json(res,await db.saveProduct(await bodyJson(req),productMatch[1],requestUser?.id));}
        if(productMatch&&method==='DELETE')return json(res,await db.deleteProduct(productMatch[1],requestUser?.id));
        if(path==='/api/workspace/map'&&method==='POST'){
          const body=await bodyJson(req),recipe=getRecipe(store.data,body.recipeId),product=await db.getProduct(body.productId,requestUser?.id);
          const adapter=createPlatformAdapter(recipe),mapped=adapter.mapProduct(product,body.platformOverrides||{});
          return json(res,{values:normalizeValues(store.data,recipe,mapped.values,false,{assetDirectory:store.directory,userId:product.userId||requestUser?.id,allowAnyOwner:authorizedOperator}),errors:mapped.errors,overridesRequired:mapped.overridesRequired});
        }
        if(path==='/api/workspace/campaigns'&&method==='GET')return json(res,await db.listCampaigns(url,requestUser?.id));
        if(path==='/api/workspace/campaigns'&&method==='POST'){const body=await bodyJson(req);return json(res,await db.createCampaign(body.name,requestUser?.id),201);}
        if(path==='/api/workspace/jobs'&&method==='GET'){
          const runnerId=extensionAccount?.runnerId||await currentRunnerId(prisma,requestUser?.id);
          const listing=await db.listJobs(url,store.data.runs,requestUser?.id,runnerId);
          const diagnostics=await dispatchDiagnostics(db,requestUser?.id,runnerId,baseUrl),scope={userId:requestUser?.id||null,workspaceId:requestUser?.id||'legacy-shared',runnerId:runnerId||null,backendOrigin:baseUrl};
          dispatchLog('jobs_list_response',{...scope,totalVisible:listing.total,pendingJobCount:diagnostics.pendingJobCount,eligibleJobCount:diagnostics.eligibleJobCount,excludedJobs:diagnostics.excludedJobs});
          return json(res,{...listing,scope,dispatchDiagnostics:diagnostics,items:listing.items.map(job=>({...job,error:clientQueueError(job.error),run:job.runId&&store.data.runs[job.runId]?runSummary(store.data.runs[job.runId]):null}))});
        }
        if(path==='/api/workspace/jobs'&&method==='POST'){
          const body=await bodyJson(req);check(body.password===undefined&&body.credentials===undefined,400,'Passwords must never be queued.');
          const recipe=getRecipe(store.data,body.recipeId), product=body.productId?await db.getProduct(body.productId,requestUser?.id):null;
          const adapter=createPlatformAdapter(recipe,{validateValues:(r,values,p)=>normalizeValues(store.data,r,values,true,{assetDirectory:store.directory,userId:p?.userId||requestUser?.id,allowAnyOwner:authorizedOperator})});
          const validation=adapter.validateProduct(product,{overrides:body.platformOverrides||body.values||{}});
          check(validation.valid,422,'Resolve this platform’s validation issues before queueing.',{validation:{platforms:[{platformId:recipe.id,platformName:recipe.name,valid:false,errors:validation.errors,missing:validation.missing,overridesRequired:validation.overridesRequired}]}});
          const values=validation.values;
          let signin,platformAccountId=null,platformAuth=null,userId=null;
          if(platformAccounts){const plan=await planPlatformAccount(recipe,body.platformAccountId,body.flow);signin=plan.signin;platformAccountId=body.platformAccountId;platformAuth=plan.configuration;userId=requestUser.id;}
          else {
            signin=recipe.signinRequired===false?{alreadyLoggedIn:true,method:'existing',email:''}:normalizeSignin(body.signin);
            if(!signin.alreadyLoggedIn&&signin.method!=='existing')check(platformAuthConfiguration(recipe).supportedMethods.includes(signin.method),422,`This platform does not support ${signin.method} sign-in.`);
          }
          const runnerId=await currentRunnerId(prisma,userId);
          return json(res,await db.enqueue({recipe,productId:body.productId,campaignId:body.campaignId,values,signin,userId,runnerId,platformAccountId,platformAuth}),201);
        }
        if(path==='/api/workspace/workflows'&&method==='POST'){
          const body=await bodyJson(req);check(body.password===undefined&&body.credentials===undefined,400,'Passwords must never be stored in platform workflows.');
          const session=await currentRunnerSession(prisma,requestUser?.id),runnerId=prisma?session?.runnerId||null:'local-runner',service=workflowService(db,requestUser?.id,platformAccounts,runnerId);
          const workflow=await service.execute({productId:body.productId,platformIds:body.platformIds,allPlatforms:body.allPlatforms===true,googleAccountId:body.googleAccountId,accountIds:body.accountIds,platformOverrides:body.platformOverrides,userId:requestUser?.id,requestId:body.requestId});
          const dispatched=await dispatchWorkflow(db,workflow,requestUser?.id,runnerId,baseUrl,'dashboard');
          const response=requestUser?.id?{...await db.getWorkflow(workflow.id,store.data.runs,requestUser.id),...(workflow.validation?{validation:workflow.validation}:{})}:workflow;
          const scope={userId:requestUser?.id||null,workspaceId:requestUser?.id||'legacy-shared',runnerId:runnerId||null,sessionId:session?.id||null,backendOrigin:baseUrl};
          dispatchLog('dashboard_workflow_created',{...scope,workflowId:workflow.id,requestId:body.requestId||null,jobIds:workflow.entries.map(entry=>entry.jobId).filter(Boolean),pendingJobCount:dispatched.dispatchDiagnostics?.before?.pendingJobCount??null,eligibleJobCount:dispatched.dispatchDiagnostics?.before?.eligibleJobCount??null,claimResult:dispatched.dispatchDiagnostics?.claimResult||null});
          return json(res,{...response,scope,dispatchDiagnostics:dispatched.dispatchDiagnostics},201);
        }
        if(path==='/api/workspace/workflows/validate'&&method==='POST'){
          const body=await bodyJson(req),service=workflowService(db,requestUser?.id,platformAccounts);
          return json(res,await service.validate({productId:body.productId,platformIds:body.platformIds,allPlatforms:body.allPlatforms===true,googleAccountId:body.googleAccountId,accountIds:body.accountIds,platformOverrides:body.platformOverrides,userId:requestUser?.id}));
        }
        const workflowControlMatch=path.match(/^\/api\/workspace\/workflows\/([a-zA-Z0-9_-]+)\/control$/);
        if(workflowControlMatch&&method==='POST'){
          const body=await bodyJson(req);
          check(['pause','resume','skip_platform','complete','cancel','retry_failed'].includes(body.action),400,'Unsupported campaign control action.');
          return json(res,await controlWorkflow({
            database:db,store,batchId:workflowControlMatch[1],action:body.action,userId:requestUser?.id,platformId:body.platformId,
            retryEntryFn:(bId,pId)=>retryWorkflowEntry(db,bId,pId,body,requestUser?.id,platformAccounts),
          }));
        }
        const workflowRetryMatch=path.match(/^\/api\/workspace\/workflows\/([a-zA-Z0-9_-]+)\/([a-zA-Z0-9_-]+)\/retry$/);
        if(workflowRetryMatch&&method==='POST'){
          const body=await bodyJson(req);check(body.password===undefined&&body.credentials===undefined,400,'Passwords must never be stored in platform workflows.');
          const [batchId,platformId]=workflowRetryMatch.slice(1);
          return json(res,await retryWorkflowEntry(db,batchId,platformId,body,requestUser?.id,platformAccounts),201);
        }
        const workflowMatch=path.match(/^\/api\/workspace\/workflows\/([a-zA-Z0-9_-]+)$/);
        if(workflowMatch&&method==='GET')return json(res,await db.getWorkflow(workflowMatch[1],store.data.runs,platformAccounts?requestUser?.id:undefined));
        if(path==='/api/workspace/workflows'&&method==='GET')return json(res,await db.listWorkflows(url,store.data.runs,platformAccounts?requestUser?.id:undefined));
        const jobMatch=path.match(/^\/api\/workspace\/jobs\/([a-zA-Z0-9_-]+)\/(cancel|retry|skip|skip-platform)$/);
        if(jobMatch&&method==='POST'){
          if(jobMatch[2]==='cancel'||jobMatch[2]==='skip-platform'){
            const runnerId=extensionAccount?.runnerId||await currentRunnerId(prisma,requestUser?.id);
            return json(res,await applyQueueJobAction(db,jobMatch[1],requestUser?.id,jobMatch[2],runnerId));
          }
          if(jobMatch[2]==='retry')return json(res,await db.retry(jobMatch[1],store.data.runs,requestUser?.id));
          if(jobMatch[2]==='skip')return json(res,await db.skip(jobMatch[1],requestUser?.id));
        }
        if(path==='/api/workspace/workflows'&&method==='GET')return json(res,await db.listWorkflows(url,store.data.runs,platformAccounts?requestUser?.id:undefined));
        throw httpError(404,'Workspace route not found.');
      }
      if(method==='GET'&&path==='/api/runs'){const q=(url.searchParams.get('q')||'').toLowerCase(),page=Math.max(1,parseInt(url.searchParams.get('page')||'1')||1),limit=Math.min(100,Math.max(1,parseInt(url.searchParams.get('limit')||'25')||25));const all=Object.values(store.data.runs).filter(r=>(!requestUser||r.ownerUserId===requestUser.id)&&(!extensionAccount||r.runnerId===extensionAccount.runnerId)&&`${r.recipeName} ${r.status}`.toLowerCase().includes(q)).sort(newestRunFirst);return json(res,{items:all.slice((page-1)*limit,page*limit).map(runSummary),total:all.length,page,limit});}
      if (method === 'POST' && path === '/api/import/preview') {
        requireOperator();
        const body = await bodyJson(req); return json(res,compile(body.source,body.name));
      }
      if (method === 'POST' && path === '/api/recordings') {
        requireOperator();
        const body = await bodyJson(req); const compiled = compile(body.source,body.name);
        check(body.candidateIds === undefined || (Array.isArray(body.candidateIds) && body.candidateIds.every(v=>typeof v==='string')),400,'candidateIds must be an array.');
        const recipes = await store.mutate(data=>addCompiled(data,compiled,body.candidateIds));
        return json(res,{recipes},201);
      }
      const versionsMatch=path.match(/^\/api\/recordings\/([a-zA-Z0-9_-]+)\/versions$/);
      if(versionsMatch&&method==='GET'){requireOperator();const r=getRecipe(store.data,versionsMatch[1],true);const versions=Object.values(store.data.recipeVersions||{}).filter(v=>v.id===r.id).sort((a,b)=>b.revision-a.revision).map(v=>({...copy(v),source:store.data.sources[v.sourceId]?.source,sourceHash:store.data.sources[v.sourceId]?.hash||v.sourceHash}));return json(res,{current:r.revision,versions});}
      const recipeMatch = path.match(/^\/api\/recordings\/([a-zA-Z0-9_-]+)$/);
      if (recipeMatch && method === 'GET') {const recipe=getRecipe(store.data,recipeMatch[1]);return json(res,authorizedOperator?fullRecipe(store.data,recipe):clientRecipe(recipe));}
      if (recipeMatch && method === 'DELETE') {
        requireOperator();
        const recipe = await store.mutate(data=>{const r=getRecipe(data,recipeMatch[1]);r.archived=true;r.updatedAt=now();return r;});
        return json(res,{archived:true,id:recipe.id});
      }
      if (recipeMatch && method === 'PATCH') {
        requireOperator();
        const body = await bodyJson(req);
        const recipe = await store.mutate(data=>{
          const r=getRecipe(data,recipeMatch[1]);
          data.recipeVersions ||= {};
          data.recipeVersions[`${r.id}:${r.revision}`] ||= copy(r);
          if(body.freeSlots!==undefined){check(body.freeSlots===null||['yes','no'].includes(body.freeSlots),400,'Free slots must be Yes, No or not configured.');r.freeSlots=body.freeSlots;}
          if(body.freeSlotsMessage!==undefined){check(typeof body.freeSlotsMessage==='string'&&body.freeSlotsMessage.length<=500,400,'Free slots message must be 500 characters or fewer.');r.freeSlotsMessage=body.freeSlotsMessage.trim()||null;}
          if(body.freeSlots==='yes')r.freeSlotsMessage=null;
          if(body.layout!==undefined){check(['single','grid'].includes(body.layout),400,'Choose single or grid layout.');r.layout=body.layout;}
          if(body.signinRequired!==undefined){check(typeof body.signinRequired==='boolean',400,'signinRequired must be boolean.');r.signinRequired=body.signinRequired;}
          if (body.name !== undefined) { check(typeof body.name==='string' && body.name.trim(),400,'Name is required.'); r.name=body.name.trim().slice(0,160); }
          if (body.fields !== undefined) {
            check(Array.isArray(body.fields),400,'Fields must be an array.');
            for (const patch of body.fields) {
              const f=r.fields.find(f=>f.id===patch.id); check(f,400,'Unknown field.');
              if (patch.label !== undefined) { check(typeof patch.label==='string' && patch.label.trim(),400,'Field label is required.'); f.label=patch.label.trim().slice(0,160); }
              if (patch.required !== undefined) f.required=!!patch.required;
              fieldMetadata(f,patch);
              if(f.visibleWhen)check(r.fields.some(x=>x.id===f.visibleWhen.fieldId),400,'Unknown conditional field.');
            }
          }
          if (body.repeaters !== undefined) {
            check(Array.isArray(body.repeaters) && body.repeaters.length<=20,400,'Repeatable groups must be an array of at most 20 recorded pairs.');
            const used = new Set();
            const specs = body.repeaters.map(spec=>{
              check(object(spec)&&typeof spec.fillStepId==='string'&&typeof spec.addStepId==='string',400,'A repeatable group needs both recorded step IDs.');
              const at=r.steps.findIndex(step=>step.id===spec.fillStepId);
              check(at>=0 && r.steps[at+1]?.id===spec.addStepId,400,'The input and Add click must be consecutive in the original recording.');
              const fill=r.steps[at], add=r.steps[at+1];
              check(['fill','type'].includes(fill.op)&&fill.fieldId && add.op==='click',400,'Repeatable groups require an existing recorded text fill followed by a recorded click.');
              check(!used.has(fill.fieldId),400,'Each field can only have one recorded repeater.');
              used.add(fill.fieldId);
              const field=r.fields.find(f=>f.id===fill.fieldId);
              check(field && ['text','textarea','list'].includes(field.type),400,'Only a recorded text field can be repeated.');
              field.type='list';field.maxItems=10;
              if(typeof r.savedValues?.[field.id]==='string'&&r.savedValues[field.id].trim())r.savedValues[field.id]=[r.savedValues[field.id]];
              return {fillStepId:fill.id,addStepId:add.id,fieldId:field.id,maxItems:10};
            });
            // Reverting to normal input is explicit; the recording remains unchanged.
            for(const field of r.fields)if(field.type==='list'&&!used.has(field.id)) {field.type='text';delete field.maxItems;}
            r.repeaters=specs;
          }
          if (body.success !== undefined) {
            check(body.success === null || object(body.success),400,'Success check must be an object.');
            r.success=body.success ? {target:safeText(body.success.target,4000),text:safeText(body.success.text,1000),urlIncludes:safeText(body.success.urlIncludes,2000)} : null;
            if (r.success && !Object.values(r.success).some(Boolean)) r.success=null;
          }
          if (body.stepPatches !== undefined) {
            check(Array.isArray(body.stepPatches),400,'Step corrections must be an array.');
            for (const patch of body.stepPatches) {
              const step=r.steps.find(s=>s.id===patch.id); check(step?.target,400,'Only a recorded target can be corrected.');
              check(typeof patch.target==='string' && patch.target.trim() && patch.target.length<=4000,400,'A valid selector is required.');
              r.patches.push({stepId:step.id,previous:step.target,target:patch.target,at:now()});
              step.target=patch.target;
            }
          }
          r.revision++; r.updatedAt=now(); return fullRecipe(data,r);
        });
        return json(res,recipe);
      }
      const valuesMatch = path.match(/^\/api\/recordings\/([a-zA-Z0-9_-]+)\/values$/);
      if (valuesMatch && method === 'PUT') {
        const body=await bodyJson(req);
        const result=await store.mutate(data=>{
          const r=getRecipe(data,valuesMatch[1]); r.savedValues=normalizeValues(data,r,body.values,false,{assetDirectory:store.directory,userId:requestUser?.id,allowAnyOwner:authorizedOperator});r.valuesSavedAt=now();
          return {values:r.savedValues,savedAt:r.valuesSavedAt};
        });return json(res,result);
      }
      if (path === '/api/assets' && method === 'POST') {
        const body=await bodyJson(req,29_000_000);
        check(typeof body.data==='string' && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body.data),400,'Upload must contain valid base64 file bytes.');
        const bytes=Buffer.from(body.data,'base64');check(bytes.toString('base64')===body.data,400,'Upload must contain valid base64 file bytes.');check(bytes.length>0 && bytes.length<=20_000_000,413,'Choose a non-empty file under 20 MB.');
        const asset={id:`asset_${randomUUID()}`,name:(safeText(body.name,240)||'upload.bin').replace(/[\r\n\u0000/\\]/g,'_'),type:/^[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+$/.test(body.type||'')?body.type:'application/octet-stream',size:bytes.length,createdAt:now(),...(requestUser?.id?{ownerUserId:requestUser.id}:{})};
        await writeFile(join(store.directory,'assets',asset.id),bytes,{mode:0o600,flag:'wx'});
        await store.mutate(data=>{data.assets[asset.id]=asset;return asset;});return json(res,asset,201);
      }
      const assetMatch=path.match(/^\/api\/assets\/(asset_[a-zA-Z0-9-]+)$/);
      if (assetMatch && method==='GET') {
        const asset=store.data.assets[assetMatch[1]];check(asset,404,'File not found.');
        if(!authorizedOperator&&prisma){
          check(requestUser||authorizedRunner,401,'Sign in to access this file.');
          const runId=url.searchParams.get('runId');check(runId,403,'A run reference is required to access this file.');
          const run=getRun(store.data,runId);assertRunAccess(run);
          if(requestUser)check(run.ownerUserId===requestUser.id,404,'Run not found.');
          check(hasAssetReference(run.values,asset.id),404,'File not found.');
        }
        let bytes;try{bytes=await readFile(join(store.directory,'assets',asset.id));}catch(error){if(error.code==='ENOENT'||error.code==='EISDIR')throw httpError(404,'File not found.');throw error;}
        res.writeHead(200,{'Content-Type':asset.type,'Content-Length':bytes.length,'Content-Disposition':`attachment; filename="upload"; filename*=UTF-8''${encodeURIComponent(asset.name)}`,'X-Asset-Name':encodeURIComponent(asset.name),'Cache-Control':'no-store'});res.end(bytes);return;
      }
      if (method==='POST' && path==='/api/runs') {
        const body=await bodyJson(req);
        check(body.password===undefined&&body.credentials===undefined,400,'Use the temporary credentials endpoint for a website password.');
        let metadata={userId:requestUser?.id,allowAnyOwner:authorizedOperator};
        if(platformAccounts){
          const recipe=getRecipe(store.data,body.recipeId),plan=await planPlatformAccount(recipe,body.platformAccountId,body.flow);
          body.signin=plan.signin;metadata={...metadata,platformAccountId:body.platformAccountId,platformAuth:plan.configuration};
        }
        const run=await createRun(body,null,metadata); return json(res,{run:runResponse(run)},201);
      }
      const runMatch=path.match(/^\/api\/runs\/([a-zA-Z0-9_-]+)$/);
      if (runMatch && method==='GET') {const run=getRun(store.data,runMatch[1]);assertRunAccess(run);return json(res,runResponse(run));}
      const credentialConsumeMatch=path.match(/^\/api\/runs\/([a-zA-Z0-9_-]+)\/credentials\/consume$/);
      if(credentialConsumeMatch&&method==='POST'){
        const run=getRun(store.data,credentialConsumeMatch[1]);assertRunAccess(run);
        check(authorizedRunner,401,'Only the connected extension can consume a platform credential.');
        check(!terminal.has(run.status)&&!run.requiresRestart,409,'This run cannot receive sign-in credentials.');
        check(run.signin?.method==='email-password'&&!run.signin.alreadyLoggedIn,400,'This run does not need an email/password sign-in.');
        const body=await bodyJson(req,12_000);let secret;
        if(run.platformAccountId){
          check(platformAccounts&&extensionAccount?.id===run.ownerUserId,401,'The connected extension does not own this platform account.');
          const recipe=store.data.recipes[run.recipeId];check(recipe,404,'Run not found.');
          secret=await platformAccounts.consumeSecret(extensionAccount.id,run.platformAccountId,platformKeyForRecipe(recipe));
        }else{
          secret=credentials.take(run.id);check(secret,404,'The temporary password is unavailable. Start a new run and enter it again.');
        }
        return json(res,encryptCredentialForExtension(secret,body.publicKey));
      }
      const credentialMatch=path.match(/^\/api\/runs\/([a-zA-Z0-9_-]+)\/credentials$/);
      if(credentialMatch&&method==='POST') {
        const run=getRun(store.data,credentialMatch[1]);
        assertRunAccess(run);
        check(!terminal.has(run.status)&&!run.requiresRestart,409,'This run cannot receive sign-in credentials.');
        check(run.signin?.method==='email-password'&&!run.signin.alreadyLoggedIn,400,'This run does not need an email/password sign-in.');
        check(!run.platformAccountId,403,'Update this password only in the encrypted platform account settings.');
        const body=await bodyJson(req,10_000);
        return json(res,credentials.put(run.id,body.password));
      }
      const authStateMatch=path.match(/^\/api\/runs\/([a-zA-Z0-9_-]+)\/auth\/state$/);
      if(authStateMatch&&method==='POST'){
        check(authorizedRunner,401,'Only the connected runner can report authentication progress.');
        const current=getRun(store.data,authStateMatch[1]);assertRunAccess(current);
        check(!current.requiresRestart&&!terminal.has(current.status),409,'This run cannot continue authentication.');
        const body=await bodyJson(req,16_000);
        check(typeof body.transitionId==='string'&&/^[a-zA-Z0-9_-]{8,160}$/.test(body.transitionId),400,'A valid authentication transition ID is required.');
        check(body.provider==null||['google','email-password'].includes(body.provider),400,'Unsupported authentication provider.');
        const allowedReasons=new Set(['account','consent','verification','callback','session','user','timeout','cancelled','provider','unknown']);
        check(body.reason==null||allowedReasons.has(body.reason),400,'Unsupported authentication status reason.');
        const run=await store.mutate(data=>{
          const saved=getRun(data,authStateMatch[1]);assertRunAccess(saved);
          if(saved.authState?.transitionId===body.transitionId)return saved;
          let next;
          try{next=applyAuthTransition(saved.authState||initialAuthState(),body,now());}
          catch(error){check(false,error.code==='AUTH_EVIDENCE_REQUIRED'?422:409,error.message);}
          if(next.state==='AUTH_SUCCESS'){
            const verifiedTargets=new Set([saved.platformAuth?.selectors?.ready,...(saved.steps||[]).map(step=>step.authAfterTarget),...(saved.authBlocks||[]).map(block=>block.afterTarget)].filter(value=>typeof value==='string'&&value));
            check(verifiedTargets.has(body.verifiedTarget),422,'The verified authentication target does not match this platform run.');
          }
          saved.authState=next;saved.updatedAt=now();
          return saved;
        });
        return json(res,{ok:true,authState:run.authState});
      }
      const eventMatch=path.match(/^\/api\/runs\/([a-zA-Z0-9_-]+)\/events$/);
      if (eventMatch && method==='POST') {
        check(authorizedRunner,401,'Only the connected runner can report execution.');
        assertRunAccess(getRun(store.data,eventMatch[1]));
        const body=await bodyJson(req,2_100_000);
        check(typeof body.eventId==='string' && body.eventId.length<=160 && eventKinds.has(body.kind),400,'Valid eventId and kind required.');
        const run=await store.mutate(data=>{
          const run=getRun(data,eventMatch[1]);
          check(!run.requiresRestart||['info','cancelled'].includes(body.kind),409,'Start a new run to use the updated recording.');
          if (run.events.some(e=>e.eventId===body.eventId)) return run;
          const index=body.index ?? run.cursor;
          check(Number.isInteger(index) && index>=0 && index<=run.steps.length,400,'Invalid step index.');
          if (run.status==='cancelled') { check(['info','cancelled'].includes(body.kind),409,'Run was cancelled.'); }
          if (['completed','verified','pending_verification','skipped'].includes(run.status)) check(body.kind==='info',409,'Run has ended.');
          if (body.kind==='started') {
            check(!['pause','cancel'].includes(run.control),409,'Run is paused or cancelled.');
            check(!run.activeStep || run.pauseReason==='auth',409,'A step was already dispatched. Resolve its result before resuming.');
            run.status='running';run.lastError=null;
          } else if (body.kind==='step_started') {
            check(run.control!=='pause' && run.control!=='cancel',409,'Run is paused or cancelled.');
            check(index===run.cursor && !run.activeStep,409,'Step is out of order or already dispatched.');
            check(index<run.steps.length,400,'There are no remaining steps.');
            run.activeStep={index,id:run.steps[index].id,startedAt:now()};run.pendingIndex=index;run.status='running';
          } else if (body.kind==='step_completed') {
            check(index===run.cursor && run.activeStep?.index===index,409,'Step completion does not match the saved checkpoint.');
            run.cursor++;run.activeStep=null;run.pendingIndex=null;run.lastError=null;run.pauseReason=null;
          } else if (body.kind==='paused' || body.kind==='failed') {
            check(index===run.cursor&&(!run.activeStep||run.activeStep.index===index),409,'The step changed before this failure was saved.');
            run.status=body.kind;run.pauseReason=safeText(body.details?.reason,100)||body.kind;run.lastError=safeText(body.message)||'Stopped at the current step.';
          } else if (['completed','verified','pending_verification'].includes(body.kind)) {
            check(run.cursor===run.steps.length && !run.activeStep,409,'The recording still has uncompleted steps.');
            if (body.kind==='verified') check(run.success && body.details?.evidence,422,'A configured success check and observed evidence are required.');
            if (body.kind==='pending_verification') check(body.details?.receiptType==='email_verification' && body.details?.confirmationText,422,'A verified email-verification receipt is required.');
            run.status=body.kind;run.completedAt=now();run.resultUrl=safeText(body.url,2000);run.confirmationText=safeText(body.details?.confirmationText,280)||null;run.lastError=null;
          } else if (body.kind==='cancelled') {run.status='cancelled';run.control='cancel';}
          if (Number.isInteger(body.tabId)) run.tabId=body.tabId;
          run.events.push({eventId:body.eventId,index,kind:body.kind,message:safeText(body.message),url:safeText(body.url,2000),details:cleanDetails(body.details),at:now()});
          run.updatedAt=now();return run;
        });
        if(body.kind==='failed'&&['NO_FREE_SLOT','OPENHUNTS_SLOT_DETECTION'].includes(body.details?.code)&&new URL(run.origin||'').hostname.replace(/^www\./,'')==='openhunts.com'){
          const noSlots=body.details.code==='NO_FREE_SLOT';
          if(noSlots)await store.mutate(data=>{const recipe=data.recipes[run.recipeId];if(recipe){recipe.freeSlots='no';recipe.freeSlotsMessage='No free slots currently available.';recipe.updatedAt=now();}});
          if(run.queueJobId)await (await getWorkspace()).attention(run.queueJobId,noSlots?'No free slots currently available.':'OpenHunts free-slot detection failed. Review the dropdown state before retrying.');
        }else{
          if(body.kind==='step_completed'&&body.details?.freeSlotsAvailable===true&&new URL(run.origin||'').hostname.replace(/^www\./,'')==='openhunts.com')await store.mutate(data=>{const recipe=data.recipes[run.recipeId];if(recipe){recipe.freeSlots='yes';recipe.freeSlotsMessage=null;recipe.updatedAt=now();}});
          if(run.queueJobId)await (await getWorkspace()).heartbeat(run.id,extensionAccount?.id||run.ownerUserId,run.cursor,{resume:run.status==='running',runnerId:extensionAccount?.runnerId||run.runnerId});
        }
        if(terminal.has(run.status))credentials.clear(run.id);if(body.kind==='step_completed'&&body.details?.op==='auth'&&run.platformAccountId&&extensionAccount?.id===run.ownerUserId)await platformAccounts?.setStatus(extensionAccount.id,run.platformAccountId,'verified').catch(()=>{});return json(res,runResponse(run));
      }
      const controlMatch=path.match(/^\/api\/runs\/([a-zA-Z0-9_-]+)\/control$/);
      if (controlMatch && method==='POST') {
        const body=await bodyJson(req);check(['pause','cancel','resume'].includes(body.action),400,'Unknown control action.');
        assertRunAccess(getRun(store.data,controlMatch[1]));
        const run=await store.mutate(data=>{
          const r=getRun(data,controlMatch[1]);
          if (body.action==='cancel') {if (terminal.has(r.status)) return r;if(r.authState&&!isTerminalAuthState(r.authState.state))r.authState=applyAuthTransition(r.authState,{state:'AUTH_CANCELLED',reason:'cancelled',transitionId:`cancel_${randomUUID()}`},now());r.status='cancelled';r.control='cancel';appendInfo(r,'Cancelled by user.');return r;}
          check(!r.requiresRestart,409,'Open the platform and start a new run with your saved product data.');
          check(!terminal.has(r.status),409,'This run has already ended.');
          if (body.action==='pause') {r.control='pause';if(r.status==='ready')r.status='paused';appendInfo(r,'Pause requested; an in-flight action may finish.');return r;}
          if(body.resolution==='skip') {
            check(Number.isInteger(body.expectedIndex),409,'The step changed. Refresh the run before skipping.');
            if(body.expectedIndex<r.cursor&&r.events.some(event=>event.kind==='step_skipped'&&event.index===body.expectedIndex))return r;
            check(canSkip(r),409,'This step cannot be skipped while its result is uncertain, authentication is required, or payment is required.');
            check(body.expectedIndex===r.cursor,409,'The step changed. Refresh the run before skipping.');
            const step=r.steps[r.cursor];
            const activeStep=r.activeStep?.index===r.cursor;
            const mayHavePartiallyCompleted=activeStep&&!['auth','wait','log','switchTab'].includes(step.op);
            r.events.push({eventId:randomUUID(),kind:'step_skipped',index:r.cursor,message:'User explicitly skipped this step; execution is not verified.',details:{sourceLine:step.line,stepId:step.id,op:step.op,target:step.target,requestedWhileActive:activeStep,mayHavePartiallyCompleted},at:now()});
            r.cursor++;r.activeStep=null;r.pendingIndex=null;r.control=null;r.status='ready';r.pauseReason=null;r.lastError=null;r.updatedAt=now();return r;
          }
          // Duplicate CONTROL delivery must not clear an active step in a resumed run.
          if (['ready','running'].includes(r.status) && !r.control) return r;
          if (r.activeStep) {
            const nonMutating=['auth','wait','log','switchTab'].includes(r.steps[r.cursor]?.op);
            check(nonMutating || ['retry','done'].includes(body.resolution),409,'Check the browser, then choose Retry step or Mark handled to resolve the interrupted action.');
            if (body.resolution==='done') {appendInfo(r,'User marked the interrupted step as handled.',{stepId:r.steps[r.cursor]?.id});r.cursor++;}
            else appendInfo(r,nonMutating?'Resuming the waiting step.':'User requested an explicit retry of the interrupted step.');
            r.activeStep=null;r.pendingIndex=null;
          }
          r.control=null;r.status='ready';r.pauseReason=null;r.lastError=null;r.updatedAt=now();return r;
        });if(body.action==='cancel'&&run.status==='cancelled'&&run.queueJobId){const db=await getWorkspace();await db.cancel(run.queueJobId,run.ownerUserId,store.data.runs,run.runnerId);}if(body.action==='resume'&&body.resolution==='skip'&&run.queueJobId){const db=await getWorkspace();await db.heartbeat(run.id,run.ownerUserId,run.cursor,{resume:true,runnerId:run.runnerId});}if(terminal.has(run.status))credentials.clear(run.id);return json(res,runResponse(run));
      }
      const repairMatch=path.match(/^\/api\/runs\/([a-zA-Z0-9_-]+)\/repair$/);
      if(repairMatch && method==='POST') {
        requireOperator();
        const body=await bodyJson(req);
        const run=await store.mutate(data=>{
          const r=getRun(data,repairMatch[1]);check(['paused','failed','ready'].includes(r.status),409,'Pause this run before changing a selector.');
          check(Number.isInteger(body.index) && body.index>=r.cursor && body.index<r.steps.length,400,'Only an uncompleted step can be repaired.');
          const step=r.steps[body.index];check(step.target && typeof body.target==='string' && body.target.trim() && body.target.length<=4000,400,'Supply a selector for this recorded step.');
          const previous=step.target;step.target=body.target.trim();
          const recipe=getRecipe(data,r.recipeId,true);const saved=recipe.steps.find(s=>s.id===step.id);
          if(saved){recipe.patches.push({stepId:step.id,previous:saved.target,target:step.target,at:now()});saved.target=step.target;recipe.revision++;recipe.updatedAt=now();}
          appendInfo(r,'User corrected the selector; original recording is preserved.',{stepId:step.id,previous,target:step.target});return r;
        });return json(res,run);
      }
      if(path==='/api/runner/heartbeat' && method==='POST') {
        check(authorizedRunner,401,'Open the dashboard to connect this extension.');
        const body=await bodyJson(req),runnerId=extensionAccount?.runnerId||safeText(body.runnerId,100)||'local-runner',runnerUserId=extensionAccount?.id;
        if(extensionAccount&&body.runnerId)check(body.runnerId===extensionAccount.runnerId,403,'This browser runner is not connected to the signed-in account.');
        const submittedActiveRunId=safeText(body.activeRunId,100)||null;
        let activeRunId=submittedActiveRunId,staleRunId=null;
        if(activeRunId){
          const reported=store.data.runs[activeRunId];
          if(extensionAccount&&reported)check(reported.ownerUserId===runnerUserId&&reported.runnerId===runnerId,404,'Run not found.');
          if(!reported||terminal.has(reported.status)){staleRunId=activeRunId;activeRunId=null;}
        }
        if(extensionAccount)await touchExtensionRunner(prisma,bearer,{extensionId:safeText(body.extensionId,64),version:safeText(body.version,30),activeRunId});
        else Object.assign(runner,{lastSeen:now(),userId:null,runnerId,extensionId:safeText(body.extensionId,64),activeRunId,version:safeText(body.version,30)});
        let heartbeatSessionId=null;
        if(extensionAccount){const session=await prisma.extensionSession.findFirst({where:{userId:runnerUserId,runnerId,expiresAt:{gt:new Date()}},select:{id:true}});heartbeatSessionId=session?.id||null;}
        let activeRun=activeRunId&&store.data.runs[activeRunId];
        let dispatchedRun=null,queuePending=false,queueDiag=null,claimResult=null;
        if((extensionAccount||(authorizedRunner&&!prisma))&&!staleRunId){
          const db=await getWorkspace();
          if(activeRun?.queueJobId)await db.heartbeat(activeRun.id,runnerUserId||activeRun.ownerUserId,activeRun.cursor,{resume:activeRun.status==='running',runnerId});
          await db.recover(store.data.runs,{userId:runnerUserId,runnerId});
          queueDiag=await dispatchDiagnostics(db,runnerUserId,runnerId,baseUrl);
          dispatchLog('runner_heartbeat_scope',{backendOrigin:baseUrl,userId:runnerUserId||null,workspaceId:runnerUserId||'legacy-shared',runnerId:runnerId||null,sessionId:heartbeatSessionId,reportedActiveRunId:submittedActiveRunId,acceptedActiveRunId:activeRunId,pendingJobCount:queueDiag.pendingJobCount,eligibleJobCount:queueDiag.eligibleJobCount,excludedJobs:queueDiag.excludedJobs,queueStatus:queueDiag.queueStatus,manualPaused:queueDiag.manualPaused});
          if(!activeRunId){
            const runnerJobs=(await db.listJobs(new URL('http://localhost/api/workspace/jobs?limit=100'),store.data.runs,runnerUserId,runnerId)).items;
            const activeJob=runnerJobs.find(job=>job.status==='active');
            const interrupted=activeJob?.runId&&store.data.runs[activeJob.runId];
            const lastCheckpointAt=Date.parse(activeJob?.heartbeatAt||interrupted?.updatedAt||interrupted?.createdAt||0);
            if(['running','ready'].includes(interrupted?.status)&&Date.now()-lastCheckpointAt>90_000){
              await store.mutate(data=>{const run=data.runs[interrupted.id];run.status='paused';run.control='pause';run.pauseReason='restart';run.lastError='Chrome reconnected without its active run checkpoint. Inspect the website and current step before resuming.';appendInfo(run,run.lastError);});
              await db.reconcile(store.data.runs,{userId:runnerUserId,runnerId});await db.setQueueState(runnerUserId,'paused');
            }else if(interrupted&&['running','ready'].includes(interrupted.status)){
              // A server restart may have lost the worker's in-memory state. Hand
              // the existing run back to that same runner; never claim a second job.
              dispatchedRun=interrupted;
            }
            queuePending=queueDiag.queueStatus==='running'&&queueDiag.eligibleJobCount>0;
            if(!dispatchedRun&&queueDiag.queueStatus==='running'&&queueDiag.eligibleJobCount>0){
              try{dispatchedRun=await startWorkspaceJob(db,null,runnerUserId,runnerId,null,{backendOrigin:baseUrl,source:'heartbeat'});claimResult={result:'claimed',jobId:dispatchedRun.queueJobId,runId:dispatchedRun.id};}
              catch(error){claimResult={result:'excluded',jobId:error.details?.jobId||null,reason:error.details?.reason||error.message||'claim_failed',...error.details};if(error.status!==409)throw error;}
            }
          }
          if(dispatchedRun&&!claimResult)claimResult={result:'existing_run_replayed',jobId:dispatchedRun.queueJobId||null,runId:dispatchedRun.id};
          queueDiag=await dispatchDiagnostics(db,runnerUserId,runnerId,baseUrl);
          queuePending=queueDiag.queueStatus==='running'&&queueDiag.eligibleJobCount>0;
        }else if(staleRunId){
          claimResult={result:'not_attempted',reason:'reported_run_terminal',jobId:null,runId:staleRunId};
        }
        const scope={userId:runnerUserId||null,workspaceId:runnerUserId||'legacy-shared',runnerId:runnerId||null,sessionId:heartbeatSessionId,backendOrigin:baseUrl};
        const responseDiagnostics=queueDiag?{...queueDiag,claimResult}: {userId:scope.userId,workspaceId:scope.workspaceId,runnerId:scope.runnerId,backendOrigin:baseUrl,pendingJobCount:null,eligibleJobCount:null,excludedJobs:[],claimResult};
        dispatchLog('runner_heartbeat_response',{...scope,submittedActiveRunId,acceptedActiveRunId:activeRunId,serverRunId:dispatchedRun?.id||null,queuePending,dispatchDiagnostics:responseDiagnostics});
        return json(res,{ok:true,run:dispatchedRun?runSummary(dispatchedRun):null,queuePending,scope,dispatchDiagnostics:responseDiagnostics,...(staleRunId?{stopRunId:staleRunId}:{})});
      }
      if(path.startsWith('/api/')) throw httpError(404,'API route not found.');
      check(['GET','HEAD'].includes(method),405,'Method not allowed.');
      const relative=path==='/'?'index.html':path.replace(/^\//,'');
      const file=resolve(ROOT,'legacy','public',relative);
      check(file.startsWith(join(ROOT,'legacy','public')+'/'),403,'Invalid path.');
      let bytes;try{bytes=await readFile(file);}catch(error){if(error.code==='ENOENT'||error.code==='EISDIR')throw httpError(404,'Page not found.');throw error;}
      res.writeHead(200,{'Content-Type':media[extname(file)]||'application/octet-stream','Cache-Control':'no-cache','Content-Length':bytes.length});res.end(method==='HEAD'?undefined:bytes);
    } catch (error) {
      if (!res.headersSent) json(res,{error:error.status?error.message:'LaunchHub hit a temporary service problem. Refresh the queue before retrying; your submission may already be queued.',details:error.details},error.status||500);
      else res.destroy();
      if (!error.status) console.error('[LaunchHub]',error.name||'Error',error.code||'',error.message||'');
    }
  }
  const server = http.createServer((req,res)=>handle(req,res,server.address()?.port));
  server.requestTimeout=30_000;
  server.on('close',()=>{credentials.close();Promise.resolve(workspace).then(db=>db?.close?.()).catch(()=>{});});
  return {server,handle,store,runner,operatorToken};
}
