'use client';

import React from 'react';
import { CANONICAL_LANGUAGES } from '../../../config/languages/index.mjs';
import { MultiSelectField } from './MultiSelectField';

export interface LanguageSelectorProps {
  id?: string;
  label?: string;
  value: string[];
  onChange: (value: string[]) => void;
  required?: boolean;
  disabled?: boolean;
  help?: string;
}

export function LanguageSelector({
  id = 'language-selector',
  label = 'Languages',
  value,
  onChange,
  required,
  disabled,
  help = 'Select supported product languages using standard ISO language codes.',
}: LanguageSelectorProps) {
  return (
    <MultiSelectField
      id={id}
      label={label}
      options={CANONICAL_LANGUAGES.map((l) => ({
        label: `${l.label} (${l.code})`,
        value: l.value,
      }))}
      value={value}
      onChange={onChange}
      multiple
      allowCustom
      placeholder="Search languages (e.g. English, Urdu, Arabic, Spanish)..."
      help={help}
      required={required}
      disabled={disabled}
    />
  );
}
