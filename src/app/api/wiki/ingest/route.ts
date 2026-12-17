import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { seedVault, seedGeneratorTemplates } from '@/lib/seed'
import { compileWikiNote, readSourceUrl, setWikiStatus } from '@/lib/wiki'
import { serializeNote, parseNote } from '@/lib/markdown'
import { recordAudit, snapshotRevision } from '@/lib/audit'
import {
  redactString,
  persistRedactionEntries,
  resolveCaptureEnabled,
  REDACTED_PROPERTY,
} from '@/lib/privacy-redactor'

// POST /api/wiki/ingest
// body: { url?: string, title?: string, text?: string, raw?: string }
// Creates a note, marks the WikiSource as processing, compiles content via LLM,
// saves the compiled markdown, returns the final note.
//
// Phase 3 (§9.5): redaction runs at this entrypoint too — secret patterns in
// the pasted text/URL are replaced BEFORE anything persists. The URL is the
// one exception to persistence: the ORIGINAL url is used transiently for the
// fetch (in-memory only) and the REDACTED url is what gets stored. The
// compiler LLM only ever sees the redacted text.
export async function POST(req: NextRequest) {
  await seedVault()
  // Phase 4 (§9.6): idempotent template additions (study guide, meeting report)
  await seedGeneratorTemplates().catch(() => 0)
  const body = await req.json()
  const url: string | undefined = body.url
  const rawText: string | undefined = body.raw

  // Phase 3 gate (§9.14 rollback: CAPTURE_ENABLED=false passes through raw)
  const captureEnabled = await resolveCaptureEnabled()

  // redaction FIRST — before the stub note, the WikiSource row, anything
  let redactedCount = 0
  let storedUrl = url
  let redactedRaw = rawText
  const redactionEntries: Array<{ placeholder: string; patternName: string; original: string }> = []
  if (captureEnabled) {
    if (rawText) {
      const pass = await redactString(rawText)
      redactedRaw = pass.text
      redactionEntries.push(...pass.entries)
    }
    if (url) {
      const pass = await redactString(url)
      storedUrl = pass.text
      redactionEntries.push(...pass.entries)
    }
    redactedCount = redactionEntries.length
  }

  let title: string = (body.title || (url ? deriveTitle(url) : 'Compiled note')).toString()
  if (captureEnabled) {
    const titlePass = await redactString(title)
    title = titlePass.text
    redactionEntries.push(...titlePass.entries)
    redactedCount = redactionEntries.length
  }

  // 1. create stub note
  const note = await db.note.create({
    data: {
      title,
      content: `# ${title}\n\n_Compiling…_`,
      folderId: await getWikiFolderId(),
      order: Date.now(),
      tags: 'llm-wiki,compiled',
    },
  })

  // the access-controlled originals land now that the note row exists
  if (redactionEntries.length > 0) {
    await persistRedactionEntries(note.id, redactionEntries, 'ingest')
  }

  // 2. wiki source record (the STORED url is the redacted one)
  await db.wikiSource.create({
    data: {
      noteId: note.id,
      sourceType: storedUrl ? (/youtube|youtu\.be/.test(storedUrl) ? 'youtube' : 'url') : 'text',
      sourceUrl: storedUrl ?? null,
      status: 'processing',
      log: 'started',
    },
  })

  // Phase 0 trust substrate: audit the ingest entrypoint (never-throw)
  await recordAudit({
    action: 'wiki.ingest',
    entityType: 'wiki',
    entityId: note.id,
    details: {
      url: storedUrl ?? null,
      sourceType: storedUrl ? (/youtube|youtu\.be/.test(storedUrl) ? 'youtube' : 'url') : 'text',
      title,
      redacted: redactedCount,
    },
  })

  // 3. fetch source text if URL + no raw — the ORIGINAL url is used transient
  // (never persisted, never sent to the LLM); what flows on is redacted.
  let fetched = redactedRaw ?? ''
  if (!fetched && url) {
    fetched = await readSourceUrl(url)
    if (captureEnabled && fetched) {
      const pass = await redactString(fetched)
      if (pass.entries.length > 0) {
        fetched = pass.text
        redactedCount += pass.entries.length
        await persistRedactionEntries(note.id, pass.entries, 'ingest')
      }
    }
  }

  // 4. compile via LLM
  try {
    const existing = await db.note.findMany({
      where: { type: 'markdown', id: { not: note.id } },
      select: { title: true },
    })
    const { content, summary } = await compileWikiNote({
      noteId: note.id,
      noteTitle: title,
      rawText: fetched || undefined,
      existingTitles: existing.map((n) => n.title),
    })
    // Phase 0 trust substrate: the stub -> compiled transition is a content
    // change; snapshot the stub so the wiki note has a revision chain too.
    const stub = await db.note.findUnique({ where: { id: note.id } })
    if (stub) {
      await snapshotRevision(note.id, { title: stub.title, content: stub.content }, 'editor')
    }
    // Phase 3: stamp the accumulated redaction count into the compiled note's
    // metadata so the editor banner shows "N secrets redacted" — never silent
    let finalContent = content
    if (redactedCount > 0) {
      const { properties, body: compiledBody } = parseNote(content)
      finalContent = serializeNote({ ...properties, [REDACTED_PROPERTY]: String(redactedCount) }, compiledBody)
    }
    await db.note.update({ where: { id: note.id }, data: { content: finalContent } })
    await setWikiStatus(note.id, 'completed', { summary, log: 'compiled ok' })
    await recordAudit({
      action: 'wiki.ingest-completed',
      entityType: 'wiki',
      entityId: note.id,
      details: { bytes: finalContent.length, summary: summary?.slice(0, 300), redacted: redactedCount },
    })
    const updated = await db.note.findUnique({ where: { id: note.id } })
    return NextResponse.json({ ok: true, note: updated, redacted: redactedCount })
  } catch (e: any) {
    await setWikiStatus(note.id, 'failed', { log: e?.message ?? 'error' })
    await recordAudit({
      action: 'wiki.ingest-failed',
      entityType: 'wiki',
      entityId: note.id,
      details: { error: (e?.message ?? 'compile failed').slice(0, 500), redacted: redactedCount },
    })
    return NextResponse.json({ ok: false, error: e?.message ?? 'compile failed' }, { status: 500 })
  }
}

function deriveTitle(url: string): string {
  try {
    const u = new URL(url)
    if (u.hostname.includes('youtu')) {
      const id = u.searchParams.get('v') || u.pathname.split('/').pop() || 'video'
      return `YouTube — ${id}`
    }
    const last = u.pathname.split('/').filter(Boolean).pop()
    if (last) return decodeURIComponent(last).replace(/[-_]/g, ' ').replace(/\.\w+$/, '')
    return u.hostname
  } catch {
    return 'Compiled note'
  }
}

async function getWikiFolderId(): Promise<string | null> {
  const existing = await db.folder.findFirst({ where: { name: 'LLM-Wiki' } })
  if (existing) return existing.id
  const created = await db.folder.create({ data: { name: 'LLM-Wiki', order: Date.now() } })
  return created.id
}

export async function GET() {
  const sources = await db.wikiSource.findMany({
    orderBy: { updatedAt: 'desc' },
    include: { note: { select: { id: true, title: true } } },
    take: 50,
  })
  return NextResponse.json(sources)
}
