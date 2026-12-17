'use client'

import { useState, useRef, useEffect, useMemo } from 'react'
import { Search, Star, Calendar, FileText, FolderClosed, FolderOpen, ChevronRight, ChevronDown, Plus, FolderPlus, X, Pin, Hash, LayoutGrid } from 'lucide-react'
import { useObsidianStore } from '@/lib/store'
import { useTree, useBookmarks, useCreateNote, useCreateFolder, useToggleFolder, useDeleteNote, useDeleteFolder, useAddBookmark, useDeleteBookmark, useSearch, useApps, useCreateApp, useDeleteApp, useUpdateSetting } from '@/lib/queries'
import { usePinnedAppIds } from './ribbon'
import { toast } from 'sonner'
import { slugify } from '@/lib/markdown'

export function LeftSidebar() {
  const { activeLeftPanel, setActiveLeftPanel, setSearchQuery, searchQuery } = useObsidianStore()
  return (
    <aside className="flex w-[260px] shrink-0 flex-col border-r border-[#2a2a2a] bg-[#1e1e1e]">
      <div className="flex h-9 items-center justify-between border-b border-[#2a2a2a] px-3">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#8e8e8e]">
          {activeLeftPanel === 'explorer' ? 'Explorer' : activeLeftPanel === 'search' ? 'Search' : activeLeftPanel === 'bookmarks' ? 'Bookmarks' : activeLeftPanel === 'calendar' ? 'Daily notes' : activeLeftPanel === 'apps' ? 'Apps' : 'Daily notes'}
        </span>
        <div className="flex items-center gap-1">
          <button className="ribbon-btn !h-6 !w-6" title="Close" onClick={() => useObsidianStore.getState().setLeftSidebar(false)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {activeLeftPanel === 'explorer' && <FileExplorer />}
      {activeLeftPanel === 'search' && <SearchPanel />}
      {activeLeftPanel === 'bookmarks' && <BookmarksPanel />}
      {activeLeftPanel === 'calendar' && <DailyNotesPanel />}
      {activeLeftPanel === 'apps' && <AppsPanel />}
      <div className="mt-auto flex h-8 items-center justify-between border-t border-[#2a2a2a] px-3 text-[11px] text-[#6a6a6a]">
        <span className="truncate">Obsidian Sandbox</span>
        <div className="flex items-center gap-1">
          <button className="ribbon-btn !h-6 !w-6" title="Help">?</button>
          <button className="ribbon-btn !h-6 !w-6" title="Settings" onClick={() => useObsidianStore.getState().openModal('settings')}>
            <SettingsIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  )
}

function SettingsIcon(props: any) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

function FileExplorer() {
  const tree = useTree()
  const createNote = useCreateNote()
  const createFolder = useCreateFolder()
  const [ctx, setCtx] = useState<null | { x: number; y: number; target: any }>(null)

  const close = () => setCtx(null)
  useEffect(() => {
    if (!ctx) return
    const h = () => close()
    window.addEventListener('click', h)
    window.addEventListener('scroll', h, true)
    return () => {
      window.removeEventListener('click', h)
      window.removeEventListener('scroll', h, true)
    }
  }, [ctx])

  if (tree.isLoading) {
    return (
      <div className="flex flex-1 flex-col gap-2 p-3 text-[12px] text-[#6a6a6a]">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-4 rounded bg-[#2a2a2a] obs-pulse" style={{ width: `${60 + (i % 3) * 12}%` }} />
        ))}
      </div>
    )
  }
  if (!tree.data) return <div className="p-3 text-xs text-[#6a6a6a]">No vault loaded.</div>

  const onContext = (e: React.MouseEvent, target: any) => {
    e.preventDefault()
    e.stopPropagation()
    setCtx({ x: e.clientX, y: e.clientY, target })
  }

  return (
    <div className="obs-scroll flex min-h-0 flex-1 flex-col overflow-y-auto py-1 pl-1 pr-1" onContextMenu={(e) => onContext(e, { kind: 'root' })}>
      <div className="flex items-center justify-between px-2 py-1">
        <button
          className="flex items-center gap-1 rounded px-1 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#8e8e8e] hover:bg-[#2a2a2a]"
          onClick={() => createNote.mutateAsync({ title: 'Untitled', folderId: null }).then((n) => useObsidianStore.getState().openNote(n.id))}
        >
          <span>Obsidian Sandbox</span>
        </button>
        <div className="flex items-center gap-0.5">
          <button className="ribbon-btn !h-5 !w-5" title="New note" onClick={() => createNote.mutateAsync({ title: 'Untitled', folderId: null }).then((n) => useObsidianStore.getState().openNote(n.id))}>
            <FilePlus className="h-3 w-3" />
          </button>
          <button className="ribbon-btn !h-5 !w-5" title="New folder" onClick={() => createFolder.mutateAsync({ name: 'New folder', parentId: null })}>
            <FolderPlus className="h-3 w-3" />
          </button>
        </div>
      </div>
      <div className="px-1">
        {(tree.data.folders as any[]).map((f) => (
          <FolderNode key={f.id} folder={f} depth={0} onContext={onContext} />
        ))}
        {(tree.data.notes as any[]).map((n) => (
          <NoteNode key={n.id} note={n} depth={0} onContext={onContext} />
        ))}
      </div>

      {ctx && <ContextMenu ctx={ctx} onClose={close} />}
    </div>
  )
}

function FolderNode({ folder, depth, onContext }: { folder: any; depth: number; onContext: (e: React.MouseEvent, t: any) => void }) {
  const toggle = useToggleFolder()
  const [collapsed, setCollapsed] = useState(folder.collapsed ?? false)
  const Icon = collapsed ? FolderClosed : FolderOpen
  return (
    <div>
      <div
        className="tree-item"
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={() => {
          setCollapsed((c) => !c)
          toggle.mutate({ id: folder.id, collapsed: !collapsed })
        }}
        onContextMenu={(e) => onContext(e, { kind: 'folder', id: folder.id, name: folder.name })}
      >
        {collapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        <Icon className="h-3.5 w-3.5 text-[#e5c07b]" />
        <span className="truncate">{folder.name}</span>
      </div>
      {!collapsed && (
        <div>
          {(folder.children as any[]).map((c) => (
            <FolderNode key={c.id} folder={c} depth={depth + 1} onContext={onContext} />
          ))}
          {(folder.notes as any[]).map((n) => (
            <NoteNode key={n.id} note={n} depth={depth + 1} onContext={onContext} />
          ))}
        </div>
      )}
    </div>
  )
}

function NoteNode({ note, depth, onContext }: { note: any; depth: number; onContext: (e: React.MouseEvent, t: any) => void }) {
  const { activeNoteId, openNote } = useObsidianStore()
  const isActive = activeNoteId === note.id
  return (
    <div
      className={`tree-item ${isActive ? 'active' : ''}`}
      style={{ paddingLeft: 8 + depth * 12 + 18 }}
      onClick={() => openNote(note.id)}
      onContextMenu={(e) => onContext(e, { kind: 'note', id: note.id, title: note.title, type: note.type })}
    >
      <FileText className={`h-3.5 w-3.5 ${note.type === 'canvas' ? 'text-[#a78bfa]' : note.type === 'base' ? 'text-[#4caf50]' : 'text-[#8e8e8e]'}`} />
      <span className="flex-1 truncate">{note.title}</span>
      {note.pinned && <Pin className="h-3 w-3 text-[#a78bfa]" />}
      {note.type === 'canvas' && <span className="ml-1 rounded bg-[#2a2a2a] px-1 text-[9px] text-[#6a6a6a]">CANVAS</span>}
      {note.type === 'base' && <span className="ml-1 rounded bg-[#2a2a2a] px-1 text-[9px] text-[#6a6a6a]">BASE</span>}
    </div>
  )
}

function ContextMenu({ ctx, onClose }: { ctx: { x: number; y: number; target: any }; onClose: () => void }) {
  const { openNote, openModal } = useObsidianStore()
  const createNote = useCreateNote()
  const createFolder = useCreateFolder()
  const delNote = useDeleteNote()
  const delFolder = useDeleteFolder()
  const addBm = useAddBookmark()
  const t = ctx.target
  const items: { label: string; onClick: () => void; danger?: boolean }[] = []
  if (t.kind === 'note') {
    items.push({ label: 'Open', onClick: () => openNote(t.id) })
    items.push({ label: 'Open in new tab', onClick: () => openNote(t.id) })
    items.push({ label: 'Bookmark', onClick: () => addBm.mutateAsync({ title: t.title, path: t.title, noteId: t.id }).then(() => toast.success('Bookmarked')) })
    items.push({ label: 'Rename…', onClick: () => { const next = prompt('Rename note', t.title); if (next && next.trim()) createNote.mutateAsync({ title: next.trim(), folderId: null }) } })
    items.push({ label: 'Delete', danger: true, onClick: () => { if (confirm(`Delete "${t.title}"?`)) { delNote.mutate(t.id); onClose() } } })
  } else if (t.kind === 'folder') {
    items.push({ label: 'New note', onClick: () => createNote.mutateAsync({ title: 'Untitled', folderId: t.id }).then((n) => openNote(n.id)) })
    items.push({ label: 'New folder', onClick: () => createFolder.mutateAsync({ name: 'New folder', parentId: t.id }) })
    items.push({ label: 'Rename…', onClick: () => { const next = prompt('Rename folder', t.name); if (next) createFolder.mutateAsync({ name: next, parentId: null }) } })
    items.push({ label: 'Delete', danger: true, onClick: () => { if (confirm(`Delete folder "${t.name}"?`)) { delFolder.mutate(t.id); onClose() } } })
  } else {
    items.push({ label: 'New note', onClick: () => createNote.mutateAsync({ title: 'Untitled', folderId: null }).then((n) => openNote(n.id)) })
    items.push({ label: 'New folder', onClick: () => createFolder.mutateAsync({ name: 'New folder', parentId: null }) })
    items.push({ label: 'Change vault…', onClick: () => toast('Vault switching is demo-only') })
    items.push({ label: 'Command palette…', onClick: () => openModal('command') })
  }

  return (
    <div
      className="fixed z-50 min-w-[180px] rounded-md border border-[#3a3a3a] bg-[#252525] py-1 text-[12px] shadow-xl"
      style={{ left: Math.min(ctx.x, window.innerWidth - 200), top: Math.min(ctx.y, window.innerHeight - 240) }}
      onClick={(e) => e.stopPropagation()}
    >
      {items.map((it, i) => (
        <button
          key={i}
          className={`block w-full px-3 py-1.5 text-left hover:bg-[#2a2a2a] ${it.danger ? 'text-[#e05555]' : ''}`}
          onClick={() => { it.onClick(); onClose() }}
        >
          {it.label}
        </button>
      ))}
    </div>
  )
}

function SearchPanel() {
  const { searchQuery, setSearchQuery, openNote, searchMode, setSearchMode } = useObsidianStore()
  const results = useSearch(searchQuery, searchMode)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { inputRef.current?.focus() }, [])
  const envelope = results.data
  const hits = envelope?.results ?? []
  // the user always knows which mode answered (§9.4): the effective mode + a
  // degraded badge when the embedding provider was unavailable
  const answeredMode = envelope?.effectiveMode ?? searchMode
  const degraded = envelope?.degraded ?? false
  return (
    <div className="flex flex-1 flex-col">
      <div className="border-b border-[#2a2a2a] p-2">
        <div className="relative">
          <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6a6a6a]" />
          <input
            ref={inputRef}
            className="obs-input w-full pl-7"
            placeholder="Type to search…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <div className="mt-1.5 flex items-center gap-1 text-[10px]">
          {(['keyword', 'semantic', 'hybrid'] as const).map((m) => (
            <button
              key={m}
              className={`rounded px-1.5 py-0.5 capitalize ${searchMode === m ? 'bg-[#4a3a6a] text-[#dcddde]' : 'text-[#8e8e8e] hover:bg-[#2a2a2a]'}`}
              onClick={() => setSearchMode(m)}
            >
              {m}
            </button>
          ))}
          <span className="flex-1" />
          {envelope && (
            <span className="flex items-center gap-1 text-[#8e8e8e]">
              {degraded && (
                <span className="rounded bg-[rgba(229,192,123,0.15)] px-1.5 py-0.5 text-[#e5c07b]" title="Embedding provider unavailable — keyword-only answered">
                  degraded
                </span>
              )}
              <span className={`rounded px-1.5 py-0.5 ${answeredMode === 'hybrid' ? 'text-[#a78bfa]' : answeredMode === 'semantic' ? 'text-[#8ab4f8]' : 'text-[#8e8e8e]'}`}>
                {answeredMode}
              </span>
              <span>{hits.length} hit{hits.length !== 1 ? 's' : ''} · {envelope.took} ms</span>
            </span>
          )}
        </div>
      </div>
      <div className="obs-scroll flex-1 overflow-y-auto p-1 text-[12px]">
        {!searchQuery.trim() && <div className="p-3 text-[#6a6a6a]">Search across all notes. Hybrid mode fuses keyword, semantic and recency signals.</div>}
        {searchQuery.trim() && results.isLoading && <div className="p-3 text-[#6a6a6a]">Searching…</div>}
        {hits.length === 0 && !results.isLoading && searchQuery.trim() && <div className="p-3 text-[#6a6a6a]">No results.</div>}
        {hits.map((r: any) => (
          <button
            key={r.id}
            className="block w-full rounded px-2 py-1.5 text-left hover:bg-[#2a2a2a]"
            onClick={() => openNote(r.id)}
          >
            <div className="flex items-center gap-1.5">
              <span className="font-medium">{r.title}</span>
              {r.signals?.keyword && <span className="h-1.5 w-1.5 rounded-full bg-[#a78bfa]" title="keyword signal" />}
              {r.signals?.semantic && <span className="h-1.5 w-1.5 rounded-full bg-[#8ab4f8]" title="semantic signal" />}
            </div>
            {r.snippet && <div className="truncate text-[11px] text-[#8e8e8e]">{r.snippet}…</div>}
          </button>
        ))}
      </div>
    </div>
  )
}

function BookmarksPanel() {
  const { openNote } = useObsidianStore()
  const bms = useBookmarks()
  const del = useDeleteBookmark()
  return (
    <div className="obs-scroll flex-1 overflow-y-auto p-1">
      <div className="flex items-center gap-1 px-2 py-1 text-[11px] text-[#8e8e8e]">
        <button className="ribbon-btn !h-5 !w-5" title="Pin"><Pin className="h-3 w-3" /></button>
        <button className="ribbon-btn !h-5 !w-5" title="New folder"><FolderPlus className="h-3 w-3" /></button>
        <span className="flex-1" />
        <button className="ribbon-btn !h-5 !w-5" title="Search"><Search className="h-3 w-3" /></button>
      </div>
      {bms.isLoading && <div className="p-3 text-[#6a6a6a]">Loading…</div>}
      {bms.data?.length === 0 && <div className="p-3 text-[12px] text-[#6a6a6a]">No bookmarks found</div>}
      {bms.data?.map((b: any) => (
        <div key={b.id} className="tree-item group" onClick={() => b.note?.id && openNote(b.note.id)}>
          <Star className="h-3.5 w-3.5 text-[#a78bfa]" />
          <span className="flex-1 truncate">{b.title}</span>
          <button
            className="hidden group-hover:block rounded p-0.5 hover:bg-[#3a3a3a]"
            onClick={(e) => { e.stopPropagation(); del.mutate(b.id) }}
            title="Remove"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}
    </div>
  )
}

function DailyNotesPanel() {
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  const createNote = useCreateNote()
  const { openNote } = useObsidianStore()
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const days = Array.from({ length: 14 }).map((_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - i)
    return fmt(d)
  })
  return (
    <div className="flex flex-1 flex-col p-3 text-[12px]">
      <div className="mb-3 rounded-md border border-[#2a2a2a] p-3">
        <div className="text-[10px] uppercase tracking-wide text-[#6a6a6a]">Today</div>
        <div className="text-sm font-medium">{today}</div>
        <button
          className="obs-btn primary mt-2 w-full justify-center"
          onClick={() => createNote.mutateAsync({ title: fmt(new Date()), folderId: null }).then((n) => openNote(n.id))}
        >
          + Create daily note
        </button>
      </div>
      <div className="text-[10px] uppercase tracking-wide text-[#6a6a6a]">Recent days</div>
      <div className="mt-1 flex flex-col">
        {days.map((d) => (
          <button
            key={d}
            className="tree-item"
            onClick={() => createNote.mutateAsync({ title: d, folderId: null }).then((n) => openNote(n.id))}
          >
            <Calendar className="h-3.5 w-3.5 text-[#8e8e8e]" />
            <span>{d}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function AppsPanel() {
  const s = useObsidianStore()
  const apps = useApps()
  const create = useCreateApp()
  const del = useDeleteApp()
  const updateSetting = useUpdateSetting()
  const pinnedIds = usePinnedAppIds()
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ name: '', url: '', icon: '🌐', category: 'custom', description: '' })

  const onOpen = (a: any) => {
    s.openApp({ id: a.id, name: a.name, url: a.url, icon: a.icon })
  }

  const togglePin = (a: any) => {
    const next = pinnedIds.includes(a.id) ? pinnedIds.filter((x) => x !== a.id) : [...pinnedIds, a.id]
    updateSetting.mutate(
      { key: 'pinnedApps', value: next.join(',') },
      { onSuccess: () => toast.success(pinnedIds.includes(a.id) ? `Unpinned "${a.name}"` : `Pinned "${a.name}" to ribbon`) }
    )
  }

  const onSubmit = async () => {
    if (!form.name.trim() || !form.url.trim()) { toast.error('Name and URL required'); return }
    await create.mutateAsync(form)
    setForm({ name: '', url: '', icon: '🌐', category: 'custom', description: '' })
    setAdding(false)
    toast.success('App added')
  }

  // group by category
  const grouped: Record<string, any[]> = {}
  ;(apps.data ?? []).forEach((a: any) => {
    const c = a.category || 'general'
    if (!grouped[c]) grouped[c] = []
    grouped[c].push(a)
  })

  return (
    <div className="obs-scroll flex-1 overflow-y-auto">
      <div className="flex items-center gap-1 px-2 py-1.5">
        <span className="flex-1" />
        <button className="ribbon-btn !h-5 !w-5" title="Manage apps" onClick={() => s.openModal('appmanager')}>
          <LayoutGrid className="h-3 w-3" />
        </button>
        <button className="ribbon-btn !h-5 !w-5" title="Add app" onClick={() => setAdding((v) => !v)}>
          <Plus className="h-3 w-3" />
        </button>
      </div>

      {adding && (
        <div className="m-2 rounded-md border border-[#2a2a2a] bg-[#181818] p-2">
          <div className="mb-1 text-[10px] uppercase tracking-wide text-[#6a6a6a]">Add custom app</div>
          <input className="obs-input mb-1 w-full" placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="obs-input mb-1 w-full" placeholder="https://… or /apps/…" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
          <div className="mb-1 flex gap-1">
            <input className="obs-input w-12 text-center" placeholder="🌐" value={form.icon} onChange={(e) => setForm({ ...form, icon: e.target.value })} />
            <input className="obs-input flex-1" placeholder="category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
          </div>
          <input className="obs-input mb-2 w-full" placeholder="description (optional)" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className="flex gap-1">
            <button className="obs-btn primary flex-1 justify-center" onClick={onSubmit}>Add</button>
            <button className="obs-btn" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </div>
      )}

      {apps.isLoading && <div className="p-3 text-[12px] text-[#6a6a6a]">Loading apps…</div>}
      {apps.data?.length === 0 && !adding && <div className="p-3 text-[12px] text-[#6a6a6a]">No apps registered. Click + to add one.</div>}

      {Object.entries(grouped).map(([cat, list]) => (
        <div key={cat} className="mb-2">
          <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#6a6a6a]">{cat}</div>
          {list.map((a: any) => {
            const isPinned = pinnedIds.includes(a.id)
            return (
              <div key={a.id} className="tree-item group" onClick={() => onOpen(a)}>
                <span className="text-[14px] leading-none">{a.icon || '📦'}</span>
                <span className="flex-1 truncate">{a.name}</span>
                <button
                  className={`rounded p-0.5 hover:bg-[#3a3a3a] ${isPinned ? 'text-[#a78bfa]' : 'hidden text-[#6a6a6a] group-hover:block'}`}
                  onClick={(e) => { e.stopPropagation(); togglePin(a) }}
                  title={isPinned ? `Unpin "${a.name}" from ribbon` : `Pin "${a.name}" to ribbon`}
                >
                  <Pin className={`h-3 w-3 ${isPinned ? 'fill-[#a78bfa]' : ''}`} />
                </button>
                <button
                  className="hidden rounded p-0.5 text-[#6a6a6a] hover:bg-[#3a3a3a] group-hover:block"
                  onClick={(e) => { e.stopPropagation(); if (confirm(`Remove "${a.name}"?`)) del.mutate(a.id) }}
                  title="Remove"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )
          })}
        </div>
      ))}

      <div className="m-2 rounded-md border border-[#2a2a2a] bg-[#181818] p-2 text-[10px] text-[#6a6a6a]">
        Apps open as sandboxed iframe tabs and can talk to the shell via <code className="rounded bg-[#2a2a2a] px-1">postMessage</code>. Include <code className="rounded bg-[#2a2a2a] px-1">/apps/bridge.js</code> in your app to use <code className="rounded bg-[#2a2a2a] px-1">ObsidianShell.openNote()</code>, <code className="rounded bg-[#2a2a2a] px-1">queryWiki()</code>, etc.
      </div>
    </div>
  )
}

function FilePlus(props: any) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="12" y1="18" x2="12" y2="12" />
      <line x1="9" y1="15" x2="15" y2="15" />
    </svg>
  )
}
