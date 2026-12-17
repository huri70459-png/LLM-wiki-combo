'use client'

import { useState, useRef, useEffect } from 'react'
import { Sparkles, X, Globe, Send, Database, FileText, Loader2, AlertCircle, RefreshCw, ListTree, Plus } from 'lucide-react'
import { useObsidianStore } from '@/lib/store'
import { useIngestWiki, useQueryWiki, useAuditWiki, useWikiSources } from '@/lib/queries'
import { renderMarkdownLite } from '@/lib/markdown'
import { toast } from 'sonner'

type Tab = 'ingest' | 'query' | 'audit' | 'sources'

export function WikiModal() {
  const s = useObsidianStore()
  // a pending suggested-question prefill lands the modal directly on the
  // Query tab (QueryPanel consumes it at mount and auto-asks)
  const [tab, setTab] = useState<Tab>(
    useObsidianStore.getState().wikiPrefill ? 'query' : 'ingest'
  )
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50" onClick={() => s.closeModal()}>
      <div
        className="flex h-[80vh] w-[920px] max-w-[96vw] flex-col overflow-hidden rounded-lg border border-[#3a3a3a] bg-[#1e1e1e] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#2a2a2a] px-4">
          <div className="flex items-center gap-2">
            <div className="grid h-7 w-7 place-items-center rounded bg-gradient-to-br from-[#7c3aed] to-[#a78bfa]">
              <Sparkles className="h-4 w-4 text-white" />
            </div>
            <div>
              <div className="text-[14px] font-semibold text-[#dcddde]">LLM Wiki</div>
              <div className="text-[10px] text-[#6a6a6a]">Karpathy-style second brain · grounded retrieval · citation-validated answers</div>
            </div>
          </div>
          <button className="ribbon-btn !h-7 !w-7" onClick={s.closeModal} title="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex h-9 shrink-0 items-center gap-1 border-b border-[#2a2a2a] bg-[#1a1a1a] px-2 text-[12px]">
          <TabBtn active={tab === 'ingest'} onClick={() => setTab('ingest')} icon={<Globe className="h-3 w-3" />}>Ingest</TabBtn>
          <TabBtn active={tab === 'query'} onClick={() => setTab('query')} icon={<Send className="h-3 w-3" />}>Query</TabBtn>
          <TabBtn active={tab === 'audit'} onClick={() => setTab('audit')} icon={<Database className="h-3 w-3" />}>Audit</TabBtn>
          <TabBtn active={tab === 'sources'} onClick={() => setTab('sources')} icon={<FileText className="h-3 w-3" />}>Sources</TabBtn>
        </div>

        {/* Body */}
        <div className="obs-scroll min-h-0 flex-1 overflow-y-auto p-4">
          {tab === 'ingest' && <IngestPanel />}
          {tab === 'query' && <QueryPanel />}
          {tab === 'audit' && <AuditPanel />}
          {tab === 'sources' && <SourcesPanel />}
        </div>
      </div>
    </div>
  )
}

function TabBtn({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      className={`flex items-center gap-1.5 rounded px-2.5 py-1 ${active ? 'bg-[#2a2a2a] text-[#dcddde]' : 'text-[#8e8e8e] hover:bg-[#252525]'}`}
      onClick={onClick}
    >
      {icon}
      {children}
    </button>
  )
}

function IngestPanel() {
  const s = useObsidianStore()
  const ingest = useIngestWiki()
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [raw, setRaw] = useState('')
  const [mode, setMode] = useState<'url' | 'text'>('url')

  const onIngest = async () => {
    if (mode === 'url' && !url.trim()) { toast.error('Enter a URL'); return }
    if (mode === 'text' && !raw.trim()) { toast.error('Paste some text'); return }
    try {
      const res = await ingest.mutateAsync(mode === 'url' ? { url: url.trim(), title: title.trim() || undefined } : { raw: raw, title: title.trim() || 'Compiled note' })
      if (res.note) {
        s.openNote(res.note.id)
        toast.success('Wiki note compiled', { description: res.note.title })
        setUrl(''); setTitle(''); setRaw('')
      } else {
        toast.error('Ingest failed')
      }
    } catch (e: any) {
      toast.error('Ingest failed', { description: e.message })
    }
  }

  return (
    <div className="mx-auto max-w-[640px]">
      <div className="mb-4 rounded-md border border-[#2a2a2a] bg-[#181818] p-3 text-[12px] text-[#8e8e8e]">
        <div className="mb-1 font-semibold text-[#dcddde]">How it works</div>
        The LLM reads the source material and <b>compiles</b> it into an evergreen Markdown note — not a summary.
        It links concepts with <code className="rounded bg-[#2a2a2a] px-1">[[wiki links]]</code> to the rest of the vault,
        adds <span className="cm-tag">#tags</span>, and records the original URL.
      </div>

      <div className="mb-3 flex gap-2">
        <button className={`obs-btn ${mode === 'url' ? 'primary' : ''}`} onClick={() => setMode('url')}>
          <Globe className="h-3 w-3" /> URL
        </button>
        <button className={`obs-btn ${mode === 'text' ? 'primary' : ''}`} onClick={() => setMode('text')}>
          <FileText className="h-3 w-3" /> Paste text
        </button>
      </div>

      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[#8e8e8e]">Title (optional)</label>
      <input className="obs-input mb-3 w-full" placeholder="Note title" value={title} onChange={(e) => setTitle(e.target.value)} />

      {mode === 'url' ? (
        <>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[#8e8e8e]">Source URL</label>
          <input
            className="obs-input mb-3 w-full"
            placeholder="https://…  (article, doc, YouTube)"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') onIngest() }}
          />
          <div className="mb-3 text-[10px] text-[#6a6a6a]">Try a blog post, a documentation page, or a YouTube link.</div>
        </>
      ) : (
        <>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[#8e8e8e]">Source text</label>
          <textarea
            className="obs-input mb-3 h-40 w-full resize-none font-mono text-[12px]"
            placeholder="Paste an article, transcript, or notes…"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
          />
        </>
      )}

      <div className="flex items-center justify-between">
        <p className="text-[10px] text-[#6a6a6a]">Compiling can take 10–30s depending on source length.</p>
        <button className="obs-btn primary" onClick={onIngest} disabled={ingest.isPending}>
          {ingest.isPending ? <><Loader2 className="h-3 w-3 obs-spin" /> Compiling…</> : <><Sparkles className="h-3 w-3" /> Ingest source</>}
        </button>
      </div>

      <ExampleUrls onPick={(u) => { setMode('url'); setUrl(u) }} />
    </div>
  )
}

function ExampleUrls({ onPick }: { onPick: (u: string) => void }) {
  const examples = [
    { label: 'Karpathy LLM Wiki', url: 'https://karpathy.bearblog.dev/an-lm-wiki/' },
    { label: 'Obsidian Help — Markdown', url: 'https://help.obsidian.md/Editing+and+formatting/Basic+formatting+syntax' },
    { label: 'Andrej Karpathy — Blog', url: 'https://karpathy.bearblog.dev/' },
  ]
  return (
    <div className="mt-6 border-t border-[#2a2a2a] pt-3">
      <div className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-[#6a6a6a]">Example sources</div>
      <div className="flex flex-col gap-1">
        {examples.map((e) => (
          <button key={e.url} className="flex items-center justify-between rounded px-2 py-1.5 text-left text-[12px] hover:bg-[#2a2a2a]" onClick={() => onPick(e.url)}>
            <span className="text-[#dcddde]">{e.label}</span>
            <span className="truncate text-[10px] text-[#6a6a6a]">{e.url}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function QueryPanel() {
  const s = useObsidianStore()
  const q = useQueryWiki()
  // consume any prefilled question ONCE at mount (suggested-question chips);
  // initial state, not effect-set state — and the store slot is cleared so a
  // later reopen starts empty
  const [prefill] = useState(() => useObsidianStore.getState().wikiPrefill)
  const [question, setQuestion] = useState(prefill ?? '')
  const [answer, setAnswer] = useState<{
    answer: string
    cited: string[]
    citations?: Array<{ id: number; noteId: string; noteTitle: string; chunkIndex: number; span: string }>
    evidence?: Array<{ index: number; noteId: string; noteTitle: string; span: string; coverage: number }>
    refused?: boolean
    refusalReason?: string | null
    effectiveMode?: string
    degraded?: boolean
    durationMs?: number
  } | null>(null)
  const [showEvidence, setShowEvidence] = useState(false)
  const answerRef = useRef<HTMLDivElement>(null)

  const onAsk = async (askQ?: string) => {
    const questionText = (askQ ?? question).trim()
    if (!questionText) return
    setAnswer(null)
    try {
      const res = await q.mutateAsync({ question: questionText })
      setAnswer(res as any)
    } catch (e: any) {
      toast.error('Query failed', { description: e.message })
    }
  }

  // auto-ask the prefilled question once at mount; the answer arrives
  // asynchronously (mutation .then), never via synchronous effect setState
  useEffect(() => {
    if (!prefill) return
    useObsidianStore.getState().setWikiPrefill(null)
    let cancelled = false
    q.mutateAsync({ question: prefill })
      .then((res: any) => { if (!cancelled) setAnswer(res) })
      .catch((e: any) => { if (!cancelled) toast.error('Query failed', { description: e.message }) })
    return () => { cancelled = true }
  }, [])

  async function openByTitle(titleLower: string) {
    const res = await fetch('/api/notes?flat=1'); const d = await res.json()
    const m = (d.notes as any[]).find((n) => n.title.toLowerCase() === titleLower)
    if (m) { s.openNote(m.id); s.closeModal() }
    else toast(`No note named "${titleLower}"`)
  }

  // make wiki links clickable
  useEffect(() => {
    const el = answerRef.current
    if (!el) return
    const click = (e: MouseEvent) => {
      const t = (e.target as HTMLElement).closest('.internal-link') as HTMLElement | null
      if (t) {
        e.preventDefault()
        const tgt = t.getAttribute('data-target')
        if (tgt) openByTitle(tgt)
      }
    }
    el.addEventListener('click', click)
    return () => el.removeEventListener('click', click)
  }, [answer])

  const modeBadge = answer
    ? answer.refused
      ? { text: 'refused', cls: 'text-[#e5c07b] bg-[rgba(229,192,123,0.12)]' }
      : { text: `grounded · ${answer.effectiveMode ?? 'hybrid'}${answer.degraded ? ' (degraded)' : ''}`, cls: 'text-[#a78bfa] bg-[rgba(167,139,250,0.12)]' }
    : null

  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-3">
      <div className="rounded-md border border-[#2a2a2a] bg-[#181818] p-3 text-[12px] text-[#8e8e8e]">
        Ask anything. Answers are <b>grounded</b>: the shell retrieves evidence spans from the vault, the LLM may only
        answer from them, every <code className="rounded bg-[#2a2a2a] px-1">[n]</code> citation is validated against the
        retrieved spans — and if the vault can't support the question, it <b>refuses</b> with the closest evidence instead of guessing.
      </div>
      <div className="flex gap-2">
        <input
          className="obs-input flex-1"
          placeholder="e.g. What is the LLM Wiki method and how does it relate to Memory-Tier3?"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') onAsk() }}
        />
        <button className="obs-btn primary" onClick={() => onAsk()} disabled={q.isPending}>
          {q.isPending ? <><Loader2 className="h-3 w-3 obs-spin" /> Answering…</> : <><Send className="h-3 w-3" /> Ask</>}
        </button>
      </div>
      {answer && modeBadge && (
        <div className="flex items-center justify-between">
          <span className={`rounded px-2 py-0.5 text-[10px] ${modeBadge.cls}`}>{modeBadge.text}</span>
          {answer.durationMs != null && <span className="text-[10px] text-[#6a6a6a]">{answer.durationMs} ms · {answer.evidence?.length ?? 0} evidence spans</span>}
        </div>
      )}
      {answer && !answer.refused && (
        <div className="rounded-md border border-[#2a2a2a] bg-[#181818] p-4">
          <div className="mb-2 flex items-center gap-2 text-[10px] uppercase tracking-wide text-[#6a6a6a]">
            <Sparkles className="h-3 w-3 text-[#a78bfa]" /> LLM Wiki · grounded answer
          </div>
          <div ref={answerRef} className="obs-md" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(answer.answer) }} />
          {(answer.citations?.length ?? 0) > 0 && (
            <div className="mt-3 border-t border-[#2a2a2a] pt-3">
              <div className="mb-1.5 text-[10px] uppercase tracking-wide text-[#6a6a6a]">Validated citations ({answer.citations!.length})</div>
              <div className="flex flex-col gap-1.5">
                {answer.citations!.map((c) => (
                  <button
                    key={c.id}
                    className="rounded bg-[#202020] px-2 py-1.5 text-left hover:bg-[#2a2a2a]"
                    onClick={() => openByTitle(c.noteTitle.toLowerCase())}
                    title="Open the cited note"
                  >
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="rounded bg-[#3a2a5a] px-1 text-[#a78bfa]">[{c.id}]</span>
                      <span className="text-[#8ab4f8]">{c.noteTitle}</span>
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-[#8e8e8e] italic">"{c.span.length > 150 ? c.span.slice(0, 150) + '…' : c.span}"</div>
                  </button>
                ))}
              </div>
            </div>
          )}
          {(answer.evidence?.length ?? 0) > 0 && (
            <div className="mt-3 border-t border-[#2a2a2a] pt-2">
              <button className="text-[10px] text-[#6a6a6a] hover:text-[#8e8e8e]" onClick={() => setShowEvidence((v) => !v)}>
                {showEvidence ? '▾' : '▸'} Retrieved evidence ({answer.evidence!.length} spans)
              </button>
              {showEvidence && (
                <div className="mt-1.5 flex flex-col gap-1">
                  {answer.evidence!.map((e) => (
                    <div key={e.index} className="rounded bg-[#161616] px-2 py-1.5 text-[10px] text-[#8e8e8e]">
                      <span className="rounded bg-[#2a2a2a] px-1 text-[#a78bfa]">[{e.index}]</span>{' '}
                      <span className="text-[#8ab4f8]">{e.noteTitle}</span>
                      <span className="text-[#6a6a6a]"> · coverage {Math.round(e.coverage * 100)}%</span>
                      <div className="mt-0.5 truncate italic">"{e.span.length > 120 ? e.span.slice(0, 120) + '…' : e.span}"</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {answer?.refused && (
        <div className="rounded-md border border-[rgba(229,192,123,0.35)] bg-[rgba(229,192,123,0.06)] p-4">
          <div className="mb-2 flex items-center gap-2 text-[10px] uppercase tracking-wide text-[#e5c07b]">
            <AlertCircle className="h-3 w-3" /> Refused · {answer.refusalReason}
          </div>
          <div ref={answerRef} className="obs-md text-[13px]" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(answer.answer) }} />
        </div>
      )}
    </div>
  )
}

function AuditPanel() {
  const audit = useAuditWiki()
  const [result, setResult] = useState<{ orphans: string[]; suggestions: { a: string; b: string; reason: string }[] } | null>(null)
  const onAudit = async () => {
    try {
      const r = await audit.mutateAsync()
      setResult(r as any)
    } catch (e: any) {
      toast.error('Audit failed', { description: e.message })
    }
  }
  return (
    <div className="mx-auto max-w-[680px]">
      <div className="mb-4 rounded-md border border-[#2a2a2a] bg-[#181818] p-3 text-[12px] text-[#8e8e8e]">
        Audit scans the vault for <b>orphan notes</b> (no inbound or outbound links) and suggests candidate links between related notes.
      </div>
      <button className="obs-btn primary mb-4" onClick={onAudit} disabled={audit.isPending}>
        {audit.isPending ? <><Loader2 className="h-3 w-3 obs-spin" /> Auditing…</> : <><RefreshCw className="h-3 w-3" /> Run audit</>}
      </button>
      {result && (
        <div className="space-y-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[12px] font-semibold text-[#dcddde]">
              <ListTree className="h-4 w-4 text-[#a78bfa]" /> Orphan notes ({result.orphans.length})
            </div>
            <div className="flex flex-wrap gap-1">
              {result.orphans.length === 0 && <span className="text-[12px] text-[#6a6a6a]">No orphans — every note is linked.</span>}
              {result.orphans.map((o) => (
                <span key={o} className="rounded bg-[#2a2a2a] px-2 py-0.5 text-[11px]">{o}</span>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 flex items-center gap-2 text-[12px] font-semibold text-[#dcddde]">
              <Plus className="h-4 w-4 text-[#a78bfa]" /> Suggested links ({result.suggestions.length})
            </div>
            <div className="flex flex-col gap-1">
              {result.suggestions.length === 0 && <span className="text-[12px] text-[#6a6a6a]">No obvious link suggestions.</span>}
              {result.suggestions.map((sug, i) => (
                <div key={i} className="flex items-center gap-2 rounded bg-[#181818] px-2 py-1.5 text-[12px]">
                  <span className="text-[#8ab4f8]">{sug.a}</span>
                  <span className="text-[#6a6a6a]">↔</span>
                  <span className="text-[#8ab4f8]">{sug.b}</span>
                  <span className="ml-auto text-[10px] text-[#6a6a6a]">{sug.reason}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function SourcesPanel() {
  const src = useWikiSources()
  const s = useObsidianStore()
  if (src.isLoading) return <div className="p-4 text-[12px] text-[#6a6a6a]">Loading sources…</div>
  if (!src.data?.length) return <div className="p-4 text-[12px] text-[#6a6a6a]">No sources ingested yet. Try the Ingest tab.</div>
  return (
    <div className="mx-auto max-w-[760px]">
      <table className="w-full text-[12px]">
        <thead>
          <tr className="border-b border-[#2a2a2a] text-left text-[10px] uppercase tracking-wide text-[#6a6a6a]">
            <th className="py-1.5">Title</th>
            <th className="py-1.5">Type</th>
            <th className="py-1.5">Status</th>
            <th className="py-1.5">Updated</th>
          </tr>
        </thead>
        <tbody>
          {src.data.map((w: any) => (
            <tr key={w.id} className="border-b border-[#2a2a2a] hover:bg-[#2a2a2a]">
              <td className="py-1.5">
                <button className="text-[#8ab4f8] hover:underline" onClick={() => { s.openNote(w.noteId); s.closeModal() }}>
                  {w.note?.title ?? 'Untitled'}
                </button>
              </td>
              <td className="py-1.5 text-[#8e8e8e]">{w.sourceType}</td>
              <td className="py-1.5">
                <StatusBadge status={w.status} />
              </td>
              <td className="py-1.5 text-[#6a6a6a]">{new Date(w.updatedAt).toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { c: string; t: string }> = {
    pending: { c: 'text-[#e5c07b] bg-[rgba(229,192,123,0.1)]', t: 'pending' },
    processing: { c: 'text-[#8ab4f8] bg-[rgba(138,180,248,0.1)]', t: 'processing' },
    completed: { c: 'text-[#4caf50] bg-[rgba(76,175,80,0.1)]', t: 'completed' },
    failed: { c: 'text-[#e05555] bg-[rgba(224,85,85,0.1)]', t: 'failed' },
  }
  const s = map[status] || map.pending
  return <span className={`rounded px-1.5 py-0.5 text-[10px] ${s.c}`}>{s.t}</span>
}
