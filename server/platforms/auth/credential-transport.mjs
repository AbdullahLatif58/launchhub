import {constants,createCipheriv,createPublicKey,publicEncrypt,randomBytes} from 'node:crypto';

function decodePublicKey(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||value.kty!=='RSA'||typeof value.n!=='string'||typeof value.e!=='string'||value.n.length>700||value.e.length>16)throw Object.assign(new Error('A valid temporary extension key is required.'),{status:400});
  try{
    const key=createPublicKey({key:{kty:'RSA',n:value.n,e:value.e},format:'jwk'});
    const details=key.asymmetricKeyDetails||{};
    if(key.asymmetricKeyType!=='rsa'||details.modulusLength<2048||details.modulusLength>4096)throw new Error('Invalid key size.');
    return key;
  }catch{throw Object.assign(new Error('A valid temporary extension key is required.'),{status:400});}
}

export function encryptCredentialForExtension(credential,publicKey){
  if(!credential||typeof credential.password!=='string'||!credential.password)throw Object.assign(new Error('The saved platform credential is unavailable.'),{status:404});
  const key=decodePublicKey(publicKey),contentKey=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',contentKey,iv);
  const ciphertext=Buffer.concat([cipher.update(JSON.stringify({password:credential.password}),'utf8'),cipher.final()]);
  const wrappedKey=publicEncrypt({key,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},contentKey);
  contentKey.fill(0);
  return {version:1,algorithm:'RSA-OAEP-256+A256GCM',encryptedKey:wrappedKey.toString('base64url'),iv:iv.toString('base64url'),authTag:cipher.getAuthTag().toString('base64url'),ciphertext:ciphertext.toString('base64url')};
}
