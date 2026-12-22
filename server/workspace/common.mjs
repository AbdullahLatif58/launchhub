import {cleanProductName,normalizeProductName,normalizeProductWebsite} from './normalize.mjs';
import {CANONICAL_PRODUCT_FIELD_REGISTRY} from '../src/config/product-fields/index.mjs';

export const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
export const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
export const requireText=(value,label,max=160)=>{
  if(typeof value!=='string'||!value.trim()||value.length>max)fail(422,`Enter a valid ${label}.`);
  return value.trim();
};
export const pageArgs=url=>({
  limit:Math.min(100,Math.max(1,Number.parseInt(url.searchParams.get('limit')||'25',10)||25)),
  page:Math.max(1,Math.min(100000,Number.parseInt(url.searchParams.get('page')||'1',10)||1)),
  q:(url.searchParams.get('q')||'').slice(0,200),
});
export const like=query=>'%'+query.replace(/[\\%_]/g,'\\$&')+'%';

export function checkProductInput(body){
  const name=cleanProductName(body?.name);
  if(!name||name.length>160)fail(422,'Enter a valid product name.');
  const web=normalizeProductWebsite(body?.website||'');
  if(!web.display)fail(422,'Enter a product website URL.');
  if(!web.valid)fail(422,'Enter a valid HTTP or HTTPS product URL.');
  const details=validateCanonicalProductDetails(validateDetails(plain(body?.details)?body.details:{}));
  if(JSON.stringify(details).length>500000)fail(422,'Product data exceeds the allowed size.');
  details.name=name;details.website=web.display;
  return {name,normalizedName:normalizeProductName(name),website:web.display,normalizedWebsite:web.normalized,details};
}

export function validateDetails(value,depth=0){
  if(depth>8)fail(422,'Product data is too deeply nested.');
  if(typeof value==='string'){
    if(value.length>100000)fail(422,'Product field is too long.');
    return value;
  }
  if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return value;
  if(Array.isArray(value)){
    if(value.length>100)fail(422,'Too many product entries.');
    return value.map(item=>validateDetails(item,depth+1));
  }
  if(!plain(value))fail(422,'Invalid product details.');
  const output=Object.create(null);
  for(const [key,item] of Object.entries(value)){
    if(/password|credential|secret|token|__proto__|constructor|prototype/i.test(key))fail(422,'Credentials cannot be stored in products.');
    output[key]=validateDetails(item,depth+1);
  }
  return output;
}

export function validateCanonicalProductDetails(details){
  for(const field of CANONICAL_PRODUCT_FIELD_REGISTRY){
    if(!Object.hasOwn(details,field.key)||details[field.key]===undefined||details[field.key]===null)continue;
    const value=details[field.key],label=field.label;
    if(field.component==='file'){
      const assets=Array.isArray(value)?value:[value];
      if(!field.multiple&&assets.length>1)fail(422,`${label} accepts one saved asset.`);
      if(assets.length>(field.maxItems||20))fail(422,`${label} accepts at most ${field.maxItems||20} saved assets.`);
      if(assets.some(item=>!(typeof item==='string'||plain(item))))fail(422,`${label} must contain saved asset references.`);
      continue;
    }
    if(field.component==='checkbox'){
      if(typeof value!=='boolean'&&!(typeof value==='string'&&/^(true|false|yes|no|on|off|1|0)$/i.test(value)))fail(422,`${label} must be a boolean value.`);
      continue;
    }
    if(['category','tags','multiselect','platform_type','technology','repeater','language'].includes(field.component)){
      if(!(typeof value==='string'||Array.isArray(value)&&value.length<=100&&value.every(item=>typeof item==='string')))fail(422,`${label} must be text or a list of text values.`);
      if(field.component==='multiselect'&&Array.isArray(value)&&value.length>(field.maxItems||100))fail(422,`${label} accepts at most ${field.maxItems||100} values.`);
      continue;
    }
    if(field.component==='select'&&typeof value==='string'&&value!==''&&field.options?.length&&!field.options.some(option=>option.value===value))fail(422,`Choose a supported ${label.toLowerCase()}.`);
    if(typeof value!=='string')fail(422,`${label} must be text.`);
    if(Number.isInteger(field.maxLength)&&value.length>field.maxLength)fail(422,`${label} must be at most ${field.maxLength} characters.`);
    if(Number.isInteger(field.minLength)&&value.trim().length>0&&value.trim().length<field.minLength)fail(422,`${label} must be at least ${field.minLength} characters.`);
  }
  return details;
}
