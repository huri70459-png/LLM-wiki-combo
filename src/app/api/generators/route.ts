import { NextRequest, NextResponse } from 'next/server'
import { getGeneratorsInfo, listAssetsForNote, resolveGeneratorsEnabled, resolveGeneratorsWordLimit } from '@/lib/generators'

// Phase 4 (blueprint v1.2 §9.6): generators read model.
//   GET /api/generators            — global view (ops stats, recent assets)
//   GET /api/generators?noteId=…   — assets attached to one note (editor panel)

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const noteId = searchParams.get('noteId')
  if (noteId) {
    const [enabled, wordLimit, assets] = await Promise.all([
      resolveGeneratorsEnabled(),
      resolveGeneratorsWordLimit(),
      listAssetsForNote(noteId),
    ])
    return NextResponse.json({ enabled, wordLimit, assets })
  }
  return NextResponse.json(await getGeneratorsInfo())
}
