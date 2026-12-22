'use client';

import {useState} from 'react';
import {api} from '../../lib/client-api.js';

type ProductAsset={assetId:string;name:string;type:string;size:number};

function encode(bytes:Uint8Array){
  let binary='';
  for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return btoa(binary);
}

export function AssetField({id,label,value,multiple=false,disabled=false,help,onChange}:{
  id:string;label:string;value:unknown;multiple?:boolean;disabled?:boolean;help?:string;onChange:(value:unknown)=>void;
}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const assets=(Array.isArray(value)?value:value?[value]:[]) as ProductAsset[];
  async function upload(files:FileList|null){
    if(!files?.length||busy)return;setBusy(true);setError('');
    try{
      const uploaded:ProductAsset[]=[];
      for(const file of Array.from(files)){
        const data=encode(new Uint8Array(await file.arrayBuffer()));
        const saved=await api('/api/assets','POST',{name:file.name,type:file.type||'application/octet-stream',data});
        uploaded.push({assetId:saved.id,name:saved.name,type:saved.type,size:saved.size});
      }
      const next=multiple?[...assets,...uploaded].slice(0,20):uploaded.slice(0,1);
      onChange(multiple?next:next[0]);
    }catch(e){setError((e as Error).message||`Could not upload ${label.toLowerCase()}.`)}finally{setBusy(false)}
  }
  function remove(index:number){const next=assets.filter((_,i)=>i!==index);onChange(multiple?next:undefined)}
  return <div className="space-y-2">
    <label className="block text-sm font-medium text-slate-800" htmlFor={id}>{label}</label>
    <input id={id} className="control" type="file" multiple={multiple} disabled={disabled||busy} onChange={event=>{void upload(event.target.files);event.currentTarget.value=''}}/>
    {help&&<p className="help">{help}</p>}
    {busy&&<p role="status" className="help">Uploading…</p>}
    {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
    {assets.length>0&&<ul className="space-y-1">{assets.map((asset,index)=><li key={`${asset.assetId}-${index}`} className="flex items-center justify-between gap-3 rounded-md bg-slate-50 px-3 py-2 text-xs"><span className="break-all">{asset.name}</span><button type="button" className="text-red-700 underline" disabled={disabled||busy} onClick={()=>remove(index)}>Remove</button></li>)}</ul>}
  </div>;
}
