'use client';
import {useState,useRef,useCallback,useEffect} from 'react';
import {api} from './client-api.js';
import type {Recipe,FieldValues,FieldValue} from '../../types/workspace';
const supported=new Set(['text','textarea','url','file','list','number','email','boolean','fixed','select']);
export const productFields=(platform:Recipe)=>(platform.fields||[]).filter(f=>supported.has(f.type));
export function initialValues(platform:Recipe){const values:FieldValues={};for(const field of productFields(platform)){if(platform.savedValues?.[field.id]!==undefined)values[field.id]=structuredClone(platform.savedValues[field.id]);else if(field.defaultValue!==undefined)values[field.id]=structuredClone(field.defaultValue);else if(field.type==='boolean')values[field.id]=false;if(field.type==='list'&&field.allowBlankRows){const v=values[field.id];const list=Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):[];values[field.id]=Array.from({length:Math.min(10,field.maxItems||10)},(_,i)=>list[i]||'')}}return values}
// Serial autosaves. Flush the last revision before a run is created.
export function useProductDraft(platform:Recipe){
  const [values,setValues]=useState(()=>initialValues(platform)),[uploads,setUploads]=useState(0),[status,setStatus]=useState(platform.valuesSavedAt?'Saved on server':'Enter your details'),[error,setError]=useState('');
  const ref=useRef(values),revision=useRef(0),saved=useRef(0),timer=useRef<ReturnType<typeof setTimeout>|null>(null),pending=useRef<Promise<void>|null>(null),alive=useRef(true),uploadCount=useRef(0);
  const flush=useCallback(async():Promise<void>=>{clearTimeout(timer.current);if(pending.current){await pending.current;if(saved.current<revision.current)return flush();return}if(saved.current>=revision.current)return;const version=revision.current,snapshot=structuredClone(ref.current);if(alive.current){setStatus('Saving…');setError('')};pending.current=api(`/api/recordings/${encodeURIComponent(platform.id)}/values`,'PUT',{values:snapshot}).then(()=>{saved.current=version;if(alive.current)setStatus(saved.current===revision.current?'Saved on server':'Saving…')}).catch(e=>{if(alive.current){setError(e.message);setStatus('Could not save')}throw e}).finally(()=>{pending.current=null});await pending.current;if(saved.current<revision.current)return flush()},[platform.id]);
  const update=useCallback((id:string,value:FieldValue)=>{ref.current={...ref.current,[id]:value};revision.current++;setValues(ref.current);setStatus('Saving…');clearTimeout(timer.current);timer.current=setTimeout(()=>flush().catch(()=>{}),550)},[flush]);
  const replace=(next:FieldValues)=>{const blank=initialValues({...platform,savedValues:{}});ref.current={...blank,...next};revision.current++;setValues(ref.current);setStatus('Saving…');clearTimeout(timer.current);timer.current=setTimeout(()=>flush().catch(()=>{}),550)};
  const uploadChange=(delta:number)=>{uploadCount.current+=delta;setUploads(uploadCount.current)};
  useEffect(()=>{alive.current=true;const warn=(e:BeforeUnloadEvent)=>{if(revision.current>saved.current||uploadCount.current){e.preventDefault();e.returnValue=''}};window.addEventListener('beforeunload',warn);return()=>{alive.current=false;window.removeEventListener('beforeunload',warn);clearTimeout(timer.current);flush().catch(()=>{})}},[flush]);
  return {values,update,replace,uploads,uploadChange,flush,currentValues:()=>structuredClone(ref.current),status:uploads?'Uploading files…':status,error};
}
