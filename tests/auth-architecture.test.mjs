import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/app.mjs';
import {platformAuthConfiguration} from '../server/platforms/auth/platform-adapters.mjs';
import {DEFAULT_AUTH_POLICY} from '../extension/src/auth/state-machine.js';

test('every registered auth-capable platform receives the same central policy and protected target configuration',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'launchhub-auth-architecture-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const app=await createApp({dataDir:directory,seed:true});
  const active=Object.values(app.store.data.recipes).filter(recipe=>!recipe.archived);
  assert.ok(active.length>0);
  const authCapable=active.filter(recipe=>recipe.signinRequired!==false&&(recipe.signinMethods?.length||recipe.steps.some(step=>step.op==='auth'||step.authEntry||step.authBlockId)));
  for(const recipe of authCapable){
    const configuration=platformAuthConfiguration(recipe);
    assert.ok(configuration.origin,recipe.name+' has a trusted origin');
    assert.ok(configuration.authenticationPolicy,recipe.name+' uses the shared auth policy');
    assert.deepEqual(configuration.authenticationPolicy,DEFAULT_AUTH_POLICY,recipe.name+' does not define its own timing policy');
    assert.ok(configuration.selectors.ready,recipe.name+' must expose a protected session target');
  }
  for(const name of ['TinyLaunch','TryLaunch','OpenHunts','ShipGrowth','NoonLaunch','Tiny Startups','nxgntools.com','SideProjectors'])
    assert.ok(authCapable.some(recipe=>recipe.name.includes(name)),`registered platform ${name} is routed through the shared auth engine`);
});

test('the extension has one auth transition client and no Google account/consent click executor',async()=>{
  const worker=await readFile(new URL('../extension/src/background/service-worker.js',import.meta.url),'utf8');
  const browser=await readFile(new URL('../extension/src/shared/browser.js',import.meta.url),'utf8');
  assert.match(worker,/\/auth\/state/);
  assert.match(worker,/function managedAuth\(/);
  assert.match(worker,/Authentication must be verified before website fields can be filled/);
  assert.doesNotMatch(worker,/\.clickGoogle\(/);
  assert.doesNotMatch(browser,/async clickGoogle\(/);
});
