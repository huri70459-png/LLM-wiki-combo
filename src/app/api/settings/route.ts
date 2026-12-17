import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export async function GET() {
  const settings = await db.setting.findMany()
  const obj: Record<string, string> = {}
  settings.forEach((s) => (obj[s.key] = s.value))
  return NextResponse.json(obj)
}

export async function PUT(req: NextRequest) {
  const body = await req.json()
  const { key, value } = body
  const s = await db.setting.upsert({
    where: { key },
    update: { value: String(value) },
    create: { key, value: String(value) },
  })
  return NextResponse.json(s)
}
