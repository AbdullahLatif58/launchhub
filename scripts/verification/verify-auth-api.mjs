import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import nextEnv from '@next/env';
import {createApp} from '../../server/app.mjs';
import {getPrisma,disconnectPrisma,isPostgresConfigured} from '../../server/db/prisma.mjs';

nextEnv.loadEnvConfig(join(process.cwd(),'server'));
if(!isPostgresConfigured())throw new Error('RWLA_DATABASE_URL is required for authenticated API verification.');

const prisma=await getPrisma();
const baselineProducts=await prisma.product.count();
const dataDir=await mkdtemp(join(tmpdir(),'launchhub-auth-api-'));
const password=`LaunchHub-${randomUUID()}-Strong`;
const email=`launchhub-smoke-${randomUUID()}@example.invalid`;
const secondPassword=`LaunchHub-${randomUUID()}-Strong`;
const secondEmail=`launchhub-isolation-${randomUUID()}@example.invalid`;
let userId=null,secondUserId=null,app=null,baseUrl='',cookie='',secondCookie='',extensionToken='';

async function startServer(port=0){
  app=await createApp({dataDir,seed:false});
  app.server.listen(port,'127.0.0.1');
  await once(app.server,'listening');
  const address=app.server.address();
  baseUrl=`http://127.0.0.1:${address.port}`;
  return address.port;
}
async function stopServer(){
  if(!app)return;
  app.server.closeAllConnections();
  await new Promise(resolve=>app.server.close(resolve));
  app=null;
}
async function request(path,{method='GET',body,cookie:sessionCookie=cookie,token=extensionToken}={}){
  const response=await fetch(`${baseUrl}${path}`,{
    method,
    headers:{'X-LaunchHub':'1',...(sessionCookie?{Cookie:sessionCookie}:{}),...(token?{Authorization:`Bearer ${token}`} : {}),...(body?{'Content-Type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{}),
  });
  let payload={};
  try{payload=await response.json();}catch{}
  return {status:response.status,payload,headers:response.headers};
}
async function expectStatus(path,expected,options){
  const result=await request(path,options);
  assert.equal(result.status,expected,`${options?.method||'GET'} ${path}: ${JSON.stringify(result.payload)}`);
  return result;
}

try{
  const port=await startServer();
  const signup=await expectStatus('/api/auth/signup',201,{method:'POST',token:'',cookie:'',body:{username:'API smoke user',email,password,confirmPassword:password}});
  userId=signup.payload.user.id;

  const login=await expectStatus('/api/auth/login',200,{method:'POST',token:'',cookie:'',body:{email,password}});
  cookie=login.headers.get('set-cookie')?.split(';',1)[0]||'';
  assert.ok(cookie.startsWith('launchhub_session='),'dashboard login must establish a session cookie');
  assert.equal(login.payload.user.id,userId);

  const extensionLogin=await expectStatus('/api/auth/extension/login',201,{method:'POST',token:'',cookie:'',body:{email,password}});
  extensionToken=extensionLogin.payload.token;
  assert.ok(extensionToken.length>=32,'extension login returns a revocable session token');
  assert.equal(extensionLogin.payload.user.id,userId);

  const beforeReadProducts=await prisma.product.count();
  const concurrentReads=await Promise.all([
    ...Array.from({length:6},()=>request('/api/workspace/products?limit=100',{token:'',cookie})),
    ...Array.from({length:6},()=>request('/api/extension/status',{cookie:'',token:extensionToken})),
    ...Array.from({length:6},()=>request('/api/runner/heartbeat',{method:'POST',cookie:'',token:extensionToken,body:{version:'api-smoke',extensionId:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',activeRunId:null}})),
  ]);
  assert.ok(concurrentReads.every(result=>result.status===200),concurrentReads.filter(result=>result.status!==200).map(result=>`${result.status} ${JSON.stringify(result.payload)}`).join('\n'));
  const connectedState=await expectStatus('/api/state',200,{token:'',cookie});
  assert.equal(connectedState.payload.runner.connected,true,'dashboard connection is tied to the signed-in extension user');
  assert.equal(await prisma.product.count(),beforeReadProducts,'GET products, extension status and heartbeat must not create products');

  const suffix=randomUUID();
  const canonicalDetails={
    name:`API Smoke ${suffix}`,website:`https://api-smoke.example.invalid/${suffix}`,tagline:'A concise product promise',
    shortDescription:'Short product summary.',longDescription:'A longer product description used by directory listings.',description:'A longer product description used by directory listings.',
    category:['ai_machine_learning','analytics'],tags:['saas','automation','developer-tools'],platformTypes:['web','mobile'],
    pricingModel:'free',price:'9/mo',freePlan:true,freeTrial:false,languages:['en','ur'],techStack:['typescript','nextjs'],
    features:['Automated launch workflows'],benefits:['Less repetitive work'],useCases:['Launch directory listings'],targetUsers:'SaaS founders',markets:['Technology'],
    logo:{assetId:'asset_smoke_logo',name:'logo.png',type:'image/png',size:12},cover:{assetId:'asset_smoke_cover',name:'cover.png',type:'image/png',size:12},
    screenshots:[{assetId:'asset_smoke_screenshot',name:'screen.png',type:'image/png',size:12}],
    socialLinks:{linkedin:'https://linkedin.com/company/example',twitter:'https://x.com/example'},socialLinkedIn:'https://linkedin.com/company/example',
    metaTitle:'API smoke product',metaDescription:'Temporary persistence fixture for canonical product fields.',seo:{metaTitle:'API smoke product',metaDescription:'Temporary persistence fixture.'},
  };
  const createBody={name:`API Smoke ${suffix}`,website:`https://api-smoke.example.invalid/${suffix}`,details:canonicalDetails};
  const parallelCreates=await Promise.all(Array.from({length:6},()=>request('/api/workspace/products',{method:'POST',body:createBody,token:'',cookie})));
  const created=parallelCreates.filter(result=>result.status===201);
  assert.equal(created.length,1,`concurrent duplicate create must commit exactly once: ${JSON.stringify(parallelCreates.map(result=>result.status))}`);
  assert.equal(parallelCreates.filter(result=>result.status===409).length,5);
  const productId=created[0].payload.id;
  const loadedProduct=await expectStatus(`/api/workspace/products/${productId}`,200,{token:'',cookie});
  assert.deepEqual(loadedProduct.payload.details,canonicalDetails,'all canonical fields, list values and asset reference metadata must survive a PostgreSQL save and reload');

  const secondSignup=await expectStatus('/api/auth/signup',201,{method:'POST',token:'',cookie:'',body:{username:`Isolation ${randomUUID()}`,email:secondEmail,password:secondPassword,confirmPassword:secondPassword}});
  secondUserId=secondSignup.payload.user.id;
  const secondLogin=await expectStatus('/api/auth/login',200,{method:'POST',token:'',cookie:'',body:{email:secondEmail,password:secondPassword}});
  secondCookie=secondLogin.headers.get('set-cookie')?.split(';',1)[0]||'';
  assert.ok(secondCookie.startsWith('launchhub_session='));
  const isolatedProducts=await expectStatus('/api/workspace/products?limit=100',200,{token:'',cookie:secondCookie});
  assert.equal(isolatedProducts.payload.items.some(item=>item.id===productId),false,'products are scoped to their owning user');
  await expectStatus(`/api/workspace/products/${productId}`,404,{token:'',cookie:secondCookie});
  const otherDashboardState=await expectStatus('/api/state',200,{token:'',cookie:secondCookie});
  assert.equal(otherDashboardState.payload.runner.connected,false,'another user cannot see the extension as connected');

  const duplicateUrl=await expectStatus('/api/workspace/products',409,{method:'POST',token:'',cookie,body:{...createBody,name:`Different ${suffix}`}});
  assert.match(duplicateUrl.payload.error,/website URL|website/i);
  const editedName=`API Smoke Edited ${suffix}`,editedDetails={...canonicalDetails,name:editedName};
  const edited=await expectStatus(`/api/workspace/products/${productId}`,200,{method:'PUT',token:'',cookie,body:{...createBody,name:editedName}});
  assert.equal(edited.payload.name,editedName,'editing a product must not conflict with itself');
  assert.deepEqual(edited.payload.details,editedDetails,'editing must preserve canonical fields and asset references while synchronizing the product name');
  const reloadedEdit=await expectStatus(`/api/workspace/products/${productId}`,200,{token:'',cookie});
  assert.deepEqual(reloadedEdit.payload.details,editedDetails,'an edited product must return the same saved canonical details and asset reference metadata');
  await expectStatus(`/api/workspace/products/${productId}`,200,{method:'DELETE',token:'',cookie});
  await expectStatus(`/api/workspace/products/${productId}`,404,{token:'',cookie});

  await stopServer();
  await startServer(port);
  const afterRestartStatus=await expectStatus('/api/extension/status',200,{cookie:'',token:extensionToken});
  assert.equal(afterRestartStatus.payload.user.id,userId,'extension session must survive a server restart');
  await expectStatus('/api/runner/heartbeat',200,{method:'POST',cookie:'',token:extensionToken,body:{version:'api-smoke-restart',extensionId:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',activeRunId:null}});
  await expectStatus('/api/workspace/products?limit=100',200,{token:'',cookie});

  const revokedToken=extensionToken;
  await expectStatus('/api/auth/extension/logout',200,{method:'POST',cookie:'',token:revokedToken,body:{}});
  const loggedOutDashboardState=await expectStatus('/api/state',200,{token:'',cookie});
  assert.equal(loggedOutDashboardState.payload.runner.connected,false,'extension logout clears dashboard connection state immediately');
  extensionToken='';
  await expectStatus('/api/extension/status',401,{cookie:'',token:revokedToken});
  await expectStatus('/api/auth/logout',200,{method:'POST',token:'',cookie,body:{}});
  cookie='';
  await expectStatus('/api/workspace/products?limit=100',401,{token:'',cookie:''});

  console.log(JSON.stringify({
    ok:true,
    authenticatedUser:'created, dashboard login and extension login passed',
    concurrentReadRequests:concurrentReads.length,
    concurrentProductCreates:parallelCreates.length,
    concurrentProductCreateStatuses:parallelCreates.map(result=>result.status),
    productEditDelete:'passed',
    extensionStatusAndHeartbeat:'200 before and after server restart',
    sessionRevocation:'dashboard and extension logout passed; dashboard connection clears on extension logout',
    crossUserIsolation:'second user cannot list or read first user products and sees runner disconnected',
    productCountBefore:baselineProducts,
    productCountAfterCleanup:await prisma.product.count(),
  },null,2));
}finally{
  await stopServer();
  if(userId)await prisma.user.deleteMany({where:{id:userId}});
  if(secondUserId)await prisma.user.deleteMany({where:{id:secondUserId}});
  const finalProducts=await prisma.product.count();
  await disconnectPrisma();
  await rm(dataDir,{recursive:true,force:true});
  if(finalProducts!==baselineProducts)throw new Error(`Temporary API verification changed the product count: ${baselineProducts} -> ${finalProducts}.`);
}
