export async function encryptExtensionToken(publicKey:JsonWebKey,token:string):Promise<string>{
  if(!token||token.length>180)throw new Error('The extension session could not be prepared.');
  const key=await crypto.subtle.importKey('jwk',publicKey,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
  const encrypted=await crypto.subtle.encrypt({name:'RSA-OAEP'},key,new TextEncoder().encode(token));
  let binary='';for(const byte of new Uint8Array(encrypted))binary+=String.fromCharCode(byte);
  return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
