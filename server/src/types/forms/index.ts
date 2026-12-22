export type CanonicalFormMode =
  | 'product_create'
  | 'product_edit'
  | 'platform_submit'
  | 'campaign_create'
  | 'extension_execute'
  | 'product_review'
  | 'use_case_create'
  | 'use_case_edit';

export interface FormOption {
  label: string;
  value: string;
  group?: string;
  code?: string;
}

export interface MissingRequirementItem {
  platformId: string;
  platformName: string;
  fieldKey: string;
  label: string;
  reason: string;
  severity: 'error' | 'warning';
  platformIds?: string[];
  platformNames?: string[];
  reasons?: string[];
  ruleType:
    | 'required_field'
    | 'category'
    | 'tags'
    | 'language'
    | 'technology'
    | 'image'
    | 'description_length'
    | 'login_mechanism'
    | 'account'
    | 'platform_field'
    | 'format';
}

export interface FormFieldSchema {
  key: string;
  label: string;
  component:
    | 'text'
    | 'textarea'
    | 'url'
    | 'email'
    | 'number'
    | 'select'
    | 'category'
    | 'multiselect'
    | 'tags'
    | 'language'
    | 'technology'
    | 'platform_type'
    | 'platform'
    | 'login_mechanism'
    | 'repeater'
    | 'checkbox'
    | 'file'
    | 'requirement';
  section: string;
  required?: boolean;
  placeholder?: string;
  help?: string;
  multiple?: boolean;
  allowCustom?: boolean;
  searchable?: boolean;
  options?: FormOption[];
  maxItems?: number;
  minItems?: number;
  exactItems?: number;
  lowercase?: boolean;
  hashtag?: boolean;
  maxLength?: number;
  minLength?: number;
}
