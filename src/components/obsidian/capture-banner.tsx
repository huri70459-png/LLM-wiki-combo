'use client'

// Phase 3 (blueprint v1.2 §9.5) — the note banner for the editor pane.
// Inline (§9.12), never modal. Two honest strips:
//   1. Redaction: "N secrets redacted" + which patterns fired + the audited
//      "reveal original" action. Redaction is never silent and never
//      irreversible; the reveal is the only surface that reads originals and
//      every call lands an audit row.
//   2. Actions: extracted fixes walk detected → suggested → attempted →
//      verified | failed. A suggested fix is NEVER counted as a resolution —
//      the user verifies it here.

import { useState } from 'react'
import { ShieldAlert, Eye, Wrench, RefreshCw, CheckCircle2, XCircle, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import {
  useRedaction,
  useRevealRedactions,
  useNoteActions,
  useActionStatus,
  useExtractFix,
} from '@/lib/queries'

const STATUS_STYLE: Record<string, string> = {
  detected: 'bg-[#3a2f14] text-[#e2c577]',
  suggested: 'bg-[#1d2f3a] text-[#8ab4f8]',
  attempted: 'bg-[#32250f] text-[#f2b74a]',
  verified: 'bg-[#123a25] text-[#4caf50]',
  failed: 'bg-[#3a1d1d] text-[#e57373]',
}

export function CaptureBanner({ noteId }: { noteId: string }) {
  const redaction = useRedaction(noteId)
  const actions = useNoteActions(noteId)
  const reveal = useRevealRedactions()
  const setStatus = useActionStatus()
  const extract = useExtractFix()
  const [revealed, setRevealed] = useState(false)
  const [revealData, setRevealData] = useState<Array<{ placeholder: string; patternName: string; original: string; entrySource: string }> | null>(null)

  const count = redaction.data?.count ?? 0
  const rows = actions.data?.actions ?? []
  if (count === 0 && rows.length === 0) return null

  return (
    <div className="shrink-0 border-b border-[#2a2a2a] text-[12px]">
      {/* Redaction strip — the original never renders inline, only on reveal */}
      {count > 0 && (
        <div className="flex flex-wrap items-center gap-2 bg-[#26191b] px-4 py-1.5 text-[#e57373]">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span className="font-medium">
            {count} secret{count > 1 ? 's' : ''} redacted
          </span>
          <span className="text-[#a05a5a]">
            patterns: {(redaction.data?.patterns ?? []).join(', ')}
          </span>
          <button
            className="ml-auto flex shrink-0 items-center gap-1 rounded bg-[#3a2a2c] px-2 py-0.5 text-[11px] hover:bg-[#453236]"
            disabled={reveal.isPending}
            onClick={() => {
              if (revealed) {
                setRevealed(false)
                return
              }
              reveal.mutate(
                { noteId },
                {
                  onSuccess: (data) => {
                    setRevealData(data.entries)
                    setRevealed(true)
                    toast('Originals revealed', {
                      description: 'The reveal was audited (redaction.reveal). Secrets stay in the access-controlled table — never in the note.',
                    })
                  },
                  onError: (e: Error) => toast('Reveal failed', { description: e.message }),
                }
              )
            }}
          >
            <Eye className="h-3 w-3" />
            {revealed ? 'Hide originals' : 'Reveal original'}
          </button>
          {revealed && revealData && (
            <div className="w-full rounded border border-[#4a3236] bg-[#1e1e1e] p-2 font-mono text-[11px] text-[#dcddde]">
              {revealData.map((e, i) => (
                <div key={i} className="flex flex-wrap items-baseline gap-2 py-0.5">
                  <span className="text-[#e57373]">{e.placeholder}</span>
                  <span className="text-[#5a5a5a]">←</span>
                  <span className="break-all text-[#dcddde]">{e.original}</span>
                  <span className="text-[#5a5a5a]">({e.patternName} · {e.entrySource})</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Actions strip — fix lifecycle with user-verified resolutions only */}
      {rows.length > 0 && (
        <div className="bg-[#1a1a1a] px-4 py-1.5 text-[#dcddde]">
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-[#6a6a6a]">
            <Wrench className="h-3 w-3" /> extracted fixes — a fix counts as resolved only once you verify it
          </div>
          {rows.map((a) => (
            <div key={a.id} className="mt-1 flex flex-wrap items-start gap-2 py-0.5">
              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${STATUS_STYLE[a.status] ?? 'bg-[#2a2a2a] text-[#8e8e8e]'}`}>
                {a.status}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[#dcddde]" title={a.summary}>{a.summary}</div>
                {(a.detail || a.result) && (
                  <details className="text-[#8e8e8e]">
                    <summary className="cursor-pointer text-[10px] text-[#6a6a6a] hover:text-[#a78bfa]">detail</summary>
                    <pre className="obs-scroll max-h-40 overflow-auto whitespace-pre-wrap rounded bg-[#181818] p-2 text-[11px] text-[#b8b9bb]">{a.result || a.detail}</pre>
                  </details>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {a.status === 'detected' && (
                  <button
                    className="obs-btn !px-2 !py-0.5 !text-[11px]"
                    disabled={extract.isPending}
                    title="Run the fix-extraction pass now"
                    onClick={() =>
                      extract.mutate({ noteId }, {
                        onSuccess: (res) => toast('Fix extracted', { description: res.action.summary }),
                        onError: (e: Error) => toast('Extraction failed', { description: e.message }),
                      })
                    }
                  >
                    <RefreshCw className="h-3 w-3" /> extract
                  </button>
                )}
                {a.status === 'suggested' && (
                  <button
                    className="obs-btn !px-2 !py-0.5 !text-[11px]"
                    disabled={setStatus.isPending}
                    title="Mark that you tried the fix"
                    onClick={() => setStatus.mutate({ id: a.id, noteId, status: 'attempted' })}
                  >
                    I tried it
                  </button>
                )}
                {a.status === 'attempted' && (
                  <>
                    <button
                      className="obs-btn !px-2 !py-0.5 !text-[11px] !text-[#4caf50]"
                      disabled={setStatus.isPending}
                      title="Verify — this is the only state that counts as a resolution"
                      onClick={() =>
                        setStatus.mutate(
                          { id: a.id, noteId, status: 'verified' },
                          { onSuccess: () => toast.success('Fix verified — counted as a resolution') }
                        )
                      }
                    >
                      <CheckCircle2 className="h-3 w-3" /> verified
                    </button>
                    <button
                      className="obs-btn !px-2 !py-0.5 !text-[11px] !text-[#e57373]"
                      disabled={setStatus.isPending}
                      onClick={() => setStatus.mutate({ id: a.id, noteId, status: 'failed' })}
                    >
                      <XCircle className="h-3 w-3" /> failed
                    </button>
                  </>
                )}
                {a.status === 'failed' && (
                  <button
                    className="obs-btn !px-2 !py-0.5 !text-[11px]"
                    disabled={setStatus.isPending}
                    title="Retry the fix (failed → attempted)"
                    onClick={() => setStatus.mutate({ id: a.id, noteId, status: 'attempted' })}
                  >
                    <RotateCcw className="h-3 w-3" /> retry
                  </button>
                )}
                {a.status === 'verified' && (
                  <span className="text-[10px] text-[#4caf50]">resolution — never re-opened</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
