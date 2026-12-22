const bytesFromBase64url=value=>{
  if(typeof value!=='string'||!value||!/^[A-Za-z0-9_-]*={0,2}$/.test(value))throw new Error('The encoded extension value is invalid.');
  const unpadded=value.replace(/=+$/,''),padding=value.length-unpadded.length;
  if(unpadded.length%4===1||padding&&value.length%4!==0||value.length>1_000_000)throw new Error('The encoded extension value is invalid.');
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const bytes=new Uint8Array(Math.floor(unpadded.length*6/8));let buffer=0,bits=0,offset=0;
  for(const char of unpadded){
    const digit=alphabet.indexOf(char);if(digit<0)throw new Error('The encoded extension value is invalid.');
    buffer=(buffer<<6)|digit;bits+=6;
    if(bits>=8){bits-=8;bytes[offset++]=(buffer>>bits)&255;}
  }
  if(bits&&((buffer&((1<<bits)-1))!==0))throw new Error('The encoded extension value is invalid.');
  if(base64urlFromBytes(bytes)!==unpadded)throw new Error('The encoded extension value is invalid.');
  return bytes;
};
const base64urlFromBytes=value=>{
  let binary='';for(const byte of new Uint8Array(value))binary+=String.fromCharCode(byte);
  return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
};

export async function createCredentialRequest(){
  const keys=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['encrypt','decrypt']);
  const jwk=await crypto.subtle.exportKey('jwk',keys.publicKey);
  return {publicKey:{kty:'RSA',n:jwk.n,e:jwk.e,alg:'RSA-OAEP-256',ext:true,key_ops:['encrypt']},privateKey:keys.privateKey};
}

export async function sealValueForPublicKey(value,publicKey){
  if(typeof value!=='string'||!value||value.length>16_384)throw new Error('The extension session value is invalid.');
  const rsa=await crypto.subtle.importKey('jwk',publicKey,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
  const contentKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']);
  const encryptedKey=await crypto.subtle.encrypt({name:'RSA-OAEP'},rsa,await crypto.subtle.exportKey('raw',contentKey));
  const iv=crypto.getRandomValues(new Uint8Array(12)),encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,tagLength:128},contentKey,new TextEncoder().encode(value)));
  return JSON.stringify({version:1,algorithm:'RSA-OAEP-256+A256GCM',encryptedKey:base64urlFromBytes(encryptedKey),iv:base64urlFromBytes(iv),ciphertext:base64urlFromBytes(encrypted.slice(0,-16)),authTag:base64urlFromBytes(encrypted.slice(-16))});
}

export async function openSealedValue(value,privateKey){
  if(typeof value!=='string'||!value||!privateKey)throw new Error('The encrypted extension session is invalid.');
  if(value.startsWith('{')){
    let envelope;try{envelope=JSON.parse(value)}catch{throw new Error('The encrypted extension session is invalid.');}
    if(envelope?.version!==1||envelope.algorithm!=='RSA-OAEP-256+A256GCM'||typeof envelope.encryptedKey!=='string'||typeof envelope.iv!=='string'||typeof envelope.ciphertext!=='string'||typeof envelope.authTag!=='string')throw new Error('The encrypted extension session is invalid.');
    const contentKey=await crypto.subtle.decrypt({name:'RSA-OAEP'},privateKey,bytesFromBase64url(envelope.encryptedKey));
    const aesKey=await crypto.subtle.importKey('raw',contentKey,{name:'AES-GCM'},false,['decrypt']);
    const ciphertext=bytesFromBase64url(envelope.ciphertext),tag=bytesFromBase64url(envelope.authTag),combined=new Uint8Array(ciphertext.length+tag.length);
    combined.set(ciphertext);combined.set(tag,ciphertext.length);
    const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytesFromBase64url(envelope.iv),tagLength:128},aesKey,combined);
    return new TextDecoder().decode(clear);
  }
  // Old extension builds sent short RSA-only values. Keep them valid during
  // the dashboard/extension upgrade window.
  const clear=await crypto.subtle.decrypt({name:'RSA-OAEP'},privateKey,bytesFromBase64url(value));
  return new TextDecoder().decode(clear);
}

export async function openCredentialEnvelope(envelope,privateKey){
  if(!envelope||envelope.version!==1||envelope.algorithm!=='RSA-OAEP-256+A256GCM'||!privateKey)throw new Error('The encrypted platform credential is invalid.');
  const contentKey=await crypto.subtle.decrypt({name:'RSA-OAEP'},privateKey,bytesFromBase64url(envelope.encryptedKey));
  const aesKey=await crypto.subtle.importKey('raw',contentKey,{name:'AES-GCM'},false,['decrypt']);
  const iv=bytesFromBase64url(envelope.iv),ciphertext=bytesFromBase64url(envelope.ciphertext),tag=bytesFromBase64url(envelope.authTag),combined=new Uint8Array(ciphertext.length+tag.length);
  combined.set(ciphertext);combined.set(tag,ciphertext.length);
  const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv,tagLength:128},aesKey,combined);
  const parsed=JSON.parse(new TextDecoder().decode(clear));
  if(typeof parsed.password!=='string'||!parsed.password)throw new Error('The encrypted platform credential is invalid.');
  return parsed.password;
}

export {base64urlFromBytes,bytesFromBase64url};
