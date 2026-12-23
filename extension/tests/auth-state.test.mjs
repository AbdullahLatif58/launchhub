import test from 'node:test';
import assert from 'node:assert/strict';
import {AUTH_STATES,DEFAULT_AUTH_POLICY,applyAuthTransition,initialAuthState} from '../src/auth/state-machine.js';

test('shared auth state machine keeps the declared lifecycle and rejects false success',()=>{
  assert.deepEqual(AUTH_STATES,['AUTH_INITIALIZING','AUTH_CHECKING_SESSION','AUTH_ALREADY_AUTHENTICATED','AUTH_REQUIRED','AUTH_LOGIN_STARTED','AUTH_PROVIDER_DETECTED','AUTH_WAITING_FOR_ACCOUNT','AUTH_WAITING_FOR_CONSENT','AUTH_WAITING_FOR_VERIFICATION','AUTH_WAITING_FOR_REDIRECT','AUTH_VERIFYING_SESSION','AUTH_SUCCESS','AUTH_TIMEOUT','AUTH_CANCELLED','AUTH_FAILED']);
  let state=initialAuthState('2026-12-22T00:00:00.000Z');
  for(const next of ['AUTH_CHECKING_SESSION','AUTH_REQUIRED','AUTH_LOGIN_STARTED','AUTH_PROVIDER_DETECTED','AUTH_WAITING_FOR_ACCOUNT','AUTH_WAITING_FOR_CONSENT','AUTH_WAITING_FOR_REDIRECT','AUTH_VERIFYING_SESSION'])state=applyAuthTransition(state,{state:next,transitionId:next});
  assert.throws(()=>applyAuthTransition(state,{state:'AUTH_SUCCESS',transitionId:'false-proof',evidence:'redirect',verifiedTarget:'https://example.test/callback'}),/protected platform target/);
  state=applyAuthTransition(state,{state:'AUTH_SUCCESS',transitionId:'valid-proof',evidence:'protected-target',verifiedTarget:'role=heading:Submit'});
  assert.equal(state.state,'AUTH_SUCCESS');assert.equal(state.verifiedTarget,'role=heading:Submit');
  assert.equal(DEFAULT_AUTH_POLICY.userInteractionTimeoutMs,600000);
  assert.throws(()=>applyAuthTransition(state,{state:'AUTH_REQUIRED',transitionId:'regress'}),/Invalid authentication transition/);
});
