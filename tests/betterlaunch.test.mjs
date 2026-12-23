import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../server/app.mjs';
import {submissionPlatforms,configureSubmissionPlatform,fixBetterLaunchWorkflowV224,BETTERLAUNCH_LOGIN_BUTTON_XPATH,stripBetterLaunchOriginalSubmit} from '../server/platforms/adapters/sites/submission-platforms.mjs';
import {syncRecordingToPrisma,computeChecksum} from '../server/recordings/prisma-recordings.mjs';

const finalTarget='xpath=/html/body/main/div/div[3]/div[2]/div/div/form/button';
function originalSteps(){return [
  {id:'betterlaunch-s1',op:'goto',url:'https://www.betterlaunch.co/dashboard/products'},
  {id:'betterlaunch-s2',op:'auth',siteAction:'platform-auth',target:'betterlaunch=google-signup',authAfterTarget:'role=link:Submit a product',auth:{probe:'https://www.betterlaunch.co/dashboard/products',ready:'role=link:Submit a product',google:'betterlaunch=google-signup',openLogin:'betterlaunch=login'}},
  {id:'betterlaunch-s3',op:'auth',siteAction:'platform-auth-check',target:'google=account'},
  {id:'betterlaunch-s4',op:'auth',siteAction:'platform-auth-check',target:'google=continue'},
  {id:'betterlaunch-s5',op:'click',target:'role=link:Submit a product'},
  {id:'betterlaunch-s6',op:'fill',target:'xpath=/html/body/main/div/div/form/div/div/div/div/input',fieldId:'website',valueSource:'client'},
  {id:'betterlaunch-s7',op:'wait',milliseconds:5000},
  {id:'betterlaunch-s8',op:'click',target:'xpath=/html/body/main/div/div/form/div/div/div/div/button/span'},
  {id:'betterlaunch-s9',op:'wait',milliseconds:30000},
  {id:'betterlaunch-s10',op:'wait',target:'xpath=/html/body/main/div/div/form/div[2]/div/button',milliseconds:120000},
  {id:'betterlaunch-s11',op:'click',target:'xpath=/html/body/main/div/div/form/div[2]/div/button'},
  {id:'betterlaunch-s12',op:'wait',milliseconds:5000},
  {id:'betterlaunch-s13',op:'click',target:"xpath=//button[contains(normalize-space(.),'Earliest open free slot')]"},
  {id:'betterlaunch-s14',op:'wait',milliseconds:5000},
  {id:'betterlaunch-s15',op:'click',target:"xpath=//button[normalize-space(.)='Launch for free']"},
  {id:'betterlaunch-s16',op:'wait',milliseconds:5000},
  {id:'betterlaunch-s17',op:'click',target:finalTarget,siteAction:'confirmed-submit'},
];}
function oldRecipe(){return {
  id:'recipe-betterlaunch-fixture',name:'BetterLaunch',origin:'https://www.betterlaunch.co',startUrl:'https://www.betterlaunch.co/dashboard/products',revision:5,
  sourceId:'source_betterlaunch_old',sourceHash:'old-hash',formProfile:'betterlaunch-submission',submissionPlatform:true,signinRequired:true,signinMethods:['google'],
  fields:[{id:'website',label:'Website URL',type:'url',required:true,productKey:'website'}],steps:originalSteps(),
  authBlocks:[{id:'betterlaunch-oauth',entryStepIds:['betterlaunch-s2'],authStepIds:['betterlaunch-s3','betterlaunch-s4'],afterStepId:'betterlaunch-s5',afterTarget:'role=link:Submit a product'}],
  savedValues:{website:'https://saved.example/'}
};}

test('new BetterLaunch config has a guarded exact login button, one logo step, and 18 preserved workflow steps',()=>{
  const recipe={id:'recipe-new-betterlaunch',revision:1};
  configureSubmissionPlatform(recipe,submissionPlatforms.find(item=>item.id==='betterlaunch'));
  assert.equal(recipe.steps.length,18);
  assert.equal(recipe.steps[1].siteAction,'betterlaunch-login-entry');
  assert.equal(recipe.steps[1].target,BETTERLAUNCH_LOGIN_BUTTON_XPATH);
  assert.equal(recipe.steps[1].recordedTarget,BETTERLAUNCH_LOGIN_BUTTON_XPATH);
  assert.equal(recipe.steps[1].recordedCommand,`uiv.page.click('${BETTERLAUNCH_LOGIN_BUTTON_XPATH}');`);
  assert.equal(recipe.steps[2].siteAction,'platform-auth');
  assert.equal(recipe.steps[5].siteAction,'betterlaunch-open-form');
  assert.deepEqual(recipe.steps.slice(10,13).map(step=>step.id),['betterlaunch-logo-upload','betterlaunch-s10','betterlaunch-s11']);
  assert.equal(recipe.steps.some(step=>['betterlaunch-logo-dialog','betterlaunch-logo-confirm'].includes(step.id)),false);
  assert.equal(recipe.steps.at(-1).id,'betterlaunch-s16');
  assert.equal(recipe.fields.find(field=>field.id==='logo').productKey,'logo');
  assert.equal(recipe.fields.find(field=>field.id==='logo').required,false);
  assert.equal(recipe.steps.at(-1).target,finalTarget);
});

test('BetterLaunch v11 update removes only original steps 12 and 13 and preserves step 14 onward',()=>{
  const recipe={id:'recipe-betterlaunch-v11',revision:12};
  configureSubmissionPlatform(recipe,submissionPlatforms.find(item=>item.id==='betterlaunch'));
  const duplicate={id:'betterlaunch-logo-dialog',op:'click',target:'betterlaunch=logo-confirm',siteAction:'betterlaunch-logo-confirm'};
  const skipped={id:'betterlaunch-logo-confirm',op:'log',message:'Automatically skipped the duplicate BetterLaunch logo confirmation.'};
  recipe.steps.splice(11,0,duplicate,skipped);
  recipe.revision=12;
  recipe.betterLaunchWorkflowV2=true;recipe.betterLaunchWorkflowV224=false;
  const before=structuredClone(recipe.steps);
  assert.equal(fixBetterLaunchWorkflowV224(recipe),true);
  assert.equal(recipe.revision,13);
  assert.equal(recipe.steps.length,18);
  assert.equal(recipe.steps.some(step=>step.id==='betterlaunch-logo-dialog'||step.id==='betterlaunch-logo-confirm'),false);
  assert.deepEqual(recipe.steps[11],{...before[13],line:12,phase:'submission'});
  assert.deepEqual(recipe.steps.slice(12).map(step=>step.id),before.slice(14).map(step=>step.id));
  assert.equal(recipe.steps[1].recordedTarget,BETTERLAUNCH_LOGIN_BUTTON_XPATH);
  assert.equal(recipe.executionChecksum,computeChecksum(recipe.steps));
});

test('BetterLaunch import sanitation removes only the exact original final submit action',()=>{
  const source=[
    "uiv.goto('https://www.betterlaunch.co/dashboard/products');",
    "uiv.page.click('id=continue');",
    `uiv.page.click(\"${finalTarget}\");`,
    "uiv.page.click('id=next');",
  ].join('\n');
  const cleaned=stripBetterLaunchOriginalSubmit(source);
  assert.deepEqual(cleaned.split('\n'),[
    "uiv.goto('https://www.betterlaunch.co/dashboard/products');",
    "uiv.page.click('id=continue');",
    "uiv.page.click('id=next');",
  ]);
});

test('existing BetterLaunch database recording is backed up, versioned, migrated, and synced without original step 17',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'launchhub-betterlaunch-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let app=await createApp({dataDir:dir,seed:false});
  const recipe=oldRecipe(),beforeSteps=structuredClone(recipe.steps),oldSource="uiv.goto('https://www.betterlaunch.co/dashboard/products');\nuiv.page.click('xpath=/html/body/main/div/div[3]/div[2]/div/div/form/button');";
  await app.store.mutate(data=>{
    data.sources[recipe.sourceId]={id:recipe.sourceId,hash:recipe.sourceHash,source:oldSource,normalizedSource:oldSource,audit:[],adjustments:[],actionCount:17,createdAt:new Date().toISOString()};
    data.recipes[recipe.id]=recipe;
    data.runs['old-betterlaunch-run']={id:'old-betterlaunch-run',recipeId:recipe.id,recipeName:recipe.name,recipeRevision:recipe.revision,status:'running',queueJobId:'old-betterlaunch-job',cursor:0,steps:structuredClone(recipe.steps),events:[]};
  });
  await app.store.settled();app.server.emit('close');app=null;

  app=await createApp({dataDir:dir,seed:true});
  t.after(async()=>{await app?.store.settled();app?.server.emit('close');});
  const migrated=app.store.data.recipes[recipe.id],backup=JSON.parse(await readFile(join(dir,'store.before-betterlaunch-workflow-v2.2.0.json'),'utf8'));
  assert.deepEqual(backup.recipes[recipe.id].steps,beforeSteps);
  assert.equal(migrated.revision,recipe.revision+2);
  assert.deepEqual(app.store.data.recipeVersions[`${recipe.id}:${recipe.revision}`],backup.recipes[recipe.id]);
  assert.equal(migrated.steps.length,18);
  assert.equal(migrated.steps.some(step=>step.id==='betterlaunch-s17'),false);
  assert.equal(migrated.steps.at(-1).target,finalTarget);
  assert.deepEqual(migrated.steps.slice(0,6).map(step=>step.siteAction||step.op),['goto','betterlaunch-login-entry','platform-auth','platform-auth-check','platform-auth-check','betterlaunch-open-form']);
  assert.deepEqual(migrated.steps.slice(10,13).map(step=>step.id),['betterlaunch-logo-upload','betterlaunch-s10','betterlaunch-s11']);
  assert.equal(migrated.steps[11].message,'Automatically skipped the obsolete BetterLaunch logo form wait.');
  assert.deepEqual(migrated.steps.filter(step=>beforeSteps.some(original=>original.id===step.id)).map(step=>step.id),beforeSteps.slice(0,-1).map(step=>step.id));
  assert.equal(migrated.fields.find(field=>field.id==='logo').productKey,'logo');
  assert.equal(migrated.fields.find(field=>field.id==='logo').required,true);
  assert.equal(app.store.data.runs['old-betterlaunch-run'].requiresRestart,true);
  assert.equal(app.store.data.runs['old-betterlaunch-run'].status,'paused');
  assert.equal(app.store.data.sources[migrated.sourceId].source.includes(finalTarget),false);

  const synced={steps:[]},prisma={
    recordingSource:{async findUnique(){return{id:migrated.sourceId};}},
    recording:{async findUnique(){return null;},async upsert(args){synced.recording=args.create;}},
    recordingStep:{async upsert(args){synced.steps.push(args.create);},async deleteMany(){}},
    savedValue:{async upsert(){}},
  };
  const result=await syncRecordingToPrisma(prisma,migrated);
  assert.equal(result.stepCount,18);assert.equal(result.stepsChecksum,computeChecksum(migrated.steps));
  assert.equal(synced.steps.length,18);assert.equal(synced.steps.at(-1).target,finalTarget);
});
