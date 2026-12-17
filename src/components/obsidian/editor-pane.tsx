'use client'

import { useState, useRef, useEffect, useMemo } from 'react'
import { ChevronRight, Edit3, BookOpen, MoreHorizontal, Pin, Sparkles, Plus, Star, ListTodo, AlertTriangle } from 'lucide-react'
import { useObsidianStore } from '@/lib/store'
import { useNote, useUpdateNote, useVaultResolve } from '@/lib/queries'
import { SuggestedQuestions } from './suggested-questions'
import { CaptureBanner } from './capture-banner'
import { GeneratorPanel } from './generator-panel'
import { renderMarkdownLite, parseNote, serializeNote, type ParsedProperties } from '@/lib/markdown'
import { toast } from 'sonner'

interface ConflictDetail {
  noteId: string
  title: string
  vaultPath: string
  base: string
  ours: string
  theirs: string | null
  suggestedMerge: string | null
  mergeClean: boolean
}

export function EditorPane() {
  const { activeNoteId, viewMode, setViewMode, openNote } = useObsidianStore()
  const note = useNote(activeNoteId)
  const update = useUpdateNote()
  const resolveVault = useVaultResolve()
  const [draft, setDraft] = useState('')
  const [draftTitle, setDraftTitle] = useState('')
  const [showPropsEditor, setShowPropsEditor] = useState(false)
  const [conflict, setConflict] = useState<ConflictDetail | null>(null)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [mergedDraft, setMergedDraft] = useState('')
  const [resolving, setResolving] = useState(false)
  const saveTimer = useRef<any>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)

  // Load note content into draft when switching notes
  useEffect(() => {
    if (note.data) {
      setDraft(note.data.content)
      setDraftTitle(note.data.title)
      setShowPropsEditor(false)
      setConflict(null)
      setMergeOpen(false)
    }
  }, [activeNoteId, note.data?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Phase 1: a note opened while in vault conflict shows the inline banner
  useEffect(() => {
    if (note.data?.vaultSyncStatus === 'conflict' && note.data?.id && conflict?.noteId !== note.data.id) {
      loadConflict(note.data.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.data?.id, note.data?.vaultSyncStatus])

  const loadConflict = async (noteId: string) => {
    try {
      const r = await fetch(`/api/vault/conflict/${noteId}`)
      if (!r.ok) return
      const d: ConflictDetail = await r.json()
      setConflict(d)
      setMergedDraft(d.suggestedMerge ?? d.ours ?? '')
      toast.warning('Vault conflict detected', {
        description: 'This note was changed on disk and in the app. Resolve it in the banner above the editor.',
      })
    } catch {
      /* non-fatal */
    }
  }

  const doResolve = async (resolution: 'ours' | 'theirs' | 'merged') => {
    if (!conflict) return
    setResolving(true)
    try {
      const res = await resolveVault.mutateAsync({
        noteId: conflict.noteId,
        resolution,
        ...(resolution === 'merged' ? { content: mergedDraft } : {}),
      })
      if (res?.note) {
        setDraft(res.note.content)
        setDraftTitle(res.note.title)
      }
      setConflict(null)
      setMergeOpen(false)
      toast.success(
        resolution === 'ours'
          ? 'Conflict resolved — kept this app version'
          : resolution === 'theirs'
            ? 'Conflict resolved — kept the disk version'
            : 'Conflict resolved — merged document saved to both sides'
      )
    } catch (e: any) {
      toast.error('Could not resolve conflict', { description: e?.payload?.error ?? e?.message })
    } finally {
      setResolving(false)
    }
  }

  // Debounced save — paused while a vault conflict banner is up
  const save = (content: string, title: string) => {
    if (!activeNoteId || conflict) return
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      update.mutate({ id: activeNoteId, content, title }, {
        onError: (e: any) => {
          // Phase 1: 409 vault-conflict → surface the inline three-way merge UI
          if (e?.status === 409 && e?.payload?.error === 'vault-conflict') {
            loadConflict(e.payload.noteId ?? activeNoteId)
          }
        },
      })
    }, 600)
  }

  const onChangeContent = (v: string) => {
    setDraft(v)
    save(v, draftTitle)
  }
  const onChangeTitle = (v: string) => {
    setDraftTitle(v)
    save(draft, v)
  }

  // Empty state
  if (!activeNoteId || !note.data) {
    return (
      <div className="flex flex-1 flex-col">
        <EditorHeader title="New tab" breadcrumbs={[]} />
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <div className="relative h-16 w-16">
            <div className="absolute inset-0 rotate-45 rounded-md bg-gradient-to-br from-[#7c3aed] to-[#a78bfa] opacity-90" />
            <div className="absolute inset-2 rotate-45 rounded-md bg-[#1e1e1e]" />
          </div>
          <div className="text-[#6a6a6a]">
            <div className="text-base font-medium text-[#8e8e8e]">Obsidian Sandbox</div>
            <div className="mt-1 text-xs">Open a note, or press <kbd className="rounded bg-[#2a2a2a] px-1.5 py-0.5 text-[10px]">Ctrl</kbd> + <kbd className="rounded bg-[#2a2a2a] px-1.5 py-0.5 text-[10px]">P</kbd> for commands.</div>
            <div className="mt-4 flex items-center justify-center gap-2">
              <button className="obs-btn primary" onClick={() => useObsidianStore.getState().openModal('quickswitcher')}>
                <Plus className="h-3.5 w-3.5" /> Open note
              </button>
              <button className="obs-btn" onClick={() => useObsidianStore.getState().openModal('wiki')}>
                <Sparkles className="h-3.5 w-3.5" /> Ingest a URL
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const { properties, body } = parseNote(draft)
  const propEntries = Object.entries(properties)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <EditorHeader
        title={draftTitle}
        breadcrumbs={[draftTitle]}
        right={
          <div className="flex items-center gap-1">
            <button className="ribbon-btn !h-6 !w-6" title="Toggle edit/reading (Ctrl+E)" onClick={() => setViewMode(viewMode === 'edit' ? 'reading' : 'edit')}>
              {viewMode === 'edit' ? <BookOpen className="h-3.5 w-3.5" /> : <Edit3 className="h-3.5 w-3.5" />}
            </button>
            <button className="ribbon-btn !h-6 !w-6" title="More options" onClick={() => useObsidianStore.getState().setRightSidebar(!useObsidianStore.getState().rightSidebarOpen)}>
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
          </div>
        }
      />

      {/* Inline tab header */}
      <div className="flex h-7 shrink-0 items-center gap-1 border-b border-[#2a2a2a] bg-[#1a1a1a] px-3 text-[11px] text-[#6a6a6a]">
        <button className={`ribbon-btn !h-5 !w-5 ${viewMode === 'reading' ? 'text-[#a78bfa]' : ''}`} title="Reading view" onClick={() => setViewMode('reading')}>
          <BookOpen className="h-3 w-3" />
        </button>
        <button className={`ribbon-btn !h-5 !w-5 ${viewMode === 'edit' ? 'text-[#a78bfa]' : ''}`} title="Source mode" onClick={() => setViewMode('edit')}>
          <Edit3 className="h-3 w-3" />
        </button>
        <div className="mx-1 h-4 w-px bg-[#2a2a2a]" />
        <button className="ribbon-btn !h-5 !w-5" title="Bookmark" onClick={() => toast.success('Bookmarked')}><Star className="h-3 w-3" /></button>
        <button className="ribbon-btn !h-5 !w-5" title="Toggle pin" onClick={() => update.mutate({ id: activeNoteId, pinned: !note.data.pinned })}><Pin className={`h-3 w-3 ${note.data.pinned ? 'text-[#a78bfa]' : ''}`} /></button>
        <div className="flex-1" />
        <span className="text-[10px]">obsidian-sandbox</span>
      </div>

      {/* Phase 2 (§9.4): suggested-questions strip — secondary surface (§9.12),
          collapsed by default, cached per content hash server-side */}
      <SuggestedQuestions noteId={activeNoteId} variant="strip" />

      {/* Properties bar */}
      {propEntries.length > 0 && viewMode === 'reading' && (
        <div className="border-b border-[#2a2a2a] px-6 py-2">
          <div className="props-table">
            {propEntries.map(([k, v]) => (
              <div className="props-row" key={k}>
                <div className="prop-key">{k}</div>
                <div className="prop-val">{Array.isArray(v) ? v.join(', ') : String(v)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Phase 1: inline vault-conflict banner (base / ours / theirs, §9.12) */}
      {conflict && (
        <div className="shrink-0 border-b border-[#7c5c1e] bg-[#332912] px-4 py-2 text-[12px] text-[#e2c577]">
          <div className="flex flex-wrap items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="font-medium">Vault conflict</span>
            <span className="min-w-0 truncate text-[#b89a55]">
              “{conflict.title}” changed in the app and on disk at the same time
              (<code className="rounded bg-[#3a2f14] px-1">{conflict.vaultPath}</code>).
            </span>
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <button className="obs-btn !py-1" disabled={resolving} onClick={() => doResolve('ours')}>
                Keep app version
              </button>
              <button className="obs-btn !py-1" disabled={resolving || conflict.theirs === null} onClick={() => doResolve('theirs')}>
                Keep disk version
              </button>
              <button className="obs-btn !py-1" disabled={resolving} onClick={() => setMergeOpen((s) => !s)}>
                {mergeOpen ? 'Hide merge' : 'Merge…'}
              </button>
            </div>
          </div>
          {mergeOpen && (
            <div className="mt-3">
              <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                <MergePane label="Base — last synced" text={conflict.base} />
                <MergePane label="This app (ours)" text={conflict.ours} highlight />
                <MergePane label="Disk file (theirs)" text={conflict.theirs ?? '— file missing —'} />
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-[#b89a55]">
                <span>Merged document (editable)</span>
                {conflict.suggestedMerge != null && <span>auto-merge suggestion pre-filled</span>}
              </div>
              <textarea
                className="mt-1 min-h-[30vh] w-full rounded border border-[#7c5c1e] bg-[#1e1e1e] p-2 font-mono text-[11px] leading-relaxed text-[#dcddde] outline-none"
                value={mergedDraft}
                onChange={(e) => setMergedDraft(e.target.value)}
                spellCheck={false}
              />
              <div className="mt-1 flex justify-end">
                <button className="obs-btn primary !py-1" disabled={resolving} onClick={() => doResolve('merged')}>
                  Save merged version
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Phase 3 (§9.5): redaction banner + extracted-fix lifecycle — inline, §9.12 */}
      {activeNoteId && <CaptureBanner noteId={activeNoteId} />}

      {/* Phase 4 (§9.6): generator panel — one button per generator (§9.12:
          one-click from the palette, one button in the editor) */}
      {activeNoteId && <GeneratorPanel noteId={activeNoteId} />}

      {/* Editor body */}
      <div className="obs-scroll min-h-0 flex-1 overflow-y-auto">
        {viewMode === 'edit' ? (
          <div className="mx-auto max-w-[760px] px-6 pb-24 pt-2">
            {/* Inline title */}
            <input
              className="w-full bg-transparent text-3xl font-bold text-[#dcddde] outline-none placeholder:text-[#4a4a4a]"
              value={draftTitle}
              onChange={(e) => onChangeTitle(e.target.value)}
              placeholder="Untitled"
            />
            <div className="my-2 text-[11px] text-[#6a6a6a]">
              <button className="hover:text-[#dcddde]" onClick={() => setShowPropsEditor((s) => !s)}>
                {showPropsEditor ? 'Hide properties' : '+ Add property'}
              </button>
            </div>
            {showPropsEditor && (
              <PropertiesEditor
                properties={properties}
                onChange={(p) => {
                  const next = serializeNote(p, body)
                  setDraft(next)
                  save(next, draftTitle)
                }}
              />
            )}
            <textarea
              ref={taRef}
              className="obs-editor-textarea min-h-[60vh]"
              value={body}
              onChange={(e) => onChangeContent(serializeNote(properties, e.target.value))}
              placeholder="Start writing…  use [[ for wiki links, # for tags, == for highlight."
              spellCheck
            />
          </div>
        ) : (
          <ReadingView body={body} title={draftTitle} onOpenNote={openNote} />
        )}
      </div>
    </div>
  )
}

function EditorHeader({ title, breadcrumbs, right }: { title: string; breadcrumbs: string[]; right?: React.ReactNode }) {
  return (
    <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#2a2a2a] bg-[#1a1a1a] px-3">
      <div className="flex min-w-0 items-center gap-1 text-[12px] text-[#8e8e8e]">
        <ChevronRight className="h-3 w-3 rotate-180 text-[#4a4a4a]" />
        <ChevronRight className="h-3 w-3 text-[#4a4a4a]" />
        <span className="truncate font-medium text-[#c8c8c8]">{title}</span>
      </div>
      {right}
    </div>
  )
}

function MergePane({ label, text, highlight }: { label: string; text: string; highlight?: boolean }) {
  return (
    <div className={`rounded border p-1.5 ${highlight ? 'border-[#a78bfa]/40' : 'border-[#4a3d1e]'}`}>
      <div className="mb-1 text-[10px] uppercase tracking-wide text-[#8e7a4a]">{label}</div>
      <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-[#c8c8c8]">
        {text || '(empty)'}
      </pre>
    </div>
  )
}

function PropertiesEditor({ properties, onChange }: { properties: ParsedProperties; onChange: (p: ParsedProperties) => void }) {
  const [key, setKey] = useState('')
  const [val, setVal] = useState('')
  const entries = Object.entries(properties)
  return (
    <div className="mb-3 rounded-md border border-[#2a2a2a] bg-[#181818] p-2">
      {entries.map(([k, v]) => (
        <div key={k} className="flex items-center gap-1 py-0.5 text-[12px]">
          <input
            className="obs-input w-1/3"
            defaultValue={k}
            onBlur={(e) => {
              const next = { ...properties }
              delete next[k]
              next[e.target.value || k] = v
              onChange(next)
            }}
          />
          <input
            className="obs-input flex-1"
            defaultValue={Array.isArray(v) ? v.join(', ') : v}
            onBlur={(e) => {
              const next = { ...properties, [k]: e.target.value }
              onChange(next)
            }}
          />
        </div>
      ))}
      <div className="mt-1 flex items-center gap-1">
        <input className="obs-input w-1/3" placeholder="key" value={key} onChange={(e) => setKey(e.target.value)} />
        <input className="obs-input flex-1" placeholder="value" value={val} onChange={(e) => setVal(e.target.value)} />
        <button
          className="obs-btn primary !py-1"
          onClick={() => {
            if (!key) return
            onChange({ ...properties, [key]: val })
            setKey(''); setVal('')
          }}
        >Add</button>
      </div>
    </div>
  )
}

function ReadingView({ body, title, onOpenNote }: { body: string; title: string; onOpenNote: (id: string) => void }) {
  // Obsidian's "inline title" feature: if the body opens with a # heading
  // that matches the file title, don't render it again (the inline <h1> above
  // already shows it).
  const displayBody = useMemo(() => {
    const m = body.match(/^\s*#\s+(.+?)\s*$/m)
    if (m && m[1].trim().toLowerCase() === title.trim().toLowerCase()) {
      return body.replace(/^\s*#\s+.+\s*\n?/, '')
    }
    return body
  }, [body, title])
  const html = useMemo(() => renderMarkdownLite(displayBody), [displayBody])
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const click = (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest('.internal-link') as HTMLElement | null
      if (target) {
        e.preventDefault()
        const t = target.getAttribute('data-target')
        if (t) onOpenNoteByTitle(t)
      }
    }
    el.addEventListener('click', click)
    return () => el.removeEventListener('click', click)
  }, [onOpenNote])

  async function onOpenNoteByTitle(titleLower: string) {
    try {
      const res = await fetch('/api/notes?flat=1')
      const data = await res.json()
      const match = (data.notes as any[]).find((n) => n.title.toLowerCase() === titleLower)
      if (match) onOpenNote(match.id)
      else toast(`No note named "${titleLower}" yet`, { description: 'Create it via [[…]] in edit mode.' })
    } catch {
      toast.error('Failed to resolve link')
    }
  }

  return (
    <article className="mx-auto max-w-[760px] px-6 pb-24">
      <h1 className="mb-4 mt-6 text-3xl font-bold text-[#dcddde]">{title}</h1>
      <div className="obs-md" ref={ref} dangerouslySetInnerHTML={{ __html: html }} />
    </article>
  )
}
