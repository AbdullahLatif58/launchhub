'use client';
import {createContext,useContext,useEffect,useCallback,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {api,bridge} from '../lib/client-api.js';
import type {ReactNode} from 'react';
import type {WorkspaceState} from '../types/workspace';
type Context={state:WorkspaceState;online:boolean;connected:boolean;refresh:()=>Promise<void>;connect:(force?:boolean)=>void;bridge:(type:string,data?:Record<string,unknown>)=>void;toast:(text:string)=>void};
const Workspace=createContext<Context|null>(null);
export function useWorkspace(){const value=useContext(Workspace);if(!value)throw new Error('Workspace provider is required.');return value}
export default function WorkspaceProvider({children}:{children:ReactNode}){
  const router=useRouter();const [state,setState]=useState<WorkspaceState>({recipes:[],runs:[],runner:{}}),[online,setOnline]=useState(false),[bridgeAt,setBridgeAt]=useState(0),[clock,setClock]=useState(0),[toast,setToast]=useState('');
  const token=useRef(''),lastPing=useRef(0),polling=useRef(false);
  const connect=useCallback((force=false)=>{if(!token.current||(!force&&Date.now()-lastPing.current<7000))return;lastPing.current=Date.now();bridge('CONNECT',{baseUrl:location.origin,token:token.current})},[]);
  const refresh=useCallback(async()=>{if(polling.current)return;polling.current=true;try{const next=await api('/api/state');token.current=next.bridgeToken;setState(next);setOnline(true);connect();}catch{setOnline(false)}finally{polling.current=false;setClock(Date.now())}},[connect]);
  useEffect(()=>{function onMessage(e:MessageEvent){if(e.source!==window||e.origin!==location.origin||e.data?.source!=='launchhub-extension')return;if(e.data.type==='CONNECTED'){setBridgeAt(Date.now());setClock(Date.now())}else if(e.data.type==='ERROR')setToast(String(e.data.error||'Chrome needs attention.'));else if(['RUN_STARTED','STATUS','CONTROLLED'].includes(e.data.type))refresh()}
    function focus(){connect(true);refresh()}
    function hash(){const route=location.hash.replace(/^#\/?/,'');if(/^(platforms|runs|setup)(?:\/[\w%-]+)?$/.test(route))router.replace('/'+route)}
    window.addEventListener('message',onMessage);window.addEventListener('focus',focus);window.addEventListener('hashchange',hash);hash();refresh();const interval=setInterval(refresh,2200);
    return()=>{clearInterval(interval);window.removeEventListener('message',onMessage);window.removeEventListener('focus',focus);window.removeEventListener('hashchange',hash)};
  },[refresh,connect,router]);
  const connected=online&&bridgeAt>0&&Math.max(clock,bridgeAt)-bridgeAt<22000;
  return <Workspace.Provider value={{state,online,connected,refresh,connect,bridge,toast:setToast}}>{children}{toast&&<div role="alert" className="fixed bottom-5 right-5 z-50 flex max-w-sm gap-4 rounded-xl bg-slate-900 p-4 text-sm text-white shadow-xl"><span>{toast}</span><button aria-label="Dismiss message" onClick={()=>setToast('')}>×</button></div>}</Workspace.Provider>
}
