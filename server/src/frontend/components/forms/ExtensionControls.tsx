'use client';

import React from 'react';

export interface ExtensionControlsProps {
  connected?: boolean;
  onRun?: () => void;
  onPause?: () => void;
  onResume?: () => void;
  onSkip?: () => void;
  onCompleteManual?: () => void;
  onRetry?: () => void;
  onCancel?: () => void;
  onOpenTab?: () => void;
  onRefresh?: () => void;
  disabled?: boolean;
}

export function ExtensionControls({
  connected = false,
  onRun,
  onPause,
  onResume,
  onSkip,
  onCompleteManual,
  onRetry,
  onCancel,
  onOpenTab,
  onRefresh,
  disabled,
}: ExtensionControlsProps) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700">Chrome Extension Controls</span>
        <span className={`text-[11px] font-medium ${connected ? 'text-emerald-700' : 'text-slate-500'}`}>
          {connected ? 'Extension Connected' : 'Ready'}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {onRun && <button type="button" disabled={disabled} onClick={onRun} className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700">Run</button>}
        {onPause && <button type="button" disabled={disabled} onClick={onPause} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">Pause</button>}
        {onResume && <button type="button" disabled={disabled} onClick={onResume} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">Resume</button>}
        {onSkip && <button type="button" disabled={disabled} onClick={onSkip} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">Skip Step</button>}
        {onCompleteManual && <button type="button" disabled={disabled} onClick={onCompleteManual} className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100">I Completed</button>}
        {onRetry && <button type="button" disabled={disabled} onClick={onRetry} className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100">Retry</button>}
        {onCancel && <button type="button" disabled={disabled} onClick={onCancel} className="rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50">Cancel</button>}
        {onOpenTab && <button type="button" disabled={disabled} onClick={onOpenTab} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">Open Tab</button>}
        {onRefresh && <button type="button" disabled={disabled} onClick={onRefresh} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">Refresh Status</button>}
      </div>
    </div>
  );
}
