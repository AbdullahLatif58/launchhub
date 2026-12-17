export const CANONICAL_CATEGORIES = [
  // Core technology & product categories
  { label: 'AI and Machine Learning', value: 'ai_machine_learning', group: 'technology', aliases: ['AI & Machine Learning', 'AI & ML', 'Artificial Intelligence', 'AI Tools'] },
  { label: 'Analytics', value: 'analytics', group: 'technology', aliases: ['Data analysis tools'] },
  { label: 'APIs and Integrations', value: 'apis_integrations', group: 'technology', aliases: ['APIs', 'Integrations'] },
  { label: 'AR/VR', value: 'ar_vr', group: 'technology', aliases: ['AR', 'VR', 'Augmented Reality', 'Virtual Reality'] },
  { label: 'Blockchain and Crypto', value: 'blockchain_crypto', group: 'technology', aliases: ['Blockchain', 'Crypto'] },
  { label: 'Business Analytics', value: 'business_analytics', group: 'technology', aliases: ['Business intelligence software'] },
  { label: 'CMS and No-Code', value: 'cms_no_code', group: 'technology', aliases: ['CMS', 'No-Code'] },
  { label: 'Databases', value: 'databases', group: 'technology', aliases: ['Database'] },
  { label: 'Design Tools', value: 'design_tools', group: 'technology', aliases: ['Design', 'Design & Creative'] },
  { label: 'Developer Tools', value: 'developer_tools', group: 'technology', aliases: ['Developer Tools & APIs', 'Engineering & Development', 'DevTools'] },
  { label: 'DevOps and Cloud', value: 'devops_cloud', group: 'technology', aliases: ['DevOps', 'Cloud'] },
  { label: 'E-commerce', value: 'e_commerce', group: 'technology', aliases: ['E-Commerce', 'Ecommerce', 'Ecommerce platforms'] },
  { label: 'Education Technology', value: 'education_technology', group: 'technology', aliases: ['EdTech', 'Education Tech', 'Education'] },
  { label: 'Finance and FinTech', value: 'finance_fintech', group: 'technology', aliases: ['Finance', 'FinTech', 'Finance & FinTech'] },
  { label: 'Gaming Technology', value: 'gaming_technology', group: 'technology', aliases: ['Gaming', 'Games'] },
  { label: 'Graphics and Illustration', value: 'graphics_illustration', group: 'technology', aliases: ['Graphics', 'Illustration'] },
  { label: 'Green Technology', value: 'green_technology', group: 'technology', aliases: ['CleanTech', 'Sustainability'] },
  { label: 'Hardware', value: 'hardware', group: 'technology', aliases: [] },
  { label: 'Health Technology', value: 'health_technology', group: 'technology', aliases: ['HealthTech', 'Health Tech', 'Health'] },
  { label: 'Internet of Things', value: 'internet_of_things', group: 'technology', aliases: ['IoT'] },
  { label: 'Machine Learning', value: 'machine_learning', group: 'technology', aliases: ['ML'] },
  { label: 'Marketing Tools', value: 'marketing_tools', group: 'technology', aliases: ['Marketing', 'Marketing & SEO', 'Marketing & Sales', 'Marketing automation platforms'] },
  { label: 'Mobile Development', value: 'mobile_development', group: 'technology', aliases: ['Mobile Apps', 'Mobile'] },
  { label: 'Natural Language Processing', value: 'natural_language_processing', group: 'technology', aliases: ['NLP'] },
  { label: 'Open Source', value: 'open_source', group: 'technology', aliases: ['OSS'] },
  { label: 'Platforms', value: 'platforms', group: 'technology', aliases: ['Platform'] },
  { label: 'Productivity', value: 'productivity', group: 'technology', aliases: ['Productivity & Writing'] },
  { label: 'Prototyping', value: 'prototyping', group: 'technology', aliases: ['Wireframing'] },
  { label: 'Robotics', value: 'robotics', group: 'technology', aliases: [] },
  { label: 'SaaS', value: 'saas', group: 'technology', aliases: ['Software as a Service'] },
  { label: 'Sales Tools', value: 'sales_tools', group: 'technology', aliases: ['Sales', 'CRM'] },
  { label: 'Security', value: 'security', group: 'technology', aliases: ['Cybersecurity'] },
  { label: 'Serverless', value: 'serverless', group: 'technology', aliases: [] },
  { label: 'Testing and QA', value: 'testing_qa', group: 'technology', aliases: ['QA', 'Testing'] },
  { label: 'UI/UX', value: 'ui_ux', group: 'technology', aliases: ['UI', 'UX'] },
  { label: 'Voice AI Tools', value: 'voice_ai_tools', group: 'technology', aliases: ['Voice AI'] },
  { label: 'No-Code Platforms', value: 'no_code_platforms', group: 'technology', aliases: ['No-Code', 'Low-Code'] },
  { label: 'Web3', value: 'web3', group: 'technology', aliases: ['Decentralized'] },
  { label: 'Physical Products', value: 'physical_products', group: 'broad', aliases: ['Physical'] },
  { label: 'Other', value: 'other', group: 'broad', aliases: [] },

  // Broader product categories
  { label: 'Business and Finance', value: 'business_finance', group: 'broad', aliases: ['Business'] },
  { label: 'Consumer and Lifestyle', value: 'consumer_lifestyle', group: 'broad', aliases: ['Lifestyle'] },
  { label: 'Entertainment and Creativity', value: 'entertainment_creativity', group: 'broad', aliases: ['Entertainment', 'Creativity'] },
  { label: 'Professional Services', value: 'professional_services', group: 'broad', aliases: ['Services'] },
  { label: 'Travel', value: 'travel', group: 'broad', aliases: [] },
  { label: 'Social and Community', value: 'social_community', group: 'broad', aliases: ['Social', 'Community'] },
  { label: 'Health and Wellness', value: 'health_wellness', group: 'broad', aliases: ['Wellness'] },
  { label: 'Home and Living', value: 'home_living', group: 'broad', aliases: ['Home'] },
  { label: 'Education and Learning', value: 'education_learning', group: 'broad', aliases: ['Learning'] },
  { label: 'Retail', value: 'retail', group: 'broad', aliases: [] },
  { label: 'Logistics and Delivery', value: 'logistics_delivery', group: 'broad', aliases: ['Logistics', 'Delivery'] },
];

export const CATEGORY_BY_VALUE = new Map(CANONICAL_CATEGORIES.map((c) => [c.value, c]));

const norm = (v) => String(v ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

export function resolveCanonicalCategory(input) {
  const key = norm(input);
  if (!key) return null;
  for (const cat of CANONICAL_CATEGORIES) {
    if (norm(cat.value) === key || norm(cat.label) === key) return cat;
    if (cat.aliases?.some((a) => norm(a) === key)) return cat;
  }
  return null;
}
