import {randomBytes,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {normalizeGoogleEmail,isValidEmail} from '../workspace/normalize.mjs';

const scrypt=promisify(scryptCallback);
const N=16384,r=8,p=1,keyLength=64;

export function normalizeUsername(value){
  if(typeof value!=='string')return '';
  return value.trim().replace(/\s+/g,' ');
}

export function validateUsername(value){
  const username=normalizeUsername(value);
  if(username.length<2||username.length>80)throw Object.assign(new Error('Enter a name or username between 2 and 80 characters.'),{status:422});
  return username;
}

export function validateCredentials(email,password){
  if(!isValidEmail(email))throw Object.assign(new Error('Enter a valid email address.'),{status:422});
  if(typeof password!=='string'||password.length<12||password.length>1024)throw Object.assign(new Error('Use a password between 12 and 1024 characters.'),{status:422});
  return {email:normalizeGoogleEmail(email),password};
}

export function validateSignupInput({username,email,password,confirmPassword}){
  const cleanUsername=validateUsername(username);
  const creds=validateCredentials(email,password);
  if(typeof confirmPassword!=='string'||confirmPassword!==creds.password){
    throw Object.assign(new Error('Passwords do not match.'),{status:422});
  }
  return {username:cleanUsername,email:creds.email,password:creds.password};
}

export async function hashPassword(password){
  const salt=randomBytes(16);
  const hash=await scrypt(password,salt,keyLength,{N,r,p,maxmem:64*1024*1024});
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${Buffer.from(hash).toString('base64url')}`;
}

export async function verifyPassword(password,stored){
  if(typeof password!=='string'||typeof stored!=='string')return false;
  const [kind,nText,rText,pText,saltText,hashText]=stored.split('$');
  if(kind!=='scrypt'||Number(nText)!==N||Number(rText)!==r||Number(pText)!==p)return false;
  try{
    const expected=Buffer.from(hashText,'base64url');
    const actual=Buffer.from(await scrypt(password,Buffer.from(saltText,'base64url'),expected.length,{N,r,p,maxmem:64*1024*1024}));
    return expected.length===actual.length&&timingSafeEqual(expected,actual);
  }catch{return false;}
}
