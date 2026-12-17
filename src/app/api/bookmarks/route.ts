import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export async function GET() {
  const bookmarks = await db.bookmark.findMany({
    orderBy: { order: 'asc' },
    include: { note: { select: { id: true, title: true } } },
  })
  return NextResponse.json(bookmarks)
}

export async function POST(req: NextRequest) {
  const body = await req.json()
  const bm = await db.bookmark.create({
    data: {
      title: body.title || 'Bookmark',
      path: body.path || body.title || '',
      noteId: body.noteId || null,
      order: Date.now(),
    },
  })
  return NextResponse.json(bm)
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  await db.bookmark.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
