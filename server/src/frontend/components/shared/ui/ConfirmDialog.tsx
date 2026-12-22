'use client';
import {useEffect} from 'react';

export type ConfirmOptions={title:string;description:string;confirmLabel?:string;cancelLabel?:string;danger?:boolean};
export function ConfirmDialog({options,onAnswer}:{options:ConfirmOptions|null;onAnswer:(answer:boolean)=>void}){
  useEffect(()=>{if(!options)return;function keydown(event:KeyboardEvent){if(event.key==='Escape')onAnswer(false)}window.addEventListener('keydown',keydown);return()=>window.removeEventListener('keydown',keydown)},[options,onAnswer]);
  if(!options)return null;
  return <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/40 p-4" onMouseDown={event=>{if(event.target===event.currentTarget)onAnswer(false)}}>
    <section role="dialog" aria-modal="true" aria-labelledby="confirm-title" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
      <h2 id="confirm-title" className="text-lg font-semibold text-slate-900">{options.title}</h2>
      <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-600">{options.description}</p>
      <div className="mt-6 flex justify-end gap-3"><button type="button" className="btn" onClick={()=>onAnswer(false)}>{options.cancelLabel||'Cancel'}</button><button type="button" autoFocus className={'btn '+(options.danger?'border-red-600 bg-red-600 text-white hover:bg-red-700':'btn-primary')} onClick={()=>onAnswer(true)}>{options.confirmLabel||'Continue'}</button></div>
    </section>
  </div>;
}
