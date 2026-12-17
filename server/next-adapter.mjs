import { Readable } from 'node:stream';
import { createApp } from './app.mjs';

// One process-owned store and credential cache, including during dev HMR.
// Never spawn a second HTTP server or duplicate the recorder's API.
const key=Symbol.for('launchhub.next.api.v2');
export function getApi(){
  if(!globalThis[key])globalThis[key]=createApp().catch(error=>{delete globalThis[key];throw error;});
  return globalThis[key];
}
export async function dispatchRequest(request,api,port=Number(process.env.PORT||3000)){
  const parsed=new URL(request.url);
  const req=request.body?Readable.fromWeb(request.body):Readable.from([]);
  req.method=request.method;req.url=parsed.pathname+parsed.search;req.headers=Object.fromEntries(request.headers);
  // No trusting arbitrary forwarded hosts: original handler validates host/origin/extension token.
  let status=200,body=null,ended=false;
  const headers=new Headers();
  const res={headersSent:false,setHeader(name,value){headers.set(name,String(value));},writeHead(code,entries={}){status=code;for(const [name,value] of Object.entries(entries))headers.set(name,String(value));this.headersSent=true;},end(value){body=value??null;ended=true;this.headersSent=true;},destroy(){throw new Error('Response aborted');}};
  await api.handle(req,res,port);
  if(!ended)throw new Error('Recorder handler did not finish');
  return new Response([204,205,304].includes(status)||request.method==='HEAD'?null:body,{status,headers});
}
