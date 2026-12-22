import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mapCategoryForPlatform} from '../server/platforms/mappings/category.mjs';
import {createPlatformAdapter} from '../server/platforms/adapters/registry.mjs';
import {PlatformWorkflowService} from '../server/platforms/workflows/service.mjs';
import {resolveAssetReference} from '../server/workspace/assets.mjs';
import {CANONICAL_PRODUCT_FORM_FIELDS} from '../server/src/config/product-fields/index.mjs';

test('CurateClick chooses the only supported category from a multi-category master product',()=>{
  const recipe={id:'curate',name:'CurateClick',origin:'https://curateclick.com',fields:[{id:'category',label:'Category',type:'select',productKey:'category',options:[{value:'ai_chat_agents',label:'AI Chat & Agents'}]}]};
  const result=mapCategoryForPlatform(recipe,recipe.fields[0],['AI and Machine Learning','Analytics']);
  assert.deepEqual(result.errors,[]);
  assert.equal(result.value,'ai_chat_agents');
  assert.deepEqual(result.unsupported,['Analytics']);
});

test('ambiguous single-category mapping asks for an explicit platform preference',()=>{
  const recipe={id:'noon',name:'NoonLaunch',origin:'https://noonlaunch.com',fields:[{id:'category',label:'Category',type:'select',productKey:'category',options:[{value:'ai',label:'AI'},{value:'Developer Tools',label:'Developer Tools'}]}]};
  const field=recipe.fields[0],source=['AI and Machine Learning','Developer Tools'];
  const ambiguous=mapCategoryForPlatform(recipe,field,source);
  assert.equal(ambiguous.selectionRequired,true);
  assert.ok(ambiguous.errors.length);
  assert.deepEqual(ambiguous.choices.map(choice=>choice.value),['ai','Developer Tools']);
  const selected=mapCategoryForPlatform(recipe,field,source,'Developer Tools');
  assert.deepEqual(selected.errors,[]);
  assert.equal(selected.value,'Developer Tools');
});

test('saved logo, cover and screenshots resolve from product asset IDs without browser file objects',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'launchhub-assets-'));
  try{
    await mkdir(join(directory,'assets'));
    const bytes=Buffer.from('stored image');
    await writeFile(join(directory,'assets','asset_saved'),bytes);
    const data={assets:{asset_saved:{id:'asset_saved',name:'C:\\fakepath\\logo.png',type:'image/png',size:bytes.length}}};
    for(const label of ['Logo','Cover Image','Screenshot']){
      assert.deepEqual(resolveAssetReference(data,{id:'asset_saved'},{directory,field:{label},userId:'owner'}),{
        assetId:'asset_saved',name:'logo.png',type:'image/png',size:bytes.length,
      });
    }
    assert.deepEqual(resolveAssetReference(data,'asset_saved',{directory,field:{label:'Logo'},userId:'owner'}).assetId,'asset_saved');
    assert.throws(()=>resolveAssetReference(data,{name:'C:\\fakepath\\logo.png'},{directory,field:{label:'Logo'},userId:'owner'}),/Choose a saved file/);
    assert.throws(()=>resolveAssetReference(data,{assetId:'asset_missing'},{directory,field:{label:'Logo'},userId:'owner'}),/missing/);
    assert.throws(()=>resolveAssetReference(data,{assetId:'asset_saved'},{directory,field:{label:'Logo',maxFileBytes:2},userId:'owner'}),/exceeds/);
    assert.throws(()=>resolveAssetReference({...data,assets:{asset_saved:{...data.assets.asset_saved,ownerUserId:'other'}}},{assetId:'asset_saved'},{directory,field:{label:'Logo'},userId:'owner'}),/unavailable/);
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('platform validation maps each payload and queues valid entries when another platform fails',async()=>{
  const recipe=(id)=>({id,name:id,origin:`https://${id}.directory`,signinRequired:false,revision:1,fields:[{id:'name',label:'Product Name',productKey:'name',type:'text',required:true}]});
  const recipes={good:recipe('good'),bad:recipe('bad')};let created;
  const product={id:'p1',userId:'u1',name:'Master Product',website:'https://example.test',details:{name:'Master Product'}};
  const database={
    async getProduct(){return structuredClone(product);},
    async createWorkflow(batch){created=batch;return {id:batch.id,productId:batch.productId,entries:batch.entries.map(entry=>({platformId:entry.platformId,status:entry.status,errors:entry.errors}))};},
  };
  const service=new PlatformWorkflowService({database,recipes,validateValues:(platform,values)=>{
    if(platform.id==='bad')throw new Error('Invalid mapped field for bad.');
    return {...values,name:values.name.trim()};
  }});
  const validation=await service.validate({productId:'p1',platformIds:['good','bad']});
  assert.equal(validation.platforms[0].valid,true);
  assert.equal(validation.platforms[1].valid,false);
  const workflow=await service.execute({productId:'p1',platformIds:['good','bad']});
  assert.deepEqual(created.entries.map(entry=>[entry.platformId,entry.status]),[['good','queued'],['bad','failed']]);
  assert.equal(created.entries[0].job.values.name,'Master Product');
  assert.equal(workflow.entries[0].status,'queued');
  assert.equal(workflow.entries[1].status,'failed');
  assert.equal(product.details.name,'Master Product');
});

test('platform overrides change mapped values without editing canonical product details',()=>{
  const recipe={id:'custom',name:'Custom Directory',origin:'https://custom.test',fields:[{id:'title',label:'Title',type:'text',productKey:'name',required:true}]};
  const product={name:'Canonical Name',website:'https://example.test',details:{name:'Canonical Name'}};
  const adapter=createPlatformAdapter(recipe);
  const result=adapter.validateProduct(product,{overrides:{title:'Platform-specific title'}});
  assert.equal(result.values.title,'Platform-specific title');
  assert.equal(product.details.name,'Canonical Name');
});

test('one canonical registry renders Languages and keeps semantic fields unique',()=>{
  const keys=CANONICAL_PRODUCT_FORM_FIELDS.map(field=>field.key);
  assert.equal(new Set(keys).size,keys.length);
  assert.ok(keys.includes('languages'));
  assert.ok(keys.includes('tags'));
  assert.ok(keys.includes('category'));
  assert.equal(keys.includes('categories'),false);
  assert.equal(keys.includes('platforms'),false);
});

test('saved canonical fields map through platform aliases and option identifiers',()=>{
  const product={name:'Canonical Product',website:'https://example.test',details:{
    name:'Canonical Product',website:'https://example.test',shortDescription:'Short copy',longDescription:'A longer product description for directory listings.',
    category:['AI and Machine Learning','Analytics'],tags:[' saas ','automation','developer-tools','SAAS'],platformTypes:['web','mobile'],
    pricingModel:'free',languages:['en','ur'],socialLinks:{linkedin:'https://linkedin.com/company/example'},
  }};
  const directree={id:'directree',name:'Directree',origin:'https://directree.io',fields:[{id:'f001',label:'Tool url',target:'id=tool-url',productKey:'customWebsite',type:'url',required:true}]};
  assert.equal(createPlatformAdapter(directree).mapProduct(product).values.f001,'https://example.test');

  const findasaas={id:'findasaas',name:'FindASaaS',origin:'https://findasaas.com',formProfile:'findasaas-v150',fields:[1,2,3].map(i=>({id:`findasaas_tag_${i}`,label:`Tag ${i}`,type:'text',required:true}))};
  assert.deepEqual(createPlatformAdapter(findasaas).mapProduct(product).values,{findasaas_tag_1:'saas',findasaas_tag_2:'automation',findasaas_tag_3:'developer-tools'});

  const curateclick={id:'curateclick',name:'CurateClick',origin:'https://curateclick.com',fields:[{id:'curateclick_category',label:'Category',type:'text',required:true}]};
  const category=createPlatformAdapter(curateclick).mapProduct(product).values.curateclick_category;
  assert.equal(typeof category,'string');
  assert.equal(category,'AI Chat & Agents');

  const curateTags={id:'curateclick-tags',name:'CurateClick',origin:'https://curateclick.com',fields:[{id:'tags',label:'Tags',productKey:'tags',type:'text',required:true}]};
  assert.equal(createPlatformAdapter(curateTags).mapProduct(product).values.tags,'saas, automation, developer-tools');

  const openhunts={id:'openhunts',name:'OpenHunts',origin:'https://openhunts.com',fields:[{id:'pricing',label:'Pricing',type:'select',required:true,options:[{value:'free-plan',label:'Free'},{value:'paid-plan',label:'Paid'}]}]};
  assert.equal(createPlatformAdapter(openhunts).mapProduct(product).values.pricing,'free-plan');

  const alternativeto={id:'alternative',name:'AlternativeTo',origin:'https://alternativeto.net',fields:[{id:'f007',label:'Social Links.10.url',target:'id=socialLinks.10.url',type:'url',required:true}]};
  assert.equal(createPlatformAdapter(alternativeto).mapProduct(product).values.f007,product.details.socialLinks.linkedin);

  const trylaunch={id:'trylaunch',name:'TryLaunch',origin:'https://trylaunch.ai',fields:[
    {id:'platforms',label:'Platforms',productKey:'platforms',type:'list',widget:'multiselect',options:['Web','iOS','Android','Hardware'].map(value=>({value,label:value}))},
    {id:'languages',label:'App languages',productKey:'languages',type:'list',widget:'multiselect',options:['English','Urdu'].map(value=>({value,label:value}))},
  ]};
  assert.deepEqual(createPlatformAdapter(trylaunch).mapProduct(product).values,{platforms:['Web','iOS','Android'],languages:['English','Urdu']});
});

test('SideProjectors does not mistake canonical platform types for its distinct project type',()=>{
  const recipe={id:'side',name:'SideProjectors',origin:'https://www.sideprojectors.com',fields:[
    {id:'projectType',label:'Project type',type:'select',required:true,options:['SaaS Business','E-Commerce Store','Blog','Website / Web Application','Mobile App','Desktop App','Browser extension / Plugin','Game','Domain Name','Other'].map(value=>({value,label:value}))},
  ]};
  const product={name:'Example',website:'https://example.test',details:{platformTypes:['web','mobile']}};
  const result=createPlatformAdapter(recipe).validateProduct(product);
  assert.equal(result.valid,false);
  assert.equal(result.overridesRequired[0].label,'Project type');
  assert.deepEqual(result.overridesRequired[0].choices.map(item=>item.value),['SaaS Business','E-Commerce Store','Blog','Website / Web Application','Mobile App','Desktop App','Browser extension / Plugin','Game','Domain Name','Other']);
  assert.equal(result.values.projectType,undefined);
});

test('TryLaunch and SideProjectors reuse exact saved platform-specific choices without cross-field aliases',()=>{
  const trylaunch={id:'trylaunch',name:'TryLaunch',origin:'https://trylaunch.ai',fields:[{id:'submissionType',label:'Launch type',type:'select',required:true,options:['Founder Launch','Community Launch'].map(value=>({value,label:value}))}]};
  const sideprojectors={id:'side',name:'SideProjectors',origin:'https://www.sideprojectors.com',fields:[
    {id:'projectPurpose',label:'Listing purpose',type:'select',required:true,options:['I want to promote / showcase my project','I’m seeking a co-founder / collaborator','I’d like to sell my project'].map(value=>({value,label:value}))},
    {id:'projectType',label:'Project type',type:'select',required:true,options:['SaaS Business','Website / Web Application'].map(value=>({value,label:value}))},
    {id:'markets',label:'Markets',type:'list',required:true},
  ]};
  const product={name:'Example',website:'https://example.test',details:{launchType:'Founder Launch',listingPurpose:'I want to promote / showcase my project',projectType:'SaaS Business',platformTypes:['web'],markets:['Healthcare']}};
  assert.equal(createPlatformAdapter(trylaunch).validateProduct(product).values.submissionType,'Founder Launch');
  const mapped=createPlatformAdapter(sideprojectors).validateProduct(product);
  assert.equal(mapped.values.projectPurpose,product.details.listingPurpose);
  assert.equal(mapped.values.projectType,'SaaS Business');
  assert.deepEqual(mapped.values.markets,['Healthcare']);
});

test('TinyLaunch maker handle is an optional onboarding override and unknown numbered fields stay unresolved',()=>{
  const tiny={id:'tiny',name:'TinyLaunch',origin:'https://www.tinylaunch.com',fields:[{id:'f001',label:'Handle',type:'text',required:true,target:'id=handle'}]};
  const product={name:'Example',website:'https://example.test',details:{}};
  let validationRecipe;
  const tinyValidation=createPlatformAdapter(tiny,{validateValues:(recipe,values)=>{validationRecipe=recipe;assert.equal(recipe.fields[0].required,false);return values;}}).validateProduct(product);
  assert.equal(tinyValidation.valid,true);
  assert.equal(tinyValidation.optionalOverrides[0].label,'Maker handle');
  assert.equal(validationRecipe.fields[0].required,false);

  const nxgn={id:'nxgn',name:'NXGN Tools',origin:'https://www.nxgntools.com',fields:[{id:'f005',label:'Field 5',type:'textarea',required:true,target:'xpath=/form/textarea'}]};
  const nxgnValidation=createPlatformAdapter(nxgn).validateProduct(product);
  assert.equal(nxgnValidation.valid,false);
  assert.match(nxgnValidation.errors[0],/f005.*generic label/i);
  assert.equal(nxgnValidation.missing[0].label,'Unresolved recording field (f005)');
});

test('a required LinkedIn URL can be supplied as a platform-only validated override',()=>{
  const recipe={id:'alternative',name:'AlternativeTo',origin:'https://alternativeto.net',fields:[{id:'f007',label:'Social Links.10.url',target:'id=socialLinks.10.url',type:'url',required:true}]};
  const product={name:'Example',website:'https://example.test',details:{socialLinks:{}}};
  const adapter=createPlatformAdapter(recipe,{validateValues:(_recipe,values)=>values});
  const missing=adapter.validateProduct(product);
  assert.equal(missing.valid,false);
  assert.equal(missing.overridesRequired[0].inputType,'url');
  const resolved=adapter.validateProduct(product,{overrides:{f007:'https://linkedin.com/company/example'}});
  assert.equal(resolved.valid,true);
  assert.equal(resolved.values.f007,'https://linkedin.com/company/example');
  assert.deepEqual(product.details.socialLinks,{});
});
