import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { getAsset, ASSETS_DIR } from '@/lib/generators'
import { getVaultConfig } from '@/lib/vault'

// Phase 4 (§9.6): serve a generated artifact. Binary assets (audio) live at
// <VAULT_ROOT>/.assets/<sha256>.<ext> named by content hash — immutable by
// construction, so the cache headers can be aggressive. When the vault is
// rolled off (§9.14) the bytes fall back to the Asset row's base64 payload.

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const asset = await getAsset(id)
  if (!asset) {
    return NextResponse.json({ ok: false, error: 'asset-not-found' }, { status: 404 })
  }

  const headers = {
    'content-type': asset.mimeType,
    'cache-control': 'public, max-age=31536000, immutable',
  }

  // binary artifact on disk
  if (asset.bytesPath) {
    const cfg = await getVaultConfig()
    const abs = path.join(cfg.root, ASSETS_DIR, path.basename(asset.bytesPath))
    try {
      const buf = fs.readFileSync(abs)
      return new NextResponse(new Uint8Array(buf), { headers })
    } catch {
      // file vanished (vault root moved?) — fall through to the payload
    }
  }

  // payload fallback: base64 audio (vault off) or the inline text artifact
  if (asset.mimeType === 'audio/wav' && asset.payload) {
    return new NextResponse(new Uint8Array(Buffer.from(asset.payload, 'base64')), { headers })
  }
  if (asset.payload) {
    return new NextResponse(asset.payload, { headers })
  }
  return NextResponse.json({ ok: false, error: 'asset-bytes-missing' }, { status: 404 })
}
