'use client';
import {useEffect,useState} from 'react';
import ProductForm from '../forms/ProductForm';
import {api} from '../../lib/client-api.js';
import {Notice} from '../ui/Primitives';
import type {Recipe} from '../../types/workspace';
export default function ProductPage({id}:{id:string}){const [platform,setPlatform]=useState<Recipe|null>(null),[error,setError]=useState('');useEffect(()=>{let cancelled=false;setPlatform(null);setError('');api('/api/recordings/'+encodeURIComponent(id)).then(r=>{if(!cancelled)setPlatform(r.recipe||r)}).catch(e=>{if(!cancelled)setError(e.message)});return()=>{cancelled=true}},[id]);return error?<Notice error>{error}</Notice>:platform?<ProductForm key={platform.id} platform={platform}/>:<p className="help">Opening product form…</p>}
