'use client';

import React, { useMemo, useState } from 'react';
import { useRepeaterKeyboard } from '../../hooks/useRepeaterKeyboard';

export interface TagInputProps {
  id?: string;
  label?: string;
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions?: string[];
  minTags?: number;
  maxTags?: number;
  exactTags?: number;
  lowercase?: boolean;
  hashtag?: boolean;
  maxLength?: number;
  pattern?: RegExp;
  placeholder?: string;
  help?: string;
  required?: boolean;
  disabled?: boolean;
}

const DEFAULT_TAG_SUGGESTIONS = [
  'ai',
  'saas',
  'automation',
  'productivity',
  'developer-tools',
  'analytics',
  'no-code',
  'marketing',
  'open-source',
  'workflow',
  'api',
  'chrome-extension',
];

export function TagInput({
  id = 'tag-input',
  label = 'Tags',
  value,
  onChange,
  suggestions = DEFAULT_TAG_SUGGESTIONS,
  minTags,
  maxTags,
  exactTags,
  lowercase = false,
  hashtag = false,
  maxLength = 32,
  pattern = /^[a-zA-Z0-9#\-_.\s]+$/,
  placeholder = 'Type a tag and press Enter or F2...',
  help,
  required,
  disabled,
}: TagInputProps) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const tags = useMemo(() => (Array.isArray(value) ? value : []), [value]);
  const effectiveMax = typeof exactTags === 'number' ? exactTags : maxTags;

  const normalizeTag = (raw: string) => {
    let t = raw.trim();
    if (lowercase) t = t.toLowerCase();
    return t;
  };

  const addTags = (rawItems: string[]) => {
    if (disabled) return;
    setError('');
    const next = [...tags];
    for (const raw of rawItems) {
      const tag = normalizeTag(raw);
      if (!tag) continue;
      if (maxLength && tag.length > maxLength) {
        setError(`Tag "${tag}" exceeds ${maxLength} characters.`);
        continue;
      }
      if (!pattern.test(tag)) {
        setError(`Tag "${tag}" contains unsupported characters.`);
        continue;
      }
      if (next.some((existing) => existing.toLowerCase() === tag.toLowerCase())) {
        setError(`Duplicate tag "${tag}" ignored.`);
        continue;
      }
      if (typeof effectiveMax === 'number' && next.length >= effectiveMax) {
        setError(`Maximum ${effectiveMax} tag(s) allowed.`);
        break;
      }
      next.push(tag);
    }
    onChange(next);
    setDraft('');
  };

  const addCurrent = () => addTags([draft]);

  const removeTag = (tagToRemove: string) => {
    if (disabled) return;
    setError('');
    onChange(tags.filter((t) => t !== tagToRemove));
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (pasted.includes(',')) {
      e.preventDefault();
      addTags(pasted.split(','));
    }
  };

  const onKeyDown = useRepeaterKeyboard({
    onConfirm: addCurrent,
    onAdd: addCurrent,
  });

  const matchingSuggestions = useMemo(() => {
    const q = draft.trim().toLowerCase();
    return suggestions
      .filter((s) => !tags.some((t) => t.toLowerCase() === s.toLowerCase()))
      .filter((s) => !q || s.toLowerCase().includes(q))
      .slice(0, 8);
  }, [suggestions, tags, draft]);

  const countWarning =
    typeof exactTags === 'number' && tags.length !== exactTags
      ? `Requires exactly ${exactTags} tags (${tags.length}/${exactTags}).`
      : typeof minTags === 'number' && tags.length < minTags
        ? `Requires at least ${minTags} tag(s) (${tags.length}/${minTags}).`
        : '';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="block text-sm font-medium text-slate-800">
          {label}
          {required && <span className="ml-1 text-red-600">*</span>}
        </label>
        <span className="text-xs text-slate-400">
          {tags.length}
          {typeof effectiveMax === 'number' ? ` / ${effectiveMax}` : ''}
          {lowercase ? ' · lowercase' : ''}
          {hashtag ? ' · #hashtag' : ''}
        </span>
      </div>

      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800"
            >
              {hashtag && !tag.startsWith('#') ? `#${tag}` : tag}
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Remove tag ${tag}`}
                  onClick={() => removeTag(tag)}
                  className="ml-0.5 text-slate-500 hover:text-red-600"
                >
                  ×
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <input
          id={id}
          type="text"
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={handlePaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addCurrent();
            } else {
              onKeyDown(e);
            }
          }}
          placeholder={placeholder}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
        />
        <button
          type="button"
          disabled={disabled || !draft.trim()}
          onClick={addCurrent}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Add (F2)
        </button>
      </div>

      {matchingSuggestions.length > 0 && !disabled && (
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <span className="text-[11px] text-slate-400">Suggestions:</span>
          {matchingSuggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => addTags([s])}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
            >
              + {s}
            </button>
          ))}
        </div>
      )}

      {(error || countWarning) && (
        <p className="text-xs text-amber-700">{error || countWarning}</p>
      )}
      {help && <p className="text-xs text-slate-500">{help}</p>}
    </div>
  );
}
