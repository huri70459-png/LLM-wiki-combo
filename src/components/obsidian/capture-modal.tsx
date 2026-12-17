'use client'

// Phase 3 (blueprint v1.2 §9.5) — the Zero-Save Capture dialog. Alt+S opens
// it anywhere in the shell; one Ctrl+Enter runs the whole gate:
//   redact (secrets replaced before the row exists) → fold (exact duplicates
//   inside the configurable window merge into one note) → route (folder
//   scoring with a confidence value, Inbox fallback) → create + audit + vault
//   mirror + the COMPRESS_FOLDER memory job.
// The result card is honest: it always says WHERE the capture went and WHY
// (confidence / fallback), whether it folded, how many secrets were replaced
// and whether an error-dump analyzer pass landed a suggested fix.

import { useEffect, useRef, useState } from 'react'
import { Zap, FolderTree, Layers, ShieldAlert, Wrench, ArrowRight, X, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useObsidianStore } from '@/lib/store'
import { useCapture, useCaptureInfo, type CaptureResult } from '@/lib/queries'

export function CaptureModal() {
  const s = useObsidianStore()
  const capture = useCapture()
  const info = useCaptureInfo()
  const [text, setText] = useState('')
  const [title, setTitle] = useState('')
  const [result, setResult] = useState<CaptureResult | null>(null)
  const [showTitle, setShowTitle] = useState(false)
  const textRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { textRef.current?.focus() }, [])

  const submit = () => {
    const body = text.trim()
    if (!body || capture.isPending) return
    capture.mutate(
      { text: body, ...(title.trim() ? { title: title.trim() } : {}) },
      {
        onSuccess: (res) => {
          setResult(res)
          if (res.folded) {
            toast(`Folded into "${res.note?.title}" — occurrence ${res.occurrences}`, {
              description: `Exact duplicate inside the ${res.foldWindowHours} h fold window.`,
            })
          } else if (res.route) {
            toast(`Captured → ${res.route.folderName}`, {
              description: res.route.fallback
                ? 'Low confidence — filed to Inbox (never a wrong guess).'
                : `Confidence ${(res.route.confidence * 100).toFixed(0)}%.`,
            })
          }
          setText('')
          setTitle('')
          textRef.current?.focus()
        },
        onError: (err: Error) => toast('Capture failed', { description: err.message }),
      }
    )
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      submit()
    }
  }

  const disabled = info.data && info.data.enabled === false

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/40 pt-[12vh]" onClick={() => s.closeModal()}>
      <div
        className="w-[600px] max-w-[92vw] overflow-hidden rounded-lg border border-[#3a3a3a] bg-[#1e1e1e] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-[#2a2a2a] px-3 py-2">
          <Zap className="h-4 w-4 text-[#a78bfa]" />
          <span className="text-[13px] font-medium text-[#dcddde]">Quick capture</span>
          <span className="text-[11px] text-[#6a6a6a]">— zero-save: routed, deduped, redacted at the gate</span>
          <button className="ml-auto text-[#6a6a6a] hover:text-[#dcddde]" onClick={() => s.closeModal()} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        {disabled && (
          <div className="flex items-center gap-2 border-b border-[#2a2a2a] bg-[#252525] px-3 py-2 text-[12px] text-[#f2b74a]">
            <ShieldAlert className="h-3.5 w-3.5" />
            Capture pipeline disabled — enable it in Settings → Capture.
          </div>
        )}

        <div className="px-3 pt-3">
          <textarea
            ref={textRef}
            className="min-h-[110px] w-full resize-none rounded-md border border-[#2f2f2f] bg-[#181818] px-3 py-2.5 text-[14px] text-[#dcddde] outline-none placeholder:text-[#4a4a4a] focus:border-[#7c3aed]"
            placeholder="Paste anything — an idea, a link, a terminal error… (Ctrl+Enter to capture)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
          />
          {showTitle ? (
            <input
              className="mt-2 w-full rounded-md border border-[#2f2f2f] bg-[#181818] px-3 py-1.5 text-[12px] text-[#dcddde] outline-none placeholder:text-[#4a4a4a] focus:border-[#7c3aed]"
              placeholder="Title (optional) — leave empty to derive from the first line"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={onKey}
              autoFocus
            />
          ) : (
            <button
              className="mt-1 text-[11px] text-[#6a6a6a] hover:text-[#a78bfa]"
              onClick={() => setShowTitle(true)}
            >
              + explicit title
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 px-3 py-2.5 text-[11px] text-[#6a6a6a]">
          {info.data && (
            <>
              <span>fold window {info.data.foldWindowHours} h</span>
              <span>·</span>
              <span>{info.data.stats.captures} captures</span>
              <span>·</span>
              <span>{info.data.stats.folds} folds</span>
              <span>·</span>
              <span>{info.data.stats.redactions} redacted</span>
            </>
          )}
          <button
            className="ml-auto flex items-center gap-1.5 rounded-md bg-[#7c3aed] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-[#6d28d9] disabled:opacity-40"
            onClick={submit}
            disabled={!text.trim() || capture.isPending || !!disabled}
          >
            {capture.isPending ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
            Capture
          </button>
        </div>

        {result && result.ok && (
          <div className="border-t border-[#2a2a2a] bg-[#181818] px-3 py-2.5 text-[12px]">
            <div className="flex flex-wrap items-center gap-2">
              {result.folded ? (
                <span className="flex items-center gap-1 rounded bg-[#30250f] px-2 py-0.5 text-[#f2b74a]">
                  <Layers className="h-3 w-3" /> folded — occurrence {result.occurrences}
                </span>
              ) : (
                <span className="flex items-center gap-1 rounded bg-[#7c3aed]/20 px-2 py-0.5 text-[#a78bfa]">
                  <FolderTree className="h-3 w-3" /> {result.route?.folderName}
                  {result.route?.fallback
                    ? ' (Inbox fallback)'
                    : ` · ${(result.route ? result.route.confidence * 100 : 0).toFixed(0)}%`}
                </span>
              )}
              {result.redacted > 0 && (
                <span className="flex items-center gap-1 rounded bg-[#3a1d1d] px-2 py-0.5 text-[#e57373]">
                  <ShieldAlert className="h-3 w-3" /> {result.redacted} secret{result.redacted > 1 ? 's' : ''} redacted
                </span>
              )}
              {result.action && (
                <span className="flex items-center gap-1 rounded bg-[#123a25] px-2 py-0.5 text-[#4caf50]">
                  <Wrench className="h-3 w-3" /> {result.action.status === 'suggested' ? 'fix suggested' : 'error detected'}
                </span>
              )}
              {result.note && (
                <button
                  className="ml-auto flex items-center gap-1 text-[#a78bfa] hover:text-[#c4b5fd]"
                  onClick={() => {
                    s.openNote(result.note!.id, result.note!.title)
                    s.closeModal()
                  }}
                >
                  open note <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
            {result.action?.summary && (
              <div className="mt-1.5 text-[11px] text-[#8e8e8e]">
                fix: {result.action.summary}
              </div>
            )}
            {result.route && !result.route.fallback && result.route.ranked.length > 1 && (
              <div className="mt-1 text-[10px] text-[#5a5a5a]">
                runners-up: {result.route.ranked.slice(1).map((r) => `${r.name} (${(r.score * 100).toFixed(0)}%)`).join(', ')}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
