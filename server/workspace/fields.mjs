import {platformDefault} from '../platforms/adapters/sites/catalog.mjs';
// Configuration-only mapping; never execute uploaded scripts or transform expressions.
const aliases={name:['name','appname','productname','toolname','startupname','producttitle','apptitle','tooltitle','title'],website:['website','websiteurl','url','toolurl','homepage','homepageurl','producturl','productwebsite','webaddress'],description:['description','productdescription','appdescription','about','aboutproduct','longdescription','shortdescription','overview'],tagline:['tagline','slogan','oneliner','valueproposition'],logo:['logo','icon','iconimage'],screenshots:['screenshot','screenshots','galleryimages','images'],cover:['coverimage'],email:['youremail','contactemail','email'],price:['startingpriceusdmonth','price','monthlyprice'],freePlan:['hasfreeplan'],freeTrial:['hasfreetrial'],features:['keyfeatures','features'],category:['category','primarycategory'],categories:['categories','categorylist'],brand:['brand','brandname'],sku:['sku','productsku'],salePrice:['saleprice','discountprice'],currency:['currency'],quantity:['quantity','stock','stockquantity'],videos:['videos','video','demovideo'],productUrl:['producturl','homepage','productwebsite'],variants:['variants','productvariants'],dimensions:['dimensions','productdimensions'],weight:['weight','productweight'],attributes:['attributes','productattributes'],tags:['tags','keywords'],shipping:['shipping','shippinginformation'],tax:['tax','taxinformation'],pricingModel:['pricingmodel','pricing'],socialLinkedIn:['linkedin','linkedinurl','linkedinprofile'],facebook:['facebook','facebookurl'],twitter:['twitter','twitterurl','xurl'],instagram:['instagram','instagramurl'],youtube:['youtube','youtubeurl'],github:['github','githuburl'],demoVideo:['demovideo','demourl'],audience:['targetaudience','audience'],markets:['markets','market'],platforms:['platforms','supportedplatforms'],buildStack:['buildstack','stack'],languages:['languages','programminglanguages'],metaTitle:['metatitle','seotitle'],metaDescription:['metadescription','seodescription']};
const norm=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
export const canonicalKeys=Object.keys(aliases);
export function mappingKey(field,recipe){
  if(typeof field.productKey==='string'&&/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(field.productKey))return field.productKey;
  const config=platformDefault(recipe);const mapped=config?.fieldIds?.[field.id]||config?.fields?.[field.target];if(mapped)return mapped;
  const name=norm(field.label),target=norm(String(field.target||'').replace(/^(id|name)=/,''));
  return Object.keys(aliases).find(key=>aliases[key].includes(name)||aliases[key].includes(target));
}
export function isVisibleField(field,values){return !field.visibleWhen||Object.is(values[field.visibleWhen.fieldId],field.visibleWhen.equals);}
export function mapProduct(recipe,product,overrides={}){
  const values={};const details=product?.details||{};const saved=details.recipeValues?.[recipe.id]||{};
  for(const field of recipe.fields||[]){
    if(field.type==='fixed')continue;
    const key=mappingKey(field,recipe);let v=key?details[key]:undefined;
    if(v===undefined)v=saved[field.id];
    if(v===undefined)v=field.defaultValue;
    if(v!==undefined){if(field.transform==='trim'&&typeof v==='string')v=v.trim();if(field.transform==='lowercase'&&typeof v==='string')v=v.toLowerCase();values[field.id]=structuredClone(v);}
  }
  for(const field of recipe.fields||[])if(Object.hasOwn(overrides,field.id))values[field.id]=structuredClone(overrides[field.id]);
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
