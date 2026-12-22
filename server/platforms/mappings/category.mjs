import { resolveCanonicalCategory } from '../../src/config/categories/index.mjs';
import { getPlatformRequirementByOrigin } from '../../src/config/platform-requirements/index.mjs';

// Values are per-site because submission directories use different taxonomies.
// Keep additions here or beside the affected platform adapter; never mutate the
// product record to fit a destination's category labels.
export const platformCategoryMappings = {
  'aipulse.fyi': {},
  'curateclick.com': {
    ai_machine_learning: 'AI Chat & Agents',
    'AI & Machine Learning': 'AI Chat & Agents',
    developer_tools: 'Developer Tools & APIs',
    'Developer Tools': 'Developer Tools & APIs',
    marketing_tools: 'Marketing & SEO',
    Marketing: 'Marketing & SEO',
    productivity: 'Productivity & Writing',
    Productivity: 'Productivity & Writing',
  },
  'findasaas.com': {
    ai_machine_learning: 'AI Chatbots',
    'AI & Machine Learning': 'AI Chatbots',
    developer_tools: 'Developer Tools',
    'Developer Tools': 'Developer Tools',
    marketing_tools: 'Marketing automation platforms',
    Marketing: 'Marketing automation platforms',
    analytics: 'Business intelligence software',
    business_analytics: 'Business intelligence software',
    Analytics: 'Business intelligence software',
    e_commerce: 'Ecommerce platforms',
    'E-commerce': 'Ecommerce platforms',
  },
  'noonlaunch.com': {
    ai_machine_learning: 'AI',
    'AI & Machine Learning': 'AI',
    developer_tools: 'Developer Tools',
    'Developer Tools': 'Developer Tools',
    marketing_tools: 'Marketing',
    Marketing: 'Marketing',
    productivity: 'Productivity',
    Productivity: 'Productivity',
  },
  'trylaunch.ai': {
    ai_machine_learning: 'AI Agents',
    'AI & Machine Learning': 'AI Agents',
    developer_tools: 'Engineering & Development',
    'Developer Tools': 'Engineering & Development',
    marketing_tools: 'Marketing & Sales',
    Marketing: 'Marketing & Sales',
    design_tools: 'Design & Creative',
    Design: 'Design & Creative',
    productivity: 'Productivity',
    Productivity: 'Productivity',
    analytics: 'Data analysis tools',
    Analytics: 'Data analysis tools',
    e_commerce: 'Ecommerce',
    'E-commerce': 'Ecommerce',
  },
  'openhunts.com': {
    ai_machine_learning: 'Artificial Intelligence',
    'AI & Machine Learning': 'Artificial Intelligence',
    developer_tools: 'Developer Tools',
    'Developer Tools': 'Developer Tools',
    marketing_tools: 'Marketing Tools',
    Marketing: 'Marketing Tools',
    design_tools: 'Design Tools',
    Design: 'Design Tools',
    productivity: 'Productivity',
    Productivity: 'Productivity',
    business_analytics: 'Business Analytics',
    analytics: 'Business Analytics',
    Analytics: 'Business Analytics',
    e_commerce: 'E-commerce',
    'E-commerce': 'E-commerce',
    education_technology: 'Education Tech',
    Education: 'Education Tech',
    finance_fintech: 'Finance & FinTech',
    Finance: 'Finance & FinTech',
    health_technology: 'Health Tech',
    Health: 'Health Tech',
  },
  'tinystartups.com': {
    ai_machine_learning: 'AI & ML',
    'AI & Machine Learning': 'AI & ML',
    developer_tools: 'Developer Tools',
    'Developer Tools': 'Developer Tools',
    marketing_tools: 'Marketing',
    Marketing: 'Marketing',
    design_tools: 'Design',
    Design: 'Design',
    productivity: 'Productivity',
    Productivity: 'Productivity',
    analytics: 'Analytics',
    Analytics: 'Analytics',
    e_commerce: 'E-Commerce',
    'E-commerce': 'E-Commerce',
    education_technology: 'Education',
    Education: 'Education',
    finance_fintech: 'Finance',
    Finance: 'Finance',
    health_technology: 'Health',
    Health: 'Health',
  },
};

const normalized = (value) =>
  String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ');

function configuredValue(domain, value) {
  const canonical = resolveCanonicalCategory(value);
  const req = getPlatformRequirementByOrigin(domain);
  if (canonical && req?.categoryRules?.mappings?.[canonical.value]) {
    return req.categoryRules.mappings[canonical.value].label;
  }
  const entries = platformCategoryMappings[domain] || {};
  const candidates = [value, canonical?.value, canonical?.label].filter(Boolean);
  for (const candidate of candidates) {
    const key = Object.keys(entries).find((k) => normalized(k) === normalized(candidate));
    if (key !== undefined) return entries[key];
  }
  return undefined;
}

const normalizedOptions = (field) => field.options || [];

function categoryCandidate(domain, field, value) {
  const choices = normalizedOptions(field);
  const requirement = getPlatformRequirementByOrigin(domain);
  const canonical = resolveCanonicalCategory(value);
  const directOption = choices.find(
    choice => normalized(choice.value) === normalized(value) || normalized(choice.label) === normalized(value),
  );
  const supported = requirement?.categoryRules?.supportedCategories;
  if (Array.isArray(supported) && supported.length) {
    const recognized = [value, canonical?.value, canonical?.label].filter(Boolean)
      .some(candidate => supported.some(item => normalized(item) === normalized(candidate)));
    if (!recognized && !directOption) return null;
  }
  const configured = configuredValue(domain, value);
  if (configured !== undefined) {
    const option = choices.find(
      (choice) => normalized(choice.value) === normalized(configured) || normalized(choice.label) === normalized(configured),
    );
    if (choices.length && !option) return null;
    return { category: value, value: option?.value ?? configured, label: option?.label ?? configured };
  }
  const direct = choices.find(
    (choice) =>
      normalized(choice.value) === normalized(value) ||
      normalized(choice.label) === normalized(value) ||
      (canonical && (normalized(choice.label) === normalized(canonical.label) || normalized(choice.value) === normalized(canonical.value))),
  );
  if (choices.length && !direct) return null;
  return { category: value, value: direct?.value ?? value, label: direct?.label ?? direct?.value ?? value };
}

/**
 * Map canonical categories to a platform taxonomy without editing the source
 * product. `preference` is a platform field value selected by the user.
 */
export function mapCategoryForPlatform(recipe, field, value, preference) {
  if (value === undefined || value === null || value === '') return { value, errors: [] };
  let domain = '';
  try {
    domain = new URL(recipe.origin || recipe.startUrl).hostname.replace(/^www\./, '');
  } catch {}
  const values = Array.isArray(value) ? value : [value];
  if (!values.every((v) => typeof v === 'string')) {
    return { errors: [`${field.label} must contain category names.`] };
  }
  const req = getPlatformRequirementByOrigin(domain);
  const configuredLimit = req?.categoryRules?.maxSelections;
  const fieldLimit = Number.isInteger(field.maxItems) && field.maxItems > 0 ? field.maxItems : undefined;
  const limit = Math.min(configuredLimit || Infinity, fieldLimit || Infinity);
  const candidates = [];
  const unsupported = [];
  for (const category of values) {
    const candidate = categoryCandidate(domain, field, category);
    if (!candidate) unsupported.push(category);
    else if (!candidates.some((item) => normalized(item.value) === normalized(candidate.value))) candidates.push(candidate);
  }

  if (!candidates.length) {
    const details = unsupported.length ? ` Unsupported: ${unsupported.map((item) => `“${item}”`).join(', ')}.` : '';
    return { errors: [`${field.label} has no supported category mapping on ${domain}.${details}`], choices: [] };
  }

  const preferredValues = preference === undefined || preference === null || preference === ''
    ? []
    : Array.isArray(preference) ? preference : [preference];
  let selected;
  if (preferredValues.length) {
    selected = [];
    for (const preferred of preferredValues) {
      const candidate = candidates.find((item) => normalized(item.value) === normalized(preferred));
      if (!candidate) {
        return {
          errors: [`Choose a supported ${field.label.toLowerCase()} value for ${domain}.`],
          choices: candidates,
          selectionRequired: candidates.length > limit,
        };
      }
      if (!selected.some((item) => normalized(item.value) === normalized(candidate.value))) selected.push(candidate);
    }
    if (selected.length > limit) {
      return { errors: [`${field.label} allows at most ${limit} selection(s) on ${domain}.`], choices: candidates, selectionRequired: true };
    }
  } else if (candidates.length > limit) {
    return {
      errors: [`Choose a ${field.label.toLowerCase()} for ${domain}; the product has multiple supported choices.`],
      choices: candidates,
      selectionRequired: true,
    };
  } else selected = candidates;

  const selectedValues = selected.map((item) => item.value);
  const multi = field.type === 'list' || field.widget === 'multiselect' || field.multiple === true;
  return {
    value: multi ? selectedValues : selectedValues[0],
    errors: [],
    choices: candidates,
    unsupported,
    selectionRequired: false,
  };
}
