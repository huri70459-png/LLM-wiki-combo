import { NextRequest, NextResponse } from 'next/server'
import { captureText, looksLikeError, recordAction, getCaptureInfo, type ActionRow } from '@/lib/capture'
import { extractFixFromError } from '@/lib/wiki'

// POST /api/capture — the Zero-Save Capture entrypoint (blueprint v1.2 §9.5).
// body: { text: string, title?: string, actor?: string }
// The gate runs INSIDE captureText: redact FIRST, then fold (exact duplicate
// inside the configurable window), then route (folder scoring with a
// confidence value, Inbox fallback), then create + audit + vault sync + the
// COMPRESS_FOLDER memory job on the Phase 0 queue.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const text = typeof body.text === 'string' ? body.text : ''
  const actor = typeof body.actor === 'string' ? body.actor.slice(0, 120) : undefined

  const result = await captureText({
    text,
    title: typeof body.title === 'string' ? body.title : undefined,
    actor,
    source: actor?.startsWith('app:') ? 'app' : 'capture',
  })

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.error === 'text-required' ? 400 : 503 }
    )
  }

  // The analyzer (§9.5): a capture that looks like a terminal error gets ONE
  // extraction pass and lands an Action row. The LLM sees the REDACTED text.
  // A failed extraction is honest: the row lands as `detected`, never a
  // phantom suggestion — and never crashes the capture.
  let action: ActionRow | null = null
  if (!result.folded && result.redactedText && looksLikeError(result.redactedText) && result.note) {
    try {
      const fix = await extractFixFromError({ noteTitle: result.note.title, errorText: result.redactedText })
      action = await recordAction(result.note.id, {
        status: fix ? 'suggested' : 'detected',
        summary: fix?.summary ?? 'Error detected — fix extraction unavailable',
        detail: fix?.detail ?? 'The extraction pass did not return a usable fix. Re-run extraction from the note banner or the actions API.',
        actor,
      })
    } catch {
      action = await recordAction(result.note.id, {
        status: 'detected',
        summary: 'Error detected — fix extraction failed',
        detail: '',
        actor,
      }).catch(() => null)
    }
  }

  return NextResponse.json({
    ok: true,
    folded: result.folded,
    occurrences: result.occurrences,
    note: result.note,
    route: result.route,
    redacted: result.redacted,
    foldWindowHours: result.foldWindowHours,
    action,
  })
}

// GET /api/capture — the capture read model: pipeline config (fold window,
// budget, enabled), stats (captures/folds/redactions/actions/memory), recent
// captures and every folder's rolling summary. Powers the capture dialog,
// the Quick Capture app and the right-sidebar memory card.
export async function GET() {
  const info = await getCaptureInfo()
  return NextResponse.json(info)
}
