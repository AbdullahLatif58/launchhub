import test from 'node:test';
import assert from 'node:assert/strict';
import {clearConnection,loadConnection,saveConnection,CONNECTION_KEY,CHECKPOINT_KEY} from '../src/auth/session.js';

function storage(){const values=new Map();return {values,async get(key){return{[key]:structuredClone(values.get(key))};},async set(update){for(const [key,value] of Object.entries(update))values.set(key,structuredClone(value));},async remove(key){values.delete(key);}};}

test('the backend URL and revocable session token persist without storing credentials or workspace data',async()=>{
  const local=storage(),config={baseUrl:'http://localhost:3000',token:'in-memory-only-token'};
  await saveConnection(local,config);
  const canonical={baseUrl:'http://127.0.0.1:3000',token:config.token};
  assert.deepEqual(local.values.get(CONNECTION_KEY),canonical);
  assert.deepEqual(await loadConnection(local),canonical);
  await clearConnection(local);assert.equal(local.values.has(CONNECTION_KEY),false);
});

test('an existing session token is reused at startup until server expiry or revocation',async()=>{
  const local=storage();await local.set({[CONNECTION_KEY]:{baseUrl:'http://localhost:3000',token:'legacy-token-value'}});
  const value=await loadConnection(local);
  assert.deepEqual(value,{baseUrl:'http://127.0.0.1:3000',token:'legacy-token-value'});
  assert.deepEqual(local.values.get(CONNECTION_KEY),{baseUrl:'http://127.0.0.1:3000',token:'legacy-token-value'});
});

test('execution checkpoints and refresh credentials survive restarts in protected local extension storage',async()=>{
  const local=storage(),session=storage();
  await saveConnection(local,{baseUrl:'http://127.0.0.1:3000',token:'revocable-session-token',refreshToken:'long-lived-refresh-token',runnerId:'runner-1'});
  await local.set({[CHECKPOINT_KEY]:{runId:'run-1',index:4,pending:false}});
  assert.equal(local.values.has(CHECKPOINT_KEY),true);
  assert.equal(session.values.has(CONNECTION_KEY),false);
  assert.equal(session.values.has(CHECKPOINT_KEY),false);
  assert.equal((await loadConnection(local)).refreshToken,'long-lived-refresh-token');
  assert.deepEqual(local.values.get(CHECKPOINT_KEY),{runId:'run-1',index:4,pending:false});
});
