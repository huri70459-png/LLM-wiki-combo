// Obsidian Shell — Phase 1 Local-first vault (blueprint v1.2 §9.3, fixes F2).
//
// Mirrors the Prisma vault to real .md files on disk with two-way sync:
//
//   DB ──render──▶ .md on disk     (export: tmp-file + atomic rename)
//   disk ──parse──▶ Note row       (import: revision snapshot, never-throw)
//
// Conflict rule (409): when BOTH sides changed since the last agreed bytes
// (VaultMirror.baseContent) and the line-level three-way merge is not clean,
// the note is marked 'conflict'; the editor PUT then answers 409 and surfaces
// the inline three-way merge UI (base / this app / disk).
//
// Invariants that make the engine idempotent:
//   - base := the exact bytes WE last wrote to disk (or, at first contact
//     with an external file, the bytes we normalized it to)
//   - after every import the note is re-rendered and the file normalized to
//     our rendering, so DB ↔ disk converge byte-identically in one pass
//   - DB stays authoritative for existence (rollback §9.14): a file missing
//     with an unchanged note is a mirrored deletion; a file missing with a
//     changed note is re-exported
//
// File-watcher strategy (blueprint): chokidar with a 500 ms stability
// debounce + a boot-time full reconciliation; self-writes are echo-guarded
// by content hash so our own exports never re-enter the import path.
//
// Imports use RELATIVE paths so this module also runs standalone under bun
// (scripts/verify-phase1.mjs probes threeWayMerge directly).

import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { db } from "./db";
import { recordAudit, snapshotRevision, hashContent } from "./audit";
import { slugify, parseNote, serializeNote } from "./markdown";

// --------------------------------------------------------------------------
// config

export interface VaultConfig {
  enabled: boolean;
  root: string;
  attachmentsDir: string; // always ".attachments"
}

/**
 * Vault root & switch. Priority: Setting row > environment > default.
 *   VAULT_ROOT     default <cwd>/vault
 *   VAULT_ENABLED  default true ("false" disables the whole mirror, §9.14 rollback)
 */
export async function getVaultConfig(): Promise<VaultConfig> {
  let enabled = (process.env.VAULT_ENABLED ?? "").trim() !== "false";
  let root = (process.env.VAULT_ROOT ?? "").trim() || path.join(process.cwd(), "vault");
  try {
    const [enabledRow, rootRow] = await Promise.all([
      db.setting.findUnique({ where: { key: "vault.enabled" } }),
      db.setting.findUnique({ where: { key: "vault.root" } }),
    ]);
    if (enabledRow) enabled = enabledRow.value.trim() !== "false";
    if (rootRow && rootRow.value.trim()) root = rootRow.value.trim();
  } catch {
    // settings table unreadable → fall back to env/default; never wedge
  }
  return { enabled, root, attachmentsDir: ".attachments" };
}

// --------------------------------------------------------------------------
// global singletons (survive Next.js dev HMR)

const g = globalThis as unknown as {
  __vaultChain?: { p: Promise<unknown> };
  __vaultSelfWrites?: Map<string, { hash: string; until: number }>;
  __vaultWatcher?: { close: () => Promise<void> } | null;
  __vaultWatcherRoot?: string | null;
  __vaultLastReconcile?: { at: string; result: Record<string, unknown> } | null;
};

const selfWrites: Map<string, { hash: string; until: number }> =
  g.__vaultSelfWrites ?? (g.__vaultSelfWrites = new Map());

/** Serialize every mutating vault operation (reconcile / sync / resolve / watcher). */
function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
  const holder = (g.__vaultChain ??= { p: Promise.resolve() });
  const run = holder.p.then(fn, fn); // run regardless of a prior failure
  holder.p = run.catch(() => undefined) as Promise<unknown>;
  return run;
}

// --------------------------------------------------------------------------
// frontmatter

const RESERVED_KEYS = new Set([
  "id", "title", "folder", "tags", "pinned", "type", "createdAt", "updatedAt",
]);

function yamlScalar(v: string): string {
  if (v === "") return '""';
  if (/[:#"'\n\r]|^\s|\s$/.test(v)) return JSON.stringify(v);
  return v;
}

function yamlValue(v: string | string[]): string {
  if (Array.isArray(v)) return `[${v.map((x) => yamlScalar(String(x))).join(", ")}]`;
  return yamlScalar(String(v));
}

function splitTags(tags: string): string[] {
  return tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

export interface VaultNoteRow {
  id: string;
  title: string;
  content: string;
  folderId: string | null;
  type: string;
  tags: string;
  pinned: boolean;
  createdAt: Date;
  updatedAt: Date;
  vaultSyncStatus?: string;
}

function omitReserved(props: Record<string, string | string[]>): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(props)) if (!RESERVED_KEYS.has(k)) out[k] = v;
  return out;
}

/**
 * Body-side attachment handling.
 *   export: data: URIs are extracted to <root>/.attachments/<sha256>.<ext> and
 *           /api/vault/attachment/<name> refs are rewritten to .attachments/<name>
 *   import: .attachments/<name> refs are rewritten to /api/vault/attachment/<name>
 *           so the web editor can render them through the attachment route.
 */
function remapBodyForExport(body: string, cfg: VaultConfig): string {
  const apiRe = /\/api\/vault\/attachment\/([A-Za-z0-9._-]+)/g;
  return remapAttachments(remapDataUris(body, cfg), apiRe, `${cfg.attachmentsDir}/$1`);
}

function remapBodyForImport(body: string): string {
  const re = /(^|[^\w/.])\.attachments\//g;
  return body.replace(re, (_m, p1: string) => `${p1}/api/vault/attachment/`);
}

function remapDataUris(body: string, cfg: VaultConfig): string {
  const re = /data:(image\/(?:png|jpeg|gif|webp|svg\+xml));base64,([A-Za-z0-9+/=\s]+)/g;
  return body.replace(re, (_m, mime: string, b64: string) => {
    const compact = b64.replace(/\s/g, "");
    const ext = mime === "image/jpeg" ? "jpg" : mime === "svg+xml" ? "svg" : mime.split("/")[1];
    const sha = createHash("sha256").update(Buffer.from(compact, "base64")).digest("hex");
    const name = `${sha}.${ext}`;
    const abs = path.join(cfg.root, cfg.attachmentsDir, name);
    try {
      if (!fs.existsSync(abs)) writeFileAtomic(abs, Buffer.from(compact, "base64"));
    } catch (err) {
      console.warn("[vault] asset extraction failed (non-fatal):", err instanceof Error ? err.message : err);
    }
    return `${cfg.attachmentsDir}/${name}`;
  });
}

function remapAttachments(body: string, re: RegExp, to: string): string {
  return body.replace(re, to);
}

/** Render a Note to disk-format .md (managed YAML frontmatter + body). */
export async function renderNoteMarkdown(note: VaultNoteRow, folderPath: string, cfg: VaultConfig): Promise<string> {
  const { properties, body } = parseNote(note.content ?? "");
  const fm: string[] = [];
  fm.push(`id: ${yamlScalar(note.id)}`);
  fm.push(`title: ${yamlScalar(note.title)}`);
  if (folderPath) fm.push(`folder: ${yamlScalar(folderPath)}`);
  const tags = splitTags(note.tags ?? "");
  if (tags.length) fm.push(`tags: ${yamlValue(tags)}`);
  if (note.pinned) fm.push("pinned: true");
  if (note.type && note.type !== "markdown") fm.push(`type: ${yamlScalar(note.type)}`);
  fm.push(`createdAt: ${note.createdAt.toISOString()}`);
  fm.push(`updatedAt: ${note.updatedAt.toISOString()}`);
  for (const [k, v] of Object.entries(omitReserved(properties))) fm.push(`${k}: ${yamlValue(v)}`);
  return `---\n${fm.join("\n")}\n---\n${remapBodyForExport(body, cfg)}`;
}

export interface ParsedVaultFile {
  title: string | null;
  content: string; // DB-shaped content (user frontmatter + API-form attachments)
  tags: string[];
  pinned: boolean;
  type: string;
  createdAt: Date | null;
  folderName: string | null;
}

/** Parse disk-format .md into DB-shaped fields. Never throws on odd YAML. */
export function parseVaultFile(raw: string, fallbackTitle?: string): ParsedVaultFile {
  const { properties, body: rawBody } = parseNote(raw);
  const title =
    typeof properties.title === "string" && properties.title.trim()
      ? properties.title.trim()
      : (rawBody.match(/^\s*#\s+(.+?)\s*$/m)?.[1]?.trim() || fallbackTitle || null);
  const tags = Array.isArray(properties.tags)
    ? properties.tags
    : typeof properties.tags === "string" && properties.tags.trim()
      ? splitTags(properties.tags)
      : [];
  const pinnedRaw: unknown = properties.pinned;
  const pinned = pinnedRaw === true || properties.pinned === "true";
  const type = typeof properties.type === "string" && properties.type.trim() ? properties.type.trim() : "markdown";
  const createdAt =
    typeof properties.createdAt === "string" && properties.createdAt.trim()
      ? new Date(properties.createdAt)
      : null;
  const folderName =
    typeof properties.folder === "string" && properties.folder.trim() ? properties.folder.trim() : null;
  const userProps = omitReserved(properties);
  const body = remapBodyForImport(rawBody);
  const content = Object.keys(userProps).length > 0 ? serializeNote(userProps, body) : body;
  return {
    title,
    content,
    tags,
    pinned,
    type,
    createdAt: createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt : null,
    folderName,
  };
}

// --------------------------------------------------------------------------
// atomic writes (tmp-file + rename) & the self-write echo guard

const TMP_RE = /\.tmp-\d+-[0-9a-z]+$/;

export function writeFileAtomic(absPath: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const tmp = path.join(
    path.dirname(absPath),
    `.${path.basename(absPath)}.tmp-${process.pid}-${Date.now().toString(36)}`
  );
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, absPath);
}

function rememberSelfWrite(abs: string, content: string | Buffer): void {
  // 120 s TTL: during a bulk reconcile the watcher queue can sit behind the
  // chain for a long time — our echoes must still be recognized after it.
  selfWrites.set(abs, { hash: hashContent(content.toString()), until: Date.now() + 120_000 });
}

function isSelfWrite(abs: string, content: string): boolean {
  const entry = selfWrites.get(abs);
  if (!entry) return false;
  if (Date.now() > entry.until) {
    selfWrites.delete(abs);
    return false;
  }
  if (entry.hash === hashContent(content)) {
    selfWrites.delete(abs);
    return true;
  }
  return false;
}

/** Write vault-format bytes and remember them so the watcher can skip the echo. */
function writeVaultFile(abs: string, content: string): void {
  writeFileAtomic(abs, content);
  rememberSelfWrite(abs, content);
}

async function readFileSafe(abs: string): Promise<string | null> {
  try {
    return await fs.promises.readFile(abs, "utf8");
  } catch {
    return null;
  }
}

function rmSafe(abs: string): void {
  try {
    fs.rmSync(abs, { force: true });
  } catch {
    /* non-fatal */
  }
}

/**
 * Comparison form of a .md rendering with the updatedAt frontmatter line
 * stripped. Prisma's @updatedAt fires on the post-export vaultSyncStatus
 * write, so raw renders of an otherwise-untouched note drift by exactly that
 * one line — comparisons must ignore it. baseContent keeps the full bytes.
 */
function normalizeForCompare(md: string): string {
  return md.replace(/^updatedAt: .*$/m, "");
}

function sameContent(a: string, b: string): boolean {
  return a === b || normalizeForCompare(a) === normalizeForCompare(b);
}

// --------------------------------------------------------------------------
// three-way merge (line-level, diff3-style, zero dependencies)

interface Hunk {
  aStart: number; // inclusive, base coordinates
  aEnd: number; // exclusive
  bLines: string[]; // replacement lines from the changed side
}

/** Change hunks of base → side (common prefix/suffix trim + LCS on the middle). */
function diffHunks(base: string[], side: string[]): Hunk[] {
  let p = 0;
  while (p < base.length && p < side.length && base[p] === side[p]) p++;
  let s = 0;
  while (s < base.length - p && s < side.length - p && base[base.length - 1 - s] === side[side.length - 1 - s]) s++;
  const aMid = base.slice(p, base.length - s);
  const bMid = side.slice(p, side.length - s);
  const hunks: Hunk[] = [];
  if (aMid.length === 0 && bMid.length === 0) return hunks;
  if (aMid.length === 0) {
    return [{ aStart: p, aEnd: p, bLines: bMid }];
  }
  if (bMid.length === 0) {
    return [{ aStart: p, aEnd: base.length - s, bLines: [] }];
  }
  if (aMid.length * bMid.length > 4_000_000) {
    // degenerate (huge rewrite): one conservative hunk
    return [{ aStart: p, aEnd: base.length - s, bLines: bMid }];
  }
  // LCS table on the middles
  const n = aMid.length;
  const m = bMid.length;
  const lcs = new Uint32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * (m + 1) + j] =
        aMid[i] === bMid[j]
          ? lcs[(i + 1) * (m + 1) + (j + 1)] + 1
          : Math.max(lcs[(i + 1) * (m + 1) + j], lcs[i * (m + 1) + (j + 1)]);
    }
  }
  // walk the table, emitting hunks for the gaps between equal runs
  let i = 0;
  let j = 0;
  let gapStart = -1;
  let gapB: string[] = [];
  const flushGap = (aPos: number) => {
    if (gapStart >= 0) {
      hunks.push({ aStart: gapStart + p, aEnd: aPos + p, bLines: gapB });
      gapStart = -1;
      gapB = [];
    }
  };
  while (i < n && j < m) {
    if (aMid[i] === bMid[j]) {
      flushGap(i);
      i++;
      j++;
    } else if (lcs[(i + 1) * (m + 1) + j] >= lcs[i * (m + 1) + (j + 1)]) {
      if (gapStart < 0) gapStart = i;
      gapB.push(bMid[j]);
      j++;
    } else {
      if (gapStart < 0) gapStart = i;
      i++;
    }
  }
  if (i < n) {
    if (gapStart < 0) gapStart = i;
    while (i < n) i++;
  }
  if (j < m) {
    if (gapStart < 0) gapStart = n;
    while (j < m) {
      gapB.push(bMid[j]);
      j++;
    }
  }
  flushGap(n);
  return hunks.map((h) => ({ ...h, bLines: h.bLines }));
}

export interface MergeResult {
  merged: string;
  clean: boolean;
}

/**
 * Three-way merge of disk bytes. Fast paths cover the two one-sided cases;
 * disjoint hunks from both sides merge cleanly; overlapping hunks are a
 * genuine conflict (clean=false) and go to the 409 UI.
 */
export function threeWayMerge(base: string, ours: string, theirs: string): MergeResult {
  if (ours === theirs) return { merged: ours, clean: true };
  if (ours === base) return { merged: theirs, clean: true };
  if (theirs === base) return { merged: ours, clean: true };
  const baseL = base.split("\n");
  const oursL = ours.split("\n");
  const theirsL = theirs.split("\n");
  const oh = diffHunks(baseL, oursL);
  const th = diffHunks(baseL, theirsL);
  for (const o of oh) {
    for (const t of th) {
      if (o.aStart < t.aEnd && t.aStart < o.aEnd) return { merged: "", clean: false };
      // identical zero-length insertions on both sides would double-insert
      if (
        o.aStart === t.aStart &&
        o.aEnd === t.aEnd &&
        o.aEnd === o.aStart &&
        o.bLines.join("\n") === t.bLines.join("\n")
      ) {
        return { merged: ours, clean: true };
      }
    }
  }
  const all = [...oh, ...th].sort((a, b) => a.aStart - b.aStart || a.aEnd - b.aEnd);
  const out: string[] = [];
  let cursor = 0;
  let last: Hunk | null = null;
  for (const h of all) {
    if (
      last &&
      h.aStart === last.aStart &&
      h.aEnd === last.aEnd &&
      h.bLines.join("\n") === last.bLines.join("\n")
    ) {
      continue; // dedupe identical hunks contributed by both sides
    }
    out.push(...baseL.slice(cursor, h.aStart));
    out.push(...h.bLines);
    cursor = h.aEnd;
    last = h;
  }
  out.push(...baseL.slice(cursor));
  return { merged: out.join("\n"), clean: true };
}

// --------------------------------------------------------------------------
// path & folder helpers

function fileNameFor(note: VaultNoteRow, existingPath: string | null): string {
  if (existingPath) return path.posix.basename(existingPath);
  return `${slugify(note.title)}-${note.id.slice(-6)}.md`;
}

function joinRel(folderPath: string, fileName: string): string {
  return folderPath ? `${folderPath}/${fileName}` : fileName;
}

function buildFolderPaths(folders: { id: string; name: string; parentId: string | null }[]): Map<string, string> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const cache = new Map<string, string>();
  const pathOf = (id: string, seen = new Set<string>()): string => {
    if (cache.has(id)) return cache.get(id)!;
    const segs: string[] = [];
    let cur: { id: string; name: string; parentId: string | null } | undefined = byId.get(id);
    let guard = 0;
    while (cur && !seen.has(cur.id) && guard++ < 64) {
      seen.add(cur.id);
      segs.unshift(slugify(cur.name));
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    const p = segs.join("/");
    cache.set(id, p);
    return p;
  };
  const out = new Map<string, string>();
  for (const f of folders) out.set(f.id, pathOf(f.id));
  return out;
}

/** Find (or create) the Folder chain matching a vault-relative directory path. */
async function findOrCreateFolderPath(segments: string[]): Promise<string | null> {
  if (segments.length === 0) return null;
  let parentId: string | null = null;
  for (const seg of segments) {
    const siblings = await db.folder.findMany({ where: { parentId }, orderBy: { order: "asc" } });
    const hit = siblings.find((f) => slugify(f.name) === seg);
    if (hit) {
      parentId = hit.id;
    } else {
      const created = await db.folder.create({ data: { name: seg, parentId, order: Date.now() } });
      parentId = created.id;
    }
  }
  return parentId;
}

async function folderIdFromRel(rel: string): Promise<string | null> {
  const dir = path.posix.dirname(rel);
  if (dir === "." || dir === "") return null;
  return findOrCreateFolderPath(dir.split("/").filter(Boolean));
}

function scanVaultFiles(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue; // dotfiles, .attachments, our .tmp files
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) walk(abs);
      else if (/\.md$/i.test(e.name)) out.set(path.relative(root, abs).split(path.sep).join("/"), abs);
    }
  };
  walk(root);
  return out;
}

// --------------------------------------------------------------------------
// core state transitions (shared by reconcile / targeted sync / watcher)

interface CoreCtx {
  cfg: VaultConfig;
  folderPaths: Map<string, string>;
}

async function loadCoreCtx(): Promise<CoreCtx> {
  const cfg = await getVaultConfig();
  const folders = await db.folder.findMany({ select: { id: true, name: true, parentId: true } });
  return { cfg, folderPaths: buildFolderPaths(folders) };
}

function upsertMirror(
  noteId: string,
  vaultPath: string,
  baseContent: string,
  status: "in_sync" | "conflict"
): Promise<unknown> {
  return db.vaultMirror.upsert({
    where: { noteId },
    update: { vaultPath, baseContent, baseHash: hashContent(baseContent), status, syncedAt: new Date() },
    create: { noteId, vaultPath, baseContent, baseHash: hashContent(baseContent), status },
  });
}

/** Apply disk bytes to the DB (import), then normalize the file to our rendering. */
async function applyImport(
  note: VaultNoteRow,
  mirror: { vaultPath: string } | null,
  theirs: string,
  diskRel: string,
  ctx: CoreCtx
): Promise<{ vaultPath: string }> {
  const parsed = parseVaultFile(theirs, note.title);
  await snapshotRevision(note.id, { title: note.title, content: note.content }, "disk-sync");
  const folderId = await folderIdFromRel(diskRel);
  const updated = await db.note.update({
    where: { id: note.id },
    data: {
      title: parsed.title ?? note.title,
      content: parsed.content,
      tags: parsed.tags.length ? parsed.tags.join(",") : note.tags,
      pinned: parsed.pinned,
      type: parsed.type,
      folderId,
      vaultSyncStatus: "synced",
    },
  });
  // normalize the file to our rendering so base := ours is byte-stable
  const ours = await renderNoteMarkdown(updated, ctx.folderPaths.get(updated.folderId ?? "") ?? "", ctx.cfg);
  writeVaultFile(path.join(ctx.cfg.root, diskRel), ours);
  await upsertMirror(note.id, diskRel, ours, "in_sync");
  return { vaultPath: diskRel };
}

/** Apply a merged document to BOTH sides, then settle base at our rendering. */
async function applyMerge(
  note: VaultNoteRow,
  diskRel: string,
  mergedRaw: string,
  ctx: CoreCtx
): Promise<{ vaultPath: string }> {
  const parsed = parseVaultFile(mergedRaw, note.title);
  await snapshotRevision(note.id, { title: note.title, content: note.content }, "disk-sync");
  const folderId = await folderIdFromRel(diskRel);
  const updated = await db.note.update({
    where: { id: note.id },
    data: {
      title: parsed.title ?? note.title,
      content: parsed.content,
      tags: parsed.tags.length ? parsed.tags.join(",") : note.tags,
      pinned: parsed.pinned,
      type: parsed.type,
      folderId,
      vaultSyncStatus: "synced",
    },
  });
  const ours = await renderNoteMarkdown(updated, ctx.folderPaths.get(updated.folderId ?? "") ?? "", ctx.cfg);
  writeVaultFile(path.join(ctx.cfg.root, diskRel), ours);
  await upsertMirror(note.id, diskRel, ours, "in_sync");
  return { vaultPath: diskRel };
}

async function markConflict(noteId: string, vaultPath: string, base: string): Promise<void> {
  const mirror = await db.vaultMirror.findUnique({ where: { noteId } });
  if (mirror) {
    await db.vaultMirror.update({
      where: { noteId },
      data: { status: "conflict", vaultPath, syncedAt: new Date() },
    });
  } else {
    await db.vaultMirror.create({
      data: { noteId, vaultPath, baseContent: base, baseHash: hashContent(base), status: "conflict" },
    });
  }
  await db.note.update({ where: { id: noteId }, data: { vaultSyncStatus: "conflict" } }).catch(() => undefined);
  await recordAudit({
    action: "vault.conflict",
    entityType: "note",
    entityId: noteId,
    details: { vaultPath },
  });
}

// --------------------------------------------------------------------------
// full reconciliation (boot-time + on-demand)

export interface ReconcileResult {
  ok: boolean;
  enabled: boolean;
  reason: string;
  vaultRoot: string;
  notes: number;
  files: number;
  exported: number;
  imported: number;
  merged: number;
  conflicts: number;
  moves: number;
  deletionsOnDisk: number;
  deletionsInDb: number;
  failed: number;
  durationMs: number;
  conflictIds: string[];
  error?: string;
}

function emptyReconcile(reason: string): ReconcileResult {
  return {
    ok: false, enabled: false, reason, vaultRoot: "", notes: 0, files: 0,
    exported: 0, imported: 0, merged: 0, conflicts: 0, moves: 0,
    deletionsOnDisk: 0, deletionsInDb: 0, failed: 0, durationMs: 0, conflictIds: [],
  };
}

export async function reconcileVault(opts: { reason?: string } = {}): Promise<ReconcileResult> {
  return runExclusive(async () => {
    const t0 = Date.now();
    const reason = opts.reason ?? "manual";
    const res = emptyReconcile(reason);
    const cfg = await getVaultConfig();
    res.vaultRoot = cfg.root;
    if (!cfg.enabled) {
      res.enabled = false;
      res.ok = true;
      res.error = "disabled";
      return res;
    }
    res.enabled = true;
    try {
      fs.mkdirSync(cfg.root, { recursive: true });
      fs.mkdirSync(path.join(cfg.root, cfg.attachmentsDir), { recursive: true });
      const [notes, folders, mirrors] = await Promise.all([
        db.note.findMany(),
        db.folder.findMany({ select: { id: true, name: true, parentId: true } }),
        db.vaultMirror.findMany(),
      ]);
      res.notes = notes.length;
      const folderPaths = buildFolderPaths(folders);
      const mirrorByNote = new Map(mirrors.map((m) => [m.noteId, m]));
      const diskFiles = scanVaultFiles(cfg.root);
      res.files = diskFiles.size;
      const ctx: CoreCtx = { cfg, folderPaths };
      const claimed = new Set<string>();
      const noteIds = new Set(notes.map((n) => n.id));
      const pendingDeletes: Array<{ noteId: string; vaultPath: string }> = [];
      const conflictIds: string[] = [];
      const importedIds: string[] = [];
      // deferred status flush (grouped updateMany per status)
      const statusOps = new Map<string, string>();
      // bulk mirror creation (one createMany txn per chunk — NOT 1,000 write
      // transactions; single-row SQLite writes were the boot-sync bottleneck)
      const mirrorCreates: Array<{
        noteId: string;
        vaultPath: string;
        baseContent: string;
        baseHash: string;
      }> = [];
      const stats = res;

      const processNote = async (note: VaultNoteRow & { vaultSyncStatus: string }) => {
        try {
          const mirror = mirrorByNote.get(note.id);
          const oldRel = mirror?.vaultPath ?? null;
          const folderPath = folderPaths.get(note.folderId ?? "") ?? "";
          const rel = joinRel(folderPath, fileNameFor(note, oldRel));
          claimed.add(rel);
          if (oldRel) claimed.add(oldRel);
          const ours = await renderNoteMarkdown(note, folderPath, cfg);

          let diskRel: string | null = null;
          let theirs: string | null = null;
          for (const cand of oldRel === rel ? [rel] : [oldRel, rel]) {
            if (!cand) continue;
            const abs = diskFiles.get(cand);
            if (!abs) continue;
            const raw = await readFileSafe(abs);
            if (raw !== null) {
              theirs = raw;
              diskRel = cand;
              break;
            }
          }
          // move detection: file vanished from its known path but an unclaimed
          // disk file carries the exact base bytes → the user moved it
          if (theirs === null && mirror) {
            for (const [uRel, abs] of diskFiles) {
              if (claimed.has(uRel)) continue;
              const raw = await readFileSafe(abs);
              if (raw !== null && hashContent(raw) === mirror.baseHash) {
                theirs = raw;
                diskRel = uRel;
                claimed.add(uRel);
                stats.moves++;
                break;
              }
            }
          }

          if (theirs === null) {
            if (!mirror) {
              // fresh export (file write now, mirror row bulk-inserted after
              // the pool — watcher events can only drain after we commit)
              writeVaultFile(path.join(cfg.root, rel), ours);
              mirrorCreates.push({
                noteId: note.id,
                vaultPath: rel,
                baseContent: ours,
                baseHash: hashContent(ours),
              });
              if (note.vaultSyncStatus !== "synced") statusOps.set(note.id, "synced");
              stats.exported++;
              return;
            }
            if (sameContent(ours, mirror.baseContent)) {
              // mirrored deletion: disk removed the file, DB unchanged
              pendingDeletes.push({ noteId: note.id, vaultPath: mirror.vaultPath });
              return;
            }
            // DB ahead (crashed export, moved folder in DB, ...): re-export
            writeVaultFile(path.join(cfg.root, rel), ours);
            if (oldRel && oldRel !== rel) rmSafe(path.join(cfg.root, oldRel));
            await upsertMirror(note.id, rel, ours, "in_sync");
            if (note.vaultSyncStatus !== "synced") statusOps.set(note.id, "synced");
            stats.exported++;
            return;
          }

          // theirs exists (at oldRel, rel or a detected new location)
          const effectiveRel = diskRel!;
          const base = mirror?.baseContent ?? theirs; // first contact: treat file bytes as base
          if (sameContent(ours, theirs)) {
            // in sync (possibly at a new location): keep the disk location.
            // Raw drift limited to the updatedAt line gets normalized away so
            // base := exact bytes on disk holds byte-for-byte.
            if (ours !== theirs) {
              writeVaultFile(path.join(cfg.root, effectiveRel), ours);
            }
            if (!mirror || mirror.vaultPath !== effectiveRel || ours !== base) {
              await upsertMirror(note.id, effectiveRel, ours, "in_sync");
            }
            const diskFolderPath =
              path.posix.dirname(effectiveRel) === "." ? "" : path.posix.dirname(effectiveRel);
            if (diskFolderPath !== folderPath) {
              const diskFolderId = await folderIdFromRel(effectiveRel);
              await db.note.update({ where: { id: note.id }, data: { folderId: diskFolderId } });
            }
            if (note.vaultSyncStatus !== "synced") statusOps.set(note.id, "synced");
            return;
          }
          if (!mirror) {
            // external file squatting on our desired path: surface a 409
            await markConflict(note.id, effectiveRel, theirs);
            conflictIds.push(note.id);
            return;
          }
          if (sameContent(theirs, base)) {
            // only the DB changed: export
            writeVaultFile(path.join(cfg.root, effectiveRel), ours);
            if (oldRel && oldRel !== effectiveRel) rmSafe(path.join(cfg.root, oldRel));
            await upsertMirror(note.id, effectiveRel, ours, "in_sync");
            if (note.vaultSyncStatus !== "synced") statusOps.set(note.id, "synced");
            stats.exported++;
            return;
          }
          if (sameContent(ours, base)) {
            // only disk changed: import
            await applyImport(note, mirror, theirs, effectiveRel, ctx);
            statusOps.set(note.id, "synced");
            stats.imported++;
            return;
          }
          const merge = threeWayMerge(base, ours, theirs);
          if (merge.clean) {
            await applyMerge(note, effectiveRel, merge.merged, ctx);
            statusOps.set(note.id, "synced");
            stats.merged++;
          } else {
            await markConflict(note.id, effectiveRel, base);
            conflictIds.push(note.id);
          }
        } catch (err) {
          stats.failed++;
          statusOps.set(note.id, "failed");
          console.warn(
            `[vault] sync failed for note ${note.id} (non-fatal):`,
            err instanceof Error ? err.message : err
          );
        }
      };

      // worker pool over the notes
      const CONCURRENCY = 8;
      let cursor = 0;
      const pool = Array.from({ length: CONCURRENCY }, async () => {
        while (cursor < notes.length) {
          const i = cursor++;
          await processNote(notes[i] as VaultNoteRow & { vaultSyncStatus: string });
        }
      });
      await Promise.all(pool);

      // bulk-insert the mirrors collected by the pool (chunked single-pass
      // transactions; falls back to row-by-row if a chunk hits a conflict)
      for (let i = 0; i < mirrorCreates.length; i += 200) {
        const chunk = mirrorCreates.slice(i, i + 200).map((m) => ({ ...m, status: "in_sync" }));
        try {
          await db.vaultMirror.createMany({ data: chunk });
        } catch {
          for (const row of chunk) {
            await db.vaultMirror
              .create({ data: row })
              .catch((err: unknown) => console.warn(`[vault] mirror create failed for ${row.vaultPath} (non-fatal):`, err instanceof Error ? err.message : err));
          }
        }
      }

      // mirror disk deletions to the DB (files removed with unchanged notes)
      for (const del of pendingDeletes) {
        const prev = await db.note.findUnique({ where: { id: del.noteId } });
        if (!prev) continue;
        await snapshotRevision(del.noteId, { title: prev.title, content: prev.content }, "delete");
        await db.note.delete({ where: { id: del.noteId } }).catch(() => undefined);
        await db.vaultMirror.deleteMany({ where: { noteId: del.noteId } });
        await recordAudit({
          action: "vault.disk-delete",
          entityType: "note",
          entityId: del.noteId,
          details: { vaultPath: del.vaultPath, title: prev.title },
        });
        stats.deletionsOnDisk++;
      }

      // Mirrors whose note is gone (deleted while vault disabled / crash /
      // direct DB delete): the DB is authoritative for EXISTENCE, so this runs
      // BEFORE the external-import loop — a file on disk whose note was
      // deleted in the DB must be swept, never re-imported. (Files swept here
      // read as null in the import loop below and are skipped.)
      {
        const orphanMirrors = mirrors.filter((m) => !noteIds.has(m.noteId));
        if (orphanMirrors.length > 0) {
          for (const m of orphanMirrors) rmSafe(path.join(cfg.root, m.vaultPath));
          const orphanIds = orphanMirrors.map((m) => m.noteId);
          for (let i = 0; i < orphanIds.length; i += 200) {
            await db.vaultMirror.deleteMany({
              where: { noteId: { in: orphanIds.slice(i, i + 200) } },
            });
          }
          stats.deletionsInDb += orphanMirrors.length;
        }
      }

      // import external files (no mirror, not claimed by any note)
      for (const [rel, abs] of diskFiles) {
        if (claimed.has(rel)) continue;
        const raw = await readFileSafe(abs);
        if (raw === null) continue; // swept as an orphan above or vanished
        claimed.add(rel);
        const parsed = parseVaultFile(raw, path.posix.basename(rel, path.posix.extname(rel)));
        const folderId = await folderIdFromRel(rel);
        const note = await db.note.create({
          data: {
            title: parsed.title ?? path.posix.basename(rel),
            content: parsed.content,
            tags: parsed.tags.join(","),
            pinned: parsed.pinned,
            type: parsed.type,
            ...(parsed.createdAt ? { createdAt: parsed.createdAt } : {}),
            folderId,
            order: Date.now(),
            vaultSyncStatus: "synced",
          },
        });
        // first contact: normalize the file to our rendering so base is stable
        const ours = await renderNoteMarkdown(note, folderPaths.get(folderId ?? "") ?? "", cfg);
        writeVaultFile(abs, ours);
        await db.vaultMirror.create({
          data: { noteId: note.id, vaultPath: rel, baseContent: ours, baseHash: hashContent(ours), status: "in_sync" },
        });
        importedIds.push(note.id);
        stats.imported++;
      }

      // flush grouped note status updates
      const byStatus = new Map<string, string[]>();
      for (const [id, st] of statusOps) {
        if (!byStatus.has(st)) byStatus.set(st, []);
        byStatus.get(st)!.push(id);
      }
      for (const [st, ids] of byStatus) {
        await db.note.updateMany({
          where: { id: { in: ids }, vaultSyncStatus: { not: st } },
          data: { vaultSyncStatus: st },
        });
      }

      stats.conflicts = conflictIds.length;
      stats.conflictIds = conflictIds;
      stats.ok = true;
      stats.durationMs = Date.now() - t0;
      await recordAudit({
        action: "vault.reconcile",
        entityType: "system",
        details: {
          reason,
          exported: stats.exported,
          imported: stats.imported,
          merged: stats.merged,
          conflicts: stats.conflicts,
          conflictIds: conflictIds.slice(0, 25),
          importedIds: importedIds.slice(0, 25),
          moves: stats.moves,
          deletionsOnDisk: stats.deletionsOnDisk,
          deletionsInDb: stats.deletionsInDb,
          failed: stats.failed,
          notes: stats.notes,
          files: stats.files,
          durationMs: stats.durationMs,
        },
      });
      g.__vaultLastReconcile = { at: new Date().toISOString(), result: { ...stats } };
      console.log(
        `[vault] reconcile(${reason}): notes=${stats.notes} files=${stats.files} exported=${stats.exported} imported=${stats.imported} merged=${stats.merged} conflicts=${stats.conflicts} failed=${stats.failed} deletes=${stats.deletionsOnDisk + stats.deletionsInDb} in ${stats.durationMs} ms`
      );
      return stats;
    } catch (err) {
      res.ok = false;
      res.error = err instanceof Error ? err.message : String(err);
      res.durationMs = Date.now() - t0;
      console.warn("[vault] reconcile failed (non-fatal):", res.error);
      return res;
    }
  });
}

/** Never-throw wrapper used by the trust boot hook. */
export async function bootVaultReconcile(): Promise<ReconcileResult> {
  try {
    return await reconcileVault({ reason: "boot" });
  } catch (err) {
    console.warn("[vault] boot reconcile crashed (non-fatal):", err instanceof Error ? err.message : err);
    return { ...emptyReconcile("boot"), ok: false, error: String(err) };
  }
}

// --------------------------------------------------------------------------
// targeted sync (post-save hook + the SYNC_VAULT job)

export interface SyncNoteResult {
  ok: boolean;
  action: "export" | "import" | "merged" | "conflict" | "noop" | "skipped" | "error";
  vaultPath?: string;
  error?: string;
}

export async function syncNoteToDisk(noteId: string): Promise<SyncNoteResult> {
  // runExclusive serializes against reconcile/resolve/watcher events; the
  // inner implementation is chain-free so the watcher can call it WITHOUT
  // re-entering the chain (nested runExclusive would deadlock).
  return runExclusive(() => syncNoteToDiskInner(noteId));
}

async function syncNoteToDiskInner(noteId: string): Promise<SyncNoteResult> {
  try {
      const cfg = await getVaultConfig();
      if (!cfg.enabled) return { ok: true, action: "skipped", error: "disabled" };
      const note = await db.note.findUnique({ where: { id: noteId } });
      if (!note) return { ok: false, action: "error", error: "note not found" };
      if (note.vaultSyncStatus === "conflict") {
        // the 409 UI owns this note until the user resolves
        return { ok: true, action: "skipped", error: "conflict pending resolution" };
      }
      const folders = await db.folder.findMany({ select: { id: true, name: true, parentId: true } });
      const ctx: CoreCtx = { cfg, folderPaths: buildFolderPaths(folders) };
      const mirror = await db.vaultMirror.findUnique({ where: { noteId } });
      const oldRel = mirror?.vaultPath ?? null;
      const folderPath = ctx.folderPaths.get(note.folderId ?? "") ?? "";
      const rel = joinRel(folderPath, fileNameFor(note, oldRel));
      const ours = await renderNoteMarkdown(note, folderPath, cfg);
      const candidates = oldRel === rel ? [rel] : [oldRel, rel].filter(Boolean) as string[];
      let theirs: string | null = null;
      let diskRel: string | null = null;
      for (const cand of candidates) {
        const raw = await readFileSafe(path.join(cfg.root, cand));
        if (raw !== null) {
          theirs = raw;
          diskRel = cand;
          break;
        }
      }
      if (theirs === null) {
        writeVaultFile(path.join(cfg.root, rel), ours);
        if (oldRel && oldRel !== rel) rmSafe(path.join(cfg.root, oldRel));
        await upsertMirror(noteId, rel, ours, "in_sync");
        await db.note.update({ where: { id: noteId }, data: { vaultSyncStatus: "synced" } }).catch(() => undefined);
        return { ok: true, action: "export", vaultPath: rel };
      }
      const effectiveRel = diskRel!;
      const base = mirror?.baseContent ?? theirs;
      if (sameContent(ours, theirs)) {
        // updatedAt-only drift is normalized onto disk so base := disk bytes
        if (ours !== theirs) writeVaultFile(path.join(cfg.root, effectiveRel), ours);
        await upsertMirror(noteId, effectiveRel, ours, "in_sync");
        await db.note.update({ where: { id: noteId }, data: { vaultSyncStatus: "synced" } }).catch(() => undefined);
        return { ok: true, action: "noop", vaultPath: effectiveRel };
      }
      if (sameContent(theirs, base)) {
        writeVaultFile(path.join(cfg.root, effectiveRel), ours);
        if (oldRel && oldRel !== effectiveRel) rmSafe(path.join(cfg.root, oldRel));
        await upsertMirror(noteId, effectiveRel, ours, "in_sync");
        await db.note.update({ where: { id: noteId }, data: { vaultSyncStatus: "synced" } }).catch(() => undefined);
        return { ok: true, action: "export", vaultPath: effectiveRel };
      }
      if (sameContent(ours, base)) {
        await applyImport(note, mirror, theirs, effectiveRel, ctx);
        return { ok: true, action: "import", vaultPath: effectiveRel };
      }
      const merge = threeWayMerge(base, ours, theirs);
      if (merge.clean) {
        await applyMerge(note, effectiveRel, merge.merged, ctx);
        return { ok: true, action: "merged", vaultPath: effectiveRel };
      }
      await markConflict(noteId, effectiveRel, base);
      return { ok: true, action: "conflict", vaultPath: effectiveRel };
    } catch (err) {
      console.warn("[vault] targeted sync failed (non-fatal):", err instanceof Error ? err.message : err);
      return { ok: false, action: "error", error: err instanceof Error ? err.message : String(err) };
    }
}

/** Propagate a DB-side note deletion to disk + mirror rows (never-throw). */
export async function removeNoteFromVault(noteId: string): Promise<{ ok: boolean; removed: boolean; error?: string }> {
  return runExclusive(async () => {
    try {
      const cfg = await getVaultConfig();
      if (!cfg.enabled) return { ok: true, removed: false };
      const mirror = await db.vaultMirror.findUnique({ where: { noteId } });
      if (!mirror) return { ok: true, removed: false };
      if (fs.existsSync(path.join(cfg.root, mirror.vaultPath))) {
        rmSafe(path.join(cfg.root, mirror.vaultPath));
      }
      await db.vaultMirror.deleteMany({ where: { noteId } });
      return { ok: true, removed: true, error: undefined };
    } catch (err) {
      return { ok: false, removed: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}

// --------------------------------------------------------------------------
// conflict resolution (the other half of the 409 flow)

export type ConflictResolution = "ours" | "theirs" | "merged";

export async function resolveConflict(
  noteId: string,
  resolution: ConflictResolution,
  mergedContent?: string
): Promise<{ ok: boolean; note?: unknown; vaultPath?: string; error?: string }> {
  return runExclusive(async () => {
    try {
      const cfg = await getVaultConfig();
      const note = await db.note.findUnique({ where: { id: noteId } });
      if (!note) return { ok: false, error: "note not found" };
      const mirror = await db.vaultMirror.findUnique({ where: { noteId } });
      if (!mirror) return { ok: false, error: "mirror not found" };
      const ctx = await loadCoreCtx();
      const folderPath = ctx.folderPaths.get(note.folderId ?? "") ?? "";
      const ours = await renderNoteMarkdown(note, folderPath, cfg);
      const theirs = await readFileSafe(path.join(cfg.root, mirror.vaultPath));
      if (resolution === "ours") {
        writeVaultFile(path.join(cfg.root, mirror.vaultPath), ours);
        await upsertMirror(noteId, mirror.vaultPath, ours, "in_sync");
        await db.note.update({ where: { id: noteId }, data: { vaultSyncStatus: "synced" } });
      } else if (resolution === "theirs") {
        if (theirs === null) return { ok: false, error: "disk file missing" };
        await applyImport(note, mirror, theirs, mirror.vaultPath, ctx);
      } else {
        const attempt = theirs !== null ? threeWayMerge(mirror.baseContent, ours, theirs) : null;
        const merged =
          typeof mergedContent === "string"
            ? mergedContent
            : attempt && attempt.clean
              ? attempt.merged
              : undefined;
        if (typeof merged !== "string" || merged === "") {
          return { ok: false, error: "merged content required (no clean auto-merge available)" };
        }
        await applyMerge(note, mirror.vaultPath, merged, ctx);
      }
      await recordAudit({
        action: "vault.conflict-resolved",
        entityType: "note",
        entityId: noteId,
        details: { resolution, vaultPath: mirror.vaultPath },
      });
      const updated = await db.note.findUnique({ where: { id: noteId } });
      return { ok: true, note: updated, vaultPath: mirror.vaultPath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}

export interface ConflictDetail {
  noteId: string;
  title: string;
  vaultPath: string;
  base: string;
  ours: string;
  theirs: string | null;
  suggestedMerge: string | null;
  mergeClean: boolean;
}

export async function getConflictDetail(noteId: string): Promise<ConflictDetail | null> {
  const cfg = await getVaultConfig();
  const note = await db.note.findUnique({ where: { id: noteId } });
  const mirror = await db.vaultMirror.findUnique({ where: { noteId } });
  if (!note || !mirror) return null;
  const isConflict = note.vaultSyncStatus === "conflict" || mirror.status === "conflict";
  if (!isConflict) return null;
  const folders = await db.folder.findMany({ select: { id: true, name: true, parentId: true } });
  const folderPath = buildFolderPaths(folders).get(note.folderId ?? "") ?? "";
  const ours = await renderNoteMarkdown(note, folderPath, cfg);
  const theirs = await readFileSafe(path.join(cfg.root, mirror.vaultPath));
  const merge = theirs !== null ? threeWayMerge(mirror.baseContent, ours, theirs) : null;
  return {
    noteId,
    title: note.title,
    vaultPath: mirror.vaultPath,
    base: mirror.baseContent,
    ours,
    theirs,
    // a suggestion only exists when the line-level auto-merge is clean —
    // a conflicting merge yields no suggestion and the editor prefills "ours"
    suggestedMerge: merge && merge.clean ? merge.merged : null,
    mergeClean: merge ? merge.clean : false,
  };
}

// --------------------------------------------------------------------------
// status read model

export interface VaultStatus {
  enabled: boolean;
  root: string;
  watcherRunning: boolean;
  counts: {
    notes: number;
    files: number;
    mirrors: number;
    synced: number;
    pending: number;
    conflict: number;
    failed: number;
  };
  conflicts: Array<{ noteId: string; title: string; vaultPath: string }>;
  lastReconcile: { at: string; result: Record<string, unknown> } | null;
}

export async function getVaultStatus(): Promise<VaultStatus> {
  const cfg = await getVaultConfig();
  const groups = await db.note.groupBy({ by: ["vaultSyncStatus"], _count: { vaultSyncStatus: true } });
  const counts: Record<string, number> = {};
  let notes = 0;
  for (const grp of groups) {
    counts[grp.vaultSyncStatus] = grp._count.vaultSyncStatus;
    notes += grp._count.vaultSyncStatus;
  }
  const [mirrorCount, conflictNotes, mirrorsForConflicts] = await Promise.all([
    db.vaultMirror.count(),
    db.note.findMany({
      where: { vaultSyncStatus: "conflict" },
      select: { id: true, title: true },
      orderBy: { updatedAt: "desc" },
    }),
    db.vaultMirror.findMany({ where: { status: "conflict" }, select: { noteId: true, vaultPath: true } }),
  ]);
  const pathByNote = new Map(mirrorsForConflicts.map((m) => [m.noteId, m.vaultPath]));
  return {
    enabled: cfg.enabled,
    root: cfg.root,
    watcherRunning: !!g.__vaultWatcher,
    counts: {
      notes,
      files: cfg.enabled ? scanVaultFiles(cfg.root).size : 0,
      mirrors: mirrorCount,
      synced: counts.synced ?? 0,
      pending: counts.pending ?? 0,
      conflict: conflictNotes.length,
      failed: counts.failed ?? 0,
    },
    conflicts: conflictNotes.map((n) => ({
      noteId: n.id,
      title: n.title,
      vaultPath: pathByNote.get(n.id) ?? "",
    })),
    lastReconcile: g.__vaultLastReconcile ?? null,
  };
}

// --------------------------------------------------------------------------
// watcher (chokidar, 500 ms debounce, serialized echo-guarded processing)

interface WatchEvent {
  type: "add" | "change" | "unlink";
  abs: string;
}

async function processWatchEvent(ev: WatchEvent): Promise<void> {
  await runExclusive(async () => {
    try {
      const cfg = await getVaultConfig();
      if (!cfg.enabled) return;
      const rel = path.relative(cfg.root, ev.abs).split(path.sep).join("/");
      if (rel.startsWith(".") || path.basename(rel).startsWith(".")) return;
      if (ev.type !== "unlink" && !/\.md$/i.test(rel)) return;
      const mirror = await db.vaultMirror.findUnique({ where: { vaultPath: rel } });
      if (ev.type === "unlink") {
        if (!mirror) return;
        const note = await db.note.findUnique({ where: { id: mirror.noteId } });
        if (!note) {
          await db.vaultMirror.deleteMany({ where: { noteId: mirror.noteId } });
          return;
        }
        const folders = await db.folder.findMany({ select: { id: true, name: true, parentId: true } });
        const ctx: CoreCtx = { cfg, folderPaths: buildFolderPaths(folders) };
        const folderPath = ctx.folderPaths.get(note.folderId ?? "") ?? "";
        const ours = await renderNoteMarkdown(note, folderPath, cfg);
        if (sameContent(ours, mirror.baseContent)) {
          // disk deleted the file while the note was untouched → mirror it
          await snapshotRevision(note.id, { title: note.title, content: note.content }, "delete");
          await db.note.delete({ where: { id: note.id } });
          await db.vaultMirror.deleteMany({ where: { noteId: note.id } });
          await recordAudit({
            action: "vault.disk-delete",
            entityType: "note",
            entityId: note.id,
            details: { vaultPath: rel, title: note.title },
          });
        } else {
          // DB ahead of the disk deletion → DB is authoritative, re-export
          writeVaultFile(ev.abs, ours);
          console.log(`[vault] watcher: re-exported ${rel} after disk deletion`);
        }
        return;
      }
      // add / change
      const raw = await readFileSafe(ev.abs);
      if (raw === null) return;
      if (isSelfWrite(ev.abs, raw)) return; // our own export echoing back
      if (!mirror) {
        // brand-new external file → import it as a note
        const parsed = parseVaultFile(raw, path.posix.basename(rel, path.posix.extname(rel)));
        const folderId = await folderIdFromRel(rel);
        const note = await db.note.create({
          data: {
            title: parsed.title ?? path.posix.basename(rel),
            content: parsed.content,
            tags: parsed.tags.join(","),
            pinned: parsed.pinned,
            type: parsed.type,
            ...(parsed.createdAt ? { createdAt: parsed.createdAt } : {}),
            folderId,
            order: Date.now(),
            vaultSyncStatus: "synced",
          },
        });
        const folders = await db.folder.findMany({ select: { id: true, name: true, parentId: true } });
        const ours = await renderNoteMarkdown(
          note,
          buildFolderPaths(folders).get(folderId ?? "") ?? "",
          cfg
        );
        writeVaultFile(ev.abs, ours);
        await db.vaultMirror.create({
          data: { noteId: note.id, vaultPath: rel, baseContent: ours, baseHash: hashContent(ours), status: "in_sync" },
        });
        await recordAudit({
          action: "vault.import",
          entityType: "note",
          entityId: note.id,
          details: { vaultPath: rel, title: note.title },
        });
        console.log(`[vault] watcher: imported ${rel} as "${note.title}"`);
        return;
      }
      // targeted two-way check for a mirrored file (chain-free inner call —
      // processWatchEvent is ALREADY inside runExclusive)
      const res = await syncNoteToDiskInner(mirror.noteId);
      if (res.action === "import" || res.action === "merged" || res.action === "conflict") {
        console.log(`[vault] watcher: ${res.action} ${rel}`);
      }
    } catch (err) {
      console.warn("[vault] watcher event failed (non-fatal):", err instanceof Error ? err.message : err);
      await recordAudit({
        action: "vault.watcher-error",
        entityType: "system",
        details: { message: String(err instanceof Error ? err.message : err) },
      }).catch(() => undefined);
    }
  });
}

export async function startVaultWatcher(): Promise<{ started: boolean; root?: string; reason?: string }> {
  if (g.__vaultWatcher) return { started: true, root: g.__vaultWatcherRoot ?? undefined };
  try {
    const cfg = await getVaultConfig();
    if (!cfg.enabled) return { started: false, reason: "disabled" };
    fs.mkdirSync(cfg.root, { recursive: true });
    const chokidar = await import("chokidar");
    if (typeof chokidar.watch !== "function") return { started: false, reason: "chokidar unavailable" };
    const watcher = chokidar.watch(cfg.root, {
      ignoreInitial: true,
      ignored: (p: string) => path.basename(p).startsWith(".") || TMP_RE.test(path.basename(p)),
      awaitWriteFinish: { stabilityThreshold: 500, pollInterval: 50 }, // blueprint 500 ms debounce
    });
    const queue: WatchEvent[] = [];
    let draining = false;
    const drain = async () => {
      if (draining) return;
      draining = true;
      try {
        while (queue.length > 0) {
          const ev = queue.shift()!;
          await processWatchEvent(ev);
        }
      } finally {
        draining = false;
      }
    };
    watcher.on("add", (p) => {
      queue.push({ type: "add", abs: String(p) });
      drain().catch(() => undefined);
    });
    watcher.on("change", (p) => {
      queue.push({ type: "change", abs: String(p) });
      drain().catch(() => undefined);
    });
    watcher.on("unlink", (p) => {
      queue.push({ type: "unlink", abs: String(p) });
      drain().catch(() => undefined);
    });
    watcher.on("error", (e: unknown) => {
      console.warn("[vault] watcher error (non-fatal):", e instanceof Error ? e.message : e);
    });
    g.__vaultWatcher = { close: () => watcher.close() };
    g.__vaultWatcherRoot = cfg.root;
    console.log(`[vault] watcher started on ${cfg.root} (500 ms debounce)`);
    return { started: true, root: cfg.root };
  } catch (err) {
    console.warn("[vault] watcher failed to start (non-fatal):", err instanceof Error ? err.message : err);
    return { started: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

export async function stopVaultWatcher(): Promise<{ stopped: boolean }> {
  const w = g.__vaultWatcher;
  if (!w) return { stopped: false };
  g.__vaultWatcher = null;
  g.__vaultWatcherRoot = null;
  try {
    await w.close();
  } catch {
    /* non-fatal */
  }
  console.log("[vault] watcher stopped");
  return { stopped: true };
}
