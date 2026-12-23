import test from 'node:test';
import assert from 'node:assert/strict';
import {fixTryLaunchActionSelectors} from '../server/platforms/adapters/sites/targeted-workflow-fixes.mjs';
import {BrowserDriver,valueForStep} from '../extension/src/shared/browser.js';

function recipeFixture(){
  const steps=Array.from({length:32},(_,index)=>({id:`trylaunch-s${index+1}`,op:'wait',target:`step-${index+1}`}));
  Object.assign(steps[4],{op:'chooseOptions',target:'role=heading:Basic Information',fieldId:'submissionType',valueSource:'client',choice:{kind:'card'}});
  Object.assign(steps[5],{op:'fill',target:'id=name',fieldId:'name',valueSource:'client'});
  Object.assign(steps[18],{op:'chooseOptions',target:'input=Categories',fieldId:'categories',valueSource:'client',choice:{kind:'within'}});
  Object.assign(steps[19],{op:'chooseOptions',target:'input=Platforms',fieldId:'platforms',valueSource:'client',choice:{kind:'within'}});
  Object.assign(steps[28],{op:'chooseOptions',target:'role=heading:Choose Your Plan',fieldId:'plan',valueSource:'client',choice:{kind:'card'}});
  Object.assign(steps[29],{op:'click',target:'role=button:Next|Continue'});
  return {id:'trylaunch-test',origin:'https://trylaunch.ai',revision:3,submissionExecutionV1:true,steps};
}

test('TryLaunch selector patch maps manual actions to existing logical steps and preserves 32-step layout',()=>{
  const recipe=recipeFixture();
  assert.equal(fixTryLaunchActionSelectors(recipe),true);
  assert.equal(recipe.revision,4);assert.equal(recipe.steps.length,32);
  assert.equal(recipe.steps[4].target,'role=heading:Basic Information');
  assert.equal(recipe.steps[4].choice.optionTargets['Founder Launch'],'xpath=//*[@id="root"]/div[2]/main/div/div/div[3]/div[2]/div/div/button/div[3]');
  assert.equal(recipe.steps[5].target,'id=name');
  assert.deepEqual(recipe.steps[18].value,['Productivity','Design & Creative','Social & Community']);
  assert.deepEqual(recipe.steps[19].value,['Web','Android']);
  assert.equal(recipe.steps[28].target,'role=heading:Choose Your Plan');
  assert.equal(recipe.steps[28].choice.optionTargets.Free,'xpath=//*[@id="root"]/div[2]/main/div/div/div[3]/div[2]/div/div[3]/div/div[2]/ul/li[3]/span');
  assert.equal(recipe.steps[29].target,'role=button:Next|Continue');
  assert.deepEqual(valueForStep(recipe.steps[18]),recipe.steps[18].value);
  assert.deepEqual(valueForStep(recipe.steps[19]),recipe.steps[19].value);
});

test('TryLaunch multi-selects click each requested option once, open platform choices once, and verify selected state',async()=>{
  const driver=new BrowserDriver({});
  const selected=new Set(),clicks=[],optionClicks=[],opened={value:false};let pending=null;
  driver.stopCheck=()=>{};
  driver.evaluate=async(_context,query)=>{
    if(query.mode!=='platformChoice')return null;
    const found=query.kind==='within'&&(query.target.startsWith('id=platform-')||query.target.startsWith('xpath='));
    const open=found&&(!query.target.startsWith('id=platform-')||opened.value);
    return {found:open,selected:selected.has(`${query.target}:${query.value}`),disabled:false,stateKnown:true};
  };
  driver.waitTarget=async target=>({context:{tabId:1},result:{target}});
  driver.click=async(_context,target)=>{clicks.push(target);opened.value=true;};
  driver.point=async(_context,_target,_mode,query)=>{pending=query;return{x:1,y:1};};
  driver.send=async(_source,method)=>{if(method==='Input.dispatchMouseEvent'&&pending){optionClicks.push(`${pending.target}:${pending.value}`);selected.add(`${pending.target}:${pending.value}`);pending=null;}};

  const categories={target:'input=Categories',choice:{kind:'within',verifySelected:true,optionTargets:{
    Productivity:'xpath=//*[@id="root"]/div[2]/main/div/div/div[3]/div[2]/div[2]/div/div/label',
    'Design & Creative':'xpath=//*[@id="root"]/div[2]/main/div/div/div[3]/div[2]/div[2]/div/div[3]/label',
    'Social & Community':'xpath=//*[@id="root"]/div[2]/main/div/div/div[3]/div[2]/div[2]/div/div[5]/label'}}};
  const platforms={target:'input=Platforms',choice:{kind:'within',verifySelected:true,openTarget:'xpath=//*[@id="root"]/div[2]/main/div/div/div[3]/div[2]/div[3]/div/div',optionTargets:{Web:'id=platform-web',Android:'id=platform-android'}}};
  await driver.choosePlatformOptions(categories,['Productivity','Design & Creative','Social & Community'],{tabId:1});
  await driver.choosePlatformOptions(platforms,['Web','Android'],{tabId:1});
  assert.deepEqual(clicks,[platforms.choice.openTarget]);
  assert.deepEqual(optionClicks,[
    `${categories.choice.optionTargets.Productivity}:Productivity`,
    `${categories.choice.optionTargets['Design & Creative']}:Design & Creative`,
    `${categories.choice.optionTargets['Social & Community']}:Social & Community`,
    `${platforms.choice.optionTargets.Web}:Web`,
    `${platforms.choice.optionTargets.Android}:Android`,
  ]);
  const clickCount=optionClicks.length;
  await driver.choosePlatformOptions(categories,['Productivity','Design & Creative','Social & Community'],{tabId:1});
  await driver.choosePlatformOptions(platforms,['Web','Android'],{tabId:1});
  assert.equal(optionClicks.length,clickCount,'an already selected option is not clicked again');
});
