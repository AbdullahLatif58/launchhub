'use client';

import React from 'react';
import type { MissingRequirementItem } from '../../../types/forms';
import { RequirementField } from './RequirementField';

export interface MissingRequirementsPanelProps {
  missing: MissingRequirementItem[];
  values: Record<string, unknown>;
  onPatchField: (fieldKey: string, value: string) => void;
}

export function MissingRequirementsPanel({
  missing,
  values,
  onPatchField,
}: MissingRequirementsPanelProps) {
  if (!missing || missing.length === 0) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
        All platform requirements are satisfied and ready for execution.
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-amber-900">
          Missing Information ({missing.length})
        </h3>
        <span className="text-xs font-medium text-amber-800">
          Resolve before starting execution
        </span>
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {missing.map((item, idx) => {
          const currentVal = item.fieldKey.startsWith('platformFields.')
            ? String((values.platformFields as Record<string, unknown> | undefined)?.[item.fieldKey.slice(15)] ?? '')
            : String(values[item.fieldKey] ?? '');
          return (
            <RequirementField
              key={`${item.platformId}-${item.fieldKey}-${idx}`}
              item={item}
              value={currentVal}
              onChange={(val) => onPatchField(item.fieldKey, val)}
            />
          );
        })}
      </div>
    </div>
  );
}
