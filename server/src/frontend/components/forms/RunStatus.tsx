'use client';

import React from 'react';

export interface RunStatusProps {
  status: string;
  platformName?: string;
  cursor?: number;
  totalSteps?: number;
  error?: string | null;
}

const STATUS_BADGE: Record<string, string> = {
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  finished: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  running: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  queued: 'bg-slate-100 text-slate-700 border-slate-200',
  paused: 'bg-amber-50 text-amber-800 border-amber-200',
  attention: 'bg-amber-50 text-amber-800 border-amber-200',
  failed: 'bg-red-50 text-red-700 border-red-200',
  cancelled: 'bg-slate-100 text-slate-500 border-slate-200',
  skipped: 'bg-slate-100 text-slate-500 border-slate-200',
};

export function RunStatus({ status, platformName, cursor, totalSteps, error }: RunStatusProps) {
  const cls = STATUS_BADGE[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {platformName && <span className="font-semibold text-slate-800">{platformName}</span>}
      <span className={`inline-flex rounded-full border px-2 py-0.5 font-semibold ${cls}`}>
        {status || 'pending'}
      </span>
      {typeof cursor === 'number' && typeof totalSteps === 'number' && totalSteps > 0 && (
        <span className="text-slate-500">
          Step {cursor}/{totalSteps}
        </span>
      )}
      {error && <span className="text-red-600">{error}</span>}
    </div>
  );
}
