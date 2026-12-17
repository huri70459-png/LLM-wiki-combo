import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { recordAudit } from '@/lib/audit'
import { generateStudyDeck } from '@/lib/wiki'
import {
  countWords,
  decodeAssetPayload,
  exceedsWordLimit,
  findCachedAsset,
  findExistingDeckCards,
  materializeDeckNotes,
  putAsset,
  resolveGeneratorsEnabled,
  resolveGeneratorsWordLimit,
  sha256Hex,
  targetCardCount,
  type AssetRow,
  type DeckCard,
} from '@/lib/generators'

// Phase 4 (blueprint v1.2 §9.6, fixes F9) — Flashcard deck from a note.
// An LLM pass writes cloze + question/answer cards (a 500-word note targets
// 8, §9.6 acceptance); the cards materialize as REAL flashcard notes with the
// exact frontmatter contract the Flashcards app already reads
// (properties.type === 'flashcard', front/back/due/interval/ease/reps), so the
// deck starts working with zero app changes. The Asset row is the ledger: a
// cached re-run reuses the stored cards and never duplicates notes — deleted
// cards are re-materialized from the cache for free.

interface DeckPayload {
  cards: DeckCard[];
}

function deckResponse(asset: AssetRow, cards: DeckCard[], extra: Record<string, unknown>) {
  return {
    ok: true,
    kind: 'deck',
    assetId: asset.id,
    mimeType: asset.mimeType,
    sourceNoteId: asset.sourceNoteId,
    sourceTitle: asset.sourceTitle,
    generatedAt: asset.generatedAt,
    tokenCost: asset.tokenCost,
    sha256: asset.sha256,
    cards,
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
        details: { kind: 'deck', reason: 'note-too-large', words, limit },
      })
      return NextResponse.json(
        { ok: false, error: 'note-too-large', words, limit, confirmRequired: true },
        { status: 422 }
      )
    }

    const contentHash = sha256Hex(note.content)
    const source = { noteId: note.id, title: note.title, folderId: note.folderId }
    let asset = await findCachedAsset('deck', contentHash)

    if (asset) {
      const payload = decodeAssetPayload<DeckPayload>(asset)
      if (payload && Array.isArray(payload.cards) && payload.cards.length > 0) {
        // the cards are already in the ledger — re-materialize only what the
        // user deleted since (free), never duplicate the survivors
        const existing = await findExistingDeckCards(asset.id)
        const byIndex = new Map(existing.filter((c) => c.cardIndex >= 0).map((c) => [c.cardIndex, c.noteId]))
        const missing = new Set<number>()
        for (let i = 0; i < payload.cards.length; i++) if (!byIndex.has(i)) missing.add(i)
        let created: string[] = []
        if (missing.size > 0) {
          created = (await materializeDeckNotes(asset.id, source, payload.cards, actor, missing)).noteIds
        }
        const noteIds = payload.cards.map((_c, i) => byIndex.get(i) ?? '').filter(Boolean).concat(created)
        await recordAudit({
          actor,
          action: 'generator.run',
          entityType: 'note',
          entityId: note.id,
          details: {
            kind: 'deck',
            cached: true,
            assetId: asset.id,
            words,
            cards: payload.cards.length,
            rematerialized: created.length,
            tokenCost: asset.tokenCost,
            durationMs: Date.now() - t0,
          },
        })
        return NextResponse.json(
          deckResponse(asset, payload.cards, {
            cached: true,
            words,
            noteIds,
            rematerialized: created.length,
            deckFolderId: note.folderId,
          })
        )
      }
      // payload unreadable — fall through and regenerate honestly
    }

    const target = targetCardCount(words)
    const pass = await generateStudyDeck({ title: note.title, sourceText: note.content, targetCards: target })
    if (!pass) {
      return NextResponse.json({ ok: false, error: 'deck-generation-failed' }, { status: 500 })
    }

    asset = await putAsset({
      kind: 'deck',
      sourceNoteId: note.id,
      sourceContentHash: contentHash,
      sourceTitle: note.title,
      mimeType: 'application/json',
      payload: JSON.stringify({ cards: pass.cards } satisfies DeckPayload),
      tokenCost: pass.tokenCost,
    })

    const materialized = await materializeDeckNotes(asset.id, source, pass.cards, actor)

    await recordAudit({
      actor,
      action: 'generator.run',
      entityType: 'note',
      entityId: note.id,
      details: {
        kind: 'deck',
        cached: false,
        assetId: asset.id,
        words,
        cards: pass.cards.length,
        target,
        tokenCost: pass.tokenCost,
        noteIds: materialized.noteIds,
        confirmed: body.confirm === true,
        durationMs: Date.now() - t0,
      },
    })

    return NextResponse.json(
      deckResponse(asset, pass.cards, {
        cached: false,
        words,
        target,
        noteIds: materialized.noteIds,
        deckFolderId: note.folderId,
      })
    )
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? 'deck generation failed' }, { status: 500 })
  }
}
