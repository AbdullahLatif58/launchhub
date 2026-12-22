'use client';

import React from 'react';
import type { FormFieldSchema } from '../../../types/forms';
import { TextField } from './TextField';
import { TextAreaField } from './TextAreaField';
import { CategorySelector } from './CategorySelector';
import { MultiSelectField } from './MultiSelectField';
import { TagInput } from './TagInput';
import { LanguageSelector } from './LanguageSelector';
import { TechnologySelector } from './TechnologySelector';
import { PlatformTypeSelector } from './PlatformTypeSelector';
import { PlatformSelector, type PlatformOption } from './PlatformSelector';
import { LoginMechanismSelector } from './LoginMechanismSelector';
import { RepeaterField } from './RepeaterField';
import { AssetField } from './AssetField';

export interface FormRendererProps {
  schema: FormFieldSchema[];
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  platforms?: PlatformOption[];
  disabled?: boolean;
  tagConstraints?: {
    minTags?: number;
    maxTags?: number;
    exactTags?: number;
    lowercase?: boolean;
    hashtag?: boolean;
    maxLength?: number;
  };
}

export function FormRenderer({
  schema,
  values,
  onChange,
  platforms = [],
  disabled = false,
  tagConstraints,
}: FormRendererProps) {
  const sections = Array.from(new Set(schema.map((f) => f.section)));

  const renderField = (field: FormFieldSchema) => {
    const val = values[field.key];
    switch (field.component) {
      case 'login_mechanism':
        return (
          <LoginMechanismSelector
            key={field.key}
            id={field.key}
            label={field.label}
            value={String(val ?? 'existing_browser_session')}
            onChange={(next) => onChange(field.key, next)}
            required={field.required}
            disabled={disabled}
          />
        );
      case 'text':
      case 'url':
      case 'email':
      case 'number':
        return (
          <TextField
            key={field.key}
            id={field.key}
            label={field.label}
            type={field.component}
            value={String(val ?? '')}
            onChange={(next) => onChange(field.key, next)}
            placeholder={field.placeholder}
            help={field.help}
            required={field.required}
            disabled={disabled}
          />
        );
      case 'select':
        return (
          <label key={field.key} htmlFor={field.key} className="block text-sm font-medium text-slate-800">
            {field.label}
            {field.required && <span className="ml-1 text-red-600">*</span>}
            <select
              id={field.key}
              className="control mt-1"
              value={String(val ?? '')}
              onChange={(event) => onChange(field.key, event.target.value)}
              required={field.required}
              disabled={disabled}
            >
              <option value="">{field.placeholder || `Select ${field.label.toLowerCase()}`}</option>
              {(field.options || []).map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            {field.help && <span className="mt-1 block text-xs font-normal text-slate-500">{field.help}</span>}
          </label>
        );
      case 'textarea':
        return (
          <TextAreaField
            key={field.key}
            id={field.key}
            label={field.label}
            value={String(val ?? '')}
            onChange={(next) => onChange(field.key, next)}
            placeholder={field.placeholder}
            help={field.help}
            required={field.required}
            disabled={disabled}
            minLength={field.minLength}
            maxLength={field.maxLength}
          />
        );
      case 'category':
        return (
          <CategorySelector
            key={field.key}
            id={field.key}
            label={field.label}
            value={(val as string | string[]) ?? (field.multiple ? [] : '')}
            onChange={(next) => onChange(field.key, next)}
            multiple={field.multiple}
            maxSelections={field.maxItems}
            required={field.required}
            disabled={disabled}
            help={field.help}
          />
        );
      case 'tags':
        return (
          <TagInput
            key={field.key}
            id={field.key}
            label={field.label}
            value={Array.isArray(val) ? (val as string[]) : []}
            onChange={(next) => onChange(field.key, next)}
            minTags={tagConstraints?.minTags ?? field.minItems}
            maxTags={tagConstraints?.maxTags ?? field.maxItems}
            exactTags={tagConstraints?.exactTags ?? field.exactItems}
            lowercase={tagConstraints?.lowercase ?? field.lowercase}
            hashtag={tagConstraints?.hashtag ?? field.hashtag}
            maxLength={tagConstraints?.maxLength ?? field.maxLength}
            required={field.required}
            disabled={disabled}
            help={field.help}
          />
        );
      case 'language':
        return (
          <LanguageSelector
            key={field.key}
            id={field.key}
            label={field.label}
            value={Array.isArray(val) ? (val as string[]) : []}
            onChange={(next) => onChange(field.key, next)}
            required={field.required}
            disabled={disabled}
            help={field.help}
          />
        );
      case 'technology':
        return (
          <TechnologySelector
            key={field.key}
            id={field.key}
            label={field.label}
            groupFilter={
              field.key === 'frameworks'
                ? 'frameworks'
                : field.key === 'libraries'
                  ? 'libraries'
                  : field.key === 'databases'
                    ? 'databases'
                    : field.key === 'hosting'
                      ? 'hosting'
                      : undefined
            }
            value={Array.isArray(val) ? (val as string[]) : []}
            onChange={(next) => onChange(field.key, next)}
            required={field.required}
            disabled={disabled}
            help={field.help}
          />
        );
      case 'platform_type':
        return (
          <PlatformTypeSelector
            key={field.key}
            id={field.key}
            label={field.label}
            value={Array.isArray(val) ? (val as string[]) : []}
            onChange={(next) => onChange(field.key, next)}
            required={field.required}
            disabled={disabled}
            help={field.help}
          />
        );
      case 'platform':
        return (
          <PlatformSelector
            key={field.key}
            label={field.label}
            platforms={platforms}
            value={Array.isArray(val) ? (val as string[]) : []}
            onChange={(next) => onChange(field.key, next)}
            disabled={disabled}
            help={field.help}
          />
        );
      case 'multiselect':
        return (
          <MultiSelectField
            key={field.key}
            id={field.key}
            label={field.label}
            options={field.options || []}
            value={Array.isArray(val) ? (val as string[]) : []}
            onChange={(next) => onChange(field.key, next)}
            multiple={field.multiple ?? true}
            allowCustom={field.allowCustom}
            searchable={field.searchable}
            maxSelections={field.maxItems}
            placeholder={field.placeholder}
            required={field.required}
            disabled={disabled}
            help={field.help}
          />
        );
      case 'repeater':
        return (
          <RepeaterField
            key={field.key}
            id={field.key}
            label={field.label}
            values={Array.isArray(val) ? (val as string[]) : []}
            onChange={(next) => onChange(field.key, next)}
            placeholder={field.placeholder}
            help={field.help}
            maxItems={field.maxItems}
            disabled={disabled}
          />
        );
      case 'file':
        return (
          <AssetField
            key={field.key}
            id={field.key}
            label={field.label}
            value={val}
            multiple={field.multiple}
            disabled={disabled}
            help={field.help}
            onChange={(next) => onChange(field.key, next)}
          />
        );
      case 'checkbox':
        return (
          <label key={field.key} className="flex items-center gap-2 text-sm text-slate-800">
            <input
              type="checkbox"
              checked={Boolean(val)}
              disabled={disabled}
              onChange={(e) => onChange(field.key, e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            <span>{field.label}</span>
          </label>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6">
      {sections.map((section) => {
        const items = schema.filter((f) => f.section === section);
        return (
          <section key={section} className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h3 className="mb-4 border-b border-slate-100 pb-2 text-sm font-semibold uppercase tracking-wide text-slate-600">
              {section}
            </h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {items.map((field) => {
                const fullWidth = [
                  'login_mechanism',
                  'textarea',
                  'platform',
                  'category',
                  'tags',
                  'language',
                  'technology',
                  'platform_type',
                  'repeater',
                  'file',
                ].includes(field.component);
                return (
                  <div key={field.key} className={fullWidth ? 'md:col-span-2' : ''}>
                    {renderField(field)}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
