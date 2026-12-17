import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { speak } from '@/lib/ai'
import { recordAudit } from '@/lib/audit'
import { generatePodcastScript } from '@/lib/wiki'
import { readFolderSummary } from '@/lib/capture'
import {
  DEFAULT_PODCAST_HOSTS,
  countWords,
  exceedsWordLimit,
  findCachedAsset,
  mergeWavBuffers,
  putAsset,
  resolveGeneratorsEnabled,
  resolveGeneratorsWordLimit,
  sha256Hex,
  targetPodcastTurns,
  type AssetRow,
} from '@/lib/generators'

// Phase 4 (blueprint v1.2 §9.6, fixes F9) — Audio Overview.
// An LLM pass turns a note (or a Phase 3 folder digest) into a two-host
// podcast script; the EXISTING TTS route synthesizes the alternating voices;
// the merged WAV is attached to the source as a sha256-identified Asset.
// No new AI infrastructure — only composition.
//
// Output contract (§9.6): { assetId, mimeType, sourceNoteId, generatedAt,
// tokenCost } on every path; cached:true means the sha256 ledger already had
// this (kind, contentHash) pair and nothing was paid again.

interface AudioSource {
  sourceNoteId: string // note id or "folder:<id>"
  sourceTitle: string
  text: string
  folderId: string | null
  isFolder: boolean
  words: number
}

async function loadSource(body: { noteId?: string; folderId?: string }): Promise<AudioSource | { error: string; status: number }> {
  if (body.noteId) {
    const note = await db.note.findUnique({ where: { id: body.noteId } })
    if (!note) return { error: 'note-not-found', status: 404 }
    return {
      sourceNoteId: note.id,
      sourceTitle: note.title,
      text: note.content,
      folderId: note.folderId,
      isFolder: false,
      words: countWords(note.content),
    }
  }
  if (body.folderId) {
    const folder = await db.folder.findUnique({ where: { id: body.folderId } })
    if (!folder) return { error: 'folder-not-found', status: 404 }
    const digest = await readFolderSummary(folder.id)
    if (!digest || !digest.summary.trim()) {
      return { error: 'folder-digest-missing', status: 400 }
    }
    return {
      sourceNoteId: `folder:${folder.id}`,
      sourceTitle: `${folder.name} (folder digest)`,
      text: digest.summary,
      folderId: folder.id,
      isFolder: true,
      words: countWords(digest.summary),
    }
  }
  return { error: 'source-required', status: 400 }
}

function audioResponse(asset: AssetRow, extra: Record<string, unknown>) {
  return {
    ok: true,
    kind: 'audio-overview',
    assetId: asset.id,
    mimeType: asset.mimeType,
    sourceNoteId: asset.sourceNoteId,
    sourceTitle: asset.sourceTitle,
    generatedAt: asset.generatedAt,
    tokenCost: asset.tokenCost,
    bytes: asset.byteSize,
    sha256: asset.sha256,
    audioUrl: `/api/assets/${asset.id}`,
    ...extra,
  }
}

export async function POST(req: NextRequest) {
  const t0 = Date.now()
  try {
    const body = await req.json()
    const actor = typeof body.actor === 'string' && body.actor ? body.actor.slice(0, 120) : 'shell'

    // §9.14 rollback: GENERATORS_ENABLED=false / generators.enabled=false
    if (!(await resolveGeneratorsEnabled())) {
      return NextResponse.json({ ok: false, error: 'generators-disabled' }, { status: 503 })
    }

    const source = await loadSource(body)
    if ('error' in source) {
      return NextResponse.json({ ok: false, error: source.error }, { status: source.status })
    }

    // §9.6 cost guardrail: refuse above the word limit without explicit confirm
    const limit = await resolveGeneratorsWordLimit()
    if (exceedsWordLimit(source.words, limit) && body.confirm !== true) {
      await recordAudit({
        actor,
        action: 'generator.refused',
        entityType: source.isFolder ? 'folder' : 'note',
        entityId: source.sourceNoteId,
        details: { kind: 'audio-overview', reason: 'note-too-large', words: source.words, limit },
      })
      return NextResponse.json(
        { ok: false, error: 'note-too-large', words: source.words, limit, confirmRequired: true },
        { status: 422 }
      )
    }

    // the sha256 ledger: an unchanged source reuses the cached asset
    const contentHash = sha256Hex(source.text)
    const cached = await findCachedAsset('audio-overview', contentHash)
    if (cached) {
      const script = (() => {
        try {
          const p = JSON.parse(cached.payload)
          if (p && typeof p === 'object' && Array.isArray(p.turns)) return p
        } catch {
          /* payload is optional */
        }
        return null
      })()
      await recordAudit({
        actor,
        action: 'generator.run',
        entityType: source.isFolder ? 'folder' : 'note',
        entityId: source.sourceNoteId,
        details: {
          kind: 'audio-overview',
          cached: true,
          assetId: cached.id,
          words: source.words,
          tokenCost: cached.tokenCost,
          durationMs: Date.now() - t0,
        },
      })
      return NextResponse.json(
        audioResponse(cached, {
          cached: true,
          words: source.words,
          ...(script ? { title: script.title, turns: script.turns.length } : {}),
        })
      )
    }

    // 1. the script pass (two hosts, turn count capped by source length)
    const script = await generatePodcastScript({
      title: source.sourceTitle,
      sourceText: source.text,
      targetTurns: targetPodcastTurns(source.words),
    })
    if (!script) {
      return NextResponse.json({ ok: false, error: 'script-generation-failed' }, { status: 500 })
    }

    // 2. TTS composition — one existing-route call per turn, hosts alternate.
    // A provider 429 (throttle) gets a short backoff retry: transient throttling
    // must not void a request the user already waited for. Give up honestly
    // after the retries.
    const segments: Buffer[] = []
    for (const turn of script.turns) {
      const voice = DEFAULT_PODCAST_HOSTS[turn.host === 'B' ? 1 : 0]
      let base64: string | null = null
      let lastError: string | null = null
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          base64 = await speak({ text: turn.text, voice })
          lastError = null
          break
        } catch (e: any) {
          lastError = String(e?.message ?? 'tts failed')
          const throttled = /429|too many/i.test(lastError)
          if (!throttled || attempt === 2) break
          await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)))
        }
      }
      if (lastError || !base64) {
        return NextResponse.json(
          { ok: false, error: /429|too many/i.test(lastError ?? '') ? 'tts-rate-limited' : 'tts-failed', voice },
          { status: 500 }
        )
      }
      segments.push(Buffer.from(base64, 'base64'))
    }

    // 3. one attached asset — the segments must become ONE valid WAV
    const merged = mergeWavBuffers(segments)
    if (!merged.ok) {
      return NextResponse.json({ ok: false, error: merged.error }, { status: 500 })
    }

    const asset = await putAsset({
      kind: 'audio-overview',
      sourceNoteId: source.sourceNoteId,
      sourceContentHash: contentHash,
      sourceTitle: source.sourceTitle,
      mimeType: 'audio/wav',
      payload: JSON.stringify({ title: script.title, turns: script.turns }),
      bytes: merged.buffer,
      tokenCost: script.tokenCost,
    })

    await recordAudit({
      actor,
      action: 'generator.run',
      entityType: source.isFolder ? 'folder' : 'note',
      entityId: source.sourceNoteId,
      details: {
        kind: 'audio-overview',
        cached: false,
        assetId: asset.id,
        words: source.words,
        turns: script.turns.length,
        tokenCost: script.tokenCost,
        byteSize: asset.byteSize,
        confirmed: body.confirm === true,
        durationMs: Date.now() - t0,
      },
    })

    return NextResponse.json(
      audioResponse(asset, {
        cached: false,
        words: source.words,
        title: script.title,
        turns: script.turns.length,
      })
    )
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? 'audio overview failed' }, { status: 500 })
  }
}
