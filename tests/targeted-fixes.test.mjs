import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileRecording} from '../server/src/shared/recording.js';
import {configureCurateclick,patchCurateclick} from '../server/platforms/adapters/sites/curateclick.mjs';
import {configureFindASaaS,patchFindasaas} from '../server/platforms/adapters/sites/findasaas.mjs';
import {mapProduct} from '../server/workspace/fields.mjs';
import {BrowserDriver,valueForStep} from '../extension/src/shared/browser.js';
async function recipe(name){return compileRecording(await readFile(new URL(`../recordings/${name}.uiv.txt`,import.meta.url),'utf8')).candidates[0];}
test('CurateClick uses separate summary and description, exact dropdown and non-destructive upgrade',async()=>{
 const r=await recipe('curateclick');configureCurateclick(r);const original=r.steps.map(s=>s.original);const old=r.fields.find(f=>f.productKey==='description');r.savedValues={[old.id]:'Old full description'};assert.ok(patchCurateclick(r));assert.equal(patchCurateclick(r),false);
 const summary=r.fields.find(f=>f.productKey==='summary'),description=r.fields.find(f=>f.id==='curateclick_description'),category=r.fields.find(f=>f.id==='curateclick_category');assert.equal(summary.validation.maxLength,200);assert.equal(r.savedValues[description.id],'Old full description');assert.equal(r.savedValues[summary.id],undefined);assert.equal(category.options.length,15);assert.equal(category.widget,'dropdown');
 const values=mapProduct(r,{details:{summary:'Short summary',description:'Full description',category:'Developer Tools & APIs'}});assert.equal(valueForStep(r.steps[14],values),'Short summary');const fill=r.steps.find(s=>s.id==='curateclick-description-fill');assert.equal(valueForStep(fill,values),'Full description');assert.deepEqual(r.steps.filter(s=>s!==fill).map(s=>s.original),original);
});
test('FindASaaS keeps form close at step 17 and both upload bindings',async()=>{const r=await recipe('findasaas');configureFindASaaS(r);assert.ok(patchFindasaas(r));assert.equal(r.steps[16].target,'xpath=/html/body/div/div/div/div/div/form');assert.equal(r.steps[28].imageKind,'logo');assert.equal(r.steps[31].imageKind,'cover');assert.equal(r.steps.length,39);});
test('FindASaaS advances on a new image preview after FileList clears',async()=>{const d=new BrowserDriver({});let states=0;d.evaluate=async(c,p)=>p.mode==='findasaasImageState'?{ok:true,images:states++?['blob:new']:[]}:p.mode==='upload'?{ok:true,files:[{name:'image.png',size:3}]}:{ok:false,files:[]};const result=await d.execute({op:'upload',target:'id=logo',siteAction:'findasaas-image-upload',imageKind:'logo'},{assetId:'a'},{context:{tabId:1},result:{}},async()=>({name:'image.png'}));assert.equal(result.uploadPersistenceVerified,true);});
