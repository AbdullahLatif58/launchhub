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

export function mapCategoryForPlatform(recipe, field, value) {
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
  if (req?.categoryRules?.maxSelections && values.length > req.categoryRules.maxSelections) {
    return {
      errors: [`${field.label} allows at most ${req.categoryRules.maxSelections} category selection(s) on ${domain}.`],
    };
  }

  const choices = field.options || [];
  const mapped = [];
  for (const category of values) {
    const configured = configuredValue(domain, category);
    if (configured !== undefined) {
      const option = choices.find(
        (c) => normalized(c.value) === normalized(configured) || normalized(c.label) === normalized(configured),
      );
      if (choices.length && !option) {
        return { errors: [`${field.label} has no configured ${domain} option for “${category}”.`] };
      }
      mapped.push(option?.value ?? configured);
      continue;
    }
    const canonical = resolveCanonicalCategory(category);
    const direct = choices.find(
      (c) =>
        normalized(c.value) === normalized(category) ||
        normalized(c.label) === normalized(category) ||
        (canonical && (normalized(c.label) === normalized(canonical.label) || normalized(c.value) === normalized(canonical.value))),
    );
    if (choices.length && !direct) {
      return { errors: [`${field.label} does not support “${category}” on ${domain}. Add a category mapping for this platform.`] };
    }
    mapped.push(direct?.value ?? category);
  }
  const mappedValue = Array.isArray(value)
    ? mapped
    : field.type === 'list' || field.widget === 'multiselect' || field.multiple
      ? [mapped[0]]
      : mapped[0];
  return { value: mappedValue, errors: [] };
}
