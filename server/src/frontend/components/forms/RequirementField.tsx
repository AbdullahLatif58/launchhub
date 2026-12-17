'use client';

import React from 'react';
import type { MissingRequirementItem } from '../../../types/forms';

export interface RequirementFieldProps {
  item: MissingRequirementItem;
  value: string;
  onChange: (value: string) => void;
}

export function RequirementField({ item, value, onChange }: RequirementFieldProps) {
  return (
    <div className="rounded-lg border border-amber-200 bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-900">
          {item.platformName} · {item.label}
        </span>
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-amber-800">
          {item.ruleType.replace(/_/g, ' ')}
        </span>
      </div>
      <p className="mt-1 text-xs text-amber-800">{item.reason}</p>
      {item.ruleType !== 'account' && item.ruleType !== 'login_mechanism' && (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={`Provide ${item.label}...`}
          className="mt-2 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
        />
      )}
    </div>
  );
}
