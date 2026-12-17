import {createPublicKey,verify as verifySignature,randomBytes} from 'node:crypto';
import {setCookie,createAppSession,signState,verifyState,parseCookie} from './sessions.mjs';

const STATE_COOKIE='launchhub_google_state';
const clientId=()=>process.env.GOOGLE_CLIENT_ID?.trim();
const baseUrl=()=>process.env.APP_BASE_URL?.trim()||'http://127.0.0.1:3000';
let keys={at:0,value:[]};
function callbackUrl(){return new URL('/api/auth/google/callback',baseUrl()).toString();}
export function startGoogleAuth(request,response,mode){
  if(!['login','signup'].includes(mode))throw Object.assign(new Error('Choose login or signup.'),{status:400});
  if(!clientId()||!process.env.GOOGLE_CLIENT_SECRET)throw Object.assign(new Error('Google login is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.'),{status:503});
  const state=randomBytes(32).toString('base64url'),nonce=randomBytes(32).toString('base64url');
  const signed=signState({state,nonce,mode,expiresAt:Date.now()+10*60*1000});setCookie(response,request,STATE_COOKIE,signed,{maxAge:600});
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');url.searchParams.set('client_id',clientId());url.searchParams.set('redirect_uri',callbackUrl());url.searchParams.set('response_type','code');url.searchParams.set('scope','openid email');url.searchParams.set('state',state);url.searchParams.set('nonce',nonce);url.searchParams.set('prompt','select_account');
  response.writeHead(303,{Location:url.toString(),'Cache-Control':'no-store'});response.end();
}
async function googleKeys(){if(keys.at>Date.now())return keys.value;const response=await fetch('https://www.googleapis.com/oauth2/v3/certs',{signal:AbortSignal.timeout(10000)});if(!response.ok)throw new Error('Google signing keys are unavailable.');const body=await response.json();keys={at:Date.now()+60*60*1000,value:body.keys||[]};return keys.value;}
async function identity(idToken,nonce){
  const parts=String(idToken||'').split('.');if(parts.length!==3)throw new Error('Google returned an invalid identity token.');
  const header=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8')),claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
  if(header.alg!=='RS256'||typeof header.kid!=='string')throw new Error('Google identity token used an unsupported signature.');
  const jwk=(await googleKeys()).find(key=>key.kid===header.kid);if(!jwk)throw new Error('Google identity signature is not recognized.');
  const key=createPublicKey({key:jwk,format:'jwk'});if(!verifySignature('RSA-SHA256',Buffer.from(`${parts[0]}.${parts[1]}`),key,Buffer.from(parts[2],'base64url')))throw new Error('Google identity signature is invalid.');
  const audience=Array.isArray(claims.aud)?claims.aud:[claims.aud];
  if(!['accounts.google.com','https://accounts.google.com'].includes(claims.iss)||!audience.includes(clientId())||claims.exp*1000<Date.now()||claims.nonce!==nonce||claims.email_verified!==true||typeof claims.sub!=='string'||typeof claims.email!=='string')throw new Error('Google identity could not be verified.');
  return {googleSubject:claims.sub,email:claims.email.trim().toLowerCase()};
}
export async function finishGoogleAuth(request,response,prisma){
  const url=new URL(request.url,baseUrl()),saved=verifyState(parseCookie(request,STATE_COOKIE));
  if(!saved||saved.state!==url.searchParams.get('state')||!url.searchParams.get('code'))throw Object.assign(new Error('Google sign-in expired. Start again.'),{status:400});
  const form=new URLSearchParams({code:url.searchParams.get('code'),client_id:clientId(),client_secret:process.env.GOOGLE_CLIENT_SECRET,redirect_uri:callbackUrl(),grant_type:'authorization_code'});
  const responseToken=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form,signal:AbortSignal.timeout(15000)});
  if(!responseToken.ok)throw Object.assign(new Error('Google sign-in could not be completed.'),{status:401});
  const tokens=await responseToken.json(),google=await identity(tokens.id_token,saved.nonce);
  let user=await prisma.user.findUnique({where:{googleSubject:google.googleSubject}});
  if(!user){
    const byEmail=await prisma.user.findUnique({where:{email:google.email}});
    if(byEmail){if(byEmail.googleSubject&&byEmail.googleSubject!==google.googleSubject)throw Object.assign(new Error('That email is already connected to another Google account.'),{status:409});user=await prisma.user.update({where:{id:byEmail.id},data:{googleSubject:google.googleSubject}});}
    else if(saved.mode==='login')throw Object.assign(new Error('No LaunchHub account exists for that Google email. Choose signup first.'),{status:404});
    else user=await prisma.user.create({data:{email:google.email,googleSubject:google.googleSubject}});
  }
  const session=await createAppSession(prisma,user.id);setCookie(response,request,SESSION_COOKIE,session.token);
  response.writeHead(303,{Location:'/platforms','Cache-Control':'no-store'});response.end();
}
