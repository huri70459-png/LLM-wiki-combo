// Obsidian Shell — Phase 3 Capture and Memory Engine (blueprint v1.2 §9.5,
// fixes F5). The capture GATE every entrypoint flows through:
//
//   redact (privacy-redactor, FIRST — §9.5's "runs first at every entrypoint")
//     → fold: exact duplicate inside the configurable window → existing note
//     → route: capture-router scores folders with a confidence value,
//       low confidence falls to the Inbox folder
//     → create the note with capture metadata stamped in frontmatter
//     → trust plane: audit note.create / capture.fold, mirror to the vault
//       (Phase 1), enqueue COMPRESS_FOLDER (Phase 0 queue — the memory engine)
//
// The LLM passes (fix extraction, folder-summary recompression) deliberately
// live OUTSIDE this module (src/lib/wiki.ts is 'server-only'): the routes and
// the job worker orchestrate them, while this engine stays importable by bun
// probes and scripts/reclassify-quick-capture.mjs.
//
// A suggested fix is NEVER counted as a resolution: Action rows walk
// detected → suggested → attempted → verified | failed, and every "resolved"
// metric counts status='verified' only.

import { createHash } from "crypto";
import { db } from "./db";
import { recordAudit, snapshotRevision, hashContent } from "./audit";
import { syncNoteToDisk } from "./vault";
import { enqueueJob } from "./jobs";
import { parseNote, serializeNote, type ParsedProperties } from "./markdown";
import {
  redactString,
  persistRedactionEntries,
  resolveCaptureEnabled,
  resolveFoldWindowHours,
  resolveSummaryBudgetTokens,
  REDACTED_PROPERTY,
  type RedactionEntryDraft,
} from "./privacy-redactor";
import { resolveRoute, ensureInboxFolder } from "./capture-router";

// ---------------------------------------------------------------------------
// capture metadata (frontmatter properties — visible on disk, §9.11)
// ---------------------------------------------------------------------------

export const CAPTURE_TAG = "capture";
export const CAPTURED_AT_PROPERTY = "capturedAt";
export const CAPTURE_HASH_PROPERTY = "captureHash";
export const OCCURRENCES_PROPERTY = "occurrences";
export const LAST_OCCURRENCE_PROPERTY = "lastOccurrenceAt";
export const ROUTE_PROPERTY = "route";
export const ROUTE_CONFIDENCE_PROPERTY = "routeConfidence";
export const CAPTURE_SOURCE_PROPERTY = "captureSource";
export const FOLDER_SUMMARY_PREFIX = "folder.summary:"; // Setting rows

/** Action lifecycle (§9.5): detected → suggested → attempted → verified|failed.
 *  `verified` is terminal; `failed` reopens only to `attempted` (a retry). */
export const ACTION_STATUSES = ["detected", "suggested", "attempted", "verified", "failed"] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];

export const ACTION_TRANSITIONS: Record<ActionStatus, ActionStatus[]> = {
  detected: ["suggested", "failed"],
  suggested: ["attempted", "failed"],
  attempted: ["verified", "failed"],
  verified: [], // a verified fix is a resolution — never un-verified
  failed: ["attempted"], // a failed attempt can be retried
};

export function isActionStatus(v: unknown): v is ActionStatus {
  return typeof v === "string" && (ACTION_STATUSES as readonly string[]).includes(v);
}

// ---------------------------------------------------------------------------
// pure helpers (probed by the verify suite)
// ---------------------------------------------------------------------------

/** Exact-duplicate identity: whitespace-normalized text (a re-paste of the
 *  same terminal output must fold even when trailing spaces moved). */
export function normalizeForFold(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function foldHash(text: string): string {
  return createHash("sha256").update(normalizeForFold(text), "utf8").digest("hex");
}

/** Zero-save title: explicit, else the first non-empty line (markdown
 *  markers stripped), else a timestamped fallback. */
export function deriveCaptureTitle(text: string, explicit?: string): string {
  const fromExplicit = (explicit ?? "").trim();
  if (fromExplicit) return fromExplicit.slice(0, 80);
  const firstLine = text
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (firstLine) {
    const cleaned = firstLine
      .replace(/^(#+|[-*+]>|\d+\.)\s+/, "")
      .replace(/[*_`]+/g, "")
      .trim();
    if (cleaned) return cleaned.slice(0, 80);
  }
  return `Capture ${new Date().toISOString().slice(0, 16).replace("T", " ")}`;
}

const ERROR_KEYWORDS: RegExp[] = [
  /\berror\b/i,
  /\bexception\b/i,
  /\btraceback\b/i,
  /npm ERR!/,
  /ModuleNotFoundError/i,
  /\b(TypeError|ReferenceError|SyntaxError|RuntimeError|AssertionError|KeyError|ValueError)\b/,
  /\bpanic\b/i,
  /\bFATAL\b/,
  /command not found/i,
  /exit code \d+/i,
  /\bECONNREFUSED\b/,
  /segmentation fault/i,
  /\bBUILD FAILED\b/,
];
const ERROR_STRUCTURES: RegExp[] = [
  /\n\s+at\s+[^\s(]+\s*\(/, // JS/Java-style stack frames
  /\S+:\d+:\d+/, // file:line:col
  /^\s*File "[^"]+", line \d+/m, // Python-style frames
  /\n[│✗✔]|\n\+\-{3,}/, // npm/gradle failure banners
];

/** Does this capture look like an error/terminal dump worth extracting a
 *  fix from? Keyword hits plus structure — prose that merely says "error"
 *  does not trigger the analyzer. */
export function looksLikeError(text: string): boolean {
  const keywordHits = ERROR_KEYWORDS.filter((re) => re.test(text)).length;
  if (keywordHits === 0) return false;
  const structureHits = ERROR_STRUCTURES.filter((re) => re.test(text)).length;
  return keywordHits >= 2 || structureHits >= 1;
}

// ---------------------------------------------------------------------------
// fold (dedup) — exact duplicates inside the configurable window
// ---------------------------------------------------------------------------

interface FoldCandidate {
  id: string;
  title: string;
  folderId: string | null;
  content: string;
}

async function findFoldCandidate(hash: string, windowMs: number): Promise<FoldCandidate | null> {
  if (windowMs <= 0) return null; // foldWindowHours=0 disables folding
  const since = new Date(Date.now() - windowMs);
  // Cheap prefilter on the tags column + updatedAt index; the frontmatter
  // properties are the real gate below.
  const candidates = await db.note.findMany({
    where: { tags: { contains: CAPTURE_TAG }, updatedAt: { gte: since } },
    orderBy: { updatedAt: "desc" },
    take: 60,
    select: { id: true, title: true, folderId: true, content: true, updatedAt: true },
  });
  const now = Date.now();
  for (const n of candidates) {
    const { properties } = parseNote(n.content);
    if (properties[CAPTURE_HASH_PROPERTY] !== hash) continue;
    const occRaw =
      properties[LAST_OCCURRENCE_PROPERTY] ?? properties[CAPTURED_AT_PROPERTY] ?? "";
    const occAt = Date.parse(Array.isArray(occRaw) ? occRaw[0] : String(occRaw));
    const occurredAt = Number.isFinite(occAt) ? occAt : n.updatedAt.getTime();
    if (now - occurredAt <= windowMs) {
      return { id: n.id, title: n.title, folderId: n.folderId, content: n.content };
    }
  }
  return null;
}

function propString(properties: ParsedProperties, key: string): string | undefined {
  const v = properties[key];
  if (v === undefined) return undefined;
  return Array.isArray(v) ? v[0] : String(v);
}

// ---------------------------------------------------------------------------
// the gate
// ---------------------------------------------------------------------------

export interface CaptureTextParams {
  text: string;
  title?: string;
  actor?: string; // shell | app:<appId> | agent — lands in the audit trail
  source?: string; // capture | app | clipper | migration (entrySource for redaction rows)
  capturedAt?: Date; // migration: the historical timestamp (defaults to now)
  skipJobs?: boolean; // migration scripts may run before the worker arms
  extraProperties?: ParsedProperties; // reclassify passes original location etc.
}

export interface CaptureTextResult {
  ok: boolean;
  error?: string; // text-required | capture-disabled
  folded: boolean;
  occurrences: number;
  note?: { id: string; title: string; folderId: string | null };
  route?: {
    folderId: string;
    folderName: string;
    confidence: number;
    fallback: boolean;
    ranked: Array<{ folderId: string; name: string; score: number; signals: string[] }>;
  };
  redacted: number; // secrets replaced in THIS capture (before the row existed)
  redactedText?: string; // what the LLM may safely see (secrets already gone)
  foldWindowHours?: number;
}

export async function captureText(params: CaptureTextParams): Promise<CaptureTextResult> {
  const raw = params.text ?? "";
  if (!raw.trim()) return { ok: false, error: "text-required", folded: false, occurrences: 0, redacted: 0 };
  if (!(await resolveCaptureEnabled())) {
    return { ok: false, error: "capture-disabled", folded: false, occurrences: 0, redacted: 0 };
  }

  const now = params.capturedAt ?? new Date();
  const actor = params.actor ?? "shell";
  const source = params.source ?? "capture";

  // 1. redaction runs FIRST — "a pasted sk-… key is redacted before the row
  //    exists" (§9.5 acceptance). The LLM never sees the raw text either.
  const bodyPass = await redactString(raw);
  const titlePass = params.title !== undefined ? await redactString(params.title) : null;
  const entries: RedactionEntryDraft[] = [...bodyPass.entries, ...(titlePass?.entries ?? [])];
  const redactedText = bodyPass.text;
  const redactedCount = entries.length;

  // 2. fold — the same paste twice inside the window folds into one note
  const hash = foldHash(redactedText);
  const windowMs = (await resolveFoldWindowHours()) * 3_600_000;
  const candidate = await findFoldCandidate(hash, windowMs);

  if (candidate) {
    const { properties, body } = parseNote(candidate.content);
    const prevOccurrences = Number.parseInt(propString(properties, OCCURRENCES_PROPERTY) ?? "1", 10) || 1;
    const occurrences = prevOccurrences + 1;
    const nextProps: ParsedProperties = {
      ...properties,
      [OCCURRENCES_PROPERTY]: String(occurrences),
      [LAST_OCCURRENCE_PROPERTY]: now.toISOString(),
      ...(redactedCount > 0
        ? {
            [REDACTED_PROPERTY]: String(
              redactedCount +
                (Number.parseInt(propString(properties, REDACTED_PROPERTY) ?? "0", 10) || 0)
            ),
          }
        : {}),
    };
    const nextContent = serializeNote(nextProps, body);
    await snapshotRevision(candidate.id, { title: candidate.title, content: candidate.content }, "editor");
    await db.note.update({ where: { id: candidate.id }, data: { content: nextContent } });
    if (entries.length > 0) {
      await persistRedactionEntries(candidate.id, entries, source);
    }
    await recordAudit({
      actor,
      action: "capture.fold",
      entityType: "note",
      entityId: candidate.id,
      details: {
        occurrences,
        foldWindowHours: windowMs / 3_600_000,
        redacted: redactedCount,
        source,
        captureHash: hash.slice(0, 16),
      },
    });
    const sync = await syncNoteToDisk(candidate.id);
    if (!sync.ok) {
      await enqueueJob({
        kind: "SYNC_VAULT",
        payload: { noteId: candidate.id },
        dedupKey: `vault-note-${candidate.id}-${hashContent(nextContent).slice(0, 12)}`,
      }).catch(() => undefined);
    }
    if (!params.skipJobs && candidate.folderId) {
      await enqueueFolderCompress(candidate.folderId).catch(() => undefined);
    }
    return {
      ok: true,
      folded: true,
      occurrences,
      note: { id: candidate.id, title: candidate.title, folderId: candidate.folderId },
      redacted: redactedCount,
      redactedText,
      foldWindowHours: windowMs / 3_600_000,
    };
  }

  // 3. route — folder scoring with a confidence value; Inbox fallback
  const route = await resolveRoute(redactedText);

  // 4. create the note with capture metadata stamped in frontmatter
  const title = deriveCaptureTitle(redactedText, titlePass?.text ?? params.title);
  const props: ParsedProperties = {
    [CAPTURED_AT_PROPERTY]: now.toISOString(),
    [CAPTURE_HASH_PROPERTY]: hash,
    [OCCURRENCES_PROPERTY]: "1",
    [ROUTE_PROPERTY]: route.folderName,
    [ROUTE_CONFIDENCE_PROPERTY]: route.confidence.toFixed(2),
    [CAPTURE_SOURCE_PROPERTY]: source,
    ...(redactedCount > 0 ? { [REDACTED_PROPERTY]: String(redactedCount) } : {}),
    ...(params.extraProperties ?? {}),
  };
  const content = serializeNote(props, redactedText);
  const note = await db.note.create({
    data: {
      title,
      content,
      folderId: route.folderId,
      type: "markdown",
      tags: CAPTURE_TAG,
      order: Date.now(),
    },
  });
  await recordAudit({
    actor,
    action: "note.create",
    entityType: "note",
    entityId: note.id,
    details: {
      capture: true,
      route: route.folderName,
      routeFallback: route.fallback,
      confidence: route.confidence,
      redacted: redactedCount,
      source,
      bytes: content.length,
    },
  });
  if (entries.length > 0) {
    await persistRedactionEntries(note.id, entries, source);
  }
  // Phase 1: mirror to disk immediately, SYNC_VAULT job as the durable fallback
  const sync = await syncNoteToDisk(note.id);
  if (!sync.ok) {
    await enqueueJob({
      kind: "SYNC_VAULT",
      payload: { noteId: note.id },
      dedupKey: `vault-note-${note.id}-${hashContent(content).slice(0, 12)}`,
    }).catch(() => undefined);
  }
  // Phase 0 queue: the memory engine recompresses this folder's rolling summary
  if (!params.skipJobs) {
    await enqueueFolderCompress(route.folderId).catch(() => undefined);
  }

  return {
    ok: true,
    folded: false,
    occurrences: 1,
    note: { id: note.id, title: note.title, folderId: note.folderId },
    route,
    redacted: redactedCount,
    redactedText,
    foldWindowHours: windowMs / 3_600_000,
  };
}

// ---------------------------------------------------------------------------
// Action rows (fix lifecycles)
// ---------------------------------------------------------------------------

export interface ActionRow {
  id: string;
  noteId: string;
  kind: string;
  status: ActionStatus;
  summary: string;
  detail: string;
  result: string;
  createdAt: string;
  updatedAt: string;
}

function toActionRow(a: {
  id: string; noteId: string; kind: string; status: string;
  summary: string; detail: string; result: string;
  createdAt: Date; updatedAt: Date;
}): ActionRow {
  return {
    id: a.id,
    noteId: a.noteId,
    kind: a.kind,
    status: a.status as ActionStatus,
    summary: a.summary,
    detail: a.detail,
    result: a.result,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

/** Persist an extracted fix as an Action row + audit its landing status. */
export async function recordAction(
  noteId: string,
  data: { kind?: string; status: ActionStatus; summary: string; detail?: string; actor?: string }
): Promise<ActionRow> {
  const row = await db.action.create({
    data: {
      noteId,
      kind: data.kind ?? "fix",
      status: data.status,
      summary: data.summary.slice(0, 300),
      detail: (data.detail ?? "").slice(0, 8000),
    },
  });
  await recordAudit({
    actor: data.actor ?? "shell",
    action: "action.create",
    entityType: "note",
    entityId: noteId,
    details: { actionId: row.id, status: data.status, summary: data.summary.slice(0, 120), kind: row.kind },
  });
  return toActionRow(row);
}

export async function listNoteActions(noteId: string): Promise<ActionRow[]> {
  const rows = await db.action.findMany({ where: { noteId }, orderBy: { createdAt: "asc" } });
  return rows.map(toActionRow);
}

/** Suggested fixes are never resolutions: every "resolved" count reads
 *  status='verified' only (the Brain OS health-scoring rule). */
export async function actionStats(): Promise<{ byStatus: Record<string, number>; resolved: number; open: number }> {
  const grouped = await db.action.groupBy({ by: ["status"], _count: { status: true } });
  const byStatus: Record<string, number> = {};
  for (const g of grouped) byStatus[g.status] = g._count.status;
  return {
    byStatus,
    resolved: byStatus.verified ?? 0,
    open: (byStatus.detected ?? 0) + (byStatus.suggested ?? 0) + (byStatus.attempted ?? 0),
  };
}

// ---------------------------------------------------------------------------
// memory engine — rolling folder summary on the Phase 0 queue
// ---------------------------------------------------------------------------

/** Enqueue COMPRESS_FOLDER for a folder. The dedupKey carries the folder's
 *  newest-note signature so every real capture recompresses the memory, while
 *  rapid double-captures fold into the pending row. Completed rows of the
 *  folder are pruned so the queue stays clean (failures stay visible by the
 *  Phase 0 contract — only `done` rows are operational history). */
export async function enqueueFolderCompress(folderId: string): Promise<void> {
  const agg = await db.note.aggregate({ where: { folderId }, _max: { updatedAt: true } });
  const sig = (agg._max.updatedAt?.getTime() ?? 0).toString(36);
  await db.jobQueue
    .deleteMany({
      where: { kind: "COMPRESS_FOLDER", status: "done", dedupKey: { startsWith: `compress-folder-${folderId}` } },
    })
    .catch(() => undefined);
  await enqueueJob({ kind: "COMPRESS_FOLDER", payload: { folderId }, dedupKey: `compress-folder-${folderId}-${sig}` });
}

export interface FolderSummary {
  folderId: string;
  folderName: string;
  summary: string;
  noteCount: number;
  budgetTokens: number;
  updatedAt: string;
}

export async function readFolderSummary(folderId: string): Promise<Omit<FolderSummary, "folderName"> | null> {
  const row = await db.setting.findUnique({ where: { key: `${FOLDER_SUMMARY_PREFIX}${folderId}` } });
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value) as Partial<FolderSummary>;
    if (typeof parsed.summary !== "string") return null;
    return {
      folderId,
      summary: parsed.summary,
      noteCount: parsed.noteCount ?? 0,
      budgetTokens: parsed.budgetTokens ?? 0,
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function writeFolderSummary(
  folderId: string,
  payload: { summary: string; noteCount: number; budgetTokens: number }
): Promise<void> {
  const key = `${FOLDER_SUMMARY_PREFIX}${folderId}`;
  const value = JSON.stringify({ ...payload, updatedAt: new Date().toISOString() });
  await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}

// ---------------------------------------------------------------------------
// read model (GET /api/capture — dialog, Quick Capture app, right sidebar)
// ---------------------------------------------------------------------------

export interface CaptureReadModel {
  enabled: boolean;
  foldWindowHours: number;
  summaryBudgetTokens: number;
  stats: {
    captures: number; // audit-trail count of capture.create events
    folds: number;
    redactions: number; // RedactionEntry rows (the access-controlled ledger)
    actions: { byStatus: Record<string, number>; resolved: number; open: number };
    memory: { jobsPending: number; foldersSummarized: number };
  };
  recent: Array<{
    id: string;
    title: string;
    folderId: string | null;
    folderName: string | null;
    occurrences: number;
    capturedAt: string;
    lastOccurrenceAt: string | null;
    route: string | null;
    routeConfidence: string | null;
    redacted: string | null;
    source: string | null;
  }>;
  folderSummaries: FolderSummary[];
}

export async function getCaptureInfo(): Promise<CaptureReadModel> {
  const [enabled, foldWindowHours, summaryBudgetTokens] = await Promise.all([
    resolveCaptureEnabled(),
    resolveFoldWindowHours(),
    resolveSummaryBudgetTokens(),
  ]);

  const captureActions = await db.auditEvent.groupBy({
    by: ["action"],
    where: { action: { in: ["note.create", "capture.fold"] } },
    _count: { action: true },
  });
  // only count note.create events that were captures (details carries capture:true)
  const captureCreates = await db.$queryRawUnsafe<{ c: number }[]>(
    `SELECT COUNT(*) as c FROM AuditEvent WHERE action='note.create' AND details LIKE '%"capture":true%'`
  );
  const folds = captureActions.find((g) => g.action === "capture.fold")?._count.action ?? 0;

  const [redactions, actions, pendingJobs, summaryRows, folders] = await Promise.all([
    db.redactionEntry.count(),
    actionStats(),
    db.jobQueue.count({ where: { kind: "COMPRESS_FOLDER", status: { in: ["pending", "running"] } } }),
    db.setting.findMany({ where: { key: { startsWith: FOLDER_SUMMARY_PREFIX } } }),
    db.folder.findMany({ select: { id: true, name: true } }),
  ]);

  const folderNames = new Map(folders.map((f) => [f.id, f.name]));
  const folderSummaries: FolderSummary[] = [];
  for (const row of summaryRows) {
    try {
      const parsed = JSON.parse(row.value) as Partial<FolderSummary>;
      if (typeof parsed.summary !== "string") continue;
      const folderId = row.key.slice(FOLDER_SUMMARY_PREFIX.length);
      folderSummaries.push({
        folderId,
        folderName: folderNames.get(folderId) ?? "(deleted folder)",
        summary: parsed.summary,
        noteCount: parsed.noteCount ?? 0,
        budgetTokens: parsed.budgetTokens ?? 0,
        updatedAt: parsed.updatedAt ?? new Date().toISOString(),
      });
    } catch {
      /* skip malformed rows */
    }
  }

  const recentRows = await db.note.findMany({
    where: { tags: { contains: CAPTURE_TAG } },
    orderBy: { updatedAt: "desc" },
    take: 12,
    select: { id: true, title: true, folderId: true, content: true },
  });
  const recent = recentRows.map((n) => {
    const { properties } = parseNote(n.content);
    return {
      id: n.id,
      title: n.title,
      folderId: n.folderId,
      folderName: n.folderId ? folderNames.get(n.folderId) ?? null : null,
      occurrences: Number.parseInt(propString(properties, OCCURRENCES_PROPERTY) ?? "1", 10) || 1,
      capturedAt: propString(properties, CAPTURED_AT_PROPERTY) ?? "",
      lastOccurrenceAt: propString(properties, LAST_OCCURRENCE_PROPERTY) ?? null,
      route: propString(properties, ROUTE_PROPERTY) ?? null,
      routeConfidence: propString(properties, ROUTE_CONFIDENCE_PROPERTY) ?? null,
      redacted: propString(properties, REDACTED_PROPERTY) ?? null,
      source: propString(properties, CAPTURE_SOURCE_PROPERTY) ?? null,
    };
  });

  return {
    enabled,
    foldWindowHours,
    summaryBudgetTokens,
    stats: {
      captures: Number(captureCreates[0]?.c ?? 0),
      folds,
      redactions,
      actions,
      memory: { jobsPending: pendingJobs, foldersSummarized: folderSummaries.length },
    },
    recent,
    folderSummaries,
  };
}
