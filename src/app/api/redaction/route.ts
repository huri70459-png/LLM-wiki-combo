import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { recordAudit } from '@/lib/audit'

// GET /api/redaction?noteId=<id> — redaction bookkeeping for the editor
// banner: how many secrets were replaced in this note and by which patterns.
// NEVER returns the originals — the access-controlled table answers only to
// the audited reveal action below.
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const noteId = searchParams.get('noteId')
  if (!noteId) return NextResponse.json({ error: 'noteId required' }, { status: 400 })
  const entries = await db.redactionEntry.findMany({
    where: { noteId },
    select: { placeholder: true, patternName: true, entrySource: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  })
  return NextResponse.json({
    count: entries.length,
    patterns: Array.from(new Set(entries.map((e) => e.patternName))),
    entries,
  })
}

// POST /api/redaction — the audited REVEAL action (blueprint v1.2 §9.5: "one
// click 'reveal original' … redaction is never silent and never
// irreversible"). body: { action: 'reveal', noteId }
// This is the ONLY surface in the codebase that reads RedactionEntry
// originals, and every call lands an audit row: the access-control model of
// a single-user local tool is the recorded, deliberate read.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  if (body.action !== 'reveal' || typeof body.noteId !== 'string' || !body.noteId) {
    return NextResponse.json({ error: 'action must be "reveal" with a noteId' }, { status: 400 })
  }
  const noteId = body.noteId
  const entries = await db.redactionEntry.findMany({
    where: { noteId },
    orderBy: { createdAt: 'asc' },
  })
  await recordAudit({
    action: 'redaction.reveal',
    entityType: 'note',
    entityId: noteId,
    details: { count: entries.length, patterns: Array.from(new Set(entries.map((e) => e.patternName))) },
  })
  return NextResponse.json({
    ok: true,
    count: entries.length,
    entries: entries.map((e) => ({
      placeholder: e.placeholder,
      patternName: e.patternName,
      original: e.original,
      entrySource: e.entrySource,
      revealedAt: new Date().toISOString(),
    })),
  })
}
