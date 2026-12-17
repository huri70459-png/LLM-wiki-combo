import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { countStats, extractWikiLinks, parseNote } from '@/lib/markdown'
import { recordAudit, snapshotRevision, hashContent } from '@/lib/audit'
import { syncNoteToDisk, removeNoteFromVault } from '@/lib/vault'
import { enqueueJob } from '@/lib/jobs'
import { redactNote, persistRedactionEntries, resolveCaptureEnabled } from '@/lib/privacy-redactor'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const note = await db.note.findUnique({
    where: { id },
    include: { wikiSource: true },
  })
  if (!note) return NextResponse.json({ error: 'not found' }, { status: 404 })

  // compute backlinks: notes whose content links to this note's title
  const allNotes = await db.note.findMany({
    where: { type: 'markdown' },
    select: { id: true, title: true, content: true },
  })
  const titleLower = note.title.toLowerCase()
  const backlinks = allNotes
    .filter((n) => n.id !== note.id)
    .filter((n) => extractWikiLinks(n.content).some((l) => l.toLowerCase() === titleLower))
    .map((n) => ({ id: n.id, title: n.title }))

  const outlinks = extractWikiLinks(note.content)
    .map((l) => {
      const target = allNotes.find((n) => n.title.toLowerCase() === l.toLowerCase())
      return target ? { id: target.id, title: target.title, text: l } : null
    })
    .filter((x): x is { id: string; title: string; text: string } => !!x)

  const { properties, body } = parseNote(note.content)
  const stats = countStats(note.content)
  return NextResponse.json({
    ...note,
    properties,
    body,
    backlinks,
    outlinks,
    stats,
  })
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const body = await req.json()
  const data: any = {}
  if (body.tags !== undefined) data.tags = body.tags
  if (body.folderId !== undefined) data.folderId = body.folderId || null
  if (body.pinned !== undefined) data.pinned = body.pinned
  if (body.type !== undefined) data.type = body.type

  // Phase 0 trust substrate: snapshot the PREVIOUS state on every
  // content-changing save (exactly one revision row), then audit (never-throw).
  const prev = await db.note.findUnique({ where: { id } })

  // Phase 1 vault mirror (§9.3): saving new content onto a note that is in a
  // vault conflict answers 409 — the editor surfaces the three-way merge UI.
  // A save that does NOT change the content passes through and reconciles.
  if (
    prev &&
    prev.vaultSyncStatus === 'conflict' &&
    body.content !== undefined &&
    body.content !== prev.content
  ) {
    return NextResponse.json(
      {
        error: 'vault-conflict',
        noteId: id,
        message: 'This note changed on disk and in the app. Resolve the vault conflict first.',
      },
      { status: 409 }
    )
  }

  // Phase 3 (§9.5): redaction runs FIRST at the saveNote entrypoint — secret
  // patterns are replaced before anything persists, with the redaction count
  // stamped into the frontmatter metadata. The conflict gate above already
  // answered, so this is the very next thing the content passes through.
  // CAPTURE_ENABLED=false (§9.14 rollback) passes the raw content through.
  //
  // The content the caller sent is ALWAYS assigned (clean saves are not
  // "nothing happened" — they are saves; the full-chain run caught the original
  // guard dropping every secret-free content PUT silently, voiding phase 0's
  // exactly-one-revision contract). What must never be fabricated is a content
  // change when the caller did not send content: `body.content !== undefined`
  // is that gate, and contentChanged below still compares prev vs next.
  let redacted = 0
  if (
    (body.content !== undefined || body.title !== undefined) &&
    (await resolveCaptureEnabled())
  ) {
    const report = await redactNote(
      typeof body.content === 'string' ? body.content : prev?.content ?? '',
      body.title !== undefined ? { title: String(body.title) } : {}
    )
    redacted = report.count
    if (body.content !== undefined) data.content = report.content
    if (body.title !== undefined && report.title !== null) data.title = report.title
    if (report.entries.length > 0) {
      // originals land in the access-controlled table after the row update
      // below; see persistRedactionEntries call
      (data as any).__redactionEntries = report.entries
    }
  } else {
    if (body.content !== undefined) data.content = body.content
    if (body.title !== undefined) data.title = body.title
  }

  const titleChanged = data.title !== undefined && prev && prev.title !== data.title
  const contentChanged = data.content !== undefined && prev && prev.content !== data.content

  if (prev && (titleChanged || contentChanged)) {
    await snapshotRevision(id, { title: prev.title, content: prev.content }, 'editor')
  }

  const redactionEntries = (data as any).__redactionEntries as any[] | undefined
  delete (data as any).__redactionEntries
  const note = await db.note.update({ where: { id }, data })
  if (redactionEntries && redactionEntries.length > 0) {
    await persistRedactionEntries(id, redactionEntries, 'editor')
  }
  await recordAudit({
    action: 'note.update',
    entityType: 'note',
    entityId: id,
    details: {
      revision: titleChanged || contentChanged,
      titleChanged,
      contentChanged,
      tags: body.tags !== undefined,
      folderId: body.folderId !== undefined,
      bytes: typeof data.content === 'string' ? data.content.length : undefined,
      redacted, // Phase 3: count of secrets replaced in this save (never the secrets)
    },
  })
  // Phase 1: mirror the save to disk immediately (never-throw, best-effort);
  // the SYNC_VAULT job is the durable fallback when the direct write fails.
  const sync = await syncNoteToDisk(id)
  if (!sync.ok) {
    await enqueueJob({
      kind: 'SYNC_VAULT',
      payload: { noteId: id },
      dedupKey: `vault-note-${id}-${hashContent(
        typeof body.content === 'string' ? body.content : ''
      ).slice(0, 12)}`,
    }).catch(() => undefined)
  }
  return NextResponse.json(note)
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  // Phase 0 trust substrate: snapshot the deleted state so deletes are
  // recoverable (revisions outlive the note row), then audit (never-throw).
  const prev = await db.note.findUnique({ where: { id } })
  if (prev) {
    await snapshotRevision(id, { title: prev.title, content: prev.content }, 'delete')
  }
  await db.note.delete({ where: { id } })
  await recordAudit({
    action: 'note.delete',
    entityType: 'note',
    entityId: id,
    details: { title: prev?.title, hadRevisionSnapshot: !!prev },
  })
  // Phase 1: propagate the deletion to the on-disk mirror (best-effort;
  // the SYNC_VAULT job reconciles leftovers if this direct call ever fails).
  const removal = await removeNoteFromVault(id)
  if (!removal.ok) {
    await enqueueJob({
      kind: 'SYNC_VAULT',
      payload: { deletedNoteId: id },
      dedupKey: `vault-del-${id}`,
    }).catch(() => undefined)
  }
  // Phase 2: the note's derived caches go with it — the suggested-questions
  // Setting row and the NoteVector embedding sidecar row. Both are pure
  // caches, rebuilt from the DB at any time (no recoverability lost).
  await db.setting.deleteMany({ where: { key: `sq:${id}` } }).catch(() => undefined)
  await db.noteVector.deleteMany({ where: { noteId: id } }).catch(() => undefined)
  // Phase 3 (§9.5): the access-controlled redaction originals are the
  // secret — they must NOT outlive the note they were redacted from. Action
  // rows deliberately stay (fix lifecycles outlive note deletion).
  await db.redactionEntry.deleteMany({ where: { noteId: id } }).catch(() => undefined)
  return NextResponse.json({ ok: true })
}
