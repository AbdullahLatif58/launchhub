import {mapProduct as mapRecipeProduct,mappingKey} from '../../workspace/fields.mjs';
import {mapCategoryForPlatform} from '../mappings/category.mjs';
import {isSyntheticPlatformRecipe} from '../is-synthetic.mjs';

const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);

export function canonicalProduct(product){
  const details=plain(product?.details)?structuredClone(product.details):{};
  return {...details,name:product?.name||details.name||'',website:product?.website||details.website||'',platformFields:details};
}

export function createPlatformAdapter(recipe,{validateValues}={}){
  if(!recipe||typeof recipe.id!=='string'||!Array.isArray(recipe.fields))throw new TypeError('A compiled platform recording is required.');
  const adapter={
    id:recipe.id,
    name:recipe.name,
    recipe,
    async authenticate(signin){return structuredClone(signin||{mode:'session',alreadyLoggedIn:true,method:'existing',email:''});},
    mapProduct(product){
      const canonical=canonicalProduct(product),values=mapRecipeProduct(recipe,{...product,details:canonical.platformFields});
      const errors=[];
      for(const field of recipe.fields){
        if(field.type==='fixed')continue;
        const key=mappingKey(field,recipe);
        const isCategory=key==='category'||key==='categories'||/categor(?:y|ies)/i.test(`${field.id} ${field.label}`);
        if(!isCategory)continue;
        let value=values[field.id];
        if(value===undefined)value=canonical.category??canonical.categories;
        if(value===undefined)continue;
        const mapped=mapCategoryForPlatform(recipe,field,value);
        if(mapped.errors.length)errors.push(...mapped.errors);else values[field.id]=mapped.value;
      }
      return {values,errors};
    },
    validateProduct(product){
      const mapped=this.mapProduct(product),errors=[...mapped.errors],missing=[];
      for(const message of mapped.errors)missing.push({fieldKey:'category',label:'Category',reason:message});
      if(!errors.length&&validateValues){
        try{mapped.values=validateValues(recipe,mapped.values);}
        catch(error){
          errors.push(error.message||'Product validation failed.');
          const labels=error.details?.fields||[];
          for(const field of recipe.fields){
            if(!labels.includes(field.label))continue;
            missing.push({fieldKey:mappingKey(field,recipe)||field.id,label:field.label,reason:error.message||`Enter ${field.label}.`});
          }
        }
      }
      const unique=[...new Map(missing.map(item=>[item.fieldKey,item])).values()];
      return {valid:errors.length===0,errors,missing:unique,values:mapped.values};
    },
    async executeProduct(product,{signin,enqueue}){
      const validation=this.validateProduct(product);
      if(!validation.valid)return {platformId:recipe.id,status:'failed',errors:validation.errors};
      const normalizedSignin=await this.authenticate(signin);
      if(normalizedSignin.method==='email-password'&&!normalizedSignin.alreadyLoggedIn)return {platformId:recipe.id,status:'failed',errors:['Password sign-in must be entered from this platform form and cannot be saved in a queue.']};
      const queued=await enqueue({recipe,productId:product.id,values:validation.values,signin:normalizedSignin});
      return {platformId:recipe.id,status:'queued',job:queued,errors:[]};
    },
  };
  return Object.freeze(adapter);
}

export function createAdapterRegistry(recipes,options={}){
  const adapters=new Map();
  const latest=new Map();
  for(const recipe of Object.values(recipes||{})){
    if(recipe.archived||isSyntheticPlatformRecipe(recipe))continue;
    let host='';try{host=new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase();}catch{}
    if(recipe.submissionPlatform===true&&host==='tools.launchllama.co')continue;
    if(host)latest.set(host,recipe);
  }
  for(const recipe of latest.values())adapters.set(recipe.id,createPlatformAdapter(recipe,options));
  return adapters;
}
