'use client';

import React from 'react';
import { LOGIN_MECHANISMS } from '../../../config/platform-requirements/index.mjs';

export interface LoginMechanismSelectorProps {
  id?: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
  setupHref?: string;
}

export function LoginMechanismSelector({
  id = 'login-mechanism',
  label = 'Login Mechanism',
  value,
  onChange,
  required,
  disabled,
  setupHref = '/platform-accounts',
}: LoginMechanismSelectorProps) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="block text-sm font-semibold text-slate-800">
          {label}
          {required && <span className="ml-1 text-red-600">*</span>}
        </label>
        <a
          href={setupHref}
          className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
        >
          Manage Login / Signup Setup →
        </a>
      </div>
      <select
        id={id}
        value={value || 'existing_browser_session'}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
      >
        {LOGIN_MECHANISMS.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </select>
      <p className="mt-1.5 text-xs text-slate-500">
        Saved with this record and applied automatically during campaign and extension execution.
      </p>
    </div>
  );
}
