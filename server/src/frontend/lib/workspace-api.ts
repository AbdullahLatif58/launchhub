import { api } from './client-api.js';
import type {PageResult,Product,Campaign,QueueJob,FieldValues,Signin} from '../../types/workspace';
export type Query = {q?:string;page?:number;limit?:number;campaignId?:string;status?:string};
export function queryPath(path:string,q:Query){const params=new URLSearchParams();for(const [k,v] of Object.entries(q))if(v!==undefined&&v!=='')params.set(k,String(v));return path+'?'+params.toString()}
export const products=(q:Query={})=>api(queryPath('/api/workspace/products',q)) as Promise<PageResult<Product>>;
export const campaigns=(q:Query={})=>api(queryPath('/api/workspace/campaigns',q)) as Promise<PageResult<Campaign>>;
export const jobs=(q:Query={})=>api(queryPath('/api/workspace/jobs',q)) as Promise<PageResult<QueueJob>>;
export const mappedProduct=(productId:string,recipeId:string)=>api('/api/workspace/map','POST',{productId,recipeId}) as Promise<{values:FieldValues}>;
export const enqueue=(body:{recipeId:string;productId?:string;campaignId?:string;values:FieldValues;signin:Signin})=>api('/api/workspace/jobs','POST',body) as Promise<{id:string;status:string}>;
