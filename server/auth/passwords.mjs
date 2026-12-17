import {randomBytes,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(scryptCallback);
const N=16384,r=8,p=1,keyLength=64;
export function validateCredentials(email,password){
  if(typeof email!=='string'||email.trim().length>320||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))throw Object.assign(new Error('Enter a valid email address.'),{status:422});
  if(typeof password!=='string'||password.length<12||password.length>1024)throw Object.assign(new Error('Use a password between 12 and 1024 characters.'),{status:422});
  return {email:email.trim().toLowerCase(),password};
}
export async function hashPassword(password){const salt=randomBytes(16);const hash=await scrypt(password,salt,keyLength,{N,r,p,maxmem:64*1024*1024});return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${Buffer.from(hash).toString('base64url')}`;}
export async function verifyPassword(password,stored){
  if(typeof password!=='string'||typeof stored!=='string')return false;
  const [kind,nText,rText,pText,saltText,hashText]=stored.split('$');
  if(kind!=='scrypt'||Number(nText)!==N||Number(rText)!==r||Number(pText)!==p)return false;
  try{const expected=Buffer.from(hashText,'base64url'),actual=Buffer.from(await scrypt(password,Buffer.from(saltText,'base64url'),expected.length,{N,r,p,maxmem:64*1024*1024}));return expected.length===actual.length&&timingSafeEqual(expected,actual);}catch{return false;}
}
