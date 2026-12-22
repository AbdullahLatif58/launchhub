import type {FieldValue,FieldValues} from './core';
export type {Asset,FieldValue,FieldValues} from './core';
export interface FieldConfig {id:string;label:string;type:'text'|'textarea'|'url'|'email'|'number'|'file'|'list'|'boolean'|'fixed'|'select';required?:boolean;multiple?:boolean;maxItems?:number;maxFileBytes?:number;mustAccept?:boolean;allowBlankRows?:boolean;help?:string;fixedValue?:string;defaultValue?:FieldValue;widget?:'text'|'textarea'|'dropdown'|'radio'|'multiselect';options?:{label:string;value:string}[];productKey?:string;transform?:'none'|'trim'|'lowercase';visibleWhen?:{fieldId:string;equals:string|boolean|number};validation?:{minLength?:number;maxLength?:number}}
export interface RecipeSummary {id:string;name:string;origin:string;startUrl:string;stepCount:number;fieldCount:number;revision:number;freeSlots?:'yes'|'no'|null;freeSlotsMessage?:string|null;createdAt:string;updatedAt:string}
export interface Recipe extends RecipeSummary {fields:FieldConfig[];savedValues:FieldValues;formProfile?:string;layout?:'grid'|'single';signinRequired?:boolean;signinMethods?:('google'|'email-password')[];signinPreferences?:import('../auth').Signin;valuesSavedAt?:string}
export interface Product {id:string;name:string;website:string;details:Record<string,unknown>;createdAt:string;updatedAt:string}
export interface Campaign {id:string;name:string;jobs:number;created_at:string;updated_at:string}
export interface PageResult<T>{items:T[];total:number;page:number;limit:number}
export type {CanonicalProduct} from './canonical-product';
