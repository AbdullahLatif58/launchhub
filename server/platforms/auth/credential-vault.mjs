import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';

const fail=message=>{throw Object.assign(new Error(message),{status:503});};

function keyBytes(value=process.env.PLATFORM_CREDENTIALS_KEY){
  if(typeof value!=='string'||!value.trim())fail('Platform credential encryption is not configured. Set PLATFORM_CREDENTIALS_KEY.');
  const text=value.trim();
  const key=/^[a-f0-9]{64}$/i.test(text)?Buffer.from(text,'hex'):Buffer.from(text,'base64');
  if(key.length!==32)fail('PLATFORM_CREDENTIALS_KEY must encode exactly 32 bytes.');
  return key;
}

const aadFor=({userId,platformId,accountId})=>Buffer.from(`${userId}\0${platformId}\0${accountId}`,'utf8');

export function encryptPlatformSecret(secret,context,{key=process.env.PLATFORM_CREDENTIALS_KEY}={}){
  if(!secret||typeof secret!=='object'||typeof secret.password!=='string'||!secret.password||secret.password.length>1024)throw Object.assign(new Error('A valid platform password is required.'),{status:422});
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyBytes(key),iv);
  cipher.setAAD(aadFor(context));
  const data=Buffer.concat([cipher.update(JSON.stringify({password:secret.password}),'utf8'),cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${data.toString('base64url')}`;
}

export function decryptPlatformSecret(envelope,context,{key=process.env.PLATFORM_CREDENTIALS_KEY}={}){
  try{
    const [version,ivText,tagText,dataText,...rest]=String(envelope||'').split('.');
    if(version!=='v1'||!ivText||!tagText||!dataText||rest.length)throw new Error('Invalid envelope.');
    const iv=Buffer.from(ivText,'base64url'),tag=Buffer.from(tagText,'base64url'),data=Buffer.from(dataText,'base64url');
    if(iv.length!==12||tag.length!==16||!data.length)throw new Error('Invalid envelope.');
    const decipher=createDecipheriv('aes-256-gcm',keyBytes(key),iv);decipher.setAAD(aadFor(context));decipher.setAuthTag(tag);
    const parsed=JSON.parse(Buffer.concat([decipher.update(data),decipher.final()]).toString('utf8'));
    if(typeof parsed.password!=='string'||!parsed.password)throw new Error('Invalid payload.');
    return {password:parsed.password};
  }catch{throw Object.assign(new Error('The saved platform credential could not be opened. Re-enter the password for this account.'),{status:409});}
}

export function credentialKeyConfigured(env=process.env){
  try{keyBytes(env.PLATFORM_CREDENTIALS_KEY);return true;}catch{return false;}
}
