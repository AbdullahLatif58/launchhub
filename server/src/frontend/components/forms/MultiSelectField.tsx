'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRepeaterKeyboard } from '../../hooks/useRepeaterKeyboard';
import type { FormOption } from '../../../types/forms';

export interface MultiSelectFieldProps {
  id?: string;
  label: string;
  options: FormOption[];
  groups?: { key: string; label: string }[];
  value: string[];
  onChange: (value: string[]) => void;
  multiple?: boolean;
  allowCustom?: boolean;
  searchable?: boolean;
  maxSelections?: number;
  placeholder?: string;
  help?: string;
  required?: boolean;
  disabled?: boolean;
}

export function MultiSelectField({
  id,
  label,
  options,
  groups,
  value,
  onChange,
  multiple = true,
  allowCustom = false,
  searchable = true,
  maxSelections,
  placeholder = 'Search options...',
  help,
  required,
  disabled,
}: MultiSelectFieldProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const root=useRef<HTMLDivElement>(null);

  useEffect(()=>{
    if(!open)return;
    const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!root.current?.contains(event.target))setOpen(false);};
    const keys=(event:KeyboardEvent)=>{if(event.key==='Escape'){setOpen(false);setQuery('');}};
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',keys);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',keys);};
  },[open]);

  const selected = useMemo(() => (Array.isArray(value) ? value : value ? [value] : []), [value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.group && opt.group.toLowerCase().includes(q)),
    );
  }, [options, query]);

  const toggle = (val: string) => {
    if (disabled) return;
    if (!multiple) {
      onChange(selected.includes(val) ? [] : [val]);
      setOpen(false);
      return;
    }
    if (selected.includes(val)) {
      onChange(selected.filter((item) => item !== val));
      return;
    }
    if (maxSelections && selected.length >= maxSelections) return;
    onChange([...selected, val]);
  };

  const addCustom = () => {
    const trimmed = query.trim();
    if (!trimmed || !allowCustom || disabled) return;
    if (selected.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setQuery('');
      return;
    }
    if (maxSelections && selected.length >= maxSelections) return;
    onChange(multiple ? [...selected, trimmed] : [trimmed]);
    setQuery('');
  };

  const onKeyDown = useRepeaterKeyboard({
    onConfirm: () => {
      if (filtered.length > 0 && query.trim()) {
        toggle(filtered[0].value);
        setQuery('');
      } else if (allowCustom && query.trim()) {
        addCustom();
      } else {
        setOpen(false);
      }
    },
    onAdd: addCustom,
  });

  const labelFor = (val: string) => options.find((o) => o.value === val)?.label || val;

  return (
    <div ref={root} className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="block text-sm font-medium text-slate-800">
          {label}
          {required && <span className="ml-1 text-red-600">*</span>}
        </label>
        {maxSelections && (
          <span className="text-xs text-slate-400">
            {selected.length}/{maxSelections}
          </span>
        )}
      </div>

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((val) => (
            <span
              key={val}
              className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700"
            >
              {labelFor(val)}
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Remove ${labelFor(val)}`}
                  onClick={() => toggle(val)}
                  className="ml-0.5 text-indigo-500 hover:text-indigo-800"
                >
                  ×
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      <div className="relative">
        <div className="flex gap-2">
          {searchable && (
            <input
              id={id}
              type="text"
              value={query}
              disabled={disabled}
              onFocus={() => setOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && allowCustom && query.trim()) {
                  e.preventDefault();
                  addCustom();
                } else {
                  onKeyDown(e);
                }
              }}
              placeholder={placeholder}
              aria-expanded={open}
              aria-controls={`${id || 'multi-select'}-options`}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          )}
          {allowCustom && (
            <button
              type="button"
              disabled={disabled || !query.trim()}
              onClick={addCustom}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Add (F2)
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => setOpen((prev) => !prev)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            {open ? 'Hide' : 'Browse'}
          </button>
        </div>

        {open && !disabled && (
          <div id={`${id || 'multi-select'}-options`} className="mt-1 max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
            {groups ? (
              groups.map((grp) => {
                const items = filtered.filter((o) => o.group === grp.key);
                if (!items.length) return null;
                return (
                  <div key={grp.key} className="mb-2 last:mb-0">
                    <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      {grp.label}
                    </div>
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                      {items.map((opt) => {
                        const active = selected.includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => toggle(opt.value)}
                            className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                              active
                                ? 'bg-indigo-600 font-medium text-white'
                                : 'text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {active && <span>✓</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {filtered.map((opt) => {
                  const active = selected.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggle(opt.value)}
                      className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                        active
                          ? 'bg-indigo-600 font-medium text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <span>✓</span>}
                    </button>
                  );
                })}
                {filtered.length === 0 && (
                  <p className="col-span-2 px-2 py-2 text-xs text-slate-400">No matching options.</p>
                )}
              </div>
            )}
            {multiple&&<div className="mt-2 flex justify-end border-t border-slate-100 pt-2"><button type="button" className="btn" onClick={()=>setOpen(false)}>Done</button></div>}
          </div>
        )}
      </div>
      {help && <p className="text-xs text-slate-500">{help}</p>}
    </div>
  );
}
