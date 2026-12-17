import type { CanonicalFormMode, FormFieldSchema } from '../../../types/forms';

export const PRODUCT_FORM_SCHEMA: FormFieldSchema[] = [
  { key: 'name', label: 'Product Name', component: 'text', section: 'Core Identity', required: true, placeholder: 'LaunchHub' },
  { key: 'website', label: 'Website URL', component: 'url', section: 'Core Identity', required: true, placeholder: 'https://example.com' },
  { key: 'tagline', label: 'Tagline', component: 'text', section: 'Core Identity', placeholder: 'One-line value proposition' },
  { key: 'shortDescription', label: 'Short Description', component: 'textarea', section: 'Core Identity', maxLength: 300 },
  { key: 'longDescription', label: 'Long Description', component: 'textarea', section: 'Core Identity', minLength: 20, maxLength: 2500 },
  { key: 'email', label: 'Contact Email', component: 'email', section: 'Core Identity', placeholder: 'contact@example.com' },
  { key: 'category', label: 'Categories', component: 'category', section: 'Classification & Tags', multiple: true },
  { key: 'tags', label: 'Tags', component: 'tags', section: 'Classification & Tags' },
  { key: 'platformTypes', label: 'Platform Types', component: 'platform_type', section: 'Classification & Tags' },
  { key: 'pricingModel', label: 'Pricing Model', component: 'text', section: 'Pricing & Audience', placeholder: 'Free / Freemium / Paid' },
  { key: 'price', label: 'Price', component: 'text', section: 'Pricing & Audience', placeholder: '$19/mo' },
  { key: 'freePlan', label: 'Has free plan', component: 'checkbox', section: 'Pricing & Audience' },
  { key: 'freeTrial', label: 'Has free trial', component: 'checkbox', section: 'Pricing & Audience' },
  { key: 'targetUsers', label: 'Target Users', component: 'text', section: 'Pricing & Audience', placeholder: 'Founders, Indie Hackers, Product Teams' },
  { key: 'languages', label: 'Languages', component: 'language', section: 'Languages & Technology Stack' },
  { key: 'techStack', label: 'Technology Stack', component: 'technology', section: 'Languages & Technology Stack' },
  { key: 'frameworks', label: 'Frameworks', component: 'technology', section: 'Languages & Technology Stack' },
  { key: 'libraries', label: 'Libraries and Packages', component: 'technology', section: 'Languages & Technology Stack' },
  { key: 'databases', label: 'Databases', component: 'technology', section: 'Languages & Technology Stack' },
  { key: 'hosting', label: 'Hosting and Infrastructure', component: 'technology', section: 'Languages & Technology Stack' },
  { key: 'features', label: 'Features', component: 'repeater', section: 'Features & Use Cases', placeholder: 'Add key feature (F2)...' },
  { key: 'useCases', label: 'Use Cases', component: 'repeater', section: 'Features & Use Cases', placeholder: 'Add use case (F2)...' },
  { key: 'logo', label: 'Logo', component: 'file', section: 'Media & Social Links', help: 'Upload the product logo once for reuse.' },
  { key: 'cover', label: 'Cover Image', component: 'file', section: 'Media & Social Links' },
  { key: 'screenshots', label: 'Screenshots', component: 'file', section: 'Media & Social Links', multiple: true, help: 'Upload up to 20 screenshots.' },
  { key: 'videoUrl', label: 'Demo Video URL', component: 'url', section: 'Media & Social Links', placeholder: 'https://youtube.com/watch?v=...' },
  { key: 'demoVideo', label: 'Product Video URL', component: 'url', section: 'Media & Social Links' },
  { key: 'twitter', label: 'X / Twitter URL', component: 'url', section: 'Media & Social Links', placeholder: 'https://x.com/...' },
  { key: 'socialLinkedIn', label: 'LinkedIn URL', component: 'url', section: 'Media & Social Links', placeholder: 'https://linkedin.com/company/...' },
  { key: 'facebook', label: 'Facebook URL', component: 'url', section: 'Media & Social Links' },
  { key: 'instagram', label: 'Instagram URL', component: 'url', section: 'Media & Social Links' },
  { key: 'youtube', label: 'YouTube URL', component: 'url', section: 'Media & Social Links' },
  { key: 'github', label: 'GitHub URL', component: 'url', section: 'Media & Social Links', placeholder: 'https://github.com/...' },
  { key: 'metaTitle', label: 'SEO Meta Title', component: 'text', section: 'SEO Information' },
  { key: 'metaDescription', label: 'SEO Meta Description', component: 'textarea', section: 'SEO Information', maxLength: 160 },
];

export const USE_CASE_FORM_SCHEMA: FormFieldSchema[] = [
  { key: 'loginMechanism', label: 'Login Mechanism', component: 'login_mechanism', section: 'Authentication & Access', required: true },
  { key: 'name', label: 'Use-Case Name', component: 'text', section: 'Use-Case Overview', required: true, placeholder: 'Automated SaaS Directory Launch' },
  { key: 'description', label: 'Description', component: 'textarea', section: 'Use-Case Overview', required: true },
  { key: 'category', label: 'Category', component: 'category', section: 'Classification & Tags', required: true, multiple: true },
  { key: 'tags', label: 'Tags', component: 'tags', section: 'Classification & Tags' },
  { key: 'platformTypes', label: 'Platform Types', component: 'platform_type', section: 'Classification & Tags' },
  { key: 'platforms', label: 'Platforms', component: 'platform', section: 'Target Platforms' },
  { key: 'targetAudience', label: 'Target Audience', component: 'text', section: 'Audience & Problem', placeholder: 'SaaS founders, marketing teams' },
  { key: 'problemSolved', label: 'Problem Solved', component: 'textarea', section: 'Audience & Problem' },
  { key: 'features', label: 'Features', component: 'repeater', section: 'Capabilities & Stack', placeholder: 'Add feature (F2)...' },
  { key: 'languages', label: 'Languages', component: 'language', section: 'Capabilities & Stack' },
  { key: 'techStack', label: 'Technology Stack', component: 'technology', section: 'Capabilities & Stack' },
  { key: 'requiredInputs', label: 'Required Inputs', component: 'repeater', section: 'Workflow Inputs & Expectations', placeholder: 'Add required input (F2)...' },
  { key: 'optionalInputs', label: 'Optional Inputs', component: 'repeater', section: 'Workflow Inputs & Expectations', placeholder: 'Add optional input (F2)...' },
  { key: 'expectedWorkflow', label: 'Expected Workflow', component: 'textarea', section: 'Workflow Inputs & Expectations' },
];

export function getSchemaForMode(mode: CanonicalFormMode): FormFieldSchema[] {
  if (mode === 'use_case_create' || mode === 'use_case_edit') {
    return USE_CASE_FORM_SCHEMA;
  }
  return PRODUCT_FORM_SCHEMA;
}
