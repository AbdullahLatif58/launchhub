'use client';

import React from 'react';

export interface CampaignControlsProps {
  status: string;
  onRun?: () => void;
  onPause?: () => void;
  onResume?: () => void;
  onSkip?: () => void;
  onCompleteManual?: () => void;
  onRetryFailed?: () => void;
  onCancel?: () => void;
  disabled?: boolean;
}

export function CampaignControls({
  status,
  onRun,
  onPause,
  onResume,
  onSkip,
  onCompleteManual,
  onRetryFailed,
  onCancel,
  disabled,
}: CampaignControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {onRun && (status === 'draft' || status === 'ready') && (
        <button
          type="button"
          disabled={disabled}
          onClick={onRun}
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          Run Campaign
        </button>
      )}
      {onPause && (status === 'running' || status === 'queued') && (
        <button
          type="button"
          disabled={disabled}
          onClick={onPause}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Pause
        </button>
      )}
      {onResume && (status === 'paused' || status === 'attention') && (
        <button
          type="button"
          disabled={disabled}
          onClick={onResume}
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          Resume
        </button>
      )}
      {onSkip && (status === 'running' || status === 'paused' || status === 'attention') && (
        <button
          type="button"
          disabled={disabled}
          onClick={onSkip}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Skip
        </button>
      )}
      {onCompleteManual && (status === 'paused' || status === 'attention' || status === 'running') && (
        <button
          type="button"
          disabled={disabled}
          onClick={onCompleteManual}
          className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
        >
          I Completed
        </button>
      )}
      {onRetryFailed && (status === 'failed' || status === 'partial') && (
        <button
          type="button"
          disabled={disabled}
          onClick={onRetryFailed}
          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
        >
          Retry Failed Only
        </button>
      )}
      {onCancel && status !== 'completed' && status !== 'cancelled' && (
        <button
          type="button"
          disabled={disabled}
          onClick={onCancel}
          className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
        >
          Cancel
        </button>
      )}
    </div>
  );
}
