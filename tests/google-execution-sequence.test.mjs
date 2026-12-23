import test from 'node:test';
import assert from 'node:assert/strict';
import {fixGoogleExecutionSequenceV1,fixBetterLaunchGoogleEntryV2,fixDirectreeStep2ClickV2} from '../server/platforms/adapters/sites/targeted-workflow-fixes.mjs';

test('BetterLaunch keeps step 2 as the exact normal Google button click before step 3 auth',()=>{
  const recipe={origin:'https://www.betterlaunch.co',formProfile:'betterlaunch-submission',revision:13,
    steps:[{id:'betterlaunch-s1',op:'goto'},{id:'betterlaunch-login-entry',op:'click',target:'old',siteAction:'betterlaunch-login-entry',authBlockId:'betterlaunch-oauth'},
      {id:'betterlaunch-s2',op:'auth',target:'platform=google',authBlockId:'betterlaunch-oauth'},
      {id:'betterlaunch-s3',op:'auth',target:'google=account',authBlockId:'betterlaunch-oauth'},
      {id:'betterlaunch-s4',op:'auth',target:'google=continue',authBlockId:'betterlaunch-oauth'}],
    authBlocks:[{id:'betterlaunch-oauth',entryStepIds:['betterlaunch-login-entry'],authStepIds:['betterlaunch-s2','betterlaunch-s3','betterlaunch-s4']} ]};
  assert.equal(fixGoogleExecutionSequenceV1(recipe),true);
  assert.equal(recipe.steps[1].op,'click');
  assert.equal(recipe.steps[1].target,'xpath=/html/body/main/div/div/div/div[2]/div[3]/div[2]/div/div/button');
  assert.equal(recipe.steps[1].siteAction,undefined);
  assert.equal(recipe.steps[1].authEntry,undefined);assert.equal(recipe.steps[1].authBlockId,undefined);
  assert.equal(recipe.steps[2].op,'auth');
  assert.deepEqual(recipe.authBlocks[0].entryStepIds,['betterlaunch-s2']);
  assert.equal(fixGoogleExecutionSequenceV1(recipe),false);
});

test('BetterLaunch step 2 migration changes only its selector and records two safe fallbacks',()=>{
  const steps=[{id:'betterlaunch-s1',op:'goto',target:'home'},
    {id:'betterlaunch-login-entry',op:'click',target:'old',recordedCommand:'old',fallbackTargets:['betterlaunch=login-entry']},
    {id:'betterlaunch-s2',op:'auth',target:'platform=google'},
    {id:'betterlaunch-s3',op:'fill',target:'id=name'}];
  const recipe={origin:'https://www.betterlaunch.co',formProfile:'betterlaunch-submission',revision:14,
    betterLaunchGoogleExecutionV1:true,steps};
  const untouched=structuredClone(steps.filter(step=>step.id!=='betterlaunch-login-entry'));
  assert.equal(fixBetterLaunchGoogleEntryV2(recipe),true);
  assert.equal(recipe.revision,15);
  assert.equal(recipe.steps[1].op,'click');
  assert.equal(recipe.steps[1].target,'xpath=/html/body/main/div/div/div/div[2]/div[3]/div[2]/div/div/div[2]/div/div/button');
  assert.deepEqual(recipe.steps[1].fallbackTargets,[
    'xpath=//button[contains(normalize-space(.),"Continue with Google")]',
    'role=button:Continue with Google'
  ]);
  assert.deepEqual(recipe.steps.filter(step=>step.id!=='betterlaunch-login-entry'),untouched);
  assert.equal(fixBetterLaunchGoogleEntryV2(recipe),false);
});

test('Directree uses the requested normal click and leaves shared authentication in step 3',()=>{
  const steps=Array.from({length:11},(_,i)=>({id:`s${i+1}`,op:i===0?'goto':'click',target:`old-${i+1}`}));
  steps[1]={id:'s2',op:'click',target:'xpath=/html/body/div[2]/div/div[2]/div/div[2]/button',authBlockId:'auth-s3',siteAction:'platform-google-entry'};
  steps[2]={id:'s3',op:'auth',target:'platform=google',authBlockId:'auth-s3',siteAction:'platform-auth'};
  const recipe={origin:'https://www.directree.io',revision:6,steps,authBlocks:[{id:'auth-s3',entryStepIds:['s2'],authStepIds:['s3']}]};
  assert.equal(fixGoogleExecutionSequenceV1(recipe),true);
  assert.equal(recipe.steps.length,11);
  assert.equal(recipe.steps[1].op,'click');
  assert.equal(recipe.steps[1].target,'xpath=/html/body/div[2]/div/div[2]/div/div[2]/button');
  assert.equal(recipe.steps[1].recordedCommand,"uiv.page.click('xpath=/html/body/div[2]/div/div[2]/div/div[2]/button');");
  assert.equal(recipe.steps[1].siteAction,'directree-google-entry');
  assert.equal(recipe.steps[1].siteAction,'directree-google-entry');
  assert.equal(recipe.steps[1].authBlockId,undefined);
  assert.equal(recipe.steps[2].op,'auth');
  assert.deepEqual(recipe.authBlocks[0].entryStepIds,['s2']);
  assert.equal(fixGoogleExecutionSequenceV1(recipe),false);
});

test('Directree step 2 repair preserves 11 steps and leaves authentication in step 3',()=>{
  const steps=Array.from({length:11},(_,i)=>({id:`s${i+1}`,line:i+1,op:i===0?'goto':'click',target:`old-${i+1}`}));
  steps[1]={id:'s2',line:2,op:'click',target:'old',siteAction:'platform-google-entry',authBlockId:'auth-s3'};
  steps[2]={id:'s3',line:3,op:'auth',target:'platform=google',authBlockId:'auth-s3'};
  const recipe={origin:'https://www.directree.io',revision:7,directreeGoogleExecutionV1:true,steps};
  assert.equal(fixDirectreeStep2ClickV2(recipe),true);
  assert.equal(recipe.revision,8);
  assert.equal(recipe.steps.length,11);
  assert.equal(recipe.steps[1].op,'click');
  assert.equal(recipe.steps[1].target,'xpath=/html/body/div[2]/div/div[2]/div/div[2]/button');
  assert.equal(recipe.steps[1].siteAction,'directree-google-entry');
  assert.equal(recipe.steps[1].authBlockId,undefined);
  assert.equal(recipe.steps[2].op,'auth');
  assert.equal(fixDirectreeStep2ClickV2(recipe),false);
});
