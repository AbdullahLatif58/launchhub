import test from 'node:test';
import assert from 'node:assert/strict';
import {fixDirectreeSharedGoogleAuth,fixSubmissionExecutionV1} from '../server/platforms/adapters/sites/targeted-workflow-fixes.mjs';

const steps=(count)=>Array.from({length:count},(_,index)=>({id:`s${index+1}`,op:'click',target:`recorded-${index+1}`}));

test('submission execution migration repairs only the known broken auth and choice steps',()=>{
  const noon={origin:'https://noonlaunch.com',revision:6,noonlaunchSessionSeparated:true,authBlocks:[{afterTarget:'old'}],steps:steps(27)};
  noon.steps[3].op='auth';noon.steps[4].op='auth';
  const startups={origin:'https://www.tinystartups.com',revision:2,steps:steps(15)};startups.steps[8].fieldId='category';
  const tiny={origin:'https://www.tinylaunch.com',startUrl:'https://www.tinylaunch.com/dashboard/products/new',revision:1,steps:steps(32)};tiny.steps[2].id='s3';tiny.steps[3].id='s4';
  const launch={origin:'https://trylaunch.ai',revision:2,steps:steps(32)};launch.steps[18].fieldId='categories';launch.steps[19].fieldId='platforms';
  const directree={origin:'https://directree.io',revision:5,steps:steps(11)};
  directree.steps[1].target='xpath=/html/body/div[2]/div/div[2]/div/div[2]/button';
  directree.steps[2].op='auth';
  const unrelated={origin:'https://example.test',revision:4,steps:steps(3)};
  for(const recipe of [noon,startups,tiny,launch,directree]){const prior=recipe.steps.length;assert.equal(fixSubmissionExecutionV1(recipe),true);assert.equal(recipe.revision,(recipe.origin.includes('noonlaunch')?6:recipe.origin.includes('tinystartups')?2:recipe.origin.includes('tinylaunch')?1:recipe.origin.includes('trylaunch')?2:5)+1);assert.equal(recipe.steps.length,prior);assert.equal(fixSubmissionExecutionV1(recipe),false);}
  assert.deepEqual([noon.steps[1].op,noon.steps[1].target,noon.steps[2].op,noon.steps[2].target],['click','linkText=Login','click','linkText=Continue with Google']);
  assert.deepEqual([startups.steps[8].target,startups.steps[8].choice.kind],['input=Category','within']);
  assert.deepEqual([tiny.steps[2].siteAction,tiny.steps[3].siteAction,tiny.steps[4].siteAction],['platform-google-entry','platform-auth-check','platform-auth-check']);
  assert.deepEqual([launch.steps[18].target,launch.steps[19].target,launch.steps[25].target],['input=Categories','input=Platforms','input=Languages']);
  assert.deepEqual([directree.steps[1].op,directree.steps[1].target,directree.steps[1].siteAction,directree.steps[1].authEntry],['click','xpath=/html/body/div[2]/div/div[2]/div/div[2]/button','platform-google-entry',undefined]);
  assert.deepEqual([directree.steps[2].op,directree.steps[2].siteAction,directree.steps[2].target],['auth','platform-auth','platform=google']);
  assert.equal(directree.steps.length,11);
  assert.equal(fixSubmissionExecutionV1(unrelated),false);
});

test('Directree shared-auth migration is limited to its active 11-step recording',()=>{
  const recipe={origin:'https://www.directree.io',revision:5,steps:steps(11),authBlocks:[{afterTarget:'old'}]};
  recipe.steps[1].target='xpath=/html/body/div[2]/div/div[2]/div/div[2]/button';
  recipe.steps[1].authEntry=true;
  recipe.steps[2].op='auth';
  assert.equal(fixDirectreeSharedGoogleAuth(recipe),true);
  assert.equal(recipe.revision,6);
  assert.equal(recipe.directreeSharedGoogleV221,true);
  assert.equal(recipe.directreeExecutionV1,true);
  assert.deepEqual([recipe.steps[1].op,recipe.steps[1].target,recipe.steps[1].siteAction,recipe.steps[1].authEntry],['click','xpath=/html/body/div[2]/div/div[2]/div/div[2]/button','platform-google-entry',undefined]);
  assert.deepEqual([recipe.steps[2].op,recipe.steps[2].siteAction,recipe.steps[2].auth.ready],['auth','platform-auth','linkText=Submit a tool']);
  const old={origin:'https://www.directree.io',revision:1,steps:steps(24)};
  assert.equal(fixDirectreeSharedGoogleAuth(old),false);
  assert.equal(old.revision,1);
});
