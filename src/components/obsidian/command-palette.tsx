'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { Search, ChevronRight, FileText, Folder, GitBranch, Settings, Sparkles, Edit3, BookOpen, Plus, Pin, Star, AppWindow, LayoutGrid, HardDrive, FileSearch, Zap, Wrench, Podcast, Network, Layers } from 'lucide-react'
import { useObsidianStore } from '@/lib/store'
import { useTree, useCreateNote, useCreateFolder, useUpdateNote, useApps, useSearch } from '@/lib/queries'
import { toast } from 'sonner'

interface Cmd {
  id: string
  group: string
  label: string
  hint?: string
  icon: any
  run: () => void
  keywords?: string
}

const RECENT_KEY = 'obs.recentCmds'
const RECENT_MAX = 8

function loadRecent(): string[] {
  try {
    const arr = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
    return Array.isArray(arr) ? arr.slice(0, RECENT_MAX) : []
  } catch {
    return []
  }
}

export function CommandPalette() {
  const s = useObsidianStore()
  const tree = useTree()
  const apps = useApps()
  const createNote = useCreateNote()
  const createFolder = useCreateFolder()
  const updateNote = useUpdateNote()
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const [recent, setRecent] = useState<string[]>([])
  const [debouncedQ, setDebouncedQ] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => { inputRef.current?.focus() }, [])
  useEffect(() => { setRecent(loadRecent()) }, [])

  // Phase 2 (§9.4): debounced hybrid search — the palette surfaces retrieval
  // results alongside commands, with the answering mode + degraded badge
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 220)
    return () => clearTimeout(t)
  }, [q])
  const search = useSearch(debouncedQ.length >= 2 ? debouncedQ : '', 'hybrid')

  // Build a flat list of note "commands" so the palette doubles as quick switcher
  const noteCmds = useMemo<Cmd[]>(() => {
    if (!tree.data) return []
    const out: Cmd[] = []
    const walk = (notes: any[], folders: any[], path: string) => {
      notes.forEach((n) =>
        out.push({
          id: 'open-' + n.id,
          group: 'Open note',
          label: n.title,
          hint: path,
          icon: FileText,
          run: () => s.openNote(n.id),
          keywords: n.title,
        })
      )
      folders.forEach((f) => walk(f.notes || [], f.children || [], path + (path ? '/' : '') + f.name))
    }
    walk(tree.data.notes, tree.data.folders, '')
    return out
  }, [tree.data, s])

  // App-launching commands: every mounted app is one keystroke away
  const appCmds = useMemo<Cmd[]>(() => {
    return ((apps.data ?? []) as any[]).map((a) => ({
      id: 'app-' + a.id,
      group: 'Open app',
      label: `Open ${a.name}`,
      hint: a.category,
      icon: AppWindow,
      run: () => s.openApp({ id: a.id, name: a.name, url: a.url, icon: a.icon }),
      keywords: `app launch ${a.name} ${a.category} ${a.description || ''}`,
    }))
  }, [apps.data, s])

  // Hybrid retrieval results (server-ranked, NOT client-filtered — semantic
  // hits whose titles don't contain the query must survive)
  const searchCmds = useMemo<Cmd[]>(() => {
    const env = search.data
    const hits = (env?.results ?? []).slice(0, 5)
    return hits.map((h) => ({
      id: 'search-' + h.id,
      group: 'Search results',
      label: h.title,
      hint: (h.snippet || '').slice(0, 60),
      icon: FileSearch,
      run: () => s.openNote(h.id),
      keywords: '',
    }))
  }, [search.data, s])

  const coreCmds: Cmd[] = [
    { id: 'new-note', group: 'Create', label: 'Create new note', icon: Plus, keywords: 'create file new', run: () => createNote.mutateAsync({ title: 'Untitled', folderId: null }).then((n) => s.openNote(n.id)) },
    { id: 'capture', group: 'Create', label: 'Capture: Quick capture (zero-save, routed + deduped + redacted)', hint: 'Alt+S', icon: Zap, keywords: 'capture clip paste inbox quick snippet terminal error', run: () => s.openModal('capture') },
    { id: 'new-folder', group: 'Create', label: 'Create new folder', icon: Folder, run: () => { createFolder.mutateAsync({ name: 'New folder', parentId: null }); toast.success('Folder created') } },
    { id: 'palette', group: 'Navigation', label: 'Command palette: Open command palette', hint: 'Ctrl+P', icon: Search, run: () => s.openModal('command') },
    { id: 'quick', group: 'Navigation', label: 'Quick switcher', hint: 'Ctrl+O', icon: FileText, run: () => s.openModal('quickswitcher') },
    { id: 'graph', group: 'View', label: 'Graph view: Open graph view', icon: GitBranch, run: () => s.openModal('graph') },
    { id: 'wiki', group: 'LLM Wiki', label: 'Wiki: Open LLM Wiki panel', icon: Sparkles, run: () => s.openModal('wiki') },
    { id: 'ingest', group: 'LLM Wiki', label: 'Wiki: Ingest a URL', icon: Sparkles, run: () => s.openModal('wiki') },
    { id: 'audit', group: 'LLM Wiki', label: 'Wiki: Audit vault (orphans)', icon: Sparkles, run: () => s.openModal('wiki') },
    { id: 'reading', group: 'View', label: 'View: Reading view', icon: BookOpen, run: () => s.setViewMode('reading') },
    { id: 'edit', group: 'View', label: 'View: Source mode (edit)', icon: Edit3, run: () => s.setViewMode('edit') },
    { id: 'settings', group: 'Preferences', label: 'Settings: Open settings', hint: 'Ctrl+,', icon: Settings, run: () => s.openModal('settings') },
    { id: 'toggle-left', group: 'View', label: 'View: Toggle left sidebar', icon: ChevronRight, run: () => s.toggleLeftSidebar() },
    { id: 'toggle-right', group: 'View', label: 'View: Toggle right sidebar', icon: ChevronRight, run: () => s.toggleRightSidebar() },
    { id: 'bookmark', group: 'Bookmarks', label: 'Bookmarks: Show bookmarks', icon: Star, run: () => { s.setActiveLeftPanel('bookmarks'); s.setLeftSidebar(true) } },
    { id: 'app-manager', group: 'Apps', label: 'Apps: Manage mounted apps', icon: LayoutGrid, keywords: 'app store manager edit delete reorder enable disable', run: () => s.openModal('appmanager') },
    { id: 'apps-panel', group: 'Apps', label: 'Apps: Show apps panel', icon: LayoutGrid, run: () => { s.setActiveLeftPanel('apps'); s.setLeftSidebar(true) } },
    {
      id: 'vault-sync',
      group: 'Vault',
      label: 'Vault: Sync local vault now',
      icon: HardDrive,
      keywords: 'vault sync disk mirror files markdown export import reconcile',
      run: async () => {
        try {
          const r = await fetch('/api/vault', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'sync' }) })
          const d = await r.json()
          if (d?.result?.ok) {
            toast.success(`Vault reconciled in ${d.result.durationMs} ms`, {
              description: `${d.result.notes} notes · exported ${d.result.exported} · imported ${d.result.imported} · merged ${d.result.merged} · conflicts ${d.result.conflicts}`,
            })
          } else {
            toast.error('Vault sync failed', { description: d?.result?.error })
          }
        } catch {
          toast.error('Vault sync failed')
        }
      },
    },
  ]

  if (s.activeNoteId) {
    coreCmds.push(
      { id: 'pin', group: 'Note', label: 'Note: Toggle pin', icon: Pin, run: () => { const n = (tree.data?.notes as any[])?.find((x) => x.id === s.activeNoteId); const id = s.activeNoteId; if (id) updateNote.mutate({ id, pinned: !(n?.pinned) }) } },
      { id: 'close-tab', group: 'Note', label: 'Close current tab', hint: 'Ctrl+W', icon: X, run: () => s.activeNoteId && s.closeTab(s.activeNoteId) },
      // Phase 4 (§9.6, fixes F9): each generator is ONE command (§9.12). The
      // panel in the editor consumes the request and runs it.
      {
        id: 'gen-audio',
        group: 'Generate',
        label: 'Generate: Audio overview of this note',
        icon: Podcast,
        keywords: 'generate audio overview podcast notebooklm two host tts listen speak mp3 wav',
        run: () => s.setGeneratorRequest('audio'),
      },
      {
        id: 'gen-mindmap',
        group: 'Generate',
        label: 'Generate: Mind map of this note',
        icon: Network,
        keywords: 'generate mindmap mind map outline mermaid diagram visualize',
        run: () => s.setGeneratorRequest('mindmap'),
      },
      {
        id: 'gen-deck',
        group: 'Generate',
        label: 'Generate: Flashcard deck from this note',
        icon: Layers,
        keywords: 'generate deck flashcards study cards cloze spaced repetition notebooklm',
        run: () => s.setGeneratorRequest('deck'),
      },
      {
        id: 'extract-fix',
        group: 'Capture',
        label: 'Capture: Re-run fix extraction on this note',
        icon: Wrench,
        keywords: 'fix error action extract analyzer suggested terminal',
        run: async () => {
          const noteId = s.activeNoteId
          if (!noteId) return
          try {
            const r = await fetch('/api/actions', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ noteId }),
            })
            const d = await r.json()
            if (d.ok) {
              toast.success('Fix extracted', { description: `${d.action.summary} (status: ${d.action.status})` })
            } else {
              toast.warning('No fix extracted', { description: d.error })
            }
          } catch {
            toast.error('Extraction failed')
          }
        },
      },
    )
  }

  const all = [...coreCmds, ...appCmds, ...noteCmds]

  // recently-used commands (still in registry) shown first when no query
  const recentCmds = useMemo(() => {
    return recent.map((id) => all.find((c) => c.id === id)).filter(Boolean) as Cmd[]
  }, [recent, all])

  const runCmd = (c: Cmd) => {
    try {
      const next = [c.id, ...recent.filter((r) => r !== c.id)].slice(0, RECENT_MAX)
      localStorage.setItem(RECENT_KEY, JSON.stringify(next))
    } catch { /* private mode etc. */ }
    c.run()
    // if the command opened another modal (graph, settings, app manager, …),
    // keep it open — otherwise close the palette.
    if (useObsidianStore.getState().modal === 'command') s.closeModal()
  }

  const filtered = useMemo(() => {
    const ql = q.toLowerCase().trim()
    if (ql) {
      const cmdHits = all.filter((c) =>
        c.label.toLowerCase().includes(ql) ||
        c.group.toLowerCase().includes(ql) ||
        (c.keywords || '').toLowerCase().includes(ql)
      )
      // dedupe: a retrieval hit already opens the same note as an "Open note" cmd
      const hitNoteIds = new Set(searchCmds.map((c) => c.id.replace(/^search-/, '')))
      const dedupedCmds = cmdHits.filter(
        (c) => !c.id.startsWith('open-') || !hitNoteIds.has(c.id.replace(/^open-/, ''))
      )
      return [...searchCmds, ...dedupedCmds]
    }
    const recentIds = new Set(recentCmds.map((c) => c.id))
    return [...recentCmds.map((c) => ({ ...c, group: 'Recent' })), ...all.filter((c) => !recentIds.has(c.id))]
  }, [q, all, recentCmds, searchCmds])

  useEffect(() => { setIdx(0) }, [q, searchCmds.length])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(filtered.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); const c = filtered[idx]; if (c) runCmd(c) }
  }

  // scroll active into view
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${idx}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [idx])

  // group
  let lastGroup = ''

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/40 pt-[12vh]" onClick={() => s.closeModal()}>
      <div
        className="w-[560px] max-w-[92vw] overflow-hidden rounded-lg border border-[#3a3a3a] bg-[#1e1e1e] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKey}
      >
        <div className="flex items-center gap-2 border-b border-[#2a2a2a] px-3 py-2">
          <Search className="h-4 w-4 text-[#6a6a6a]" />
          <input
            ref={inputRef}
            className="flex-1 bg-transparent text-[14px] text-[#dcddde] outline-none placeholder:text-[#4a4a4a]"
            placeholder="Select a command..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <kbd className="rounded bg-[#2a2a2a] px-1.5 py-0.5 text-[10px] text-[#6a6a6a]">esc</kbd>
        </div>
        {q.trim().length >= 2 && search.data && (
          <div className="flex items-center gap-1.5 border-b border-[#262626] bg-[#1a1a1a] px-3 py-1 text-[9px]">
            {search.data.degraded && (
              <span className="rounded bg-[rgba(229,192,123,0.15)] px-1.5 py-0.5 text-[#e5c07b]" title="Embedding provider unavailable — keyword-only answered">
                degraded
              </span>
            )}
            <span className={`rounded px-1.5 py-0.5 ${search.data.effectiveMode === 'hybrid' ? 'bg-[rgba(167,139,250,0.15)] text-[#a78bfa]' : 'bg-[#2a2a2a] text-[#8e8e8e]'}`}>
              {search.data.effectiveMode} search
            </span>
            <span className="text-[#6a6a6a]">{search.data.results.length} hits · {search.data.took} ms</span>
          </div>
        )}
        <div ref={listRef} className="obs-scroll max-h-[420px] overflow-y-auto py-1 text-[13px]">
          {filtered.length === 0 && <div className="px-4 py-6 text-center text-[#6a6a6a]">No matching commands</div>}
          {filtered.map((c, i) => {
            const showGroup = c.group !== lastGroup
            lastGroup = c.group
            return (
              <div key={`${c.group}:${c.id}`}>
                {showGroup && <div className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-[#6a6a6a]">{c.group}</div>}
                <button
                  data-idx={i}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left ${i === idx ? 'bg-[#2a2a2a]' : 'hover:bg-[#252525]'}`}
                  onMouseEnter={() => setIdx(i)}
                  onClick={() => runCmd(c)}
                >
                  <c.icon className="h-3.5 w-3.5 shrink-0 text-[#8e8e8e]" />
                  <span className="flex-1 truncate text-[#dcddde]">{c.label}</span>
                  {c.hint && <span className="text-[10px] text-[#6a6a6a]">{c.hint}</span>}
                </button>
              </div>
            )
          })}
        </div>
        <div className="flex items-center justify-between border-t border-[#2a2a2a] px-3 py-1.5 text-[10px] text-[#6a6a6a]">
          <span className="flex items-center gap-2">
            <span>↑↓ to navigate</span>
            <span>↵ to use</span>
            <span>esc to dismiss</span>
          </span>
          <span>{filtered.length} result{filtered.length !== 1 ? 's' : ''}</span>
        </div>
      </div>
    </div>
  )
}

function X(props: any) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  )
}
