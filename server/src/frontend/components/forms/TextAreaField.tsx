'use client';

import React from 'react';
import { useRepeaterKeyboard } from '../../hooks/useRepeaterKeyboard';

export interface TextAreaFieldProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
  help?: string;
  required?: boolean;
  disabled?: boolean;
  minLength?: number;
  maxLength?: number;
  onConfirm?: () => void;
}

export function TextAreaField({
  id,
  label,
  value,
  onChange,
  rows = 4,
  placeholder,
  help,
  required,
  disabled,
  minLength,
  maxLength,
  onConfirm,
}: TextAreaFieldProps) {
  const onKeyDown = useRepeaterKeyboard({ onConfirm });
  const len = (value || '').length;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="block text-sm font-medium text-slate-800">
          {label}
          {required && <span className="ml-1 text-red-600">*</span>}
        </label>
        {(minLength || maxLength) && (
          <span className="text-xs text-slate-400">
            {len}
            {maxLength ? ` / ${maxLength}` : minLength ? ` (min ${minLength})` : ''}
          </span>
        )}
      </div>
      <textarea
        id={id}
        rows={rows}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        disabled={disabled}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-50"
      />
      {help && <p className="text-xs text-slate-500">{help}</p>}
    </div>
  );
}
