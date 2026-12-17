import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { seedApps } from '@/lib/seed'

export async function GET(req: NextRequest) {
  await seedApps()
  const all = req.nextUrl.searchParams.get('all') === '1'
  const apps = await db.app.findMany({
    where: all ? {} : { enabled: true },
    orderBy: { order: 'asc' },
  })
  return NextResponse.json(apps)
}

export async function POST(req: NextRequest) {
  const body = await req.json()
  const app = await db.app.create({
    data: {
      name: body.name || 'Untitled app',
      icon: body.icon || '📦',
      url: body.url || 'about:blank',
      category: body.category || 'general',
      description: body.description || '',
      order: Date.now(),
    },
  })
  return NextResponse.json(app)
}
