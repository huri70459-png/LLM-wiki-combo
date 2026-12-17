import { NextRequest, NextResponse } from 'next/server'
import { searchNotes, resolveSearchMode, ensureEmbeddingsFresh, embeddingStats } from '@/lib/retrieval'

// GET /api/search?q=...&mode=keyword|semantic|hybrid&limit=20[&meta=1]
//
// Phase 2 (blueprint v1.2 §9.4, fixes F4): hybrid retrieval v2. The response is
// an envelope { mode, effectiveMode, degraded, provider, results, took } so
// every consumer always knows WHICH mode answered (degraded=true means the
// embedding provider was unavailable and keyword-only answered instead —
// never a silent fallback). `meta=1` additionally returns sidecar stats.
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const q = (searchParams.get('q') || '').trim()
  const requestedMode = searchParams.get('mode')
  const limit = parseInt(searchParams.get('limit') || '20', 10)
  const wantMeta = searchParams.get('meta') === '1'

  if (!q) {
    const mode = await resolveSearchMode(requestedMode)
    return NextResponse.json({ mode, effectiveMode: mode, degraded: false, provider: null, results: [], took: 0 })
  }

  const mode = await resolveSearchMode(requestedMode)
  const search = await searchNotes({ query: q, mode, limit })
  const body: Record<string, unknown> = { ...search }
  if (wantMeta) {
    await ensureEmbeddingsFresh() // sidecar is already fresh from the search pass; stats read is cheap
    body.stats = await embeddingStats()
  }
  return NextResponse.json(body)
}
