'use client';

import React, { useMemo, useState } from 'react';

export interface PlatformOption {
  id: string;
  name: string;
  origin?: string;
}

export interface PlatformSelectorProps {
  label?: string;
  platforms: PlatformOption[];
  value: string[];
  onChange: (platformIds: string[]) => void;
  disabled?: boolean;
  help?: string;
}

export function PlatformSelector({
  label = 'Target Platforms',
  platforms,
  value,
  onChange,
  disabled,
  help = 'Choose one platform, multiple platforms, or all available platforms.',
}: PlatformSelectorProps) {
  const [query, setQuery] = useState('');
  const selected = useMemo(() => new Set(value || []), [value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return platforms;
    return platforms.filter(
      (p) => p.name.toLowerCase().includes(q) || (p.origin && p.origin.toLowerCase().includes(q)),
    );
  }, [platforms, query]);

  const toggle = (id: string) => {
    if (disabled) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  };

  const selectAll = () => !disabled && onChange(platforms.map((p) => p.id));
  const clearAll = () => !disabled && onChange([]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-800">
          {label} ({selected.size} selected)
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={selectAll}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
          >
            Select All ({platforms.length})
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={clearAll}
            className="text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            Clear
          </button>
        </div>
      </div>

      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Filter platforms by name or domain..."
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400"
      />

      <div className="grid max-h-52 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((p) => {
          const active = selected.has(p.id);
          return (
            <label
              key={p.id}
              className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition ${
                active
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <input
                type="checkbox"
                checked={active}
                disabled={disabled}
                onChange={() => toggle(p.id)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span className="truncate font-medium">{p.name}</span>
            </label>
          );
        })}
      </div>
      {help && <p className="text-xs text-slate-500">{help}</p>}
    </div>
  );
}
