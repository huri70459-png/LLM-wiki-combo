import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { recordAudit } from '@/lib/audit'
import { generateMindmapOutline } from '@/lib/wiki'
import {
  countWords,
  decodeAssetPayload,
  exceedsWordLimit,
  findCachedAsset,
  findExistingMindmapExport,
  materializeMindmapNote,
  outlineToMermaid,
  putAsset,
  resolveGeneratorsEnabled,
  resolveGeneratorsWordLimit,
  sha256Hex,
  type AssetRow,
  type MindmapOutline,
} from '@/lib/generators'

// Phase 4 (blueprint v1.2 §9.6, fixes F9) — Mind Map.
// An LLM pass turns the note into a 3-level outline; the interactive,
// collapsible map renders in-app from the outline; a Mermaid mindmap block
// is derived deterministically and export:true saves it as a real note
// ("exports as a Mermaid note") — deduplicated per asset so cached re-exports
// never duplicate.

interface MindmapPayload {
  outline: MindmapOutline
  mermaid: string
}

function mindmapResponse(asset: AssetRow, payload: MindmapPayload | null, extra: Record<string, unknown>) {
  return {
    ok: true,
    kind: 'mindmap',
    assetId: asset.id,
    mimeType: asset.mimeType,
    sourceNoteId: asset.sourceNoteId,
    sourceTitle: asset.sourceTitle,
    generatedAt: asset.generatedAt,
    tokenCost: asset.tokenCost,
    sha256: asset.sha256,
    ...(payload ? { outline: payload.outline, mermaid: payload.mermaid } : {}),
    ...extra,
  }
}

export async function POST(req: NextRequest) {
  const t0 = Date.now()
  try {
    const body = await req.json()
    const actor = typeof body.actor === 'string' && body.actor ? body.actor.slice(0, 120) : 'shell'

    if (!(await resolveGeneratorsEnabled())) {
      return NextResponse.json({ ok: false, error: 'generators-disabled' }, { status: 503 })
    }

    const noteId = typeof body.noteId === 'string' ? body.noteId : ''
    if (!noteId) return NextResponse.json({ ok: false, error: 'source-required' }, { status: 400 })
    const note = await db.note.findUnique({ where: { id: noteId } })
    if (!note) return NextResponse.json({ ok: false, error: 'note-not-found' }, { status: 404 })

    const words = countWords(note.content)
    const limit = await resolveGeneratorsWordLimit()
    if (exceedsWordLimit(words, limit) && body.confirm !== true) {
      await recordAudit({
        actor,
        action: 'generator.refused',
        entityType: 'note',
        entityId: note.id,
        details: { kind: 'mindmap', reason: 'note-too-large', words, limit },
      })
      return NextResponse.json(
        { ok: false, error: 'note-too-large', words, limit, confirmRequired: true },
        { status: 422 }
      )
    }

    const contentHash = sha256Hex(note.content)
    let asset = await findCachedAsset('mindmap', contentHash)

    if (asset) {
      // cached — the outline is already in the ledger; export still works
      const payload = decodeAssetPayload<MindmapPayload>(asset)
      let exportNoteId: string | undefined
      if (body.export === true && payload) {
        const existing = await findExistingMindmapExport(asset.id)
        exportNoteId =
          existing ?? (await materializeMindmapNote(asset.id, { noteId: note.id, title: note.title, folderId: note.folderId }, payload.mermaid, actor)).noteId
      }
      await recordAudit({
        actor,
        action: 'generator.run',
        entityType: 'note',
        entityId: note.id,
        details: {
          kind: 'mindmap',
          cached: true,
          assetId: asset.id,
          words,
          tokenCost: asset.tokenCost,
          exported: body.export === true,
          durationMs: Date.now() - t0,
        },
      })
      return NextResponse.json(
        mindmapResponse(asset, payload, { cached: true, words, ...(exportNoteId ? { exportNoteId } : {}) })
      )
    }

    const pass = await generateMindmapOutline({ title: note.title, sourceText: note.content })
    if (!pass) {
      return NextResponse.json({ ok: false, error: 'outline-generation-failed' }, { status: 500 })
    }

    const payload: MindmapPayload = {
      outline: {
        topic: pass.outline.topic,
        children: pass.outline.children.map((b) => ({
          topic: b.topic,
          children: (b.children ?? []).map((l) => ({ topic: l.topic })),
        })),
      },
      mermaid: outlineToMermaid(pass.outline),
    }

    asset = await putAsset({
      kind: 'mindmap',
      sourceNoteId: note.id,
      sourceContentHash: contentHash,
      sourceTitle: note.title,
      mimeType: 'application/json',
      payload: JSON.stringify(payload),
      tokenCost: pass.tokenCost,
    })

    let exportNoteId: string | undefined
    if (body.export === true) {
      exportNoteId = (
        await materializeMindmapNote(asset.id, { noteId: note.id, title: note.title, folderId: note.folderId }, payload.mermaid, actor)
      ).noteId
    }

    await recordAudit({
      actor,
      action: 'generator.run',
      entityType: 'note',
      entityId: note.id,
      details: {
        kind: 'mindmap',
        cached: false,
        assetId: asset.id,
        words,
        branches: payload.outline.children.length,
        tokenCost: pass.tokenCost,
        exported: body.export === true,
        exportNoteId: exportNoteId ?? null,
        confirmed: body.confirm === true,
        durationMs: Date.now() - t0,
      },
    })

    return NextResponse.json(mindmapResponse(asset, payload, { cached: false, words, ...(exportNoteId ? { exportNoteId } : {}) }))
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? 'mind map failed' }, { status: 500 })
  }
}
