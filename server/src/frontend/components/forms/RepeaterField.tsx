'use client';

import React, { useState } from 'react';
import { useRepeaterKeyboard } from '../../hooks/useRepeaterKeyboard';

export interface RepeaterFieldProps {
  id?: string;
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  help?: string;
  maxItems?: number;
  disabled?: boolean;
}

export function RepeaterField({
  id,
  label,
  values,
  onChange,
  placeholder = 'Enter item and press F2 or Add...',
  help,
  maxItems,
  disabled,
}: RepeaterFieldProps) {
  const [draft, setDraft] = useState('');
  const [error,setError]=useState('');
  const list = Array.isArray(values) ? values : [];

  const addItem = () => {
    if (disabled) return;
    const trimmed = draft.trim();
    if (!trimmed) return;
    if(list.some(item=>item.trim().toLowerCase()===trimmed.toLowerCase())){setError('That value is already in the list.');return;}
    if (maxItems && list.length >= maxItems) return;
    onChange([...list, trimmed]);
    setError('');
    setDraft('');
  };

  const removeItem = (idx: number) => {
    if (disabled) return;
    onChange(list.filter((_, i) => i !== idx));
  };

  const updateItem = (idx: number, nextVal: string) => {
    if (disabled) return;
    const trimmed=nextVal.trim();
    if(trimmed&&list.some((item,index)=>index!==idx&&item.trim().toLowerCase()===trimmed.toLowerCase())){setError('That value is already in the list.');return;}
    const copy = [...list];
    copy[idx] = nextVal;
    setError('');
    onChange(copy);
  };

  const onKeyDown = useRepeaterKeyboard({
    onConfirm: addItem,
    onAdd: addItem,
  });

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="block text-sm font-medium text-slate-800">
          {label}
        </label>
        {maxItems && (
          <span className="text-xs text-slate-400">
            {list.length} / {maxItems}
          </span>
        )}
      </div>

      {list.map((item, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <input
            type="text"
            value={item}
            disabled={disabled}
            onChange={(e) => updateItem(idx, e.target.value)}
            onKeyDown={onKeyDown}
            aria-label={`${label} ${idx+1}`}
            className="control"
          />
          {!disabled && (
            <button
              type="button"
              aria-label={`Remove ${label.toLowerCase()} ${idx+1}`}
              onClick={() => removeItem(idx)}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-red-50 hover:text-red-700"
            >
              Remove
            </button>
          )}
        </div>
      ))}

      {!disabled && (
        <div className="flex gap-2">
          <input
            id={id}
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addItem();
              } else {
                onKeyDown(e);
              }
            }}
            placeholder={placeholder}
            className="control"
          />
          <button
            type="button"
            disabled={!draft.trim() || Boolean(maxItems && list.length >= maxItems)}
            onClick={addItem}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Add (F2)
          </button>
        </div>
      )}
      {error&&<p role="alert" className="text-xs text-rose-700">{error}</p>}
      {help && <p className="text-xs text-slate-500">{help}</p>}
    </div>
  );
}
