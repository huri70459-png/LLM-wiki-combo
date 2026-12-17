import { NextRequest, NextResponse } from 'next/server'
import { auditWiki } from '@/lib/wiki'

export async function POST() {
  try {
    const result = await auditWiki()
    return NextResponse.json({ ok: true, ...result })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? 'audit failed' }, { status: 500 })
  }
}
