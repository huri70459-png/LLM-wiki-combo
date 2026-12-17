import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { seedVault, seedGeneratorTemplates } from '@/lib/seed'
import { slugify } from '@/lib/markdown'
import { recordAudit } from '@/lib/audit'
import { syncNoteToDisk } from '@/lib/vault'

export async function GET(req: NextRequest) {
  await seedVault()
  // Phase 4 (§9.6): the study-guide and meeting-report template additions —
  // idempotent, so existing vaults gain them without touching anything else
  await seedGeneratorTemplates().catch(() => 0)
  const { searchParams } = new URL(req.url)
  const flat = searchParams.get('flat') === '1'

  if (flat) {
    const notes = await db.note.findMany({
      orderBy: [{ pinned: 'desc' }, { order: 'asc' }, { title: 'asc' }],
      select: { id: true, title: true, folderId: true, type: true, pinned: true, updatedAt: true },
    })
    const folders = await db.folder.findMany({ orderBy: { order: 'asc' } })
    return NextResponse.json({ notes, folders })
  }

  // tree
  const folders = await db.folder.findMany({
    orderBy: { order: 'asc' },
    include: { children: { orderBy: { order: 'asc' } } },
  })
  const notes = await db.note.findMany({
    orderBy: [{ pinned: 'desc' }, { order: 'asc' }, { title: 'asc' }],
  })
  const rootNotes = notes.filter((n) => !n.folderId)
  const rootFolders = folders.filter((f) => !f.parentId)

  const buildNotes = (folderId: string | null) => notes.filter((n) => n.folderId === folderId)
  const buildFolders = (parentId: string | null) =>
    folders
      .filter((f) => (f.parentId ?? null) === parentId)
      .map((f) => ({
        ...f,
        children: buildFolders(f.id),
        notes: buildNotes(f.id),
      }))

  const tree = {
    notes: rootNotes.map((n) => ({ id: n.id, title: n.title, type: n.type, pinned: n.pinned })),
    folders: buildFolders(null),
  }
  return NextResponse.json(tree)
}

export async function POST(req: NextRequest) {
  const body = await req.json()
  const { title, folderId, type } = body
  const t = (title || 'Untitled').toString().trim() || 'Untitled'
  const note = await db.note.create({
    data: {
      title: t,
      content: `# ${t}\n\n`,
      folderId: folderId ?? null,
      type: type ?? 'markdown',
      order: Date.now(),
    },
  })
  // Phase 0 trust substrate: audit every note creation (never-throw)
  await recordAudit({
    action: 'note.create',
    entityType: 'note',
    entityId: note.id,
    details: { title: t, folderId: folderId ?? null, type: note.type },
  })
  // Phase 1: export the new note to the on-disk vault immediately (never-throw)
  await syncNoteToDisk(note.id)
  return NextResponse.json(note)
}

export async function PATCH(req: NextRequest) {
  const body = await req.json()
  const { id, title, folderId, order, pinned, type } = body
  const changed = Object.keys(body).filter(
    (k) => ['title', 'folderId', 'order', 'pinned', 'type'].includes(k) && (body as any)[k] !== undefined
  )
  const note = await db.note.update({
    where: { id },
    data: {
      ...(title !== undefined ? { title } : {}),
      ...(folderId !== undefined ? { folderId: folderId || null } : {}),
      ...(order !== undefined ? { order } : {}),
      ...(pinned !== undefined ? { pinned } : {}),
      ...(type !== undefined ? { type } : {}),
    },
  })
  // Phase 0 trust substrate: audit metadata mutations (no revision — content untouched)
  if (changed.length > 0) {
    await recordAudit({
      action: 'note.update',
      entityType: 'note',
      entityId: id,
      details: { fields: changed, revision: false },
    })
  }
  // Phase 1: metadata (title/pinned/type/folder) lives in the .md frontmatter —
  // re-mirror the file so the disk copy stays in sync (never-throw)
  await syncNoteToDisk(id)
  return NextResponse.json(note)
}
