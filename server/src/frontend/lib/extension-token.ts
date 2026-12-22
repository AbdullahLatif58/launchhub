export async function encryptExtensionToken(publicKey:JsonWebKey,token:string):Promise<string>{
  if(!token||token.length>16_384)throw new Error('The extension session is too large to prepare. Refresh the dashboard and try again.');
  const rsa=await crypto.subtle.importKey('jwk',publicKey,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
  const contentKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']);
  const rawKey=await crypto.subtle.exportKey('raw',contentKey),encryptedKey=await crypto.subtle.encrypt({name:'RSA-OAEP'},rsa,rawKey);
  const iv=crypto.getRandomValues(new Uint8Array(12)),encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,tagLength:128},contentKey,new TextEncoder().encode(token)));
  const ciphertext=encrypted.slice(0,-16),authTag=encrypted.slice(-16);
  const b64=(value:ArrayBuffer|Uint8Array)=>{let binary='';for(const byte of new Uint8Array(value))binary+=String.fromCharCode(byte);return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')};
  return JSON.stringify({version:1,algorithm:'RSA-OAEP-256+A256GCM',encryptedKey:b64(encryptedKey),iv:b64(iv),ciphertext:b64(ciphertext),authTag:b64(authTag)});
}
