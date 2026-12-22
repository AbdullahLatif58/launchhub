import test from 'node:test';
import assert from 'node:assert/strict';
import {hashPassword,verifyPassword,validateSignupInput} from '../server/auth/passwords.mjs';
import {createExtensionToken,createExtensionHandoff,refreshExtensionToken,extensionUser,revokeExtensionToken,hashToken} from '../server/auth/sessions.mjs';
import {startGoogleAuth} from '../server/auth/google-oauth.mjs';
import {platformAuthConfiguration} from '../server/platforms/auth/platform-adapters.mjs';

test('signup validation normalizes identity and rejects invalid credentials',()=>{
  assert.deepEqual(validateSignupInput({username:'  Launch  Hub ',email:' USER@Example.COM ',password:'long enough password',confirmPassword:'long enough password'}),{
    username:'Launch Hub',email:'user@example.com',password:'long enough password',
  });
  assert.throws(()=>validateSignupInput({username:'Valid Name',email:'user@example.com',password:'short',confirmPassword:'short'}),/password/i);
  assert.throws(()=>validateSignupInput({username:'Valid Name',email:'user@example.com',password:'long enough password',confirmPassword:'different password'}),/match/i);
});

test('password hashes are one-way and verify only the matching password',async()=>{
  const password='Correct horse battery staple 12';
  const stored=await hashPassword(password);
  assert.match(stored,/^scrypt\$/);
  assert.equal(stored.includes(password),false);
  assert.equal(await verifyPassword(password,stored),true);
  assert.equal(await verifyPassword('another password',stored),false);
});

test('extension sessions store only a hash and can be revoked',async()=>{
  const rows=new Map();
  const prisma={extensionSession:{
    async deleteMany({where}){for(const [key,row] of rows)if((where.userId===undefined||row.userId===where.userId)&&(where.tokenHash===undefined||row.tokenHash===where.tokenHash))rows.delete(key);},
    async create({data}){rows.set(data.tokenHash,{id:'session-1',...data,lastSeen:null,user:{id:data.userId,email:'user@example.com',username:'Launch Hub'}});},
    async findUnique({where}){return rows.get(where.tokenHash)||[...rows.values()].find(item=>item.refreshTokenHash===where.refreshTokenHash)||null;},
    async update({where,data}){const row=[...rows.values()].find(item=>item.id===where.id)||rows.get(where.tokenHash);Object.assign(row,data);return row;},
    async updateMany({where,data}){const row=[...rows.values()].find(item=>item.id===where.id&&item.refreshTokenHash===where.refreshTokenHash);if(!row)return{count:0};rows.delete(row.tokenHash);Object.assign(row,data);rows.set(row.tokenHash,row);return{count:1};},
  }};
  const session=await createExtensionToken(prisma,'user-1');
  assert.equal(rows.size,1);
  assert.equal(rows.has(session.token),false);
  assert.equal(rows.has(hashToken(session.token)),true);
  assert.deepEqual(await extensionUser(prisma,session.token),{id:'user-1',email:'user@example.com',username:'Launch Hub',runnerId:session.runnerId});
  const rotated=await refreshExtensionToken(prisma,session.refreshToken);
  assert.ok(rotated.token&&rotated.refreshToken);assert.equal(rotated.runnerId,session.runnerId);
  assert.deepEqual(await extensionUser(prisma,rotated.token),{id:'user-1',email:'user@example.com',username:'Launch Hub',runnerId:session.runnerId});
  assert.equal(await refreshExtensionToken(prisma,session.refreshToken),null,'rotated refresh tokens cannot be replayed');
  assert.equal(await revokeExtensionToken(prisma,rotated.token),true);
  assert.equal(await extensionUser(prisma,rotated.token),null);
});

test('dashboard extension handoff keeps the browser runner identity and refresh credential',async()=>{
  let row=null;
  const prisma={extensionSession:{
    async deleteMany(){},
    async create({data}){row={id:'session-1',...data,lastSeen:new Date(),createdAt:new Date()};},
    async findFirst(){return row?{id:row.id,runnerId:row.runnerId}:null;},
    async updateMany({where,data}){if(!row||row.id!==where.id)return{count:0};Object.assign(row,data);return{count:1};},
  }};
  const original=await createExtensionToken(prisma,'user-1'),refreshHash=row.refreshTokenHash;
  const handoff=await createExtensionHandoff(prisma,'user-1');
  assert.equal(handoff.runnerId,original.runnerId);
  assert.equal(row.runnerId,original.runnerId,'existing queued work remains assigned to this browser');
  assert.equal(row.refreshTokenHash,refreshHash,'a missed handoff does not invalidate the saved extension refresh token');
  assert.equal(row.tokenHash,hashToken(handoff.token));
  assert.equal(handoff.refreshToken,undefined,'the dashboard does not need to expose a second refresh secret');
});

test('Google OAuth cannot create passwordless accounts through signup mode',()=>{
  assert.throws(()=>startGoogleAuth({}, {}, 'signup'),error=>error.status===400&&/existing LaunchHub accounts/.test(error.message));
});

test('platform auth recognizes the original compiled Google chooser marker',()=>{
  const recipe={id:'directree',origin:'https://www.directree.io',signinRequired:true,steps:[
    {op:'auth',auth:true,target:'xpath=//*[@id="yDmH0d"]/c-wiz/main/div[2]',authAfterTarget:'linkText=Submit a tool'},
  ]};
  assert.deepEqual(platformAuthConfiguration(recipe).supportedMethods,['google']);
  assert.equal(platformAuthConfiguration(recipe).selectors.ready,'linkText=Submit a tool');
});
