import test from 'node:test';
import assert from 'node:assert/strict';
import {fixOpenHuntsSubmission} from '../server/platforms/adapters/sites/targeted-workflow-fixes.mjs';

const oldSteps=[
 {op:'goto',url:'https://openhunts.com/projects/submit',siteAction:'openhunts-open-entry'},
 {op:'auth',siteAction:'platform-auth',target:'platform=google',auth:{ready:'input=Project Name'}},
 {op:'auth',siteAction:'platform-auth-check',target:'google=account'},
 {op:'auth',siteAction:'platform-auth-check',target:'google=continue'},
 {op:'fill',target:'id=url-analyzer-input',fieldId:'website'},
 {op:'click',target:'role=button:Analyze'},
 {op:'click',target:'xpath=/html/body/div[2]/div/main/div/form/div/div[2]/div/div[2]/div/div/div[2]/div/button',siteAction:'openhunts-form-entry'},
 {op:'fill',target:'input=Project Name',fieldId:'name'},
 {op:'fill',target:'input=Tagline',fieldId:'tagline'},
 {op:'fill',target:'input=Description',fieldId:'description'},
 {op:'log',message:'old wait'},
 {op:'chooseOptions',target:'openhunts=categories',fieldId:'categories',choice:{kind:'openhunts-category'}},
 {op:'chooseOptions',target:'openhunts=platforms',fieldId:'platforms',choice:{kind:'openhunts-platform'}},
 {op:'chooseOptions',target:'openhunts=pricing',fieldId:'pricing',choice:{kind:'openhunts-pricing'}},
 {op:'wait',target:'openhunts=categories',siteAction:'openhunts-verify-details'},
 {op:'click',target:'openhunts=advance-scheduling',siteAction:'openhunts-advance-scheduling'},
 {op:'click',target:'openhunts=free-week-trigger',siteAction:'openhunts-open-free-schedule'},
 {op:'click',target:'openhunts=free-week-trigger',siteAction:'free-slot-scan'},
 {op:'click',target:'openhunts=final-submit',siteAction:'openhunts-submit'},
];
test('OpenHunts migration removes only original steps 7 and 11 and versions the 17-step workflow',()=>{
 const recipe={origin:'https://openhunts.com',startUrl:'https://openhunts.com/projects/submit',revision:4,steps:structuredClone(oldSteps)};
 assert.equal(fixOpenHuntsSubmission(recipe),true);
 assert.equal(recipe.revision,5);assert.equal(recipe.steps.length,17);
 const firstSix=recipe.steps.slice(0,6).map(({line,phase,...step})=>structuredClone(step));
 delete firstSix[1].auth.openLogin;
 assert.deepEqual(firstSix,oldSteps.slice(0,6));
 assert.deepEqual(recipe.steps.slice(6,9).map(({line,phase,...step})=>step),oldSteps.slice(7,10));
 assert.deepEqual(recipe.steps.slice(9,12).map(s=>s.fieldId),['categories','platforms','pricing']);
 assert.equal(recipe.steps[1].auth.openLogin,'xpath=/html/body/div[2]/div/main/div/div/div/div/div/div[2]/form/button');
 assert.equal(recipe.steps[9].siteAction,'openhunts-categories');
 assert.equal(recipe.steps.at(-1).target,'xpath=/html/body/div[2]/div/main/div/form/div/div[2]/div/div[3]/button[2]');
 assert.equal(fixOpenHuntsSubmission(recipe),false);
});
