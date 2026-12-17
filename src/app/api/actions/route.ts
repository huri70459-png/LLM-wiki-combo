import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { listNoteActions, actionStats, recordAction, looksLikeError } from '@/lib/capture'
import { extractFixFromError } from '@/lib/wiki'

// GET /api/actions?noteId=<id> — Action rows for one note.
// GET /api/actions — recent Action rows + stats. `resolved` counts
// status='verified' ONLY: a suggested fix is never a resolution until the
// user verifies it (blueprint v1.2 §9.5, the Brain OS health rule).
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const noteId = searchParams.get('noteId')
  if (noteId) {
    const [actions, note] = await Promise.all([
      listNoteActions(noteId),
      db.note.findUnique({ where: { id: noteId }, select: { title: true } }),
    ])
    return NextResponse.json({ actions, noteTitle: note?.title ?? null, stats: await actionStats() })
  }
  const rows = await db.action.findMany({ orderBy: { updatedAt: 'desc' }, take: 30 })
  const noteTitles = new Map(
    (await db.note.findMany({ select: { id: true, title: true }, take: 500 })).map((n) => [n.id, n.title])
  )
  return NextResponse.json({
    actions: rows.map((a) => ({ ...a, noteTitle: noteTitles.get(a.noteId) ?? '(deleted note)' })),
    stats: await actionStats(),
  })
}

// POST /api/actions — re-run fix extraction for an existing note (recovery
// path when the capture-time pass failed or the note predates Phase 3).
// body: { noteId: string }
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const noteId = typeof body.noteId === 'string' ? body.noteId : ''
  if (!noteId) return NextResponse.json({ error: 'noteId required' }, { status: 400 })

  const note = await db.note.findUnique({ where: { id: noteId }, select: { title: true, content: true } })
  if (!note) return NextResponse.json({ error: 'note not found' }, { status: 404 })

  // the stored content is already redacted (it went through the gate); the
  // LLM only ever sees the redacted text
  if (!looksLikeError(note.content)) {
    return NextResponse.json({ error: 'no error pattern detected in this note' }, { status: 400 })
  }
  const fix = await extractFixFromError({ noteTitle: note.title, errorText: note.content }).catch(() => null)
  if (!fix) {
    return NextResponse.json({ error: 'extraction returned no usable fix' }, { status: 502 })
  }
  const action = await recordAction(noteId, {
    status: 'suggested',
    summary: fix.summary,
    detail: fix.detail,
  })
  return NextResponse.json({ ok: true, action })
}
