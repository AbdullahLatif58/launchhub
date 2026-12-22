import { resolveCanonicalCategory } from '../../src/config/categories/index.mjs';
import { getPlatformRequirementByOrigin } from '../../src/config/platform-requirements/index.mjs';
import { mapCategoryForPlatform } from '../mappings/category.mjs';
import { mappingKey } from '../../workspace/fields.mjs';

const normalizeIdentity=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const commonIdentity={appname:'name',productname:'name',toolname:'name',startupname:'name',producttitle:'name',apptitle:'name',tooltitle:'name',title:'name',websiteurl:'website',homepage:'website',homepageurl:'website',producturl:'website',productwebsite:'website',webaddress:'website',about:'description',aboutproduct:'description',longdescription:'description',shortdescription:'description',contactemail:'email',youremail:'email',primarycategory:'category',categories:'category',keywords:'tags',icon:'logo',iconimage:'logo',coverimage:'cover'};
function canonicalIdentity(recipe,key){
  if(String(key).startsWith('account:')||key==='googleAccount')return 'googleAccount';
  const raw=String(key).replace(/^platformFields\./,'');
  const field=(recipe.fields||[]).find(item=>item.id===raw||normalizeIdentity(item.label)===normalizeIdentity(raw)||item.productKey===raw);
  if(field)return mappingKey(field,recipe)||commonIdentity[normalizeIdentity(field.label)]||field.id;
  return commonIdentity[normalizeIdentity(raw)]||raw;
}

export function normalizeTagsForPlatform(tags, tagRules = {}) {
  const list = Array.isArray(tags)
    ? tags
    : typeof tags === 'string'
      ? tags.split(',').map((t) => t.trim()).filter(Boolean)
      : [];
  const deduped = [];
  const seen = new Set();
  for (const raw of list) {
    let t = String(raw ?? '').trim();
    if (!t) continue;
    if (tagRules.lowercase) t = t.toLowerCase();
    if (tagRules.hashtag && !t.startsWith('#')) t = `#${t.replace(/^#+/, '')}`;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(t);
  }
  return deduped;
}

export function validateTagsForRules(tags, tagRules = {}, platformName = 'Platform') {
  const errors = [];
  const list = Array.isArray(tags) ? tags : [];
  if (typeof tagRules.exactTags === 'number' && list.length !== tagRules.exactTags) {
    errors.push(`${platformName} requires exactly ${tagRules.exactTags} tags (currently ${list.length}).`);
  } else {
    if (typeof tagRules.minTags === 'number' && list.length < tagRules.minTags) {
      errors.push(`${platformName} requires at least ${tagRules.minTags} tag(s) (currently ${list.length}).`);
    }
    if (typeof tagRules.maxTags === 'number' && list.length > tagRules.maxTags) {
      errors.push(`${platformName} allows at most ${tagRules.maxTags} tag(s) (currently ${list.length}).`);
    }
  }
  if (tagRules.lowercase) {
    const upper = list.filter((t) => t !== t.toLowerCase());
    if (upper.length) {
      errors.push(`${platformName} requires lowercase tags (${upper.join(', ')}).`);
    }
  }
  if (typeof tagRules.maxLength === 'number') {
    const tooLong = list.filter((t) => t.length > tagRules.maxLength);
    if (tooLong.length) {
      errors.push(`${platformName} tags must be at most ${tagRules.maxLength} characters.`);
    }
  }
  return errors;
}

export function analyzePlatformRequirements({
  product = {},
  recipes = [],
  accountIds = {},
  platformOverrides = {},
  requireAccounts = false,
  loginMechanism = '',
}) {
  const missingByIdentity = new Map();
  const perPlatform = {};
  const effectiveLogin = loginMechanism || product.loginMechanism || '';

  for (const recipe of recipes) {
    const platformId = recipe.id;
    const platformName = recipe.name || platformId;
    const req = getPlatformRequirementByOrigin(recipe.origin || recipe.startUrl);
    const platMissing = [];

    const addMissing = (fieldKey, label, reason, ruleType, severity = 'error') => {
      const item = { platformId, platformName, fieldKey, label, reason, ruleType, severity };
      platMissing.push(item);
      const identity=canonicalIdentity(recipe,fieldKey),existing=missingByIdentity.get(identity);
      if(existing){
        existing.platformIds=[...new Set([...existing.platformIds,platformId])];
        existing.platformNames=[...new Set([...existing.platformNames,platformName])];
        if(!existing.reasons.includes(reason))existing.reasons.push(reason);
      }else missingByIdentity.set(identity,{...item,fieldKey:identity,platformIds:[platformId],platformNames:[platformName],reasons:[reason]});
    };

    // 1. Required fields
    const requiredFields = req?.requiredFields || ['name', 'website'];
    for (const key of requiredFields) {
      if (key === 'category' || key === 'tags') continue;
      const val = key === 'description'
        ? (product.description || product.longDescription || product.shortDescription)
        : product[key];
      if (val === undefined || val === null || String(val).trim() === '') {
        addMissing(key, key, `${platformName} requires ${key}.`, 'required_field');
      }
    }

    // 2. Description length rules
    const desc = String(product.description || product.longDescription || product.shortDescription || '').trim();
    if (req?.descriptionRules) {
      if (req.descriptionRules.minLength && desc.length > 0 && desc.length < req.descriptionRules.minLength) {
        addMissing('description', 'Description', `${platformName} requires at least ${req.descriptionRules.minLength} characters (currently ${desc.length}).`, 'description_length');
      }
      if (req.descriptionRules.maxLength && desc.length > req.descriptionRules.maxLength) {
        addMissing('description', 'Description', `${platformName} allows at most ${req.descriptionRules.maxLength} characters (currently ${desc.length}).`, 'description_length');
      }
    }

    // 3. Category rules & mapping
    const rawCats = Array.isArray(product.categories) && product.categories.length
      ? product.categories
      : product.category
        ? (Array.isArray(product.category) ? product.category : [product.category])
        : [];
    let mappedCategory = null,categoryChoices=[],requiresCategorySelection=false;
    if (req?.categoryRules?.requiredCount && rawCats.length < req.categoryRules.requiredCount) {
      addMissing('category', 'Category', `${platformName} requires at least ${req.categoryRules.requiredCount} category.`, 'category');
    } else if (rawCats.length > 0) {
      const catField = (recipe.fields || []).find((f) => f.productKey === 'category' || /categor/i.test(`${f.id} ${f.label}`)) || { label: 'Category', options: [] };
      const mapped = mapCategoryForPlatform(recipe, catField, rawCats.length === 1 ? rawCats[0] : rawCats, platformOverrides?.[platformId]?.[catField.id]);
      categoryChoices=mapped.choices||[];
      requiresCategorySelection=mapped.selectionRequired===true;
      if (mapped.errors?.length) {
        addMissing('category', 'Category', mapped.errors[0], 'category');
      } else {
        mappedCategory = mapped.value;
      }
    }

    // 4. Tag rules
    const tagRules = req?.tagRules || {};
    const rawTags = Array.isArray(product.tags)
      ? product.tags
      : typeof product.tags === 'string'
        ? product.tags.split(',').map((t) => t.trim()).filter(Boolean)
        : [];
    const tagErrors = validateTagsForRules(rawTags, tagRules, platformName);
    for (const err of tagErrors) {
      addMissing('tags', 'Tags', err, 'tags');
    }
    const mappedTags = normalizeTagsForPlatform(rawTags, tagRules);

    // 5. Image rules
    if (req?.imageRules?.logoRequired && !product.logo) {
      addMissing('logo', 'Logo', `${platformName} requires a product logo.`, 'image');
    }
    if (req?.imageRules?.coverRequired && !product.cover) {
      addMissing('cover', 'Cover Image', `${platformName} requires a cover image.`, 'image');
    }

    // 6. Login mechanism & account rules
    if (req?.supportedLoginMechanisms?.length && effectiveLogin && !req.supportedLoginMechanisms.includes(effectiveLogin)) {
      addMissing('loginMechanism', 'Login Mechanism', `${platformName} does not support "${effectiveLogin}". Supported: ${req.supportedLoginMechanisms.join(', ')}.`, 'login_mechanism');
    }
    if (requireAccounts && recipe.signinRequired !== false && effectiveLogin !== 'no_login_required' && !(accountIds?.google||accountIds?.[platformId])) {
      addMissing('googleAccount', 'Google account email', 'Select a saved Google account email before execution.', 'account');
    }

    // 7. Website URL format check
    if (product.website) {
      try {
        const u = new URL(String(product.website));
        if (!['http:', 'https:'].includes(u.protocol)) {
          addMissing('website', 'Website URL', 'Website URL must use http or https.', 'format');
        }
      } catch {
        addMissing('website', 'Website URL', 'Website URL must be a valid URL (e.g. https://example.com).', 'format');
      }
    }

    // 8. Platform-specific recipe fields
    for (const field of recipe.fields || []) {
      if (!field.required || field.type === 'fixed') continue;
      const mappedKey=mappingKey(field,recipe);
      if(mappedKey==='category'||mappedKey==='categories'||mappedKey==='tags'||/^tag[1-9]\d*$/i.test(mappedKey||''))continue;
      if (field.productKey && product[field.productKey]) continue;
      const customVal = product.platformFields?.[field.id];
      if (customVal === undefined || customVal === null || String(customVal).trim() === '') {
        addMissing(`platformFields.${field.id}`, field.label || field.id, `${platformName} requires "${field.label || field.id}".`, 'platform_field');
      }
    }

    perPlatform[platformId] = {
      platformId,
      platformName,
      valid: platMissing.length === 0,
      mappedCategory,
      categoryChoices,
      requiresCategorySelection,
      mappedTags,
      missing: platMissing,
    };
  }

  return {
    valid: [...missingByIdentity.values()].filter((m) => m.severity === 'error').length === 0,
    missing: [...missingByIdentity.values()],
    perPlatform,
  };
}
