import type { CanonicalFormMode, FormFieldSchema } from '../../../types/forms';
import { CANONICAL_PRODUCT_FORM_FIELDS } from '../../../config/product-fields/index.mjs';

export const PRODUCT_FORM_SCHEMA: FormFieldSchema[] = CANONICAL_PRODUCT_FORM_FIELDS as FormFieldSchema[];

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
