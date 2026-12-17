import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { recordAudit } from '@/lib/audit'
import { ACTION_TRANSITIONS, isActionStatus, type ActionStatus } from '@/lib/capture'

// PUT /api/actions/[id] — walk the fix lifecycle (blueprint v1.2 §9.5):
// detected → suggested → attempted → verified | failed.
//   - `verified` is terminal: a verified fix is a resolution and stays one.
//   - `failed` reopens only to `attempted` (a retry).
// Every transition is audited as action.status; the body may carry a
// human `result` note ("ran npm install, tests green").
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const next = typeof body.status === 'string' ? body.status : ''
  if (!isActionStatus(next)) {
    return NextResponse.json({ error: `status must be one of detected|suggested|attempted|verified|failed` }, { status: 400 })
  }

  const row = await db.action.findUnique({ where: { id } })
  if (!row) return NextResponse.json({ error: 'action not found' }, { status: 404 })

  const from = row.status as ActionStatus
  const allowed = ACTION_TRANSITIONS[from]
  if (!allowed.includes(next)) {
    return NextResponse.json(
      { error: `illegal transition ${from} → ${next} (allowed: ${allowed.join(', ') || 'none — terminal'})` },
      { status: 400 }
    )
  }

  const result = typeof body.result === 'string' ? body.result.slice(0, 2000) : row.result
  const updated = await db.action.update({
    where: { id },
    data: { status: next, ...(typeof body.result === 'string' ? { result } : {}) },
  })
  await recordAudit({
    action: 'action.status',
    entityType: 'note',
    entityId: row.noteId,
    details: { actionId: id, from, to: next, summary: row.summary.slice(0, 120) },
  })
  return NextResponse.json({
    ok: true,
    action: { ...updated, noteTitle: undefined },
    resolved: next === 'verified', // verified-only counting, never suggested
  })
}
