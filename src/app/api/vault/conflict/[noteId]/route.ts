import { NextRequest, NextResponse } from 'next/server'
import { ensureTrustBoot } from '@/lib/trust-boot'
import { getConflictDetail } from '@/lib/vault'

// Phase 1 Local-first vault: the three-way payload behind a 409 —
// base (last synced bytes), ours (DB render), theirs (disk bytes) and a
// pre-computed merge suggestion for the editor's inline merge UI (§9.12).
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ noteId: string }> }
) {
  const { noteId } = await params
  await ensureTrustBoot()
  const detail = await getConflictDetail(noteId)
  if (!detail) {
    return NextResponse.json({ error: 'no vault conflict for this note' }, { status: 404 })
  }
  return NextResponse.json(detail)
}
