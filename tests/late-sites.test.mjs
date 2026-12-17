import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileRecording} from '../shared/recording.js';
import {configureNoonlaunch} from '../server/sites/noonlaunch.mjs';
import {configureShipgrowth,patchShipgrowthAuth} from '../server/sites/shipgrowth.mjs';
import {patchLateSites} from '../server/sites/late-fixes.mjs';
import {BrowserDriver} from '../extension/src/browser.js';
async function recipe(name){return compileRecording(await readFile(new URL(`../recordings/${name}.uiv.txt`,import.meta.url),'utf8')).candidates[0];}
test('NoonLaunch keeps product URL separate from plan and requires authenticated landing and a launch screen',async()=>{const r=await recipe('noonlaunch');configureNoonlaunch(r);assert.ok(patchLateSites(r));assert.equal(r.steps.length,27);assert.equal(r.steps[7].fieldId,r.fields[0].id);assert.equal(r.steps[21].fieldId,undefined);assert.equal(r.steps[21].target,'noonlaunch=free-plan');assert.equal(r.steps[5].url,'https://noonlaunch.com/submit');assert.equal(r.authBlocks[0].afterTarget,'noonlaunch=session');assert.equal(r.steps[20].siteAction,'noonlaunch-next');assert.deepEqual(r.fields[2].validation,{minLength:10,maxLength:70});assert.deepEqual(r.fields[3].validation,{maxLength:600});assert.equal(patchLateSites(r),false);});
test('Late recipe migration does not modify Directree or any other previously working recipe',async()=>{for(const name of ['directree','curateclick','findasaas','tinylaunch','nxgntools','alternativeto','aipulse']){const r=await recipe(name),before=structuredClone(r);assert.equal(patchLateSites(r),false);assert.deepEqual(r,before);}});
test('ShipGrowth analyze re-resolves the exact button and waits for generated queue',async()=>{const r=await recipe('shipgrowth');configureShipgrowth(r);patchShipgrowthAuth(r);assert.ok(patchLateSites(r));const driver=new BrowserDriver({}),calls=[];const found={context:{tabId:1},result:{label:'Analyze My Website'}};driver.waitTarget=async(target)=>{calls.push(target);return found;};driver.click=async(_c,target)=>calls.push('click:'+target);assert.deepEqual(await driver.execute(r.steps[11],undefined,found),{analysisCompleted:true});assert.deepEqual(calls,['shipgrowth=session','shipgrowth=analyze','click:shipgrowth=analyze','shipgrowth=queue-dropdown']);});
test('ShipGrowth queue open action does not toggle an already expanded dropdown',async()=>{const driver=new BrowserDriver({});let clicks=0;driver.click=async()=>{clicks++;};const s={op:'click',target:'shipgrowth=queue-dropdown',siteAction:'shipgrowth-open'};await driver.execute(s,undefined,{context:{tabId:1},result:{expanded:true}});assert.equal(clicks,0);await driver.execute(s,undefined,{context:{tabId:1},result:{expanded:false}});assert.equal(clicks,1);});
test('NoonLaunch transition refuses to advance until free-plan control appears',async()=>{const driver=new BrowserDriver({});let clicks=0;driver.click=async()=>{clicks++;};driver.waitTarget=async(target)=>{assert.equal(target,'noonlaunch=free-plan');throw Error('not on launch screen');};await assert.rejects(driver.execute({op:'click',target:'css=button',siteAction:'noonlaunch-next'},undefined,{context:{tabId:1},result:{}}),/not on launch screen/);assert.equal(clicks,1);});

test('ShipGrowth slot verification checks selected queue text, not a static date or accessible label',async()=>{
 const driver=new BrowserDriver({});let clicks=0;driver.click=async()=>{clicks++;};driver.evaluate=async()=>({found:true,label:'Pick a publish date',slotText:'Nov 16 – (1/3)'});
 const result=await driver.execute({op:'click',target:'shipgrowth=available-slot',siteAction:'shipgrowth-slot'},undefined,{context:{tabId:1},result:{optionLabel:'Nov 16 – (1/3)'}});
 assert.equal(clicks,1);assert.deepEqual(result,{selectionVerified:true,scheduledSlot:'Nov 16 – (1/3)'});
});
