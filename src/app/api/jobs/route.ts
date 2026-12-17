import { NextRequest, NextResponse } from 'next/server'
import { enqueueJob, jobStats, recentJobs, isJobKind, requeueStaleJobs } from '@/lib/jobs'
import { drainJobs, registeredJobKinds } from '@/lib/job-worker'
import { reconcileAuditDeadDrop, recordAudit } from '@/lib/audit'
import { ensureTrustBoot } from '@/lib/trust-boot'

// Phase 0 Trust substrate (blueprint v1.2 §9.2): queue control surface.
//   GET  /api/jobs                      -> stats + recent jobs + registered kinds
//   POST /api/jobs { action: enqueue, kind, payload?, dedupKey?, maxAttempts?, runAfter? }
//   POST /api/jobs { action: drain, max? }
//   POST /api/jobs { action: reconcile-audit }   -> replay the audit dead-drop

export async function GET() {
  await ensureTrustBoot()
  const [stats, recent] = await Promise.all([jobStats(), recentJobs(20)])
  return NextResponse.json({
    stats,
    recent,
    registeredKinds: registeredJobKinds(),
  })
}

export async function POST(req: NextRequest) {
  await ensureTrustBoot()
  const body = await req.json()
  const action = String(body.action ?? '')

  if (action === 'enqueue') {
    if (!isJobKind(body.kind)) {
      return NextResponse.json({ error: `unknown job kind (expected one of: REINDEX_FOLDER, SYNC_VAULT, COMPRESS_FOLDER)` }, { status: 400 })
    }
    const result = await enqueueJob({
      kind: body.kind,
      payload: typeof body.payload === 'object' && body.payload !== null ? body.payload : {},
      dedupKey: typeof body.dedupKey === 'string' && body.dedupKey ? body.dedupKey : undefined,
      maxAttempts: typeof body.maxAttempts === 'number' ? body.maxAttempts : undefined,
      runAfter: typeof body.runAfter === 'string' ? new Date(body.runAfter) : undefined,
    })
    if (!result.deduped) {
      await recordAudit({
        action: 'job.enqueued',
        entityType: 'job',
        entityId: result.job.id,
        details: { kind: body.kind, payload: body.payload ?? {}, dedupKey: body.dedupKey ?? null },
      })
    }
    return NextResponse.json({ ok: true, ...result })
  }

  if (action === 'drain') {
    const summary = await drainJobs({
      max: typeof body.max === 'number' ? body.max : undefined,
    })
    return NextResponse.json({ ok: true, summary })
  }

  if (action === 'reconcile-audit') {
    const result = await reconcileAuditDeadDrop()
    return NextResponse.json({ ok: true, ...result })
  }

  if (action === 'reclaim-leases') {
    const reclaimed = await requeueStaleJobs()
    return NextResponse.json({ ok: true, reclaimed })
  }

  return NextResponse.json(
    { error: 'action must be one of: enqueue | drain | reconcile-audit | reclaim-leases' },
    { status: 400 }
  )
}
