import {patchFourSites} from './sites/four-fixes.mjs';
import {patchLateSites} from './sites/late-fixes.mjs';
import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { Store } from './store.mjs';
import { WorkspaceDatabase, mapProduct } from './workspace/database.mjs';
import { fieldMetadata, mappingKey, productFieldCatalog } from './workspace/fields.mjs';
import { compileRecording } from '../shared/recording.js';
import { expandRecordedRepeats } from './repeaters.mjs';
import { normalizeSignin, temporaryCredentials } from './signin.mjs';
import { configureAIPulse, configureFindASaaS, configureFindasaasSession, configureCurateclick, fixAIPulsePricing, validPrice } from './site-updates.mjs';

import {patchCurateclick,patchCurateclickFinal,normalizeCurateTags} from './sites/curateclick.mjs';
import {configureNoonlaunch,patchNoonlaunchSession} from './sites/noonlaunch.mjs';
import {configureShipgrowth,patchShipgrowthAuth} from './sites/shipgrowth.mjs';
import {patchFindasaas,patchFindasaasSubmission} from './sites/findasaas.mjs';

import {submissionPlatforms,configureSubmissionPlatform} from './sites/submission-platforms.mjs';

export const VERSION = '2.1.0';
const COMPILER_VERSION = 2;
// Next compiles route modules into .next; resolve project files from the running project.
export const ROOT = existsSync(join(process.cwd(),'recordings','archive','source.uiv.txt')) ? process.cwd() : resolve(dirname(fileURLToPath(import.meta.url)), '..');
const now = () => new Date().toISOString();
const copy = value => structuredClone(value);
const terminal = new Set(['completed', 'verified', 'pending_verification', 'cancelled']);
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
  for (const key of ['reason','target','operation','evidence','title','note','selector','result','fileCount','handledBy','pending','sourceLine','op','manual','valueVerified','uncertain','dispatched','uploadAssigned','uploadPersistenceVerified','inputReplaced','code','targetLabel','transport','nextTarget','automaticResume','tabIndex','selectedRecordedTab','lastSelectionTarget','lastSelectionLabel','lastSelectionVerified','nativePickerClosed','selectionVerified','recordedOption','selectionObserved','optionMenuClosed','completedCount','failedStepNumber','screenshot','confirmationText','receiptType','firstSaveRejected']) {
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
  return { id:recipe.id, name:recipe.name, origin:recipe.origin, startUrl:recipe.startUrl, stepCount:recipe.steps.length, fieldCount:recipe.fields.length, revision:recipe.revision, createdAt:recipe.createdAt, updatedAt:recipe.updatedAt };
}
function currentStep(run) {
  const step=run.steps[run.cursor];
  return step ? {number:run.cursor+1,action:step.op} : null;
}
function clientError(run) {
  if(!run.lastError)return null;
  if(run.requiresRestart)return 'Start a new submission to use the updated platform configuration.';
  const event=run.events.at(-1);
  if(event&&['failed','paused'].includes(event.kind)&&(run.steps[run.cursor]?.phase||run.steps[run.cursor]?.siteAction?.startsWith('platform-auth')||['auth','verification','dialog'].includes(run.pauseReason)))return safeText(event.message,900);
  if(event?.kind==='failed'&&event.details?.failedStepNumber)return safeText(event.message,900);
  if(run.pauseReason==='auth'||run.pauseReason==='credentials')return 'Website sign-in needs attention in the opened tab.';
  if(run.events.at(-1)?.details?.code==='NO_FREE_SLOT')return 'No available free slot could be verified. Check the queue before retrying.';
  if(run.cursor>=run.steps.length)return 'The final result needs to be checked on the website.';
  return `Step ${run.cursor+1} could not finish. Open the website tab to check its state.`;
}
function canSkip(run) {
  const step=run.steps[run.cursor];
  return !!step&&!run.requiresRestart&&['paused','failed'].includes(run.status)&&
    !['auth','verification','credentials','dialog'].includes(run.pauseReason)&&
    !['auth','goto','switchTab'].includes(step.op)&&!step.authEntry&&
    !['first-save','seo-open','final-save','shipgrowth-analyze','shipgrowth-slot','shipgrowth-publish','noonlaunch-next'].includes(step.siteAction)&&
    !['PAYMENT_REQUIRED','SUBMISSION_UNCERTAIN','HUMAN_REQUIRED','WEBSITE_REVIEW'].includes(run.events.at(-1)?.details?.code);
}
function runSummary(run) {
  return { skippedCount:run.events.filter(e=>e.kind==='step_skipped').length,canSkip:canSkip(run), id:run.id, recipeId:run.recipeId, recipeName:run.recipeName, status:run.status, cursor:run.cursor, totalSteps:run.steps.length, stepCount:run.steps.length, currentStep:currentStep(run), createdAt:run.createdAt, updatedAt:run.updatedAt, lastError:clientError(run), activeStep:run.activeStep?{index:run.activeStep.index,startedAt:run.activeStep.startedAt}:null, pendingIndex:run.activeStep?.index, pauseReason:run.pauseReason, control:run.control, tabId:run.tabId, resultUrl:run.resultUrl,confirmationText:run.confirmationText||null,signin:run.signin||null,requiresRestart:!!run.requiresRestart };
}
function clientRecipe(recipe) {
  return {...recipeSummary(recipe),formProfile:recipe.formProfile||null,layout:recipe.layout||(recipe.formProfile==='aipulse-v140'?'single':'grid'),signinRequired:recipe.signinRequired!==false,signinMethods:recipe.signinMethods,fields:recipe.fields.map(f=>{const {id,label,type,required,multiple,maxItems,maxFileBytes,allowBlankRows,mustAccept,help,fixedValue,defaultValue,widget,options,visibleWhen,transform,validation}=f;return {id,label,type,required,multiple,maxItems,maxFileBytes,allowBlankRows,mustAccept,help,fixedValue,defaultValue,widget,options,visibleWhen,transform,validation,productKey:mappingKey(f,recipe)}}),savedValues:copy(recipe.savedValues),valuesSavedAt:recipe.valuesSavedAt||null,signinPreferences:copy(recipe.signinPreferences||null)};
}
function clientRun(run) {
  const labels={started:'Submission started.',paused:'Submission paused.',failed:'The current step could not finish.',completed:'Submission steps completed.',verified:'Configured website result verified.',pending_verification:'Submission received; email verification required.',cancelled:'Submission cancelled.',info:'Submission status updated.'};
  return {...runSummary(run),events:run.events.map(({eventId,index,kind,at})=>({eventId,index,kind,message:kind==='step_started'?`Step ${index+1} started.`:kind==='step_completed'?`Step ${index+1} completed.`:kind==='step_skipped'?`Step ${index+1} skipped by user.`:labels[kind]||'Submission status updated.',at}))};
}
function fullRecipe(data, recipe) {
  const source = data.sources[recipe.sourceId];
  return { ...copy(recipe), source:source.source, normalizedSource:source.normalizedSource, audit:source.audit, adjustments:source.adjustments, sourceHash:source.hash, actionCount:source.actionCount };
}
function compile(source, name) {
  check(typeof source === 'string' && source.trim(),400,'Paste a UI.Vision recording first.');
  check(source.length <= 1_000_000,413,'Recording exceeds 1 MB.');
  return compileRecording(source, { name:safeText(name,160) || 'Recording' });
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
function normalizeValues(data, recipe, values, required = true) {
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
        check(object(file) && typeof file.assetId === 'string',422,`Choose a real file for ${field.label}.`);
        const asset = data.assets[file.assetId];
        check(asset,422,`The file for ${field.label} is missing. Upload it again.`);
        check(!field.maxFileBytes||asset.size<=field.maxFileBytes,422,`A file for ${field.label} exceeds ${field.maxFileBytes/1000} KB.`);
        return { assetId:asset.id,name:asset.name,type:asset.type,size:asset.size };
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
  const store = await new Store(dataDir).init();
  const operatorKeyPath=join(store.directory,'operator.key');
  try { await writeFile(operatorKeyPath,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'}); }
  catch(error) { if(error.code!=='EEXIST')throw error; }
  const operatorToken=(await readFile(operatorKeyPath,'utf8')).trim();
  check(/^[a-f0-9]{64}$/.test(operatorToken),500,'Invalid local operator key.');
  const credentials=temporaryCredentials();
  const runner = { lastSeen:null,extensionId:null,activeRunId:null,version:null };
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
  if(seed && Object.values(store.data.recipes).some(r=>!r.archived&&r.formProfile==='aipulse-v140'&&!r.aiPulsePricingFixed)) {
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
      const raw=spec.id==='betterlaunch'?'betterlaunch.uiv.txt':spec.id==='tinylaunch'?'tinylaunch-profile.uiv.txt':null;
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
  let workspace=null;
  function getWorkspace(){if(!workspace){workspace=new WorkspaceDatabase(store.directory,ROOT);workspace.importDrafts(store.data.recipes);workspace.recover(store.data.runs);}return workspace;}
  async function createRun(body,queueJobId){
    check(body.password===undefined&&body.credentials===undefined,400,'Use the temporary credentials endpoint for a website password.');
    let signin=normalizeSignin(body.signin);
        const run=await store.mutate(data=>{
          const recipe=getRecipe(data,body.recipeId);
          if(body.expectedRevision!==undefined)check(recipe.revision===body.expectedRevision,409,'The recipe changed before dispatch.');
          const values=normalizeValues(data,recipe,body.values);
          if(signin.mode&&recipe.signinMethods&&signin.mode!=='session')check(recipe.signinMethods.includes(signin.method),422,'This website does not support that sign-in method.');
          if(recipe.signinRequired===false)signin={alreadyLoggedIn:true,method:'existing',email:''};
          if(['findasaas-v150','curateclick-v210','shipgrowth-v210','noonlaunch-v210'].includes(recipe.formProfile)&&signin.firstTime===undefined)signin={...signin,firstTime:false};
          let steps;
          try {steps=expandRecordedRepeats(recipe,values);}catch(error){throw httpError(422,error.message);}
          const run={id:`run_${randomUUID()}`,compilerVersion:COMPILER_VERSION,bindingVersion:2,recipeId:recipe.id,recipeName:recipe.name,recipeRevision:recipe.revision,sourceHash:recipe.sourceHash,origin:recipe.origin,startUrl:recipe.startUrl,allowedOrigins:recipe.allowedOrigins||[recipe.origin],steps,fields:copy(recipe.fields),authBlocks:copy(recipe.authBlocks||[]),values,signin,success:copy(recipe.success),status:'ready',cursor:0,activeStep:null,pendingIndex:null,control:null,pauseReason:null,events:[],createdAt:now(),updatedAt:now()};
          if(queueJobId)run.queueJobId=queueJobId;
          data.runs[run.id]=run;recipe.savedValues=copy(values);recipe.signinPreferences=copy(signin);recipe.valuesSavedAt=now();return run;
        });
    return run;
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
      const baseUrl = `http://${req.headers.host}`;
      const url = new URL(req.url,baseUrl);
      const origin = req.headers.origin;
      const extensionOrigin = origin && /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
      const localOrigin = !origin || origin === baseUrl;
      check(extensionOrigin || localOrigin,403,'Access from another website is not allowed.');
      check(req.headers['sec-fetch-site'] !== 'cross-site' || extensionOrigin,403,'Cross-site access is not allowed.');
      if (extensionOrigin) {
        res.setHeader('Access-Control-Allow-Origin',origin);
        res.setHeader('Vary','Origin');
        res.setHeader('Access-Control-Allow-Methods','GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers','Authorization,Content-Type,X-LaunchHub');
        res.setHeader('Access-Control-Expose-Headers','Content-Disposition,X-Asset-Name');
      }
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      const bearer = (req.headers.authorization || '').replace(/^Bearer /,'');
      const authorizedRunner = tokenMatches(bearer,store.data.bridgeToken);
      const authorizedOperator=tokenMatches(req.headers['x-launchhub-operator'],operatorToken);
      const requireOperator=()=>check(authorizedOperator,403,'Recording management is available from the operator command line.');
      const runResponse=run=>authorizedOperator||authorizedRunner?copy(run):clientRun(run);
      if (extensionOrigin) check(authorizedRunner,401,'Open the dashboard to connect this extension.');
      const method = req.method, path = decodeURIComponent(url.pathname);
      if (!['GET','HEAD'].includes(method)) check(req.headers['x-launchhub'] === '1',403,'Missing LaunchHub request header.');
      await store.settled();

      if (method === 'GET' && path === '/api/health') return json(res,{ok:true,version:VERSION});
      if (method === 'GET' && path === '/api/state') return json(res,{
        version:VERSION,baseUrl,bridgeToken:store.data.bridgeToken,
        recipes:Object.values(store.data.recipes).filter(r=>!r.archived).map(recipeSummary),
        runs:Object.values(store.data.runs).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,100).map(runSummary),
        runner:{...runner,connected:!!runner.lastSeen && Date.now()-Date.parse(runner.lastSeen)<45_000},
      });
      // Workspace records have their own indexed, versioned SQLite database. The
      // original recording snapshots and browser protocol stay in the recorder store.
      if(path.startsWith('/api/workspace/')) {
        check(!extensionOrigin,403,'Workspace management belongs to the local dashboard.');
        const db=getWorkspace();
        if(path==='/api/workspace/product-fields'&&method==='GET')return json(res,{fields:productFieldCatalog(store.data.recipes)});
        if(path==='/api/workspace/products'&&method==='GET')return json(res,db.listProducts(url));
        if(path==='/api/workspace/products'&&method==='POST')return json(res,db.saveProduct(await bodyJson(req)),201);
        const productMatch=path.match(/^\/api\/workspace\/products\/([a-zA-Z0-9_-]+)$/);
        if(productMatch&&method==='GET')return json(res,db.getProduct(productMatch[1]));
        if(productMatch&&method==='PUT'){db.getProduct(productMatch[1]);return json(res,db.saveProduct(await bodyJson(req),productMatch[1]));}
        if(path==='/api/workspace/map'&&method==='POST'){
          const body=await bodyJson(req),recipe=getRecipe(store.data,body.recipeId),product=db.getProduct(body.productId);
          return json(res,{values:normalizeValues(store.data,recipe,mapProduct(recipe,product),false)});
        }
        if(path==='/api/workspace/campaigns'&&method==='GET')return json(res,db.listCampaigns(url));
        if(path==='/api/workspace/campaigns'&&method==='POST'){const body=await bodyJson(req);return json(res,db.createCampaign(body.name),201);}
        if(path==='/api/workspace/jobs'&&method==='GET')return json(res,db.listJobs(url,store.data.runs));
        if(path==='/api/workspace/jobs'&&method==='POST'){
          const body=await bodyJson(req);check(body.password===undefined&&body.credentials===undefined,400,'Passwords must never be queued.');
          const recipe=getRecipe(store.data,body.recipeId), product=body.productId?db.getProduct(body.productId):null;
          const values=normalizeValues(store.data,recipe,mapProduct(recipe,product,body.values||{}));
          const signin=recipe.signinRequired===false?{alreadyLoggedIn:true,method:'existing',email:''}:normalizeSignin(body.signin);
          return json(res,db.enqueue({recipe,productId:body.productId,campaignId:body.campaignId,values,signin}),201);
        }
        const jobMatch=path.match(/^\/api\/workspace\/jobs\/([a-zA-Z0-9_-]+)\/(start|cancel)$/);
        if(jobMatch&&method==='POST'){
          if(jobMatch[2]==='cancel')return json(res,db.cancel(jobMatch[1]));
          const claim=db.claim(jobMatch[1]==='next'?null:jobMatch[1],store.data.runs,store.data.recipes);
          try{const run=await createRun({recipeId:claim.recipe_id,values:claim.values,signin:claim.signin,expectedRevision:claim.recipe_revision},claim.id);db.link(claim.id,run);return json(res,{run:runResponse(run)},201);}
          catch(error){db.attention(claim.id,'Run creation interrupted or rejected. Review history before attempting again.');throw error;}
        }
        throw httpError(404,'Workspace route not found.');
      }
      if(method==='GET'&&path==='/api/runs'){const q=(url.searchParams.get('q')||'').toLowerCase(),page=Math.max(1,parseInt(url.searchParams.get('page')||'1')||1),limit=Math.min(100,Math.max(1,parseInt(url.searchParams.get('limit')||'25')||25));const all=Object.values(store.data.runs).filter(r=>`${r.recipeName} ${r.status}`.toLowerCase().includes(q)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));return json(res,{items:all.slice((page-1)*limit,page*limit).map(runSummary),total:all.length,page,limit});}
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
      if(versionsMatch&&method==='GET'){requireOperator();const r=getRecipe(store.data,versionsMatch[1],true);const versions=Object.values(store.data.recipeVersions||{}).filter(v=>v.id===r.id).sort((a,b)=>b.revision-a.revision);return json(res,{current:r.revision,versions});}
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
          const {savedValues,signinPreferences,valuesSavedAt,...definition}=r;
          data.recipeVersions[`${r.id}:${r.revision}`] ||= copy(definition);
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
          const r=getRecipe(data,valuesMatch[1]); r.savedValues=normalizeValues(data,r,body.values,false);r.valuesSavedAt=now();
          return {values:r.savedValues,savedAt:r.valuesSavedAt};
        });return json(res,result);
      }
      if (path === '/api/assets' && method === 'POST') {
        const body=await bodyJson(req,29_000_000);
        check(typeof body.data==='string' && /^[A-Za-z0-9+/]*={0,2}$/.test(body.data),400,'Upload must contain base64 file bytes.');
        const bytes=Buffer.from(body.data,'base64');check(bytes.length>0 && bytes.length<=20_000_000,413,'Choose a non-empty file under 20 MB.');
        const asset={id:`asset_${randomUUID()}`,name:(safeText(body.name,240)||'upload.bin').replace(/[\r\n\u0000/\\]/g,'_'),type:/^[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+$/.test(body.type||'')?body.type:'application/octet-stream',size:bytes.length,createdAt:now()};
        await writeFile(join(store.directory,'assets',asset.id),bytes,{mode:0o600,flag:'wx'});
        await store.mutate(data=>{data.assets[asset.id]=asset;return asset;});return json(res,asset,201);
      }
      const assetMatch=path.match(/^\/api\/assets\/(asset_[a-zA-Z0-9-]+)$/);
      if (assetMatch && method==='GET') {
        const asset=store.data.assets[assetMatch[1]];check(asset,404,'File not found.');
        const bytes=await readFile(join(store.directory,'assets',asset.id));
        res.writeHead(200,{'Content-Type':asset.type,'Content-Length':bytes.length,'Content-Disposition':`attachment; filename="upload"; filename*=UTF-8''${encodeURIComponent(asset.name)}`,'X-Asset-Name':encodeURIComponent(asset.name),'Cache-Control':'no-store'});res.end(bytes);return;
      }
      if (method==='POST' && path==='/api/runs') {
        const body=await bodyJson(req);
        check(body.password===undefined&&body.credentials===undefined,400,'Use the temporary credentials endpoint for a website password.');
        const run=await createRun(body); return json(res,{run:runResponse(run)},201);
      }
      const runMatch=path.match(/^\/api\/runs\/([a-zA-Z0-9_-]+)$/);
      if (runMatch && method==='GET') return json(res,runResponse(getRun(store.data,runMatch[1])));
      const credentialMatch=path.match(/^\/api\/runs\/([a-zA-Z0-9_-]+)\/credentials$/);
      if(credentialMatch&&['POST','GET'].includes(method)) {
        const run=getRun(store.data,credentialMatch[1]);
        check(!terminal.has(run.status)&&!run.requiresRestart,409,'This run cannot receive sign-in credentials.');
        check(run.signin?.method==='email-password'&&!run.signin.alreadyLoggedIn,400,'This run does not need an email/password sign-in.');
        if(method==='POST') {
          const body=await bodyJson(req,10_000);
          return json(res,credentials.put(run.id,body.password));
        }
        check(authorizedRunner,401,'Only the connected extension can consume temporary sign-in credentials.');
        const secret=credentials.take(run.id);
        check(secret,404,'The temporary password is unavailable. Enter it again from the platform form and start a new run.');
        return json(res,secret);
      }
      const eventMatch=path.match(/^\/api\/runs\/([a-zA-Z0-9_-]+)\/events$/);
      if (eventMatch && method==='POST') {
        check(authorizedRunner,401,'Only the connected runner can report execution.');
        const body=await bodyJson(req,2_100_000);
        check(typeof body.eventId==='string' && body.eventId.length<=160 && eventKinds.has(body.kind),400,'Valid eventId and kind required.');
        const run=await store.mutate(data=>{
          const run=getRun(data,eventMatch[1]);
          check(!run.requiresRestart||['info','cancelled'].includes(body.kind),409,'Start a new run to use the updated recording.');
          if (run.events.some(e=>e.eventId===body.eventId)) return run;
          const index=body.index ?? run.cursor;
          check(Number.isInteger(index) && index>=0 && index<=run.steps.length,400,'Invalid step index.');
          if (run.status==='cancelled') { check(['info','cancelled'].includes(body.kind),409,'Run was cancelled.'); }
          if (['completed','verified','pending_verification'].includes(run.status)) check(body.kind==='info',409,'Run has ended.');
          if (body.kind==='started') {
            check(!Object.values(data.runs).some(other=>other.id!==run.id&&other.status==='running'),409,'Another browser submission is already running.');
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
        });if(terminal.has(run.status))credentials.clear(run.id);return json(res,runResponse(run));
      }
      const controlMatch=path.match(/^\/api\/runs\/([a-zA-Z0-9_-]+)\/control$/);
      if (controlMatch && method==='POST') {
        const body=await bodyJson(req);check(['pause','cancel','resume'].includes(body.action),400,'Unknown control action.');
        const run=await store.mutate(data=>{
          const r=getRun(data,controlMatch[1]);
          if (body.action==='cancel') {if (terminal.has(r.status)) return r;r.status='cancelled';r.control='cancel';appendInfo(r,'Cancelled by user.');return r;}
          check(!r.requiresRestart,409,'Open the platform and start a new run with your saved product data.');
          check(!terminal.has(r.status),409,'This run has already ended.');
          if (body.action==='pause') {r.control='pause';if(r.status==='ready')r.status='paused';appendInfo(r,'Pause requested; an in-flight action may finish.');return r;}
          if(body.resolution==='skip') {
            check(canSkip(r),409,'Pause a normal failed step before skipping it. Sign-in, verification and submission guards cannot be skipped.');
            check(Number.isInteger(body.expectedIndex)&&body.expectedIndex===r.cursor,409,'The step changed. Refresh the run before skipping.');
            const step=r.steps[r.cursor];
            r.events.push({eventId:randomUUID(),kind:'step_skipped',index:r.cursor,message:'User explicitly skipped this step; execution is not verified.',details:{sourceLine:step.line,stepId:step.id,op:step.op,target:step.target},at:now()});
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
        });if(terminal.has(run.status))credentials.clear(run.id);return json(res,runResponse(run));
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
        const body=await bodyJson(req);runner.lastSeen=now();runner.extensionId=safeText(body.extensionId,64);runner.activeRunId=safeText(body.activeRunId,100)||null;runner.version=safeText(body.version,30);return json(res,{ok:true});
      }
      if(path.startsWith('/api/')) throw httpError(404,'API route not found.');
      check(['GET','HEAD'].includes(method),405,'Method not allowed.');
      const relative=path==='/'?'index.html':path.replace(/^\//,'');
      const file=resolve(ROOT,'legacy','public',relative);
      check(file.startsWith(join(ROOT,'legacy','public')+'/'),403,'Invalid path.');
      let bytes;try{bytes=await readFile(file);}catch(error){if(error.code==='ENOENT'||error.code==='EISDIR')throw httpError(404,'Page not found.');throw error;}
      res.writeHead(200,{'Content-Type':media[extname(file)]||'application/octet-stream','Cache-Control':'no-cache','Content-Length':bytes.length});res.end(method==='HEAD'?undefined:bytes);
    } catch (error) {
      if (!res.headersSent) json(res,{error:error.status?error.message:'Server error. Check the terminal for details.',details:error.details},error.status||500);
      else res.destroy();
      if (!error.status) console.error('[LaunchHub]',error.code || error.name,error.message);
    }
  }
  const server = http.createServer((req,res)=>handle(req,res,server.address()?.port));
  server.requestTimeout=30_000;
  server.on('close',()=>{credentials.close();workspace?.close();});
  return {server,handle,store,runner,operatorToken};
}
