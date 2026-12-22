import {platformDefault} from '../platforms/adapters/sites/catalog.mjs';
import {CANONICAL_TECHNOLOGIES} from '../src/config/technologies/index.mjs';
import {CANONICAL_PRODUCT_ALIASES,CANONICAL_PRODUCT_KEY_ALIASES} from '../src/config/product-fields/index.mjs';
import {CANONICAL_LANGUAGES} from '../src/config/languages/index.mjs';
// Configuration-only mapping; never execute uploaded scripts or transform expressions.
const compatibilityAliases={
  description:['description','productdescription','appdescription','about','aboutproduct','overview'],
  brand:['brand','brandname'],sku:['sku','productsku'],salePrice:['saleprice','discountprice'],currency:['currency'],quantity:['quantity','stock','stockquantity'],
  variants:['variants','productvariants'],dimensions:['dimensions','productdimensions'],weight:['weight','productweight'],attributes:['attributes','productattributes'],shipping:['shipping','shippinginformation'],tax:['tax','taxinformation'],
};
const norm=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const technologyKeys=new Set(['techstack','buildstack','frameworks','libraries','databases','hosting','services','languages','programminglanguages']);
const technologyGroups={languages:'languages',programminglanguages:'languages',frameworks:'frameworks',libraries:'libraries',databases:'databases',hosting:'hosting'};
const normalizedCanonicalKeys=new Map();
for(const [alias,key] of Object.entries(CANONICAL_PRODUCT_ALIASES))normalizedCanonicalKeys.set(norm(alias),key);
for(const [alias,key] of Object.entries(CANONICAL_PRODUCT_KEY_ALIASES))normalizedCanonicalKeys.set(norm(alias),key);
for(const key of Object.keys(CANONICAL_PRODUCT_ALIASES).map(alias=>CANONICAL_PRODUCT_ALIASES[alias]))normalizedCanonicalKeys.set(norm(key),key);
for(const [key,items] of Object.entries(compatibilityAliases))for(const alias of [key,...items])normalizedCanonicalKeys.set(norm(alias),key);
normalizedCanonicalKeys.set('producturl','website');normalizedCanonicalKeys.set('productwebsite','website');normalizedCanonicalKeys.set('homepage','website');normalizedCanonicalKeys.set('homepageurl','website');normalizedCanonicalKeys.set('toolurl','website');normalizedCanonicalKeys.set('websiteurl','website');
normalizedCanonicalKeys.set('categories','category');normalizedCanonicalKeys.set('categorylist','category');normalizedCanonicalKeys.set('primarycategory','category');
normalizedCanonicalKeys.set('videourl','demoVideo');normalizedCanonicalKeys.set('videos','demoVideo');normalizedCanonicalKeys.set('demovideo','demoVideo');
normalizedCanonicalKeys.set('audience','targetUsers');normalizedCanonicalKeys.set('targetaudience','targetUsers');normalizedCanonicalKeys.set('keyfeatures','features');
function canonicalTechnologyValues(details,field){
  const all=[];
  for(const value of [details.techStack,details.frameworks,details.libraries,details.databases,details.hosting,details.buildStack,details.services]){
    for(const item of Array.isArray(value)?value:typeof value==='string'?value.split(','):[])if(typeof item==='string'&&item.trim()&&!all.some(old=>norm(old)===norm(item)))all.push(item.trim());
  }
  const raw=norm(field.productKey||field.label||field.target);
  const group=technologyGroups[raw];
  const filtered=group?all.filter(item=>{const option=CANONICAL_TECHNOLOGIES.find(t=>norm(t.value)===norm(item)||norm(t.label)===norm(item));return !option||option.group===group;}):all;
  if(!filtered.length)return undefined;
  return filtered.map(item=>CANONICAL_TECHNOLOGIES.find(t=>norm(t.value)===norm(item)||norm(t.label)===norm(item))?.label||item);
}
export const canonicalKeys=[...new Set([...Object.values(CANONICAL_PRODUCT_ALIASES),...Object.keys(compatibilityAliases)])];
function canonicalKey(raw){return normalizedCanonicalKeys.get(norm(raw));}
function normalizeTags(value){
  const source=Array.isArray(value)?value:typeof value==='string'?value.split(','):[];
  const output=[],seen=new Set();
  for(const item of source){if(typeof item!=='string')continue;const tag=item.trim();if(!tag)continue;const key=tag.toLocaleLowerCase('en-US');if(seen.has(key))continue;seen.add(key);output.push(tag);}
  return output;
}
const firstValue=(...values)=>values.find(value=>value!==undefined&&value!==null&&value!==''&&!(Array.isArray(value)&&value.length===0));
function productValue(details,key,field){
  if(/^tag[1-9]\d*$/i.test(key||''))return normalizeTags(details.tags)[Number(key.slice(3))-1];
  switch(key){
    case 'shortDescription':return firstValue(details.shortDescription,details.summary);
    case 'description':return firstValue(details.longDescription,details.description,details.shortDescription);
    case 'brand':return firstValue(details.brand,details.brandName);
    case 'website':return firstValue(details.website,details.productUrl);
    case 'category':return firstValue(details.category,details.categories);
    case 'tags':return normalizeTags(details.tags);
    case 'platformTypes':return firstValue(details.platformTypes,details.platforms);
    case 'languages':{
      const values=Array.isArray(details.languages)?details.languages:typeof details.languages==='string'?details.languages.split(','):[];
      return values.map(value=>CANONICAL_LANGUAGES.find(item=>norm(item.value)===norm(value)||norm(item.code)===norm(value)||norm(item.label)===norm(value))?.label||String(value).trim()).filter(Boolean);
    }
    case 'pricingModel':return firstValue(details.pricingModel,details.pricing);
    case 'markets':return normalizeTags(details.markets);
    case 'socialLinkedIn':return details.socialLinkedIn!==undefined?details.socialLinkedIn:details.socialLinks?.linkedin;
    case 'twitter':return firstValue(details.twitter,details.socialLinks?.twitter);
    case 'facebook':return firstValue(details.facebook,details.socialLinks?.facebook);
    case 'instagram':return firstValue(details.instagram,details.socialLinks?.instagram);
    case 'youtube':return firstValue(details.youtube,details.socialLinks?.youtube);
    case 'github':return firstValue(details.github,details.socialLinks?.github);
    case 'demoVideo':return firstValue(details.demoVideo,details.videoUrl,details.videos);
    case 'targetUsers':return firstValue(details.targetUsers,details.audience);
    case 'features':return firstValue(details.features,details.keyFeatures);
    case 'launchType':return details.launchType!==undefined?details.launchType:details.submissionType;
    case 'listingPurpose':return details.listingPurpose!==undefined?details.listingPurpose:details.projectPurpose;
    case 'makerHandle':return details.makerHandle!==undefined?details.makerHandle:details.handle;
    default:return key?details[key]:undefined;
  }
}
const normalizeOptionText=value=>String(value??'').normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/[^a-z0-9]/g,'');
function siteDomain(recipe){try{return new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase();}catch{return '';}}
function platformTypeAliases(recipe,field){
  const domain=siteDomain(recipe);
  return domain==='trylaunch.ai'
    ? {web:['Web'],mobile:['iOS','Android'],iosapp:['iOS'],androidapp:['Android'],hardware:['Hardware']}
      : null;
}
function canonicalPlatformOptionValues(recipe,field,value){
  if(!Array.isArray(value))return [];
  const mappings=platformTypeAliases(recipe,field);
  if(!mappings)return [];
  const mapped=[];
  for(const raw of value){
    const key=normalizeOptionText(raw),aliases=mappings[key];
    const resolved=aliases||field.options?.filter(option=>normalizeOptionText(option.value)===key||normalizeOptionText(option.label)===key).map(option=>option.value)||[];
    for(const item of resolved)if(!mapped.some(old=>normalizeOptionText(old)===normalizeOptionText(item)))mapped.push(item);
  }
  return mapped;
}
export function platformOptionCandidates(recipe,field,product){
  if(mappingKey(field,recipe)!=='platformTypes')return [];
  const details=product?.details||product||{},raw=productValue(details,'platformTypes',field);
  const values=canonicalPlatformOptionValues(recipe,field,raw);
  return values.map(value=>field.options?.find(option=>normalizeOptionText(option.value)===normalizeOptionText(value)||normalizeOptionText(option.label)===normalizeOptionText(value))).filter(Boolean).map(option=>({label:option.label||option.value,value:option.value}));
}
function platformTypeOptions(recipe,field,value){
  if(!Array.isArray(value))return value;
  const mapped=canonicalPlatformOptionValues(recipe,field,value);
  if(field.type==='select'&&!field.multiple&&mapped.length>1)return undefined;
  return mapped.length?mapped:value;
}
function matchConfiguredOption(field,value){
  if(!field.options?.length)return value;
  const input=Array.isArray(value)?value:[value];
  const matched=input.map(raw=>field.options.find(option=>normalizeOptionText(option.value)===normalizeOptionText(raw)||normalizeOptionText(option.label)===normalizeOptionText(raw)));
  if(matched.some(option=>!option))return value;
  const values=matched.map(option=>option.value);
  return Array.isArray(value)||field.multiple||field.type==='list'&&field.widget==='multiselect'?values:values[0];
}
export function mappingKey(field,recipe){
  const domain=siteDomain(recipe);
  if(typeof field.productKey==='string'&&/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(field.productKey)){const key=norm(field.productKey);return technologyKeys.has(key)&&!(key==='languages'&&domain==='trylaunch.ai')?'techStack':canonicalKey(field.productKey)||field.productKey;}
  const config=platformDefault(recipe);const mapped=config?.fieldIds?.[field.id]||config?.fields?.[field.target];if(mapped){const key=norm(mapped);return technologyKeys.has(key)&&!(key==='languages'&&domain==='trylaunch.ai')?'techStack':canonicalKey(mapped)||mapped;}
  const name=norm(field.label),target=norm(String(field.target||'').replace(/^(id|name)=/,''));
  if((technologyKeys.has(name)||technologyKeys.has(target))&&!(domain==='trylaunch.ai'&&(name==='languages'||target==='languages')))return 'techStack';
  if(domain==='trylaunch.ai'&&(name==='languages'||target==='languages'))return 'languages';
  return canonicalKey(name)||canonicalKey(target)||Object.entries(compatibilityAliases).find(([key,values])=>[key,...values].some(value=>norm(value)===name||norm(value)===target))?.[0];
}
export function isVisibleField(field,values){return !field.visibleWhen||Object.is(values[field.visibleWhen.fieldId],field.visibleWhen.equals);}
export function mapProduct(recipe,product,overrides={}){
  const values={};const details=product?.details||{};const saved=details.recipeValues?.[recipe.id]||{};
  for(const field of recipe.fields||[]){
    if(field.type==='fixed')continue;
    const key=mappingKey(field,recipe);let v=key==='techStack'?canonicalTechnologyValues(details,field):productValue(details,key,field);
    if(key==='platformTypes')v=platformTypeOptions(recipe,field,v);
    if(key==='tags'&&Array.isArray(v)&&['text','textarea'].includes(field.type))v=v.join(', ');
    if(v===undefined)v=saved[field.id];
    if(v===undefined)v=field.defaultValue;
    if(v!==undefined){if(field.transform==='trim'&&typeof v==='string')v=v.trim();if(field.transform==='lowercase'&&typeof v==='string')v=v.toLowerCase();values[field.id]=structuredClone(matchConfiguredOption(field,v));}
  }
  for(const field of recipe.fields||[])if(Object.hasOwn(overrides,field.id))values[field.id]=structuredClone(matchConfiguredOption(field,overrides[field.id]));
  return values;
}
export function draftProduct(recipe){const details={recipeValues:{[recipe.id]:structuredClone(recipe.savedValues||{})}};for(const field of recipe.fields||[]){const key=mappingKey(field,recipe);if(key&&Object.hasOwn(recipe.savedValues||{},field.id))details[key]=structuredClone(recipe.savedValues[field.id]);}return {name:typeof details.name==='string'&&details.name.trim()?details.name:`Saved ${recipe.name} draft`,website:typeof details.website==='string'?details.website:'',details};}
export function fieldMetadata(field,patch){
  const fail=msg=>{throw Object.assign(new Error(msg),{status:400});};
  if(patch.productKey!==undefined){if(typeof patch.productKey!=='string'||!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(patch.productKey)||/password|secret|token|credential|constructor|prototype/i.test(patch.productKey))fail('Invalid product mapping key.');field.productKey=patch.productKey;}
  if(patch.transform!==undefined){if(!['none','trim','lowercase'].includes(patch.transform))fail('Unsupported field transform.');field.transform=patch.transform;}
  if(patch.options!==undefined){if(!Array.isArray(patch.options)||patch.options.length>100||!patch.options.every(o=>typeof o?.value==='string'&&o.value.length<=1000&&typeof o.label==='string'&&o.label.length<=200)||new Set(patch.options.map(o=>o.value)).size!==patch.options.length)fail('Invalid field options.');field.options=patch.options.map(({value,label})=>({value,label}));}
  if(patch.widget!==undefined){if(!['text','textarea','dropdown','radio','multiselect'].includes(patch.widget))fail('Unsupported widget.');if(patch.widget==='multiselect'&&!['list','select'].includes(field.type))fail('Multiselect needs an existing list/select mapping.');if(['dropdown','radio','multiselect'].includes(patch.widget)&&!field.options?.length)fail('Configure options before choosing this widget.');if(['file','boolean','fixed'].includes(field.type))fail('This field uses its recorded widget.');field.widget=patch.widget;}
  if(patch.defaultValue!==undefined){const v=patch.defaultValue;if(!(typeof v==='string'||typeof v==='boolean'||Array.isArray(v)&&v.every(x=>typeof x==='string')))fail('Unsupported default value.');field.defaultValue=structuredClone(v);}
  if(patch.validation!==undefined){const v=patch.validation;if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['minLength','maxLength'].includes(k))||Object.values(v).some(n=>!Number.isInteger(n)||n<0||n>100000)||(v.minLength!==undefined&&v.maxLength!==undefined&&v.minLength>v.maxLength))fail('Invalid field length validation.');field.validation={...v};}
  if(patch.visibleWhen!==undefined){if(patch.visibleWhen===null)delete field.visibleWhen;else{const v=patch.visibleWhen;if(typeof v?.fieldId!=='string'||!['string','boolean','number'].includes(typeof v.equals)||v.fieldId===field.id||field.required!==false)fail('Only optional fields may have a conditional display.');field.visibleWhen={fieldId:v.fieldId,equals:v.equals};}}
}

// Expose only client-editable product metadata, not recorded selectors or samples.
export function productFieldCatalog(recipes){const out=new Map();for(const r of Object.values(recipes)){if(r.archived)continue;for(const field of r.fields||[]){const key=mappingKey(field,r);if(!key||field.type==='fixed'||out.has(key))continue;const {label,type,multiple,maxItems,allowBlankRows,help,widget,options,defaultValue,validation}=field;out.set(key,{id:key,label:/^Field \d+$/.test(label)?key:label,type,multiple,maxItems,allowBlankRows,help,widget,options,defaultValue,validation,required:false});}}return [...out.values()];}
