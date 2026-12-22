import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileRecording} from '../../server/src/shared/recording.js';
import {configureNoonlaunch,patchNoonlaunchSession} from '../../server/platforms/adapters/sites/noonlaunch.mjs';
import {patchLateSites} from '../../server/platforms/adapters/sites/late-fixes.mjs';
import {patchFourSites} from '../../server/platforms/adapters/sites/four-fixes.mjs';
import {findAuthenticatedSiteTarget} from '../src/auth/site-readiness.js';
import {BrowserDriver} from '../src/shared/browser.js';

test('NoonLaunch recognizes the available submission form before trying login readiness',async()=>{
  const calls=[];
  const driver={async find(target){calls.push(target);return target==='noonlaunch=product-website'?{context:{tabId:4},result:{}}:{context:null};}};
  const result=await findAuthenticatedSiteTarget(driver,'noonlaunch=session',['noonlaunch=product-website']);
  assert.equal(result.verifiedTarget,'noonlaunch=product-website');
  assert.equal(result.context.tabId,4);
  assert.deepEqual(calls,['noonlaunch=product-website']);
});

test('shared authentication precheck waits for the page and keeps logged-out and uncertain states distinct',async()=>{
  for(const status of ['logged-out','uncertain']){
    const calls=[];
    const driver={primaryOrigin:'https://example.test',async waitForAuthPageReady(){calls.push('ready');return {tabId:1};},
      async find(target){calls.push(target);return {context:null};},
      async inspectSiteAuthentication(options){calls.push(options);return {status,evidence:'fixture'};}};
    const result=await findAuthenticatedSiteTarget(driver,'role=link:Submit product',[],{openLogin:'platform=login',google:'platform=google'});
    assert.equal(result.status,status);
    assert.equal(calls[0],'ready');
    assert.deepEqual(calls.at(-1),{readyTarget:'role=link:Submit product',loginTargets:['platform=login','platform=google']});
  }
});

test('NoonLaunch submission navigation does not wait for login if the form is already open',async()=>{
  const driver=Object.create(BrowserDriver.prototype),calls=[];
  driver.find=async target=>{calls.push(`find:${target}`);return target==='noonlaunch=product-website'?{context:{tabId:4},result:{}}:{context:null};};
  driver.waitTarget=async target=>{calls.push(`wait:${target}`);throw new Error('Should not wait for login when the form is ready.');};
  const result=await driver.execute({op:'goto',siteAction:'noonlaunch-open-submit'});
  assert.equal(result.productFormVerified,true);
  assert.equal(result.alreadyOpen,true);
  assert.deepEqual(calls,['find:noonlaunch=product-website']);
});

test('NoonLaunch authentication patches keep the original 27 ordered recording steps',async()=>{
  const source=await readFile(new URL('../../recordings/noonlaunch.uiv.txt',import.meta.url),'utf8');
  const recipe=compileRecording(source,'NoonLaunch').candidates[0];
  const originalIds=recipe.steps.map(step=>step.id),sourceHash=recipe.sourceHash;
  assert.equal(recipe.steps.length,27);
  assert.ok(configureNoonlaunch(recipe));
  assert.ok(patchNoonlaunchSession(recipe));
  patchLateSites(recipe);patchFourSites(recipe);
  assert.equal(recipe.steps.length,27);
  assert.deepEqual(recipe.steps.map(step=>step.id),originalIds);
  assert.equal(recipe.sourceHash,sourceHash);
});
