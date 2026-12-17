'use client'

// Phase 4 (blueprint v1.2 §9.6, fixes F9): the generator panel — the editor
// surface for the three one-click transformations (§9.12: "one button in the
// editor toolbar"). Audio overview composes the TTS route into a two-host
// podcast attached to the note; the mind map renders as an interactive
// collapsible tree with a Mermaid export; the deck materializes flashcard
// notes the Flashcards app immediately studies.
//
// Every response is the §9.6 output contract, so the panel can render the
// same object the audit trail keeps: assetId, tokenCost, generatedAt, cached.

import { useCallback, useEffect, useState } from 'react'
import { Podcast, Network, Layers, Loader2, ChevronDown, ChevronRight, Download, ExternalLink, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { useObsidianStore, type GeneratorKind } from '@/lib/store'
import { useGenerate, useNoteAssets, useApps, type GeneratorResult, type MindmapOutlineView } from '@/lib/queries'

const KIND_META: Record<GeneratorKind, { label: string; icon: any; blurb: string }> = {
  audio: { label: 'Audio overview', icon: Podcast, blurb: 'two-host podcast of this note' },
  mindmap: { label: 'Mind map', icon: Network, blurb: '3-level map + Mermaid export' },
  deck: { label: 'Flashcard deck', icon: Layers, blurb: 'cloze + Q/A cards' },
}

function fmtBytes(n?: number): string {
  if (!n) return '—'
  if (n > 1_000_000) return `${(n / 1_000_000).toFixed(1)} MB`
  return `${Math.max(1, Math.round(n / 1000))} KB`
}

export function GeneratorPanel({ noteId }: { noteId: string }) {
  const generate = useGenerate()
  const assets = useNoteAssets(noteId)
  const apps = useApps()
  const generatorRequest = useObsidianStore((s) => s.generatorRequest)
  const [busy, setBusy] = useState<GeneratorKind | null>(null)
  const [results, setResults] = useState<Partial<Record<GeneratorKind, GeneratorResult>>>({})
  const [confirmPending, setConfirmPending] = useState<{ kind: GeneratorKind; words: number; limit: number } | null>(null)

  const runGenerator = useCallback(
    async (kind: GeneratorKind, opts?: { confirm?: boolean; export?: boolean }) => {
      setBusy(kind)
      setConfirmPending(null)
      try {
        const res = await generate.mutateAsync({ kind, noteId, ...(opts ?? {}) })
        setResults((r) => ({ ...r, [kind]: res }))
        if (res.ok) {
          toast.success(`${KIND_META[kind].label} ready${res.cached ? ' — cached, no new cost' : ''}`, {
            description: `${res.tokenCost ?? 0} tok · ${new Date(res.generatedAt ?? Date.now()).toLocaleTimeString()}`,
          })
        }
      } catch (e: any) {
        if (e?.status === 422 && e?.payload?.error === 'note-too-large') {
          setConfirmPending({ kind, words: e.payload.words ?? 0, limit: e.payload.limit ?? 20000 })
        } else if (e?.status === 503) {
          toast.warning('Generators are disabled', {
            description: 'Rollback mode — turn the pipeline back on in Settings → Generators.',
          })
        } else {
          toast.error(`${KIND_META[kind].label} failed`, { description: e?.payload?.error ?? e?.message })
        }
      } finally {
        setBusy(null)
      }
    },
    [generate, noteId]
  )

  // the command palette's one-click requests arrive through the store
  // (the Phase 2 wikiPrefill pattern): consume and clear, then generate
  useEffect(() => {
    if (!generatorRequest) return
    const kind = generatorRequest
    useObsidianStore.getState().setGeneratorRequest(null)
    runGenerator(kind)
  }, [generatorRequest, runGenerator])

  // note switch → fresh results area (assets chips re-fetch via the query key)
  useEffect(() => {
    setResults({})
    setConfirmPending(null)
  }, [noteId])

  const attached = assets.data?.assets ?? []
  const attachedByKind: Record<string, number> = {}
  for (const a of attached) attachedByKind[a.kind] = (attachedByKind[a.kind] ?? 0) + 1

  const openFlashcards = () => {
    const match = (apps.data as any[] | undefined)?.find((a) => a.name.toLowerCase() === 'flashcards')
    if (match) {
      useObsidianStore.getState().openApp({ id: match.id, name: match.name, url: match.url, icon: match.icon })
    } else {
      toast('Flashcards app is not enabled', { description: 'Enable it in Apps → Manage mounted apps.' })
    }
  }

  const showResultArea = busy !== null || confirmPending !== null || Object.keys(results).length > 0

  return (
    <div className="border-b border-[#262626] px-4 py-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          className="flex shrink-0 items-center gap-1 text-[10px] uppercase tracking-wide text-[#6a6a6a] hover:text-[#a78bfa]"
          title="One-click transformations of this note (Ctrl+P → Generate)"
          onClick={() => useObsidianStore.getState().openModal('command')}
        >
          <Wand2 className="h-3 w-3" /> Generate
        </button>
        <span className="h-3 w-px bg-[#2a2a2a]" />
        {(Object.keys(KIND_META) as GeneratorKind[]).map((kind) => {
          const meta = KIND_META[kind]
          const Icon = meta.icon
          return (
            <button
              key={kind}
              className="flex items-center gap-1 rounded border border-[#3a3a5a] bg-[rgba(167,139,250,0.06)] px-2 py-0.5 text-[11px] text-[#c0aef5] hover:bg-[rgba(167,139,250,0.16)] disabled:opacity-50"
              title={`${meta.label} — ${meta.blurb}`}
              disabled={busy !== null || assets.data?.enabled === false}
              onClick={() => runGenerator(kind)}
            >
              {busy === kind ? <Loader2 className="h-3 w-3 obs-spin" /> : <Icon className="h-3 w-3" />}
              {meta.label}
            </button>
          )
        })}
        {assets.data?.enabled === false && (
          <span className="rounded bg-[rgba(229,192,123,0.15)] px-1.5 py-0.5 text-[9px] text-[#e5c07b]">disabled — rollback mode</span>
        )}
        {Object.entries(attachedByKind).map(([kind, count]) => (
          <span
            key={kind}
            className="rounded bg-[#2a2a2a] px-1.5 py-0.5 text-[9px] text-[#8e8e8e]"
            title={`${count} ${kind} asset${count !== 1 ? 's' : ''} attached to this note (sha256 ledger)`}
          >
            {kind}: {count}
          </span>
        ))}
      </div>

      {showResultArea && (
        <div className="mt-2 space-y-2 pb-1">
          {confirmPending && (
            <div className="rounded border border-[#7c5c1e] bg-[#332912] px-3 py-2 text-[11px] text-[#e2c577]">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  This note is <b>{confirmPending.words.toLocaleString()}</b> words (guardrail: {confirmPending.limit.toLocaleString()}). A
                  generation this size multiplies LLM/TTS calls — confirm to proceed.
                </span>
                <div className="ml-auto flex gap-1.5">
                  <button className="obs-btn !py-0.5" onClick={() => setConfirmPending(null)}>Cancel</button>
                  <button className="obs-btn primary !py-0.5" onClick={() => runGenerator(confirmPending.kind, { confirm: true })}>
                    Generate anyway
                  </button>
                </div>
              </div>
            </div>
          )}
          {results.audio?.ok && <AudioResult result={results.audio} />}
          {results.mindmap?.ok && <MindmapResult result={results.mindmap} onExport={() => runGenerator('mindmap', { export: true })} />}
          {results.deck?.ok && <DeckResult result={results.deck} onOpenFlashcards={openFlashcards} />}
        </div>
      )}
    </div>
  )
}

function ResultMeta({ result, extra }: { result: GeneratorResult; extra?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[9px] text-[#6a6a6a]">
      {result.cached && (
        <span className="rounded bg-[rgba(76,175,80,0.15)] px-1.5 py-0.5 text-[#4caf50]" title="sha256 ledger hit — nothing was re-paid">
          cached
        </span>
      )}
      <span>{result.tokenCost ?? 0} tok</span>
      {extra && <span>· {extra}</span>}
      <span>· {new Date(result.generatedAt ?? Date.now()).toLocaleString()}</span>
      <span title="the §9.6 output contract">· asset {result.assetId?.slice(-6)}</span>
    </div>
  )
}

function AudioResult({ result }: { result: GeneratorResult }) {
  return (
    <div className="rounded border border-[#2a2a2a] bg-[#181818] px-3 py-2">
      <div className="mb-1 flex items-center gap-2 text-[12px] text-[#dcddde]">
        <Podcast className="h-3.5 w-3.5 text-[#a78bfa]" />
        <span className="truncate font-medium">{result.title || 'Audio overview'}</span>
        <span className="shrink-0 text-[9px] text-[#6a6a6a]">{result.turns} turns · two hosts</span>
      </div>
      {/* the attached asset — playable in two clicks from the note */}
      <audio controls preload="none" src={result.audioUrl} className="h-8 w-full max-w-[480px]" />
      <div className="mt-1">
        <ResultMeta result={result} extra={fmtBytes(result.bytes)} />
      </div>
    </div>
  )
}

function MindmapResult({ result, onExport }: { result: GeneratorResult; onExport: () => void }) {
  const [showMermaid, setShowMermaid] = useState(false)
  return (
    <div className="rounded border border-[#2a2a2a] bg-[#181818] px-3 py-2">
      <div className="mb-1.5 flex items-center gap-2 text-[12px] text-[#dcddde]">
        <Network className="h-3.5 w-3.5 text-[#a78bfa]" />
        <span className="truncate font-medium">Mind map</span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button className="obs-btn !py-0.5 !text-[10px]" onClick={() => setShowMermaid((v) => !v)}>
            {showMermaid ? 'Hide Mermaid' : 'View Mermaid'}
          </button>
          {result.exportNoteId ? (
            <button
              className="obs-btn !py-0.5 !text-[10px]"
              onClick={() => useObsidianStore.getState().openNote(result.exportNoteId!)}
            >
              <ExternalLink className="mr-1 inline h-3 w-3" /> Open exported note
            </button>
          ) : (
            <button className="obs-btn primary !py-0.5 !text-[10px]" onClick={onExport}>
              <Download className="mr-1 inline h-3 w-3" /> Export as Mermaid note
            </button>
          )}
        </div>
      </div>
      {result.outline && <MindMapTree outline={result.outline} />}
      {showMermaid && (
        <pre className="obs-scroll mt-1.5 max-h-40 overflow-auto rounded border border-[#2a2a2a] bg-[#0d0d0d] p-2 font-mono text-[10px] leading-relaxed text-[#c8c8c8]">
          {result.mermaid}
        </pre>
      )}
      <div className="mt-1">
        <ResultMeta result={result} extra={`${result.outline?.children.length ?? 0} branches`} />
      </div>
    </div>
  )
}

function DeckResult({ result, onOpenFlashcards }: { result: GeneratorResult; onOpenFlashcards: () => void }) {
  const cards = result.cards ?? []
  return (
    <div className="rounded border border-[#2a2a2a] bg-[#181818] px-3 py-2">
      <div className="mb-1.5 flex items-center gap-2 text-[12px] text-[#dcddde]">
        <Layers className="h-3.5 w-3.5 text-[#a78bfa]" />
        <span className="truncate font-medium">Flashcard deck · {cards.length} cards</span>
        {(result.rematerialized ?? 0) > 0 && (
          <span className="text-[9px] text-[#8e8e8e]">{result.rematerialized} re-materialized from cache</span>
        )}
        <button className="obs-btn !py-0.5 !text-[10px] ml-auto shrink-0" onClick={onOpenFlashcards}>
          <ExternalLink className="mr-1 inline h-3 w-3" /> Open Flashcards
        </button>
      </div>
      <div className="obs-scroll max-h-40 space-y-1 overflow-y-auto">
        {cards.map((c, i) => (
          <div key={i} className="flex items-start gap-2 rounded bg-[#141414] px-2 py-1 text-[11px]">
            <span className="shrink-0 rounded bg-[#2a2a2a] px-1 text-[9px] uppercase text-[#8e8e8e]">{c.type}</span>
            <span className="min-w-0 flex-1 truncate text-[#dcddde]">{c.front}</span>
            <span className="hidden max-w-[45%] truncate text-[#8e8e8e] md:block">{c.back}</span>
          </div>
        ))}
      </div>
      <div className="mt-1">
        <ResultMeta result={result} extra={`${cards.length} notes created`} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// MindMapTree — the "lightweight D3/markmap-style component" (§9.6): an
// interactive, collapsible map rendered from the 3-level outline. Pure React:
// every branch toggles, the root always shows.
// ---------------------------------------------------------------------------

function MindMapTree({ outline }: { outline: MindmapOutlineView }) {
  return (
    <div className="obs-scroll max-h-56 overflow-y-auto rounded border border-[#222] bg-[#141414] px-3 py-2">
      <div className="text-[13px] font-semibold text-[#c0aef5]">✦ {outline.topic}</div>
      <div className="mt-1 space-y-0.5">
        {outline.children.map((branch, i) => (
          <MapBranch key={i} topic={branch.topic} leaves={branch.children} />
        ))}
      </div>
    </div>
  )
}

function MapBranch({ topic, leaves }: { topic: string; leaves: Array<{ topic: string }> }) {
  const [open, setOpen] = useState(true)
  return (
    <div className="ml-1">
      <button
        className="flex items-center gap-1 rounded px-1 py-0.5 text-[12px] text-[#dcddde] hover:bg-[#252525]"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <ChevronDown className="h-3 w-3 text-[#6a6a6a]" /> : <ChevronRight className="h-3 w-3 text-[#6a6a6a]" />}
        <span>{topic}</span>
        <span className="text-[9px] text-[#4a4a4a]">{leaves.length}</span>
      </button>
      {open && (
        <div className="ml-5 border-l border-[#333] pl-2">
          {leaves.map((leaf, i) => (
            <div key={i} className="flex items-center gap-1.5 py-0.5 text-[11px] text-[#a8a8a8]">
              <span className="h-1 w-1 shrink-0 rounded-full bg-[#7c3aed]" />
              {leaf.topic}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
