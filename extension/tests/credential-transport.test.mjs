import test from 'node:test';
import assert from 'node:assert/strict';
import {createCredentialRequest,openSealedValue,sealValueForPublicKey,bytesFromBase64url} from '../src/auth/credential-transport.js';

test('extension connection credentials use hybrid encryption for session bundles larger than RSA limits',async()=>{
  const request=await createCredentialRequest();
  const session=JSON.stringify({token:'access-token-'.repeat(16),refreshToken:'refresh-token-'.repeat(32),runnerId:'runner-12345678',expiresAt:new Date(Date.now()+1800000).toISOString()});
  assert.ok(new TextEncoder().encode(session).length>190);
  const sealed=await sealValueForPublicKey(session,request.publicKey);
  assert.notEqual(sealed,session);
  assert.equal(await openSealedValue(sealed,request.privateKey),session);
});

test('base64url decoding accepts canonical padded and unpadded values and rejects malformed input',()=>{
  assert.deepEqual([...bytesFromBase64url('AQ')],[1]);
  assert.deepEqual([...bytesFromBase64url('AQ==')],[1]);
  for(const value of ['A','AQ=','AQ===','AQ+/', 'not base64!'])assert.throws(()=>bytesFromBase64url(value));
});
