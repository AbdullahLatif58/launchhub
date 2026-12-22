'use client';

import React, { useMemo } from 'react';
import type { CanonicalFormMode, FormFieldSchema, MissingRequirementItem } from '../../../types/forms';
import { getSchemaForMode } from './form-schemas';
import { FormRenderer } from './FormRenderer';
import { MissingRequirementsPanel } from './MissingRequirementsPanel';
import type { PlatformOption } from './PlatformSelector';

export interface CanonicalProductFormProps {
  mode: CanonicalFormMode;
  values: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  additionalFields?: FormFieldSchema[];
  platforms?: PlatformOption[];
  missingRequirements?: MissingRequirementItem[];
  submitLabel?: string;
  onSubmit?: () => void;
  submitting?: boolean;
  disabled?: boolean;
  headerActions?: React.ReactNode;
  footerActions?: React.ReactNode;
  showTitle?: boolean;
}

const MODE_TITLES: Record<CanonicalFormMode, string> = {
  product_create: 'Create Product',
  product_edit: 'Edit Product',
  platform_submit: 'Platform Submission',
  campaign_create: 'Create Campaign',
  extension_execute: 'Extension Execution',
  product_review: 'Product Review',
  use_case_create: 'Create Use Case',
  use_case_edit: 'Edit Use Case',
};

export function CanonicalProductForm({
  mode,
  values,
  onChange,
  additionalFields = [],
  platforms = [],
  missingRequirements = [],
  submitLabel,
  onSubmit,
  submitting = false,
  disabled = false,
  headerActions,
  footerActions,
  showTitle = true,
}: CanonicalProductFormProps) {
  const schema = useMemo(() => {
    const base=getSchemaForMode(mode);
    if(mode==='use_case_create'||mode==='use_case_edit')return base;
    const keys=new Set(base.map(field=>field.key));
    return [...base,...additionalFields.filter(field=>!keys.has(field.key))];
  }, [additionalFields,mode]);
  const isReview = mode === 'product_review';

  const handleFieldChange = (key: string, value: unknown) => {
    const next = { ...values, [key]: value };
    if (key === 'longDescription' || key === 'shortDescription') {
      next.description = next.longDescription || next.shortDescription || next.description || '';
    }
    onChange(next);
  };

  const handlePatchMissing = (fieldKey: string, value: string) => {
    if (fieldKey.startsWith('platformFields.')) {
      const subKey = fieldKey.slice(15);
      const pf = { ...((values.platformFields as Record<string, unknown>) || {}), [subKey]: value };
      onChange({ ...values, platformFields: pf });
      return;
    }
    handleFieldChange(fieldKey, value);
  };

  const hasErrors = missingRequirements.some((m) => m.severity === 'error');

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!hasErrors) onSubmit?.();
      }}
      className="space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {showTitle&&<div>
          <h2 className="text-lg font-semibold text-slate-900">{MODE_TITLES[mode]}</h2>
          <p className="text-xs text-slate-500">{mode.startsWith('use_case')?'Describe the reusable workflow and its expected inputs.':'Save product details once and reuse them across platform submissions.'}</p>
        </div>}
        {headerActions}
      </div>

      <FormRenderer
        schema={schema}
        values={values}
        onChange={handleFieldChange}
        platforms={platforms}
        disabled={disabled || isReview}
      />

      {platforms.length > 0 && Array.isArray(values.platforms) && values.platforms.length > 0 && (
        <MissingRequirementsPanel
          missing={missingRequirements}
          values={values}
          onPatchField={handlePatchMissing}
        />
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        {footerActions}
        {onSubmit && !isReview && (
          <button
            type="submit"
            disabled={submitting || disabled || (Array.isArray(values.platforms) && values.platforms.length > 0 && hasErrors)}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Saving...' : submitLabel || MODE_TITLES[mode]}
          </button>
        )}
      </div>
    </form>
  );
}
