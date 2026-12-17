// Obsidian Shell — Phase 0 Trust substrate (blueprint v1.2 §9.2): append-only
// audit trail + note revision snapshots. Ported from the Brain OS v2.6 trust
// plane with two hard rules:
//   1. recordAudit / snapshotRevision are NEVER-THROW: auditing must never
//      break the operation it observes. On DB failure the event is appended
//      to a JSONL dead-drop (logs/audit-fallback.jsonl) and replayed on boot.
//   2. Audit rows are append-only: nothing in this module updates or deletes
//      events (the boot reconciler only inserts new "reconciled" rows).
//
// Imports use RELATIVE paths on purpose so this module can also be executed
// standalone (bun) by scripts/verify-phase0.mjs.

import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { db } from "./db";

// --------------------------------------------------------------------------
// dead-drop plumbing

const DEAD_DROP_PATH =
  process.env.AUDIT_FALLBACK_PATH || path.join(process.cwd(), "logs", "audit-fallback.jsonl");

export function deadDropPath(): string {
  return DEAD_DROP_PATH;
}

interface DeadDropRecord {
  actor: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown>;
  droppedAt: string;
}

function appendToDeadDrop(rec: DeadDropRecord): void {
  try {
    fs.mkdirSync(path.dirname(DEAD_DROP_PATH), { recursive: true });
    fs.appendFileSync(DEAD_DROP_PATH, JSON.stringify(rec) + "\n", "utf8");
  } catch (dropErr) {
    // The dead-drop itself failed (disk gone?). Last resort: warn loudly.
    console.warn(
      "[audit] FATAL dead-drop write also failed (event lost):",
      dropErr instanceof Error ? dropErr.message : dropErr
    );
  }
}

// --------------------------------------------------------------------------
// audit writer (never-throw)

export interface AuditInput {
  actor?: string;
  action: string;
  entityType?: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}

export interface AuditResult {
  ok: boolean;
  deadDropped: boolean;
}

/** Append one audit row. Never throws — non-fatal by contract. */
export async function recordAudit(input: AuditInput): Promise<AuditResult> {
  try {
    await db.auditEvent.create({
      data: {
        actor: (input.actor ?? "shell").slice(0, 120),
        action: input.action.slice(0, 120),
        entityType: (input.entityType ?? "note").slice(0, 60),
        entityId: input.entityId ?? null,
        status: "ok",
        details: JSON.stringify(input.details ?? {}).slice(0, 8000),
      },
    });
    return { ok: true, deadDropped: false };
  } catch (err) {
    console.warn(
      "[audit] event write failed, dead-dropping to",
      DEAD_DROP_PATH,
      "-",
      err instanceof Error ? err.message : err
    );
    appendToDeadDrop({
      actor: (input.actor ?? "shell").slice(0, 120),
      action: input.action.slice(0, 120),
      entityType: (input.entityType ?? "note").slice(0, 60),
      entityId: input.entityId ?? null,
      details: input.details ?? {},
      droppedAt: new Date().toISOString(),
    });
    return { ok: false, deadDropped: true };
  }
}

// --------------------------------------------------------------------------
// boot reconciliation: replay the dead-drop into the DB, then rotate the file.

export interface ReconcileResult {
  replayed: number;
  rotated: string | null;
  skippedUnparseable: number;
}

export async function reconcileAuditDeadDrop(): Promise<ReconcileResult> {
  const result: ReconcileResult = { replayed: 0, rotated: null, skippedUnparseable: 0 };
  if (!fs.existsSync(DEAD_DROP_PATH)) return result;

  const raw = fs.readFileSync(DEAD_DROP_PATH, "utf8");
  const lines = raw.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    // empty file: rotate it away immediately
    result.rotated = rotateDeadDrop();
    return result;
  }

  for (const line of lines) {
    let rec: DeadDropRecord;
    try {
      rec = JSON.parse(line) as DeadDropRecord;
      if (!rec || typeof rec.action !== "string") throw new Error("bad shape");
    } catch {
      result.skippedUnparseable++;
      continue; // leave unparseable lines for human inspection (file not rotated)
    }
    try {
      await db.auditEvent.create({
        data: {
          actor: (rec.actor ?? "shell").slice(0, 120),
          action: rec.action.slice(0, 120),
          entityType: (rec.entityType ?? "note").slice(0, 60),
          entityId: rec.entityId ?? null,
          status: "reconciled",
          details: JSON.stringify({
            ...(rec.details ?? {}),
            deadDroppedAt: rec.droppedAt,
            reconciledAt: new Date().toISOString(),
          }).slice(0, 8000),
        },
      });
      result.replayed++;
    } catch (err) {
      // DB still failing: keep the file intact, retry next boot.
      console.warn(
        "[audit] dead-drop replay still failing, will retry next boot:",
        err instanceof Error ? err.message : err
      );
      return result;
    }
  }

  if (result.skippedUnparseable === 0) {
    result.rotated = rotateDeadDrop();
    await recordAudit({
      action: "audit.dead-drop-reconciled",
      entityType: "audit",
      entityId: null,
      details: { replayed: result.replayed, rotated: result.rotated },
    });
  }
  return result;
}

function rotateDeadDrop(): string {
  const rotated = DEAD_DROP_PATH + `.reconciled-${Date.now()}.jsonl`;
  fs.renameSync(DEAD_DROP_PATH, rotated);
  return rotated;
}

// --------------------------------------------------------------------------
// revision writer (never-throw) — snapshot of a note's PREVIOUS state.

export function hashContent(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export type RevisionSource = "editor" | "disk-sync" | "migration" | "delete";

export interface RevisionPrev {
  title: string;
  content: string;
}

/** Snapshot one NoteRevision row. Never throws — non-fatal by contract. */
export async function snapshotRevision(
  noteId: string,
  prev: RevisionPrev,
  source: RevisionSource
): Promise<AuditResult> {
  try {
    await db.noteRevision.create({
      data: {
        noteId,
        title: prev.title.slice(0, 500),
        content: prev.content.slice(0, 500_000),
        contentHash: hashContent(prev.content),
        source,
      },
    });
    return { ok: true, deadDropped: false };
  } catch (err) {
    console.warn(
      "[audit] revision snapshot failed (non-fatal):",
      err instanceof Error ? err.message : err
    );
    return { ok: false, deadDropped: false };
  }
}

// --------------------------------------------------------------------------
// read model (for /api/audit, the ops view and the verify suite)

export interface AuditEventView {
  id: string;
  actor: string;
  action: string;
  entityType: string;
  entityId: string | null;
  status: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export async function listAuditEvents(
  opts: { entityType?: string; entityId?: string; action?: string; limit?: number } = {}
): Promise<AuditEventView[]> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const rows = await db.auditEvent.findMany({
    where: {
      ...(opts.entityType ? { entityType: opts.entityType } : {}),
      ...(opts.entityId ? { entityId: opts.entityId } : {}),
      ...(opts.action ? { action: opts.action } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return rows.map((r) => ({
    id: r.id,
    actor: r.actor,
    action: r.action,
    entityType: r.entityType,
    entityId: r.entityId,
    status: r.status,
    details: safeParse(r.details),
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function auditEventStats(): Promise<Record<string, number>> {
  const grouped = await db.auditEvent.groupBy({ by: ["action"], _count: { action: true } });
  const stats: Record<string, number> = {};
  for (const g of grouped) stats[g.action] = g._count.action;
  return stats;
}

export async function revisionStats(): Promise<{
  total: number;
  bySource: Record<string, number>;
}> {
  const grouped = await db.noteRevision.groupBy({ by: ["source"], _count: { source: true } });
  const bySource: Record<string, number> = {};
  let total = 0;
  for (const g of grouped) {
    bySource[g.source] = g._count.source;
    total += g._count.source;
  }
  return { total, bySource };
}

function safeParse(json: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
