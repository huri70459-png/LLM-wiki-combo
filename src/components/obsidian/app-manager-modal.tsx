'use client'

import { useState, useEffect, useMemo } from 'react'
import { X, Plus, Trash2, ChevronUp, ChevronDown, Power, Play, Save, AppWindow } from 'lucide-react'
import { useObsidianStore } from '@/lib/store'
import { useAllApps, useUpdateApp, useDeleteApp, useCreateApp } from '@/lib/queries'
import { toast } from 'sonner'

interface EditForm {
  name: string
  icon: string
  url: string
  category: string
  description: string
}

const EMPTY_FORM: EditForm = { name: '', icon: '📦', url: '', category: 'custom', description: '' }

/**
 * AppManagerModal — the "app store manager" for mounted apps.
 * Full CRUD over the App registry: list, edit, enable/disable, reorder, add, delete.
 * Opens from the Apps panel or the command palette.
 */
export function AppManagerModal() {
  const s = useObsidianStore()
  const apps = useAllApps()
  const update = useUpdateApp()
  const del = useDeleteApp()
  const create = useCreateApp()

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState<EditForm>(EMPTY_FORM)

  const list = useMemo(() => (apps.data ?? []) as any[], [apps.data])
  const selected = list.find((a) => a.id === selectedId) ?? null

  // auto-select the first app once loaded
  useEffect(() => {
    if (!selectedId && !creating && list.length) setSelectedId(list[0].id)
  }, [list, selectedId, creating])

  // keep the form in sync with the selected app (unless creating)
  useEffect(() => {
    if (creating || !selected) return
    setForm({
      name: selected.name ?? '',
      icon: selected.icon ?? '📦',
      url: selected.url ?? '',
      category: selected.category ?? 'general',
      description: selected.description ?? '',
    })
  }, [selectedId, creating, selected])

  const startEdit = (a: any) => {
    setSelectedId(a.id)
    setCreating(false)
    setForm({ name: a.name ?? '', icon: a.icon ?? '📦', url: a.url ?? '', category: a.category ?? 'general', description: a.description ?? '' })
  }

  const startCreate = () => {
    setCreating(true)
    setSelectedId(null)
    setForm(EMPTY_FORM)
  }

  const save = async () => {
    if (!form.name.trim() || !form.url.trim()) {
      toast.error('Name and URL are required')
      return
    }
    try {
      if (creating) {
        const created = await create.mutateAsync(form)
        setCreating(false)
        setSelectedId(created.id)
        toast.success(`App "${created.name}" added`)
      } else if (selectedId) {
        await update.mutateAsync({ id: selectedId, ...form })
        toast.success('App updated')
      }
    } catch (e: any) {
      toast.error(e?.message ?? 'Save failed')
    }
  }

  const toggleEnabled = (a: any) => {
    update.mutate({ id: a.id, enabled: !a.enabled }, {
      onSuccess: () => toast.success(`"${a.name}" ${a.enabled ? 'disabled' : 'enabled'}`),
    })
  }

  const move = (a: any, dir: -1 | 1) => {
    const idx = list.findIndex((x) => x.id === a.id)
    const swap = list[idx + dir]
    if (!swap) return
    update.mutate({ id: a.id, order: swap.order })
    update.mutate({ id: swap.id, order: a.order })
  }

  const remove = (a: any) => {
    if (!confirm(`Delete app "${a.name}"? This cannot be undone.`)) return
    del.mutate(a.id, {
      onSuccess: () => {
        if (selectedId === a.id) setSelectedId(null)
        toast.success(`"${a.name}" deleted`)
      },
    })
  }

  const launch = (a: any) => {
    s.openApp({ id: a.id, name: a.name, url: a.url, icon: a.icon })
    s.closeModal()
  }

  const editing = creating || !!selected

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50" onClick={s.closeModal}>
      <div
        className="flex h-[78vh] w-[820px] max-w-[96vw] flex-col overflow-hidden rounded-lg border border-[#3a3a3a] bg-[#1e1e1e] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* header */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#2a2a2a] px-4">
          <div className="flex items-center gap-2">
            <AppWindow className="h-4 w-4 text-[#a78bfa]" />
            <span className="text-[14px] font-semibold text-[#dcddde]">App manager</span>
            <span className="rounded bg-[#2a2a2a] px-1.5 py-0.5 text-[10px] text-[#6a6a6a]">
              {list.length} app{list.length !== 1 ? 's' : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button className="obs-btn primary !py-1 !text-[11px]" onClick={startCreate}>
              <Plus className="mr-1 h-3 w-3" /> Add app
            </button>
            <button className="ribbon-btn !h-7 !w-7" onClick={s.closeModal} title="Close (Esc)">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* left: app list */}
          <div className="obs-scroll w-[300px] shrink-0 overflow-y-auto border-r border-[#2a2a2a] py-1">
            {apps.isLoading && <div className="p-3 text-[12px] text-[#6a6a6a]">Loading apps…</div>}
            {creating && (
              <div className="tree-item active">
                <span className="text-[14px] leading-none">✨</span>
                <span className="flex-1 truncate">New app…</span>
              </div>
            )}
            {list.map((a: any) => (
              <div
                key={a.id}
                className={`tree-item group ${a.id === selectedId && !creating ? 'active' : ''} ${!a.enabled ? 'opacity-50' : ''}`}
                onClick={() => startEdit(a)}
              >
                <span className="text-[14px] leading-none">{a.icon || '📦'}</span>
                <span className="flex-1 truncate">{a.name}</span>
                <span className="hidden items-center gap-0.5 group-hover:flex">
                  <button
                    className="rounded p-0.5 text-[#6a6a6a] hover:bg-[#3a3a3a] hover:text-[#dcddde]"
                    title={a.enabled ? 'Disable' : 'Enable'}
                    onClick={(e) => { e.stopPropagation(); toggleEnabled(a) }}
                  >
                    <Power className="h-3 w-3" />
                  </button>
                  <button
                    className="rounded p-0.5 text-[#6a6a6a] hover:bg-[#3a3a3a] hover:text-[#e05555]"
                    title="Delete"
                    onClick={(e) => { e.stopPropagation(); remove(a) }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
                {!a.enabled && <span className="rounded bg-[#2a2a2a] px-1 text-[9px] text-[#8e8e8e]">OFF</span>}
              </div>
            ))}
          </div>

          {/* right: editor */}
          <div className="obs-scroll min-w-0 flex-1 overflow-y-auto p-4">
            {!editing && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-[12px] text-[#6a6a6a]">
                <AppWindow className="h-6 w-6" />
                <span>Select an app, or click “Add app”.</span>
              </div>
            )}
            {editing && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <input
                    className="obs-input w-14 text-center !text-[16px]"
                    value={form.icon}
                    onChange={(e) => setForm({ ...form, icon: e.target.value })}
                    placeholder="📦"
                    title="Icon (emoji)"
                  />
                  <input
                    className="obs-input flex-1"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="App name"
                  />
                </div>
                <label className="text-[10px] uppercase tracking-wide text-[#6a6a6a]">URL (iframe src)</label>
                <input
                  className="obs-input"
                  value={form.url}
                  onChange={(e) => setForm({ ...form, url: e.target.value })}
                  placeholder="/apps/my-app/index.html or https://example.com"
                />
                <div className="flex gap-2">
                  <div className="flex-1">
                    <label className="text-[10px] uppercase tracking-wide text-[#6a6a6a]">Category</label>
                    <input
                      className="obs-input mt-1"
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value })}
                      placeholder="productivity"
                    />
                  </div>
                  <div className="flex flex-1 items-end justify-end gap-1">
                    {selected && (
                      <>
                        <button
                          className="ribbon-btn !h-7 !w-7"
                          title="Move up"
                          disabled={!list.some((x: any, i: number) => x.id === selected.id && i > 0)}
                          onClick={() => move(selected, -1)}
                        >
                          <ChevronUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          className="ribbon-btn !h-7 !w-7"
                          title="Move down"
                          disabled={!list.some((x: any, i: number) => x.id === selected.id && i < list.length - 1)}
                          onClick={() => move(selected, 1)}
                        >
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          className={`ribbon-btn !h-7 !w-7 ${selected.enabled ? 'text-[#4caf50]' : 'text-[#6a6a6a]'}`}
                          title={selected.enabled ? 'Disable app' : 'Enable app'}
                          onClick={() => toggleEnabled(selected)}
                        >
                          <Power className="h-3.5 w-3.5" />
                        </button>
                        <button
                          className="ribbon-btn !h-7 !w-7"
                          title="Launch app"
                          onClick={() => launch(selected)}
                        >
                          <Play className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <label className="text-[10px] uppercase tracking-wide text-[#6a6a6a]">Description</label>
                <textarea
                  className="obs-input min-h-[64px] resize-y"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="What does this app do?"
                />
                <div className="mt-1 flex items-center gap-2">
                  <button className="obs-btn primary" onClick={save} disabled={update.isPending || create.isPending}>
                    <Save className="mr-1 h-3 w-3" /> {creating ? 'Add' : 'Save'}
                  </button>
                  {selected && (
                    <button
                      className="obs-btn !text-[#e05555]"
                      onClick={() => remove(selected)}
                      disabled={del.isPending}
                    >
                      <Trash2 className="mr-1 h-3 w-3" /> Delete
                    </button>
                  )}
                  {creating && (
                    <button className="obs-btn" onClick={() => { setCreating(false); if (list.length) setSelectedId(list[0].id) }}>
                      Cancel
                    </button>
                  )}
                </div>
                <div className="rounded-md border border-[#2a2a2a] bg-[#181818] p-2 text-[10px] text-[#6a6a6a]">
                  Apps open as sandboxed iframe tabs. Custom apps served from <code className="rounded bg-[#2a2a2a] px-1">/public/apps/…</code> can
                  include <code className="rounded bg-[#2a2a2a] px-1">/apps/bridge.js</code> to call the shell RPCs. Disabled apps stay in the
                  registry but disappear from the Apps panel and command palette.
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
