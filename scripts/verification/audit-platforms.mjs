import nextEnv from '@next/env';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createAdapterRegistry} from '../../server/platforms/adapters/registry.mjs';
import {mappingKey} from '../../server/workspace/fields.mjs';
import {CANONICAL_PRODUCT_FIELD_REGISTRY} from '../../server/src/config/product-fields/index.mjs';
import {getPlatformRequirementByOrigin} from '../../server/src/config/platform-requirements/index.mjs';
import {computeChecksum} from '../../server/recordings/prisma-recordings.mjs';
import {normalizeValues} from '../../server/app.mjs';
import {getPrisma,isPostgresConfigured,disconnectPrisma} from '../../server/db/prisma.mjs';

nextEnv.loadEnvConfig(join(process.cwd(),'server'));
if(!isPostgresConfigured())throw new Error('Set RWLA_DATABASE_URL before running the read-only platform audit.');
const dataDirectory=process.env.LAUNCHHUB_DATA_DIR||join(process.cwd(),'data');
const canonicalLabels=new Map(CANONICAL_PRODUCT_FIELD_REGISTRY.map(field=>[field.key,field.label]));
const norm=value=>String(value||'').trim().toLowerCase();
const safe=(value)=>String(value??'').replaceAll('|','\\|').replaceAll('`','\\`').replaceAll('\n','<br>');
const domainOf=value=>{try{return new URL(value).hostname.replace(/^www\./,'').toLowerCase()}catch{return ''}};
const formatOptions=field=>Array.isArray(field.options)&&field.options.length?field.options.map(option=>typeof option==='string'?option:`${option.value}${option.label&&option.label!==option.value?` (${option.label})`:''}`).join(', '):'—';
function formatLength(field){
  const min=field.validation?.minLength,max=field.validation?.maxLength;
  if(field.type==='file')return `${field.maxFileBytes||20_000_000} bytes per file`;
  if(field.type==='number')return 'Non-negative numeric value; up to 2 decimal places';
  if(field.type==='email')return `${min??'—'}–${max??320} characters`;
  if(field.type==='list'&&field.widget==='multiselect')return `${min??'—'}–${max??10_000} characters per option`;
  if(field.type==='list')return `${min??'—'}–${max??5_000} characters per item`;
  if(['text','textarea','url','select'].includes(field.type))return `${min??'—'}–${max??100_000} characters`;
  return `${min??'—'}–${max??'—'}`;
}
function transformationFor(field,key,recipe){
  const domain=domainOf(recipe.origin||recipe.startUrl);
  if(/^tag[1-9]\d*$/i.test(key||''))return `Canonical Tags: trim and deduplicate case-insensitively, then map slot ${key.slice(3)}.`;
  if(key==='tags'&&['text','textarea'].includes(field.type))return 'Canonical Tags: trim and deduplicate case-insensitively, then join with comma-space for the scalar input.';
  if(key==='tags')return 'Canonical Tags: trim and deduplicate case-insensitively; preserve as a list.';
  if(key==='category'||key==='categories')return `Canonical Categories → ${domain} supported taxonomy and configured option values; enforce its selection limit.`;
  if(key==='pricingModel'&&field.options?.length)return 'Canonical Pricing Model → case-insensitive platform option label/value match → configured option ID.';
  if(key==='platformTypes')return `${domain} platform-type options derived from canonical Web/Mobile/other values; an ambiguous single-select requires an explicit platform choice.`;
  if(key==='languages')return 'Canonical Languages: codes or labels → platform-supported language labels.';
  if(key==='website')return 'Canonical Website URL → recorded website input; validated as HTTP(S).';
  if(key==='socialLinkedIn')return 'Canonical LinkedIn URL, including socialLinks.linkedin alias → recorded URL input.';
  if(['logo','cover','screenshots'].includes(key))return `Canonical ${canonicalLabels.get(key)} asset ID → owned stored file reference; enforce file type and size.`;
  if(key==='techStack')return 'Canonical Technology Stack filtered to this recorded technology field; option labels normalized.';
  if(key)return `${canonicalLabels.get(key)||key} alias → recorded ${field.type||'unknown'} input; configured option values are matched by label and value.`;
  if(domain==='tinylaunch.com'&&field.id==='f001')return 'Optional maker account handle; existing session profile is reused, and missing onboarding data pauses for user input.';
  if(/^field\s+\d+$/i.test(String(field.label||'')))return 'Unresolved: no verified canonical transformation.';
  return 'Platform-only override stored with this queued job; not written to the master product.';
}
const formatLimit=(field,recipe)=>{
  const requirement=getPlatformRequirementByOrigin(recipe.origin||recipe.startUrl);
  const categoryLimit=field.productKey==='category'||/categor/i.test(`${field.id} ${field.label}`)?
    Number.isInteger(field.maxItems)&&field.maxItems>0?field.maxItems:Infinity:Infinity;
  const platformLimit=field.productKey==='category'||/categor/i.test(`${field.id} ${field.label}`)?requirement?.categoryRules?.maxSelections||Infinity:Infinity;
  const max=Math.min(categoryLimit,platformLimit);
  const multi=field.multiple||field.type==='list'||field.widget==='multiselect';
  return `${multi?'multiple':'single'}; max ${Number.isFinite(max)?max:(Number.isInteger(field.maxItems)?field.maxItems:'unspecified')}`;
};
function semanticFor(field,recipe,key){
  if(key){
    if(/^tag[1-9]\d*$/i.test(key))return `FindASaaS tag slot ${key.slice(3)} from the canonical Tags collection`;
    if(key==='platformTypes'&&field.id==='projectType')return 'Project type derived from canonical Platform Types; a single-select conflict requires an override';
    if(key==='languages'&&domainOf(recipe.origin)==='trylaunch.ai')return 'Supported application language from canonical Languages';
    return canonicalLabels.get(key)||key;
  }
  if(domainOf(recipe.origin)==='tinylaunch.com'&&field.id==='f001')return 'Maker account handle used only if TinyLaunch requests profile onboarding';
  if(/^field\s+\d+$/i.test(String(field.label||'')))return 'UNRESOLVED: positional label and selector do not prove the field meaning';
  if(field.id==='submissionType')return 'Platform-specific launch classification';
  if(field.id==='projectPurpose')return 'Platform-specific listing purpose';
  return 'Platform-only field; no canonical product equivalent was verified';
}
function storageFor(key){
  return key?`products.details JSONB → ${key}; queued copy in jobs.payload.values.${key}`:'workflow/job platform override → jobs.payload.values; not copied to master Product.details';
}
function safeValueSummary(field,value,key){
  if(value===undefined||value===null||value==='')return 'missing';
  if(field.type==='file')return Array.isArray(value)?`${value.length} saved asset reference(s)`:'saved asset reference';
  if(/^tag\d+$/.test(key||''))return String(value);
  if(key==='tags')return Array.isArray(value)?value.join(', '):String(value);
  if(key==='category'||/categor/i.test(field.label||''))return Array.isArray(value)?value.join(', '):String(value);
  if(key==='pricingModel')return String(value);
  if(key==='platformTypes'||field.id==='platforms')return Array.isArray(value)?value.join(', '):String(value);
  if(Array.isArray(value))return `${value.length} values`;
  if(typeof value==='boolean')return String(value);
  return 'present';
}
const db=await getPrisma();
try{
  const snapshot=await db.recorderSnapshot.findUnique({where:{id:'launchhub'}});
  if(!snapshot?.payload)throw new Error('The active PostgreSQL recorder snapshot is unavailable.');
  const data=snapshot.payload,recipes=data.recipes||{};
  const products=await db.product.findMany({select:{id:true,userId:true,name:true,website:true,details:true},orderBy:[{updatedAt:'desc'},{id:'asc'}]});
  const wantedTags=new Set(['saas','automation','developer-tools']);
  const product=products.find(item=>{
    const value=item.details?.tags,items=Array.isArray(value)?value:typeof value==='string'?value.split(','):[];
    const tags=new Set(items.map(tag=>norm(tag)));
    return [...wantedTags].every(tag=>tags.has(tag));
  })||null;
  const productTags=Array.isArray(product?.details?.tags)?product.details.tags:typeof product?.details?.tags==='string'?product.details.tags.split(','):[];
  const adapters=createAdapterRegistry(recipes,{validateValues:(recipe,values,source)=>normalizeValues(data,recipe,values,true,{assetDirectory:dataDirectory,userId:source?.userId,allowAnyOwner:false})});
  const platformSections=[];
  for(const adapter of adapters.values()){
    const recipe=adapter.recipe,fields=recipe.fields||[],mapped=adapter.mapProduct(product||{name:'',website:'',details:{}}),validation=product?adapter.validateProduct(product):null;
    const rows=fields.filter(field=>field.type!=='fixed').map(field=>{
      const key=mappingKey(field,recipe),value=mapped.values[field.id];
      const stepRefs=(recipe.steps||[]).map((step,index)=>({step,index})).filter(({step})=>step.fieldId===field.id||step.target===field.target&&field.target);
      const missing=validation?.missing?.find(item=>item.fieldKey===field.id||item.fieldKey===key||item.label===field.label);
      const effectiveRequired=recipe.origin?.includes('tinylaunch.com')&&field.id==='f001'?false:field.required!==false;
      const selectors=[field.target,...stepRefs.flatMap(({step})=>[step.recordedTarget,step.target])].filter(Boolean);
      return {id:field.id,label:field.label||field.id,semantic:semanticFor(field,recipe,key),selector:[...new Set(selectors)].join('; ')||'—',stepRefs,type:field.type||'unknown',required:effectiveRequired,options:formatOptions(field),selectionLimit:formatLimit(field,recipe),length:formatLength(field),canonicalKey:key||'—',transformation:transformationFor(field,key,recipe),storage:storageFor(key),summary:safeValueSummary(field,value,key),missing:missing?.reason||''};
    });
    const unresolved=rows.filter(row=>row.semantic.startsWith('UNRESOLVED')).map(row=>`${row.id} (${row.selector})`);
    platformSections.push({id:recipe.id,name:recipe.name,origin:recipe.origin,revision:recipe.revision,stepCount:recipe.steps?.length||0,checksum:computeChecksum(recipe.steps||[]),validation:validation?(validation.valid?'PASS':'NEEDS INPUT'):'NO MATCHING SAVED PRODUCT',validationErrors:validation?.errors||[],requiredFields:rows.filter(row=>row.required),mappedFields:rows.filter(row=>row.canonicalKey!=='—'),transformed:rows.filter(row=>row.summary!=='missing').map(row=>({fieldId:row.id,canonicalKey:row.canonicalKey,value:row.summary})),missing:validation?.missing||[],unresolved,rows});
  }
  const recordings=await db.recording.findMany({select:{id:true,name:true,origin:true,startUrl:true,revision:true,archived:true,stepCount:true,stepsChecksum:true,sourceHash:true},orderBy:[{origin:'asc'},{id:'asc'}]});
  const revisions=await db.recordingRevision.findMany({select:{recordingId:true,revision:true,stepsChecksum:true,createdAt:true},orderBy:[{recordingId:'asc'},{revision:'asc'}]});
  const [scenarios,steps,recordingRuns,jobs,workflowBatches]=await Promise.all([db.scenario.count(),db.recordingStep.count(),db.recordingRun.count(),db.workspaceJob.count(),db.workflowBatch.count()]);
  const noon=Object.values(recipes).find(recipe=>!recipe.archived&&domainOf(recipe.origin)==='noonlaunch.com');
  const lines=[
    '# LaunchHub platform field inventory',
    '',
    `Generated from a read-only PostgreSQL snapshot on ${new Date().toISOString()}. No database rows, recordings, or saved values were changed.`,
    '',
    `Active platform adapters audited: **${platformSections.length}**. Saved products: **${products.length}**. Product fixture: ${product?'a saved product with the three requested tags was found; product identity and contact fields are omitted from this report':'no saved product matched all three requested tags; mapping was inspected without a product fixture'}.`,
    '',
    `Recording rows: **${recordings.length}**; recording steps: **${steps}**; recording revisions: **${revisions.length}**; scenarios: **${scenarios}**; run-history rows: **${recordingRuns}**; queued jobs: **${jobs}**; workflow batches: **${workflowBatches}**.`,
    '',
    `NoonLaunch active recording: **${noon?.id||'not found'}**, revision **${noon?.revision||'—'}**, **${noon?.steps?.length||0}** steps, checksum **${computeChecksum(noon?.steps||[])}**.`,
    '',
    '## Persistence paths',
    '',
    '- Canonical product fields are stored together in `products.details` (`JSONB`). The current schema has no dedicated per-field product columns and needs no field migration.',
    '- Recording and version data are in `recordings`, `recording_steps`, `recording_revisions`, `scenarios`, `recording_runs`, and `saved_values`; the compatibility snapshot remains in `recorder_snapshots.payload`.',
    '- Asset metadata is in `recorder_snapshots.payload.assets[assetId]`; file bytes are stored at `$LAUNCHHUB_DATA_DIR/assets/<assetId>`. There is no separate relational assets table. The shared validator resolves owned files, accepted types, and the 20 MB limit for each mapped file.',
    '- Queue inputs are copied into `jobs.payload.values`; each run stores its frozen input in `recording_runs.snapshot.values`. Product mapping does not write back to `products.details`.',
    '- Selector and recording step bindings are read from the saved recipe snapshot. The audit does not repair or rewrite any selector.',
    '',
    '## Field inventory',
    '',
    'For each row, “Required” reflects the recorded requirement except the TinyLaunch handle, which is only needed for maker-profile onboarding. “Unknown” entries stay unresolved and are not exposed as product inputs.',
    '',
  ];
  for(const platform of platformSections){
    lines.push(`### ${safe(platform.name)} — ${safe(domainOf(platform.origin))}`,'',`Recording: \`${safe(platform.id)}\` · revision ${platform.revision} · ${platform.stepCount} steps · SHA-256 ${platform.checksum}`,'',`Validation with the saved tagged product: **${platform.validation}**.`,'');
    if(platform.validationErrors.length)lines.push(`Validation errors: ${platform.validationErrors.map(safe).join(' | ')}`,'');
    if(platform.missing.length)lines.push(`Outstanding validation: ${platform.missing.map(item=>`${item.label}: ${item.reason}`).join(' | ')}`,'');
    lines.push('| Recording field ID | Existing label | Semantic meaning | Selector | Step binding(s) | Input type | Required | Supported options | Selection limit | Length limits | Canonical field | Transformation | Database storage | Transformed value |','|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for(const row of platform.rows){
      const binding=row.stepRefs.map(({step,index})=>`${index+1}:${step.op||'—'}${step.line?` (line ${step.line})`:''}`).join(', ')||'—';
      lines.push(`| ${safe(row.id)} | ${safe(row.label)} | ${safe(row.semantic)} | \`${safe(row.selector)}\` | ${safe(binding)} | ${safe(row.type)} | ${row.required?'Yes':'No'} | ${safe(row.options)} | ${safe(row.selectionLimit)} | ${safe(row.length)} | ${safe(row.canonicalKey)} | ${safe(row.transformation)} | ${safe(row.storage)} | ${safe(row.summary)} |`);
    }
    if(platform.unresolved.length)lines.push('',`Unresolved mappings: ${platform.unresolved.map(safe).join(', ')}.`);
    lines.push('');
  }
  lines.push('## Recording and revision inventory','','| Recording ID | Platform | Revision | Archived | Steps | Step checksum | Source hash |','|---|---|---:|---|---:|---|---|');
  for(const recording of recordings)lines.push(`| ${safe(recording.id)} | ${safe(recording.name)} (${safe(domainOf(recording.origin||recording.startUrl))}) | ${recording.revision} | ${recording.archived?'Yes':'No'} | ${recording.stepCount} | ${recording.stepsChecksum} | ${recording.sourceHash||'—'} |`);
  lines.push('','## Revision history','','| Recording ID | Revision | Step checksum | Created at |','|---|---:|---|---|');
  for(const revision of revisions)lines.push(`| ${safe(revision.recordingId)} | ${revision.revision} | ${revision.stepsChecksum} | ${revision.createdAt.toISOString()} |`);
  const report=lines.join('\n')+'\n';
  const output=join(process.cwd(),'docs','platform-field-inventory.md');
  await writeFile(output,report,{mode:0o600});
  console.log(JSON.stringify({ok:true,readOnly:true,output,activeAdapters:platformSections.length,platformValidation:platformSections.map(({name,validation,validationErrors,unresolved,missing})=>({name,validation,validationErrors,unresolvedCount:unresolved.length,missingCount:missing.length})),recordings:recordings.length,steps,revisions:revisions.length,scenarios,recordingRuns,jobs,workflowBatches,savedProductFound:Boolean(product),savedProductTags:productTags.map(tag=>String(tag).trim()).filter(Boolean)},null,2));
}finally{await disconnectPrisma();}
