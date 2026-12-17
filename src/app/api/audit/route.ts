import { NextRequest, NextResponse } from 'next/server'
import { listAuditEvents, auditEventStats, revisionStats, deadDropPath } from '@/lib/audit'
import fs from 'fs'

// Phase 0 Trust substrate (blueprint v1.2 §9.2): audit trail read surface.
//   GET /api/audit?limit=&entityType=&entityId=&action=
// Appends and reconciliations go through the note routes / boot hook; this
// route is the read model for the ops view and the verify suite.

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const limit = Number(searchParams.get('limit') ?? 50)
  const entityType = searchParams.get('entityType') ?? undefined
  const entityId = searchParams.get('entityId') ?? undefined
  const action = searchParams.get('action') ?? undefined

  const [events, actions, revisions] = await Promise.all([
    listAuditEvents({
      limit: Number.isFinite(limit) ? limit : 50,
      entityType: entityType || undefined,
      entityId: entityId || undefined,
      action: action || undefined,
    }),
    auditEventStats(),
    revisionStats(),
  ])

  let deadDrop: { path: string; lines: number } | null = null
  try {
    if (fs.existsSync(deadDropPath())) {
      const raw = fs.readFileSync(deadDropPath(), 'utf8')
      deadDrop = { path: deadDropPath(), lines: raw.split('\n').filter((l) => l.trim()).length }
    }
  } catch {
    // non-fatal: dead-drop inspection only
  }

  return NextResponse.json({ events, stats: { actions, revisions }, deadDrop })
}
