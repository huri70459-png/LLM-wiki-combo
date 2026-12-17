'use client'

import { useState } from 'react'
import { Link2, ChevronRight, Plus, Sparkles, X, FileText, Hash, Search, Brain } from 'lucide-react'
import { useObsidianStore } from '@/lib/store'
import { useNote, useIngestWiki, useCaptureInfo } from '@/lib/queries'
import { SuggestedQuestions } from './suggested-questions'
import { parseNote, serializeNote, type ParsedProperties } from '@/lib/markdown'
import { toast } from 'sonner'

export function RightSidebar() {
  const { activeNoteId, openNote } = useObsidianStore()
  const note = useNote(activeNoteId)
  const ingest = useIngestWiki()
  const [url, setUrl] = useState('')

  if (!activeNoteId || !note.data) {
    return (
      <aside className="flex w-[260px] shrink-0 flex-col border-l border-[#2a2a2a] bg-[#1e1e1e]">
        <Header title="Properties" />
        <div className="obs-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
          <CaptureMemoryCard />
        </div>
      </aside>
    )
  }

  const { properties, body } = parseNote(note.data.content)
  const backlinks = note.data.backlinks ?? []
  const outlinks = note.data.outlinks ?? []
  const stats = note.data.stats ?? { words: 0, characters: 0 }

  const onIngest = async () => {
    if (!url.trim()) return
    try {
      toast('Ingesting source…', { description: url })
      const res = await ingest.mutateAsync({ url: url.trim() })
      if (res.note) {
        useObsidianStore.getState().openNote(res.note.id)
        setUrl('')
        toast.success('Wiki note compiled', { description: res.note.title })
      }
    } catch (e: any) {
      toast.error('Ingest failed', { description: e.message })
    }
  }

  const updateProperties = (p: ParsedProperties) => {
    const next = serializeNote(p, body)
    fetch(`/api/notes/${activeNoteId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: next }) })
    // optimistic local refresh
    note.refetch()
  }

  return (
    <aside className="flex w-[280px] shrink-0 flex-col border-l border-[#2a2a2a] bg-[#1e1e1e]">
      <Header title={note.data.title} subtitle="Properties" />
      <div className="obs-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
        {/* Properties */}
        <Section title="Properties" icon={<Plus className="h-3 w-3" />}>
          <div className="props-table">
            {Object.entries(properties).map(([k, v]) => (
              <div className="props-row" key={k}>
                <div className="prop-key">{k}</div>
                <div className="prop-val">{Array.isArray(v) ? v.join(', ') : String(v)}</div>
              </div>
            ))}
            {Object.keys(properties).length === 0 && (
              <button
                className="px-3 py-1.5 text-left text-[12px] text-[#a78bfa] hover:bg-[#2a2a2a]"
                onClick={() => updateProperties({ ...properties, new: 'value' })}
              >
                + Add property
              </button>
            )}
          </div>
        </Section>

        {/* Wiki ingest mini-form */}
        <Section title="LLM Wiki · Ingest source" icon={<Sparkles className="h-3 w-3 text-[#a78bfa]" />}>
          <div className="px-2 pb-2">
            <input
              className="obs-input w-full"
              placeholder="Paste a URL to compile…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') onIngest() }}
            />
            <div className="mt-1 flex gap-1">
              <button className="obs-btn primary flex-1 justify-center" disabled={ingest.isPending} onClick={onIngest}>
                {ingest.isPending ? 'Compiling…' : 'Ingest'}
              </button>
              <button className="obs-btn" onClick={() => useObsidianStore.getState().openModal('wiki')} title="Full Wiki panel">
                <Search className="h-3 w-3" />
              </button>
            </div>
            <p className="mt-2 text-[10px] text-[#6a6a6a]">
              Compiles the source into a link-rich Markdown note using the LLM Wiki method.
            </p>
          </div>
        </Section>

        {/* Phase 2 (§9.4): suggested questions — cached per content hash,
            click asks the grounded wiki (§9.12 secondary surface) */}
        <Section title="Suggested questions" icon={<Sparkles className="h-3 w-3 text-[#a78bfa]" />}>
          <SuggestedQuestions noteId={activeNoteId} variant="panel" />
        </Section>

        {/* Phase 3 (§9.5): capture memory — rolling folder summaries from the
            memory engine + pipeline stats + recent captures */}
        <CaptureMemoryCard />

        {/* Backlinks */}
        <Section title={`Backlinks (${backlinks.length})`} icon={<Link2 className="h-3 w-3" />}>
          <div>
            {backlinks.map((b: any) => (
              <button key={b.id} className="tree-item w-full" onClick={() => openNote(b.id)}>
                <FileText className="h-3 w-3 text-[#8e8e8e]" />
                <span className="truncate">{b.title}</span>
              </button>
            ))}
            {backlinks.length === 0 && <div className="px-3 py-1.5 text-[11px] text-[#6a6a6a]">No backlinks yet. Use [[{note.data.title}]] in another note.</div>}
          </div>
        </Section>

        {/* Outlinks */}
        <Section title={`Outlinks (${outlinks.length})`} icon={<ChevronRight className="h-3 w-3" />}>
          <div>
            {outlinks.map((o: any) => (
              <button key={o.id} className="tree-item w-full" onClick={() => openNote(o.id)}>
                <Link2 className="h-3 w-3 text-[#8ab4f8]" />
                <span className="truncate">{o.text}</span>
              </button>
            ))}
            {outlinks.length === 0 && <div className="px-3 py-1.5 text-[11px] text-[#6a6a6a]">No outbound links.</div>}
          </div>
        </Section>

        {/* Tags */}
        {note.data.tags && (
          <Section title="Tags" icon={<Hash className="h-3 w-3" />}>
            <div className="flex flex-wrap gap-1 px-2 pb-2">
              {note.data.tags.split(',').map((t: string) => (
                <span key={t} className="cm-tag">{t.trim().startsWith('#') ? t.trim() : '#' + t.trim()}</span>
              ))}
            </div>
          </Section>
        )}
      </div>

      {/* Footer stats */}
      <div className="flex h-7 shrink-0 items-center justify-between border-t border-[#2a2a2a] px-3 text-[11px] text-[#6a6a6a]">
        <button className="flex items-center gap-1 hover:text-[#dcddde]" title="Backlinks">
          <Link2 className="h-3 w-3" /> {backlinks.length} backlink{backlinks.length !== 1 ? 's' : ''}
        </button>
        <span>{stats.words} words · {stats.characters} chars</span>
      </div>
    </aside>
  )
}

// Phase 3 (§9.5): the memory card. Folder summaries are recompressed on the
// Phase 0 queue after every capture (token-budgeted); this is the Tier-1
// memory the wiki and the user both read.
function CaptureMemoryCard() {
  const { openNote } = useObsidianStore()
  const info = useCaptureInfo()
  const d = info.data
  if (!d) return null
  return (
    <Section title="Capture memory" icon={<Brain className="h-3 w-3 text-[#a78bfa]" />}>
      {/* pipeline stats */}
      <div className="flex flex-wrap gap-1 px-2 pb-2 pt-1 text-[10px] text-[#8e8e8e]">
        <span className="rounded bg-[#252525] px-1.5 py-0.5">{d.stats.captures} captures</span>
        <span className="rounded bg-[#252525] px-1.5 py-0.5">{d.stats.folds} folded</span>
        <span className="rounded bg-[#252525] px-1.5 py-0.5">{d.stats.redactions} redacted</span>
        <span className="rounded bg-[#252525] px-1.5 py-0.5">
          {d.stats.actions.resolved}/{d.stats.actions.resolved + d.stats.actions.open} fixes verified
        </span>
        <span className="rounded bg-[#252525] px-1.5 py-0.5">{d.stats.memory.foldersSummarized} folders in memory</span>
        {d.stats.memory.jobsPending > 0 && (
          <span className="rounded bg-[#30250f] px-1.5 py-0.5 text-[#f2b74a]">{d.stats.memory.jobsPending} memory job{d.stats.memory.jobsPending > 1 ? 's' : ''} pending</span>
        )}
      </div>
      {/* rolling folder summaries (Tier-1 memory) */}
      {d.folderSummaries.map((f) => (
        <details key={f.folderId} className="border-t border-[#232323]">
          <summary className="cursor-pointer px-3 py-1.5 text-[11px] text-[#dcddde] hover:bg-[#252525]">
            {f.folderName} <span className="text-[#5a5a5a]">· {f.noteCount} notes</span>
          </summary>
          <div className="whitespace-pre-wrap px-3 pb-2 text-[11px] leading-relaxed text-[#8e8e8e]">{f.summary}</div>
        </details>
      ))}
      {d.folderSummaries.length === 0 && (
        <div className="px-3 py-1.5 text-[11px] text-[#6a6a6a]">
          No folder memories yet — capture something (Alt+S) and the folder summary recompresses on the queue.
        </div>
      )}
      {/* recent captures */}
      {d.recent.length > 0 && (
        <div className="border-t border-[#232323] pt-1">
          <div className="px-3 pb-1 text-[10px] uppercase tracking-wide text-[#6a6a6a]">Recent captures</div>
          {d.recent.slice(0, 6).map((r) => (
            <button key={r.id} className="tree-item w-full" onClick={() => openNote(r.id)} title={r.title}>
              <FileText className="h-3 w-3 shrink-0 text-[#8e8e8e]" />
              <span className="truncate">{r.title}</span>
              {(r.occurrences > 1 || (r.redacted && Number(r.redacted) > 0)) && (
                <span className="ml-auto flex shrink-0 items-center gap-1">
                  {r.occurrences > 1 && (
                    <span className="rounded bg-[#30250f] px-1 text-[9px] text-[#f2b74a]">×{r.occurrences}</span>
                  )}
                  {r.redacted && Number(r.redacted) > 0 && (
                    <span className="rounded bg-[#3a1d1d] px-1 text-[9px] text-[#e57373]">{r.redacted}</span>
                  )}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </Section>
  )
}

function Header({ title, subtitle }: { title: string; subtitle?: string }) {
  const close = () => useObsidianStore.getState().setRightSidebar(false)
  return (
    <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#2a2a2a] px-3">
      <div className="min-w-0">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8e8e8e] truncate">{subtitle || title}</div>
      </div>
      <div className="flex items-center gap-1">
        <button className="ribbon-btn !h-6 !w-6" title="Layout" />
        <button className="ribbon-btn !h-6 !w-6" title="Close" onClick={close}>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}

function Section({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <div className="border-b border-[#2a2a2a]">
      <button
        className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-[#8e8e8e] hover:bg-[#2a2a2a]"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <ChevronRight className="h-3 w-3 rotate-90" /> : <ChevronRight className="h-3 w-3" />}
        {icon}
        <span className="truncate">{title}</span>
      </button>
      {open && <div>{children}</div>}
    </div>
  )
}
