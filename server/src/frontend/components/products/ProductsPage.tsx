'use client';

import {useEffect,useState} from 'react';
import {api} from '../../lib/client-api.js';
import {products} from '../../lib/workspace-api';
import type {Product,FieldValue,PageResult} from '../../../types/workspace';
import {Heading,Panel,Notice} from '../shared/ui/Primitives';
import {CanonicalProductForm} from '../forms/CanonicalProductForm';
import Pagination from '../shared/ui/Pagination';
import {useWorkspace} from '../shared/WorkspaceProvider';
import {productFormValues} from '../../../config/platform-product-fields/index.mjs';

export default function ProductsPage(){
  const {confirm}=useWorkspace();
  const [data,setData]=useState<PageResult<Product>>({items:[],total:0,page:1,limit:25});
  const [q,setQ]=useState(''),[page,setPage]=useState(1),[revision,setRevision]=useState(0);
  const [edit,setEdit]=useState<Product|null>(null),[values,setValues]=useState<Record<string,unknown>>({});
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');

  useEffect(()=>{
    let stale=false;
    const timer=setTimeout(()=>products({q,page}).then(r=>{if(!stale)setData(r)}).catch(e=>{if(!stale)setError(e.message)}),150);
    return()=>{stale=true;clearTimeout(timer)};
  },[q,page,revision]);

  function begin(product:Product|null){
    setEdit(product);
    setValues(product?{...productFormValues(product.details),name:product.name,website:product.website}:{ });
    setError('');setOpen(true);
  }
  async function saveProduct(){
    if(busy)return;setBusy(true);setError('');
    try{
      const details={...values};
      for(const key of ['loginMechanism','signin','platformAuth','platformAccountId','accountIds','flows','googleEmail'])delete details[key];
      await api('/api/workspace/products'+(edit?'/'+encodeURIComponent(edit.id):''),edit?'PUT':'POST',{name:values.name,website:values.website||'',details});
      setOpen(false);setRevision(n=>n+1);
    }catch(err){setError((err as Error).message)}finally{setBusy(false)}
  }
  async function deleteProduct(product:Product){
    if(busy)return;
    const accepted=await confirm({title:'Delete product?',description:`Delete “${product.name}”? This removes the saved product details. Historical submissions and recording references are protected.`,confirmLabel:'Delete product',danger:true});
    if(!accepted)return;
    setBusy(true);setError('');
    try{await api('/api/workspace/products/'+encodeURIComponent(product.id),'DELETE');setRevision(n=>n+1)}
    catch(err){setError((err as Error).message)}finally{setBusy(false)}
  }

  return <>
    <Heading title="Products" description="Manage the saved product details reused by every platform submission."/>
    <div className="mb-4 flex flex-wrap justify-between gap-3">
      <input className="control max-w-md" type="search" placeholder="Search products by name or website" aria-label="Search products" value={q} onChange={e=>{setQ(e.target.value);setPage(1)}}/>
      <button className="btn btn-primary" onClick={()=>begin(null)}>Add product</button>
    </div>
    {error&&<div className="mb-4"><Notice error>{error}</Notice></div>}
    {open&&<div className="mb-6"><Panel title={edit?'Edit product':'Add product'} description="Product details are saved once and reused for platform submissions.">
      <CanonicalProductForm mode={edit?'product_edit':'product_create'} values={values} onChange={next=>setValues(next as Record<string,FieldValue>)} showTitle={false} submitLabel={busy?'Saving…':'Save product'} onSubmit={saveProduct} submitting={busy} footerActions={<button type="button" className="btn" disabled={busy} onClick={()=>setOpen(false)}>Cancel</button>}/>
    </Panel></div>}
    <div className="surface overflow-x-auto"><table className="w-full text-left text-sm">
      <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-4">Product</th><th className="p-4">Website</th><th className="p-4">Updated</th><th className="p-4">Actions</th></tr></thead>
      <tbody className="divide-y divide-slate-100">{data.items.map(product=><tr key={product.id}>
        <td className="p-4 font-semibold">{product.name}</td><td className="p-4 break-all">{product.website||'—'}</td>
        <td className="p-4 text-slate-500">{new Date(product.updatedAt).toLocaleDateString()}</td>
        <td className="p-4"><div className="flex flex-wrap gap-2"><button className="btn" onClick={()=>begin(product)}>Edit</button><button className="btn" disabled={busy} onClick={()=>deleteProduct(product)}>Delete</button></div></td>
      </tr>)}{!data.items.length&&<tr><td colSpan={4} className="p-8 text-center text-slate-500">No matching products.</td></tr>}</tbody>
    </table><Pagination {...data} onPage={setPage}/></div>
  </>;
}
