'use client';
import {createContext,useContext,useEffect,useCallback,useRef,useState} from 'react';
import {useRouter,usePathname} from 'next/navigation';
import {api,bridge} from '../../lib/client-api.js';
import {encryptExtensionToken} from '../../lib/extension-token';
import type {ReactNode} from 'react';
import type {WorkspaceState} from '../../../types/workspace';
type Context={state:WorkspaceState;online:boolean;connected:boolean;refresh:()=>Promise<void>;connect:(force?:boolean)=>void;bridge:(type:string,data?:Record<string,unknown>)=>void;toast:(text:string)=>void};
const Workspace=createContext<Context|null>(null);
export function useWorkspace(){const value=useContext(Workspace);if(!value)throw new Error('Workspace provider is required.');return value}
export default function WorkspaceProvider({children}:{children:ReactNode}){
  const router=useRouter(),pathname=usePathname();const [state,setState]=useState<WorkspaceState>({recipes:[],runs:[],runner:{}}),[online,setOnline]=useState(false),[bridgeAt,setBridgeAt]=useState(0),[clock,setClock]=useState(0),[toast,setToast]=useState('');
  const token=useRef(''),tokenIssuedAt=useRef(0),lastPing=useRef(0),polling=useRef(false);
  const connect=useCallback((force=false)=>{if(!token.current||(!force&&Date.now()-lastPing.current<7000))return;lastPing.current=Date.now();bridge('CONNECT_REQUEST',{baseUrl:location.origin})},[]);
  const refresh=useCallback(async()=>{if(polling.current||pathname==='/login'||pathname==='/signup')return;polling.current=true;try{const next=await api('/api/state');if(next.bridgeToken)token.current=next.bridgeToken;else if(!token.current||Date.now()-tokenIssuedAt.current>6*86400000){token.current=(await api('/api/auth/extension','POST',{})).token;tokenIssuedAt.current=Date.now()}setState(next);setOnline(true);connect();}catch(error){setOnline(false);if((error as {status?:number}).status===401&&pathname!=='/login'&&pathname!=='/signup')router.replace('/login')}finally{polling.current=false;setClock(Date.now())}},[connect,pathname,router]);
  useEffect(()=>{async function onMessage(e:MessageEvent){if(e.source!==window||e.origin!==location.origin||e.data?.source!=='launchhub-extension')return;if(e.data.type==='CONNECT_KEY'){
      try{if(!token.current)throw new Error('Sign in to LaunchHub before connecting Chrome.');const encryptedToken=await encryptExtensionToken(e.data.publicKey,token.current);bridge('CONNECT',{baseUrl:location.origin,encryptedToken});}
      catch(error){setToast((error as Error).message||'Chrome needs attention.');}
    }else if(e.data.type==='CONNECTED'){setBridgeAt(Date.now());setClock(Date.now())}else if(e.data.type==='ERROR')setToast(String(e.data.error||'Chrome needs attention.'));else if(['STATUS','CONTROLLED'].includes(e.data.type))refresh()}
    function focus(){connect(true);refresh()}
    function hash(){const route=location.hash.replace(/^#\/?/,'');if(/^(platforms|runs|setup)(?:\/[\w%-]+)?$/.test(route))router.replace('/'+route)}
    window.addEventListener('message',onMessage);window.addEventListener('focus',focus);window.addEventListener('hashchange',hash);hash();refresh();const interval=setInterval(refresh,2200);
    return()=>{clearInterval(interval);window.removeEventListener('message',onMessage);window.removeEventListener('focus',focus);window.removeEventListener('hashchange',hash)};
  },[refresh,connect,router]);
  const connected=online&&bridgeAt>0&&Math.max(clock,bridgeAt)-bridgeAt<22000;
  return <Workspace.Provider value={{state,online,connected,refresh,connect,bridge,toast:setToast}}>{children}{toast&&<div role="alert" className="fixed bottom-5 right-5 z-50 flex max-w-sm gap-4 rounded-xl bg-slate-900 p-4 text-sm text-white shadow-xl"><span>{toast}</span><button aria-label="Dismiss message" onClick={()=>setToast('')}>×</button></div>}</Workspace.Provider>
}
