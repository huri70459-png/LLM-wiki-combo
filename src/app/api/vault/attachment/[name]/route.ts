import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { getVaultConfig } from '@/lib/vault'

// Phase 1 Local-first vault: serve extracted attachments
// (<root>/.attachments/<sha256>.<ext>) so imported notes render their images
// inside the web editor. Names are strictly validated — no path traversal.

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params
  if (!/^[a-f0-9]{64}\.(png|jpg|gif|webp|svg)$/i.test(name)) {
    return NextResponse.json({ error: 'invalid attachment name' }, { status: 400 })
  }
  const cfg = await getVaultConfig()
  const abs = path.join(cfg.root, cfg.attachmentsDir, name)
  let buf: Buffer
  try {
    buf = fs.readFileSync(abs)
  } catch {
    return NextResponse.json({ error: 'not found' }, { status: 404 })
  }
  const ext = name.split('.').pop()!.toLowerCase()
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': 'public, max-age=31536000, immutable',
    },
  })
}
