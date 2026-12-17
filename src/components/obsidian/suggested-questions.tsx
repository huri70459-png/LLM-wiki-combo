'use client'

// Phase 2 (blueprint v1.2 §9.4): suggested questions for the active note —
// a cheap LLM pass cached forever against the note's content hash.
// Secondary surface per §9.12: collapsed by default in the editor, a panel
// in the right sidebar; clicking a chip opens the LLM Wiki query panel with
// the question prefilled and auto-asked.

import { useState } from 'react'
import { Sparkles, Loader2, RefreshCw } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useQuestions } from '@/lib/queries'
import { useObsidianStore } from '@/lib/store'

export function SuggestedQuestions({ noteId, variant = 'strip' }: { noteId: string; variant?: 'strip' | 'panel' }) {
  const [open, setOpen] = useState(variant === 'panel')
  const q = useQuestions(noteId, open || variant === 'panel')
  const qc = useQueryClient()
  const [regenerating, setRegenerating] = useState(false)

  const ask = (question: string) => {
    const s = useObsidianStore.getState()
    s.setWikiPrefill(question)
    s.openModal('wiki')
  }

  const regenerate = async () => {
    if (regenerating) return
    setRegenerating(true)
    try {
      await fetch(`/api/questions?noteId=${noteId}&force=1`)
      await qc.invalidateQueries({ queryKey: ['questions', noteId] })
    } finally {
      setRegenerating(false)
    }
  }

  const questions = q.data?.questions ?? []

  if (variant === 'strip') {
    return (
      <div className="border-b border-[#262626] px-4 py-1.5">
        <div className="flex items-center gap-2">
          <button
            className="flex shrink-0 items-center gap-1 text-[10px] uppercase tracking-wide text-[#6a6a6a] hover:text-[#a78bfa]"
            onClick={() => setOpen((v) => !v)}
          >
            <Sparkles className="h-3 w-3" /> Suggested questions {open ? '▾' : '▸'}
          </button>
          {q.isLoading && open && <Loader2 className="h-3 w-3 obs-spin text-[#6a6a6a]" />}
          {q.data?.cached && open && (
            <span className="text-[9px] text-[#4a4a4a]" title={`generated ${new Date(q.data.generatedAt).toLocaleString()} · served from content-hash cache`}>cached</span>
          )}
        </div>
        {open && (
          <div className="mt-1 flex flex-wrap gap-1 pb-1">
            {questions.map((question, i) => (
              <button
                key={i}
                className="rounded-full border border-[#3a2a5a] bg-[rgba(167,139,250,0.08)] px-2 py-0.5 text-[11px] text-[#c0aef5] hover:bg-[rgba(167,139,250,0.18)]"
                onClick={() => ask(question)}
                title="Ask the grounded wiki"
              >
                {question}
              </button>
            ))}
            {questions.length === 0 && !q.isLoading && (
              <span className="text-[10px] text-[#6a6a6a]">No suggestions for this note yet.</span>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div>
      <div className="flex items-center gap-1">
        <span className="flex-1 truncate text-[10px] uppercase tracking-wide text-[#6a6a6a]">Suggested questions</span>
        <button
          className="ribbon-btn !h-5 !w-5"
          title="Regenerate (content hash changed)"
          onClick={regenerate}
          disabled={regenerating || !noteId}
        >
          {regenerating ? <Loader2 className="h-3 w-3 obs-spin" /> : <RefreshCw className="h-3 w-3" />}
        </button>
      </div>
      <div className="mt-1 flex flex-col gap-1">
        {q.isLoading && <div className="text-[10px] text-[#6a6a6a]">Thinking…</div>}
        {questions.map((question, i) => (
          <button
            key={i}
            className="rounded bg-[#181818] px-2 py-1 text-left text-[11px] text-[#c0aef5] hover:bg-[#2a2a2a]"
            onClick={() => ask(question)}
            title="Ask the grounded wiki"
          >
            {question}
          </button>
        ))}
        {questions.length === 0 && !q.isLoading && (
          <div className="text-[10px] text-[#6a6a6a]">None yet — regenerate after editing.</div>
        )}
      </div>
    </div>
  )
}
