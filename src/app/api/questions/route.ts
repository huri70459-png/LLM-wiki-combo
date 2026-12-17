import { NextRequest, NextResponse } from 'next/server'
import { createHash } from 'crypto'
import { db } from '@/lib/db'
import { generateSuggestedQuestions } from '@/lib/wiki'
import { recordAudit } from '@/lib/audit'

// Suggested questions (blueprint v1.2 §9.4).
//
// GET  /api/questions?noteId=<id>        → cached or freshly generated set
// GET  /api/questions?noteId=<id>&force=1 → regenerate + recache
//
// Cache contract: one Setting row per note (key "sq:<noteId>") holding the
// content hash the questions were derived from. A read is served from cache
// whenever the hash matches — the ~500-token LLM pass only runs on first
// ask or after a real content change, so a cached read answers within
// milliseconds. The row is deleted with the note (notes/[id] DELETE).

const SETTING_PREFIX = 'sq:'

interface QuestionCache {
  hash: string
  questions: string[]
  generatedAt: string
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const noteId = (searchParams.get('noteId') || '').trim()
  const force = searchParams.get('force') === '1'
  if (!noteId) return NextResponse.json({ error: 'noteId required' }, { status: 400 })

  const note = await db.note.findUnique({
    where: { id: noteId },
    select: { id: true, title: true, content: true },
  })
  if (!note) return NextResponse.json({ error: 'note not found' }, { status: 404 })

  const hash = createHash('sha256').update(note.title + '\n' + note.content).digest('hex')
  const key = SETTING_PREFIX + noteId

  if (!force) {
    const cached = await db.setting.findUnique({ where: { key } })
    if (cached) {
      try {
        const parsed = JSON.parse(cached.value) as QuestionCache
        if (parsed.hash === hash) {
          return NextResponse.json({
            questions: parsed.questions,
            cached: true,
            contentHash: hash,
            generatedAt: parsed.generatedAt,
          })
        }
      } catch {
        // corrupt cache row → regenerate below
      }
    }
  }

  let questions: string[] = []
  try {
    questions = await generateSuggestedQuestions({
      noteId,
      title: note.title,
      content: note.content,
    })
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message ?? 'question generation failed' },
      { status: 502 },
    )
  }

  const cache: QuestionCache = {
    hash,
    questions,
    generatedAt: new Date().toISOString(),
  }
  await db.setting.upsert({
    where: { key },
    create: { key, value: JSON.stringify(cache) },
    update: { value: JSON.stringify(cache) },
  })
  await recordAudit({
    action: 'wiki.suggested-questions',
    entityType: 'wiki',
    entityId: noteId,
    details: { count: questions.length, contentHash: hash, forced: force },
  })

  return NextResponse.json({
    questions,
    cached: false,
    contentHash: hash,
    generatedAt: cache.generatedAt,
  })
}
