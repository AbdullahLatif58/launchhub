import {mapProduct as mapRecipeProduct,mappingKey,platformOptionCandidates} from '../../workspace/fields.mjs';
import {mapCategoryForPlatform} from '../mappings/category.mjs';
import {isSyntheticPlatformRecipe} from '../is-synthetic.mjs';

const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const empty=value=>value===undefined||value===null||value===''||Array.isArray(value)&&value.length===0;
const genericLabel=label=>/^field\s+\d+$/i.test(String(label||'').trim());
const simpleOptions=field=>(field?.options||field||[]).map(option=>({label:option.label||option.value,value:option.value}));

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
    mapProduct(product,overrides={}){
      const canonical=canonicalProduct(product);
      const isCategoryField=field=>{
        const key=mappingKey(field,recipe);
        return key==='category'||key==='categories'||/categor(?:y|ies)/i.test(`${field.id} ${field.label}`);
      };
      const generalOverrides=Object.fromEntries(Object.entries(overrides||{}).filter(([fieldId])=>{
        const field=recipe.fields.find(item=>item.id===fieldId);
        return !field||!isCategoryField(field);
      }));
      const values=mapRecipeProduct(recipe,{...product,details:canonical.platformFields},generalOverrides);
      const errors=[],overridesRequired=[],optionalOverrides=[],unresolvedMappings=[];
      for(const field of recipe.fields){
        if(field.type==='fixed')continue;
        if(isCategoryField(field)){
          let value=values[field.id];
          if(value===undefined)value=canonical.category??canonical.categories;
          if(value===undefined)value=overrides?.[field.id];
          if(value===undefined)continue;
          const mapped=mapCategoryForPlatform(recipe,field,value,overrides?.[field.id]);
          if(mapped.errors.length){
            if(mapped.selectionRequired&&mapped.choices?.length)overridesRequired.push({fieldKey:field.id,label:field.label,kind:'select',choices:mapped.choices});
            else errors.push(...mapped.errors);
          }else values[field.id]=mapped.value;
          continue;
        }
        if(!field.required||!empty(values[field.id]))continue;
        const key=mappingKey(field,recipe),domain=(()=>{try{return new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'')}catch{return ''}})();
        if(genericLabel(field.label)&&!key){
          const issue={fieldKey:field.id,label:`Unresolved recording field (${field.id})`,reason:`${recipe.name} has a required recorded field ${field.id} with a generic label and no verified semantic mapping. It was left unmapped.`};
          unresolvedMappings.push(issue);errors.push(issue.reason);continue;
        }
        if(domain==='tinylaunch.com'&&(field.id==='f001'||String(field.label||'').trim().toLowerCase()==='handle')){
          optionalOverrides.push({fieldKey:field.id,label:'Maker handle',kind:'text',required:false,help:'Used only if TinyLaunch asks to complete a maker profile during this run.'});
          continue;
        }
        if(field.options?.length&&['select','dropdown','radio'].includes(field.type)){
          const mappedChoices=platformOptionCandidates(recipe,field,product);
          overridesRequired.push({fieldKey:field.id,label:field.label||field.id,kind:'select',choices:mappedChoices.length?mappedChoices:simpleOptions(field.options)});
        }else if(['text','textarea','url','email','list'].includes(field.type)){
          overridesRequired.push({fieldKey:field.id,label:field.label||field.id,kind:field.type==='list'?'list':'text',inputType:field.type,multiple:field.type==='list',required:true,help:field.help||''});
        }
      }
      return {values,errors,overridesRequired,optionalOverrides,unresolvedMappings};
    },
    validateProduct(product,{overrides={}}={}){
      const mapped=this.mapProduct(product,overrides),errors=[...mapped.errors],missing=[];
      for(const message of mapped.errors){
        const unresolved=mapped.unresolvedMappings.find(item=>item.reason===message);
        missing.push(unresolved||{fieldKey:'category',label:'Category',reason:message});
      }
      for(const choice of mapped.overridesRequired)if(choice.required!==false)missing.push({fieldKey:choice.fieldKey,label:choice.label,reason:choice.kind==='select'?`Choose a supported ${choice.label.toLowerCase()}.`:`Enter ${choice.label.toLowerCase()} for ${recipe.name}.`});
      if(!errors.length&&!mapped.overridesRequired.some(choice=>choice.required!==false)&&validateValues){
          const domain=(()=>{try{return new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'')}catch{return ''}})();
          const conditionalHandle=domain==='tinylaunch.com'&&recipe.fields.some(field=>field.id==='f001'||String(field.label||'').trim().toLowerCase()==='handle');
          const validationRecipe=conditionalHandle?{...recipe,fields:recipe.fields.map(field=>field.id==='f001'?{...field,required:false}:field)}:recipe;
          try{mapped.values=validateValues(validationRecipe,mapped.values,product);}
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
      return {valid:errors.length===0&&!mapped.overridesRequired.some(choice=>choice.required!==false),errors,missing:unique,values:mapped.values,overridesRequired:mapped.overridesRequired,optionalOverrides:mapped.optionalOverrides,unresolvedMappings:mapped.unresolvedMappings};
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
