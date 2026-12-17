import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export async function GET() {
  const folders = await db.folder.findMany({
    orderBy: { order: 'asc' },
    include: { children: { orderBy: { order: 'asc' } } },
  })
  return NextResponse.json(folders)
}

export async function POST(req: NextRequest) {
  const body = await req.json()
  const folder = await db.folder.create({
    data: {
      name: body.name || 'New folder',
      parentId: body.parentId || null,
      order: Date.now(),
    },
  })
  return NextResponse.json(folder)
}

export async function PATCH(req: NextRequest) {
  const body = await req.json()
  const folder = await db.folder.update({
    where: { id: body.id },
    data: {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.parentId !== undefined ? { parentId: body.parentId || null } : {}),
      ...(body.collapsed !== undefined ? { collapsed: body.collapsed } : {}),
      ...(body.order !== undefined ? { order: body.order } : {}),
    },
  })
  return NextResponse.json(folder)
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  await db.folder.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
