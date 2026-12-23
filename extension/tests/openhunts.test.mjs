import test from 'node:test';
import assert from 'node:assert/strict';
import {BrowserDriver,RunnerError,valueForStep} from '../src/shared/browser.js';

function slotDriver(pages,afterClick){
  let index=0,selected=null;const clicks=[];
  const driver=new BrowserDriver({tabs:{get:async()=>({url:'https://openhunts.com/projects/submit'})}});
  driver.stopCheck=()=>{};
  driver.evaluate=async(_context,payload)=>{
    if(payload.mode!=='openhuntsFreeSlotState')throw new Error('unexpected mode');
    if(payload.action==='scroll')return {ok:true};
    const page=pages[Math.min(index++,pages.length-1)];
    return {...page,selectedWeek:selected?{label:selected}:page.selectedWeek||null};
  };
  driver.waitTarget=async target=>({context:{tabId:1},result:{target}});
  driver.click=async(_context,target)=>{clicks.push(target);if(target.startsWith('openhunts=free-option:')){selected=decodeURIComponent(target.slice('openhunts=free-option:'.length));afterClick?.(selected);}};
  return {driver,clicks};
}

const state=(options,{atBottom=true,selectedWeek=null}={})=>({ok:true,packageSelected:true,triggerOpen:true,weekState:{ok:true,options,atBottom},selectedWeek});
const week=(label,{disabled=false,full=false}={})=>({label,disabled,full,selected:false});

test('OpenHunts selects the earliest available week while skipping earlier full and disabled weeks',async()=>{
  const {driver,clicks}=slotDriver([state([week('June 1, 2027 - June 7, 2027',{full:true}),week('June 8, 2027 - June 14, 2027',{disabled:true}),week('June 15, 2027 - June 21, 2027'),week('June 22, 2027 - June 28, 2027')])]);
  const result=await driver.scanOpenHuntsFreeWeeks({tabId:1});
  assert.equal(result.scheduledWeek,'June 15, 2027 - June 21, 2027');assert.equal(clicks.length,1);
});

test('OpenHunts distinguishes all-full from a dropdown load failure',async()=>{
  const full=slotDriver([state([week('June 1, 2027 - June 7, 2027',{full:true}),week('June 8, 2027 - June 14, 2027',{disabled:true})])]);
  await assert.rejects(full.driver.scanOpenHuntsFreeWeeks({tabId:1}),e=>e.code==='NO_FREE_SLOT'&&e.message==='No free slots currently available.');
  const broken=slotDriver([{ok:true,packageSelected:true,triggerOpen:false,weekState:{ok:false,reason:'week_dropdown_not_open'}}]);
  await assert.rejects(broken.driver.scanOpenHuntsFreeWeeks({tabId:1}),e=>e.code==='OPENHUNTS_SLOT_DETECTION');
});

test('OpenHunts exhausts dynamically loaded weeks before selecting',async()=>{
  const {driver,clicks}=slotDriver([state([week('June 1, 2027 - June 7, 2027')],{atBottom:false}),state([week('June 1, 2027 - June 7, 2027'),week('June 8, 2027 - June 14, 2027')])]);
  const result=await driver.scanOpenHuntsFreeWeeks({tabId:1});
  assert.equal(result.scheduledWeek,'June 1, 2027 - June 7, 2027');assert.equal(clicks.length,1);
});

test('OpenHunts saved categories, platforms and pricing bind from the product snapshot',()=>{
  const run={values:{categories:['SaaS','Developer Tools'],platforms:['Web','API'],pricing:'Freemium'}};
  assert.deepEqual(valueForStep({fieldId:'categories'},run.values),['SaaS','Developer Tools']);
  assert.deepEqual(valueForStep({fieldId:'platforms'},run.values),['Web','API']);
  assert.equal(valueForStep({fieldId:'pricing'},run.values),'Freemium');
});

test('OpenHunts selection gate rejects paid and malformed product choices',async()=>{
  const driver=new BrowserDriver({tabs:{get:async()=>({url:'https://openhunts.com'})}});
  driver.evaluate=async()=>({found:true,selected:false,stateKnown:false});
  driver.waitTarget=async()=>({context:{tabId:1},result:{}});driver.point=async()=>({x:1,y:1});driver.send=async()=>{};driver.stopCheck=()=>{};
  await assert.rejects(driver.choosePlatformOptions({choice:{kind:'openhunts-pricing'},target:'openhunts=pricing'},'Paid',{tabId:1}),e=>e.code==='VALUE_REJECTED');
  await assert.rejects(driver.choosePlatformOptions({choice:{kind:'openhunts-category'},target:'openhunts=categories'},['SaaS','Robotics','APIs & Integrations','Web'],{tabId:1}),e=>e.code==='VALUE_REJECTED');
});

test('OpenHunts final gate refuses to dispatch without free package and week evidence',async()=>{
  const driver=new BrowserDriver({tabs:{get:async()=>({url:'https://openhunts.com'})}});
  driver.evaluate=async()=>({ok:true,requiredValid:true,freePackageSelected:true,weekSelected:false,weekAvailable:false});
  driver.find=async()=>({context:null});
  await assert.rejects(driver.submitAndVerify({siteAction:'openhunts-submit',target:'xpath=submit',receiptTarget:'platform=receipt'},{tabId:1}),e=>e.code==='VALUE_REJECTED');
});

test('OpenHunts final submit passes only a verified free package/week and clicks once',async()=>{
  const driver=new BrowserDriver({tabs:{get:async()=>({url:'https://openhunts.com'})}});let clicks=0,receipt=false;
  driver.evaluate=async()=>({ok:true,requiredValid:true,freePackageSelected:true,weekSelected:true,weekAvailable:true});
  driver.find=async target=>target==='platform=receipt'&&receipt?{context:{tabId:1}}:{context:null};
  driver.waitTarget=async()=>({context:{tabId:1},result:{enabled:true}});
  driver.click=async()=>{clicks++;receipt=true;};
  const result=await driver.submitAndVerify({siteAction:'openhunts-submit',target:'xpath=/html/body/div[2]/div/main/div/form/div/div[2]/div/div[3]/button[2]',receiptTarget:'platform=receipt'},{tabId:1});
  assert.equal(result.submissionReceived,true);assert.equal(clicks,1);
});
