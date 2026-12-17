import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { extractWikiLinks } from '@/lib/markdown'

// GET /api/graph
// Returns nodes (notes) and edges (wiki links between notes).
export async function GET() {
  const notes = await db.note.findMany({
    where: { type: 'markdown' },
    select: { id: true, title: true, content: true, updatedAt: true },
  })
  const titleMap = new Map<string, string>()
  notes.forEach((n) => titleMap.set(n.title.toLowerCase(), n.id))

  const nodes = notes.map((n) => {
    const out = extractWikiLinks(n.content)
    const links = new Set(
      out
        .map((l) => titleMap.get(l.toLowerCase()))
        .filter((x): x is string => !!x)
        .filter((id) => id !== n.id)
    )
    return { id: n.id, title: n.title, degree: links.size, updatedAt: n.updatedAt }
  })

  const edges: { source: string; target: string }[] = []
  const seen = new Set<string>()
  for (const n of notes) {
    const out = extractWikiLinks(n.content)
    for (const l of out) {
      const target = titleMap.get(l.toLowerCase())
      if (!target || target === n.id) continue
      const key = [n.id, target].sort().join('->')
      if (seen.has(key)) continue
      seen.add(key)
      edges.push({ source: n.id, target })
    }
  }
  return NextResponse.json({ nodes, edges })
}
