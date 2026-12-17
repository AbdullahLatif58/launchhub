'use client';

import React from 'react';
import { CANONICAL_PLATFORM_TYPES } from '../../../config/platform-types/index.mjs';
import { MultiSelectField } from './MultiSelectField';

export interface PlatformTypeSelectorProps {
  id?: string;
  label?: string;
  value: string[];
  onChange: (value: string[]) => void;
  required?: boolean;
  disabled?: boolean;
  help?: string;
}

export function PlatformTypeSelector({
  id = 'platform-type-selector',
  label = 'Platform Types',
  value,
  onChange,
  required,
  disabled,
  help = 'Select the runtime/delivery targets (separate from submission directory names).',
}: PlatformTypeSelectorProps) {
  return (
    <MultiSelectField
      id={id}
      label={label}
      options={CANONICAL_PLATFORM_TYPES}
      value={value}
      onChange={onChange}
      multiple
      allowCustom
      placeholder="Search platform types (e.g. Web, iOS App, Chrome Extension, API)..."
      help={help}
      required={required}
      disabled={disabled}
    />
  );
}
