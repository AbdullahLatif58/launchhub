'use client';

import React from 'react';
import { CANONICAL_CATEGORIES } from '../../../config/categories/index.mjs';
import { MultiSelectField } from './MultiSelectField';

export interface CategorySelectorProps {
  id?: string;
  label?: string;
  value: string | string[];
  onChange: (value: string | string[]) => void;
  multiple?: boolean;
  maxSelections?: number;
  required?: boolean;
  disabled?: boolean;
  help?: string;
}

const CATEGORY_GROUPS = [
  { key: 'technology', label: 'Technology & Software Categories' },
  { key: 'broad', label: 'Broader Product Categories' },
];

export function CategorySelector({
  id = 'category-selector',
  label = 'Category',
  value,
  onChange,
  multiple = false,
  maxSelections,
  required,
  disabled,
  help = 'Canonical internal categories are mapped automatically to each selected platform.',
}: CategorySelectorProps) {
  const arr = Array.isArray(value) ? value : value ? [value] : [];
  return (
    <MultiSelectField
      id={id}
      label={label}
      options={CANONICAL_CATEGORIES}
      groups={CATEGORY_GROUPS}
      value={arr}
      onChange={(next) => onChange(multiple ? next : next[0] || '')}
      multiple={multiple}
      maxSelections={maxSelections}
      placeholder="Search categories (e.g. AI and Machine Learning, SaaS, FinTech)..."
      help={help}
      required={required}
      disabled={disabled}
    />
  );
}
