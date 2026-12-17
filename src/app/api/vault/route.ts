import { NextRequest, NextResponse } from 'next/server'
import { ensureTrustBoot } from '@/lib/trust-boot'
import { db } from '@/lib/db'
import { recordAudit } from '@/lib/audit'
import {
  getVaultStatus,
  reconcileVault,
  resolveConflict,
  startVaultWatcher,
  stopVaultWatcher,
  getVaultConfig,
  type ConflictResolution,
} from '@/lib/vault'

// Phase 1 Local-first vault (blueprint v1.2 §9.3): control surface.
//   GET  /api/vault                       -> mirror status + conflicts
//   POST /api/vault { action: sync }                     -> full reconciliation
//   POST /api/vault { action: resolve, noteId, resolution, content? }
//                                                       -> resolve a 409 conflict
//   POST /api/vault { action: watch, enabled }           -> start/stop watcher
//   POST /api/vault { action: config, enabled?, root? }  -> persist config

export async function GET() {
  await ensureTrustBoot()
  const status = await getVaultStatus()
  return NextResponse.json(status)
}

export async function POST(req: NextRequest) {
  await ensureTrustBoot()
  const body = await req.json()
  const action = String(body.action ?? '')

  if (action === 'sync') {
    const result = await reconcileVault({ reason: 'api' })
    return NextResponse.json({ ok: result.ok, result })
  }

  if (action === 'resolve') {
    const noteId = String(body.noteId ?? '')
    const resolution = String(body.resolution ?? '')
    if (!noteId || !['ours', 'theirs', 'merged'].includes(resolution)) {
      return NextResponse.json(
        { error: 'noteId and resolution (ours | theirs | merged) are required' },
        { status: 400 }
      )
    }
    const result = await resolveConflict(
      noteId,
      resolution as ConflictResolution,
      typeof body.content === 'string' ? body.content : undefined
    )
    if (!result.ok) return NextResponse.json(result, { status: 409 })
    return NextResponse.json(result)
  }

  if (action === 'watch') {
    const enabled = body.enabled !== false
    const res = enabled ? await startVaultWatcher() : await stopVaultWatcher()
    return NextResponse.json({ ok: true, ...res })
  }

  if (action === 'config') {
    if (typeof body.enabled === 'boolean') {
      await db.setting.upsert({
        where: { key: 'vault.enabled' },
        update: { value: String(body.enabled) },
        create: { key: 'vault.enabled', value: String(body.enabled) },
      })
      await recordAudit({
        action: 'vault.config',
        entityType: 'system',
        details: { enabled: body.enabled },
      })
      if (body.enabled) await startVaultWatcher()
      else await stopVaultWatcher()
    }
    if (typeof body.root === 'string' && body.root.trim()) {
      await db.setting.upsert({
        where: { key: 'vault.root' },
        update: { value: body.root.trim() },
        create: { key: 'vault.root', value: body.root.trim() },
      })
      await recordAudit({
        action: 'vault.config',
        entityType: 'system',
        details: { root: body.root.trim() },
      })
    }
    const config = await getVaultConfig()
    return NextResponse.json({ ok: true, config })
  }

  return NextResponse.json(
    { error: 'action must be one of: sync | resolve | watch | config' },
    { status: 400 }
  )
}
