'use client';

import { useEffect, useState } from 'react';
import { apiJson } from '@/lib/apiClient';
import { ErrorBanner } from '@/components/ui/Field';
import ThemedConfirm from '@/components/ui/ThemedConfirm';
import { fontClasses } from '@/components/auth-ui/fonts';
import TemplateFormModal from './TemplateFormModal';

const DISPLAY = { fontFamily: 'var(--font-ft-display)' };

function Skeletons() {
  return (
    <div className="space-y-3 p-4" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="ft-skel h-9 w-9" />
          <div className="flex-1 space-y-2">
            <div className="ft-skel h-4 w-1/2" />
            <div className="ft-skel h-3 w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function TemplateManager() {
  const [reloadKey, setReloadKey] = useState(0);
  const [result, setResult] = useState({ key: null, data: null, error: '' });
  const [dialog, setDialog] = useState(null); // { type: 'add' | 'edit' | 'disable', template? }
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    apiJson('/api/checklist-templates')
      .then((data) => !cancelled && setResult({ key: reloadKey, data, error: '' }))
      .catch((err) => !cancelled && setResult({ key: reloadKey, data: null, error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const loading = result.key !== reloadKey;
  const all = result.data?.templates ?? [];
  const active = all.filter((t) => t.isActive);
  const disabled = all.filter((t) => !t.isActive);
  const reload = () => setReloadKey((k) => k + 1);

  /** Move one active item to a new position: update the screen now, then save. */
  async function move(fromIndex, toIndex) {
    if (saving || fromIndex === toIndex || toIndex < 0 || toIndex >= active.length) return;
    const next = [...active];
    const [item] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, item);

    setError('');
    setNotice('');
    setSaving(true);
    setResult((prev) => ({
      ...prev,
      data: {
        templates: [...next.map((t, i) => ({ ...t, sortOrder: i + 1 })), ...disabled],
      },
    }));
    try {
      await apiJson('/api/checklist-templates/reorder', {
        method: 'PATCH',
        json: { ids: next.map((t) => t.id) },
      });
      setNotice('Order saved. It applies to rooms created from now on.');
    } catch (err) {
      setError(err.message);
      reload(); // put the screen back to what the server has
    } finally {
      setSaving(false);
    }
  }

  async function enable(template) {
    setError('');
    setNotice('');
    try {
      await apiJson(`/api/checklist-templates/${template.id}`, {
        method: 'PATCH',
        json: { isActive: true },
      });
      setNotice(`"${template.label}" is active again (added to the end of the list).`);
      reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function confirmDisable() {
    const { template } = dialog;
    await apiJson(`/api/checklist-templates/${template.id}`, { method: 'DELETE' });
    setDialog(null);
    setNotice(`"${template.label}" was disabled. Existing rooms keep it.`);
    reload();
  }

  function onSaved({ template, created }) {
    setDialog(null);
    setError('');
    setNotice(
      created
        ? `"${template.label}" added to the end of the checklist.`
        : `Saved changes to "${template.label}".`,
    );
    reload();
  }

  return (
    <section
      className={`${fontClasses} flex flex-col gap-5`}
      style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}
    >
      {/* ---- hero band ---- */}
      <div className="ft-band ft-pass-in px-6 pb-10 pt-7 sm:px-9 sm:pt-9">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            <h1 className="text-5xl font-semibold leading-none tracking-tight sm:text-6xl" style={DISPLAY}>
              Checklist management
            </h1>
            <p className="mt-3 max-w-md text-base text-slate-300">
              The standard operations that appear in every new flight room.
            </p>
            {result.data && (
              <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm font-medium text-amber-200">
                <span aria-hidden="true" className="ft-pulse h-2 w-2 rounded-full bg-emerald-400 text-emerald-400/60" />
                {active.length} active · {disabled.length} disabled
              </p>
            )}
          </div>
          <button type="button" onClick={() => setDialog({ type: 'add' })} className="ft-btn-amber !px-5 !py-3">
            + Add item
          </button>
        </div>
      </div>

      <p
        className="ft-rise flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        style={{ '--ft-d': '100ms' }}
      >
        <span aria-hidden="true" className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-amber-400 text-xs font-bold text-slate-900">!</span>
        <span>
          <strong>Future rooms only.</strong> Each room gets its own copy of this list when it is created.
          Changes here never alter rooms that already exist.
        </span>
      </p>

      {notice && (
        <p
          role="status"
          className="ft-rise flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <span className="flex items-start gap-2">
            <span aria-hidden="true" className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500 text-xs font-bold text-white">✓</span>
            {notice}
          </span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message" className="-my-1 rounded-lg px-2 text-lg leading-none text-emerald-800 hover:bg-emerald-100">
            ×
          </button>
        </p>
      )}
      <ErrorBanner>{error || result.error}</ErrorBanner>

      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-5">
          <div
            className={`ft-panel ft-rise transition-opacity ${loading && result.data ? 'opacity-60' : ''}`}
            style={{ '--ft-d': '140ms', '--ft-stripe': 'linear-gradient(90deg,#ffb224,#f97316)' }}
            aria-busy={loading}
          >
            <div className="ft-panel-head">
              <h2 className="text-3xl font-semibold leading-none" style={DISPLAY}>
                Active items ({active.length})
              </h2>
              <span className="hidden text-xs text-slate-500 sm:inline">Drag the handle or use the arrows</span>
            </div>
            <ol className="space-y-2.5 px-3 pb-4 sm:px-4">
              {active.map((t, index) => (
                <li
                  key={t.id}
                  data-testid={`tpl-${t.label}`}
                  draggable={!saving}
                  data-drag={dragId === t.id ? '1' : '0'}
                  data-over={overId === t.id && dragId && dragId !== t.id ? '1' : '0'}
                  onDragStart={(e) => {
                    setDragId(t.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    if (dragId) {
                      e.preventDefault();
                      setOverId(t.id);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = active.findIndex((x) => x.id === dragId);
                    setDragId(null);
                    setOverId(null);
                    if (from >= 0) move(from, index);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOverId(null);
                  }}
                  className="ft-trow-item ft-rise flex-wrap sm:flex-nowrap"
                  style={{ '--ft-d': `${Math.min(index, 10) * 40 + 180}ms` }}
                >
                  <span aria-hidden="true" title="Drag to reorder" className="ft-grip select-none text-lg leading-none">
                    ⋮⋮
                  </span>
                  <span className="ft-num">{index + 1}</span>
                  <span className="min-w-0 flex-1 basis-40">
                    <span className="block truncate font-semibold">{t.label}</span>
                    {t.description && (
                      <span className="block truncate text-xs text-slate-500">{t.description}</span>
                    )}
                  </span>
                  <span className="ml-auto flex items-center gap-0.5 sm:ml-0">
                    <button
                      type="button"
                      aria-label={`Move ${t.label} up`}
                      disabled={saving || index === 0}
                      onClick={() => move(index, index - 1)}
                      className="ft-iconbtn"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${t.label} down`}
                      disabled={saving || index === active.length - 1}
                      onClick={() => move(index, index + 1)}
                      className="ft-iconbtn"
                    >
                      ↓
                    </button>
                    <button type="button" onClick={() => setDialog({ type: 'edit', template: t })} className="ft-link-act">
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDialog({ type: 'disable', template: t })}
                      className="ft-link-act !text-red-700 hover:!bg-red-50"
                    >
                      Disable
                    </button>
                  </span>
                </li>
              ))}
            </ol>
            {!loading && active.length === 0 && !result.error && (
              <div className="flex flex-col items-center gap-3 px-4 pb-10 pt-4 text-center">
                <span aria-hidden="true" className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-900 text-2xl text-amber-300">☑</span>
                <p className="text-3xl font-semibold text-slate-900" style={DISPLAY}>No active items</p>
                <p className="max-w-sm text-sm text-slate-600">Add one so new rooms get a checklist.</p>
                <button type="button" onClick={() => setDialog({ type: 'add' })} className="ft-btn-amber">
                  + Add item
                </button>
              </div>
            )}
            {loading && !result.data && (
              <>
                <p className="sr-only" role="status">Loading…</p>
                <Skeletons />
              </>
            )}
          </div>

          {disabled.length > 0 && (
            <div className="ft-panel ft-rise" style={{ '--ft-d': '220ms', '--ft-stripe': 'linear-gradient(90deg,#94a3b8,#cbd5e1)' }}>
              <div className="ft-panel-head">
                <h2 className="text-3xl font-semibold leading-none text-slate-600" style={DISPLAY}>
                  Disabled items ({disabled.length})
                </h2>
              </div>
              <ul className="space-y-2 px-3 pb-4 sm:px-4">
                {disabled.map((t) => (
                  <li
                    key={t.id}
                    className="flex items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-slate-500"
                  >
                    <span className="min-w-0 flex-1 truncate line-through decoration-slate-400">{t.label}</span>
                    <button type="button" onClick={() => enable(t)} className="ft-btn-ghost !px-3.5 !py-1.5">
                      Enable
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* ---- preview ---- */}
        <aside className="ft-rise h-fit lg:sticky lg:top-20" style={{ '--ft-d': '260ms' }}>
          <h2 className="mb-3 flex items-center gap-2 text-3xl font-semibold leading-none" style={DISPLAY}>
            Preview
            <span aria-hidden="true" className="ft-pulse h-2 w-2 rounded-full bg-emerald-500 text-emerald-500/60" />
          </h2>
          <div className="ft-phone">
            <div className="ft-phone-screen">
              <div className="ft-cp-hero !px-4 !py-4">
                <p className="text-xs text-slate-300">How a new room starts:</p>
                <p className="mt-0.5 text-3xl font-semibold leading-none" style={DISPLAY}>0/{active.length} done</p>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/15">
                  <div className="h-full w-[6%] rounded-full bg-amber-400" />
                </div>
              </div>
              <ul className="max-h-[28rem] space-y-1.5 overflow-y-auto p-3">
                {active.map((t, i) => (
                  <li
                    key={t.id}
                    className="ft-prev-item flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700"
                    style={{ '--ft-d': `${Math.min(i, 12) * 30}ms` }}
                  >
                    <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-full border-2 border-slate-300" />
                    {t.label}
                  </li>
                ))}
                {active.length === 0 && (
                  <li className="px-2 py-6 text-center text-xs text-slate-400">Nothing to show yet</li>
                )}
              </ul>
            </div>
          </div>
        </aside>
      </div>

      {(dialog?.type === 'add' || dialog?.type === 'edit') && (
        <TemplateFormModal
          template={dialog.type === 'edit' ? dialog.template : undefined}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}
      {dialog?.type === 'disable' && (
        <ThemedConfirm
          title="Disable checklist item"
          confirmLabel="Disable"
          danger
          onConfirm={confirmDisable}
          onClose={() => setDialog(null)}
        >
          <p>
            Disable <strong>{dialog.template.label}</strong>? New rooms will no longer include it.
            Rooms that already exist keep it. You can enable it again later.
          </p>
        </ThemedConfirm>
      )}
    </section>
  );
}
