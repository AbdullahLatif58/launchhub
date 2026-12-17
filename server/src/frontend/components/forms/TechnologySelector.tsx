'use client';

import React from 'react';
import { CANONICAL_TECHNOLOGIES, TECHNOLOGY_GROUPS } from '../../../config/technologies/index.mjs';
import { MultiSelectField } from './MultiSelectField';

export interface TechnologySelectorProps {
  id?: string;
  label?: string;
  groupFilter?: 'languages' | 'frameworks' | 'libraries' | 'databases' | 'hosting';
  value: string[];
  onChange: (value: string[]) => void;
  required?: boolean;
  disabled?: boolean;
  help?: string;
}

export function TechnologySelector({
  id = 'technology-selector',
  label = 'Technology Stack',
  groupFilter,
  value,
  onChange,
  required,
  disabled,
  help = 'Search, select, or add custom technologies.',
}: TechnologySelectorProps) {
  const options = groupFilter
    ? CANONICAL_TECHNOLOGIES.filter((t) => t.group === groupFilter || t.value === 'other')
    : CANONICAL_TECHNOLOGIES;
  const groups = groupFilter
    ? TECHNOLOGY_GROUPS.filter((g) => g.key === groupFilter || g.key === 'other')
    : TECHNOLOGY_GROUPS;

  return (
    <MultiSelectField
      id={id}
      label={label}
      options={options}
      groups={groups}
      value={value}
      onChange={onChange}
      multiple
      allowCustom
      placeholder={`Search ${label.toLowerCase()}...`}
      help={help}
      required={required}
      disabled={disabled}
    />
  );
}
