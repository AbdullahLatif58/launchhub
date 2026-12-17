'use client';

import React from 'react';
import { useRepeaterKeyboard } from '../../hooks/useRepeaterKeyboard';

export interface TextFieldProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'url' | 'email' | 'number';
  placeholder?: string;
  help?: string;
  required?: boolean;
  disabled?: boolean;
  onConfirm?: () => void;
}

export function TextField({
  id,
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  help,
  required,
  disabled,
  onConfirm,
}: TextFieldProps) {
  const onKeyDown = useRepeaterKeyboard({ onConfirm });
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        {label}
        {required && <span className="ml-1 text-red-600">*</span>}
      </label>
      <input
        id={id}
        type={type}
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
