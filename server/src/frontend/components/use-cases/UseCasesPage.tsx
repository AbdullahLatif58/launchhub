'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { api, groupSites } from '../../lib/client-api.js';
import { useWorkspace } from '../shared/WorkspaceProvider';
import { CanonicalProductForm } from '../forms/CanonicalProductForm';
import { Heading, Notice, Panel } from '../shared/ui/Primitives';
import type { MissingRequirementItem } from '../../../types/forms';
import type { UseCase } from '../../../types/use-case';

export default function UseCasesPage() {
  const { state } = useWorkspace();
  const sites = useMemo(() => groupSites(state.recipes), [state.recipes]);
  const [items, setItems] = useState<UseCase[]>([]);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({ loginMechanism: 'existing_browser_session' });
  const [missing, setMissing] = useState<MissingRequirementItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const res = await api('/api/use-cases');
      setItems(res.items || []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load use cases.');
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    const selected = Array.isArray(values.platforms) ? (values.platforms as string[]) : [];
    if (!open || selected.length === 0) {
      setMissing([]);
      return;
    }
    api('/api/requirements/analyze', 'POST', {
      product: values,
      platformIds: selected,
      loginMechanism: values.loginMechanism,
    })
      .then((res) => setMissing(res.missing || []))
      .catch(() => {});
  }, [open, values]);

  const begin = (item: UseCase | null) => {
    setEditingId(item?.id || null);
    setValues(
      item
        ? { ...item }
        : {
            loginMechanism: 'existing_browser_session',
            features: [],
            languages: [],
            techStack: [],
            platforms: [],
            platformTypes: [],
            tags: [],
            requiredInputs: [],
            optionalInputs: [],
          },
    );
    setOpen(true);
    setError('');
  };

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await api(
        editingId ? `/api/use-cases/${encodeURIComponent(editingId)}` : '/api/use-cases',
        editingId ? 'PUT' : 'POST',
        values,
      );
      setOpen(false);
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to save use case.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Heading
        title="Use Cases"
        description="Define reusable launch use cases using the same canonical form, category, language, technology, tag, and login components."
      />
      <div className="flex justify-end">
        <button type="button" className="btn btn-primary" onClick={() => begin(null)}>
          Create Use Case
        </button>
      </div>
      {error && <Notice error>{error}</Notice>}
      {open && (
        <Panel
          title={editingId ? 'Edit Use Case' : 'New Use Case'}
          description="Shared canonical form architecture."
        >
          <CanonicalProductForm
            mode={editingId ? 'use_case_edit' : 'use_case_create'}
            values={values}
            onChange={setValues}
            platforms={sites.map((s) => ({ id: s.recipe.id, name: s.name, origin: s.recipe.origin }))}
            missingRequirements={missing}
            submitLabel={busy ? 'Saving…' : 'Save Use Case'}
            onSubmit={save}
            submitting={busy}
            footerActions={
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Cancel
              </button>
            }
          />
        </Panel>
      )}
      <div className="surface overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="p-4">Use Case</th>
              <th className="p-4">Target Audience</th>
              <th className="p-4">Platforms</th>
              <th className="p-4">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((item) => (
              <tr key={item.id}>
                <td className="p-4 font-semibold">{item.name}</td>
                <td className="p-4 text-slate-600">{item.targetAudience || '—'}</td>
                <td className="p-4 text-slate-600">{item.platforms?.length || 0}</td>
                <td className="p-4">
                  <button type="button" className="btn" onClick={() => begin(item)}>
                    Edit
                  </button>
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={4} className="p-8 text-center text-slate-500">
                  No use cases created yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
