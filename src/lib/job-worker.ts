// Obsidian Shell — Phase 0 Trust substrate (blueprint v1.2 §9.2): in-process
// job worker. A drain pass claims due jobs (lease-held), runs the registered
// handler, and lands the outcome (complete / backoff / dead-letter).
// Handlers are registered per kind — unregistered kinds are never claimed,
// so a future job type cannot crash-loop the worker before its handler ships.
//
// Built-in handlers wire the queue to real work:
//   - REINDEX_FOLDER normalizes a folder's note ordering and reports stats.
//     An unknown folder is a real, honest failure -> backoff -> dead-letter.
//   - SYNC_VAULT drives the Phase 1 on-disk mirror (src/lib/vault.ts):
//     targeted note sync, delete propagation or full reconciliation.
//   - COMPRESS_FOLDER drives the Phase 3 memory engine (§9.5): recompress a
//     folder's rolling summary on the queue.

import { randomUUID } from "crypto";
import { claimJob, completeJob, failJob, requeueStaleJobs, type JobKind } from "./jobs";
import { recordAudit } from "./audit";
import { db } from "./db";
import { reconcileVault, removeNoteFromVault, syncNoteToDisk } from "./vault";
import { readFolderSummary, writeFolderSummary } from "./capture";
import { resolveCaptureEnabled, resolveSummaryBudgetTokens } from "./privacy-redactor";
import { compressFolderSummary } from "./wiki";
import { parseNote } from "./markdown";

type JobHandler = (
  payload: Record<string, unknown>,
  job: { id: string; kind: JobKind }
) => Promise<Record<string, unknown> | void>;

const handlers = new Map<JobKind, JobHandler>();

export function registerJobHandler(kind: JobKind, handler: JobHandler): void {
  handlers.set(kind, handler);
}

export function registeredJobKinds(): JobKind[] {
  return [...handlers.keys()];
}

// ---- built-in handlers -------------------------------------------------------

registerJobHandler("REINDEX_FOLDER", async (payload) => {
  const folderId = String(payload.folderId ?? "");
  if (!folderId) throw new Error("REINDEX_FOLDER requires payload.folderId");
  const folder = await db.folder.findUnique({ where: { id: folderId } });
  if (!folder) throw new Error(`REINDEX_FOLDER: folder not found (${folderId})`);
  const notes = await db.note.findMany({
    where: { folderId },
    orderBy: [{ pinned: "desc" }, { order: "asc" }, { title: "asc" }],
    select: { id: true },
  });
  // normalize order values to a gap-free 1..n sequence under the folder
  let index = 1;
  for (const n of notes) {
    await db.note.update({ where: { id: n.id }, data: { order: index } });
    index++;
  }
  await recordAudit({
    action: "job.reindex-folder",
    entityType: "folder",
    entityId: folderId,
    details: { notes: notes.length, folder: folder.name },
  });
  return { folderId, notes: notes.length };
});

registerJobHandler("SYNC_VAULT", async (payload) => {
  // Phase 1: the real on-disk mirror (src/lib/vault.ts). Payload picks the mode:
  //   { noteId }        -> targeted sync of one note (fallback path of the save hook)
  //   { deletedNoteId } -> propagate a DB-side deletion to disk
  //   {}                -> full reconciliation
  if (typeof payload?.deletedNoteId === "string" && payload.deletedNoteId) {
    const res = await removeNoteFromVault(payload.deletedNoteId);
    return { ok: res.ok, removed: res.removed, deletedNoteId: payload.deletedNoteId };
  }
  if (typeof payload?.noteId === "string" && payload.noteId) {
    const res = await syncNoteToDisk(payload.noteId);
    return { ...res };
  }
  const res = await reconcileVault({ reason: "job" });
  return {
    ok: res.ok,
    vaultRoot: res.vaultRoot,
    exported: res.exported,
    imported: res.imported,
    merged: res.merged,
    conflicts: res.conflicts,
    durationMs: res.durationMs,
  };
});

registerJobHandler("COMPRESS_FOLDER", async (payload) => {
  // Phase 3 (§9.5): the memory engine. Recompress one folder's rolling
  // summary (prior summary carried in, token-budgeted, recent notes first).
  const folderId = String(payload.folderId ?? "");
  if (!folderId) throw new Error("COMPRESS_FOLDER requires payload.folderId");
  if (!(await resolveCaptureEnabled())) {
    // §9.14 rollback: with the capture pipeline disabled the memory engine
    // must not run — the job fails honestly and stays visible (lastError
    // says why); the next capture after re-enabling re-enqueues fresh work.
    throw new Error(
      "capture pipeline disabled (CAPTURE_ENABLED=false / capture.enabled) — re-enable and capture again to recompress"
    );
  }
  const folder = await db.folder.findUnique({ where: { id: folderId } });
  if (!folder) throw new Error(`COMPRESS_FOLDER: folder not found (${folderId})`);
  const budget = await resolveSummaryBudgetTokens();
  const prior = await readFolderSummary(folderId);
  const notes = await db.note.findMany({
    where: { folderId },
    orderBy: { updatedAt: "desc" },
    take: 40,
    select: { title: true, content: true },
  });
  if (notes.length === 0) {
    // an emptied folder's memory must say so — idempotent no-op, not a failure
    await writeFolderSummary(folderId, { summary: "_No notes in this folder yet._", noteCount: 0, budgetTokens: budget });
    await recordAudit({
      action: "capture.memory-updated",
      entityType: "folder",
      entityId: folderId,
      details: { noteCount: 0, empty: true, folder: folder.name },
    });
    return { folderId, noteCount: 0, empty: true };
  }
  // recent-first excerpts, pre-trimmed, input window capped
  const excerpts: Array<{ title: string; excerpt: string }> = [];
  let budgetChars = 12_000;
  for (const n of notes) {
    const { body } = parseNote(n.content);
    const flat = body.replace(/\s+/g, " ").trim();
    const excerpt = flat.slice(0, Math.min(600, budgetChars));
    budgetChars -= excerpt.length;
    excerpts.push({ title: n.title, excerpt });
    if (budgetChars <= 0) break;
  }
  const summary = await compressFolderSummary({
    folderName: folder.name,
    priorSummary: prior?.summary ?? null,
    notes: excerpts,
    budgetTokens: budget,
  });
  if (!summary) throw new Error("COMPRESS_FOLDER: empty summary from the model");
  await writeFolderSummary(folderId, { summary, noteCount: notes.length, budgetTokens: budget });
  await recordAudit({
    action: "capture.memory-updated",
    entityType: "folder",
    entityId: folderId,
    details: {
      bytes: summary.length,
      noteCount: notes.length,
      budgetTokens: budget,
      recompressedFrom: prior ? "prior" : "scratch",
      folder: folder.name,
    },
  });
  return { folderId, noteCount: notes.length, bytes: summary.length };
});

// ---- drain pass ---------------------------------------------------------------

export interface DrainSummary {
  workerId: string;
  claimed: number;
  completed: number;
  failed: number;
  dead: number;
  details: Array<{ id: string; kind: string; outcome: string; error?: string }>;
}

/**
 * One worker pass. Returns a full accounting — the caller (API route, boot
 * hook, interval worker) decides what to log. Never throws job errors upward.
 */
export async function drainJobs(
  opts: { max?: number; workerId?: string } = {}
): Promise<DrainSummary> {
  const workerId = opts.workerId || `worker_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
  const max = Math.min(Math.max(opts.max ?? 10, 1), 50);
  const summary: DrainSummary = {
    workerId,
    claimed: 0,
    completed: 0,
    failed: 0,
    dead: 0,
    details: [],
  };

  await requeueStaleJobs();

  for (let i = 0; i < max; i++) {
    const job = await claimJob(workerId, registeredJobKinds());
    if (!job) break;
    summary.claimed++;
    const kind = job.kind as JobKind;
    const handler = handlers.get(kind);
    if (!handler) {
      // Defensive: claimJob filters to registered kinds; belt and braces.
      await failJob(job.id, `No handler registered for kind ${kind}`);
      summary.failed++;
      summary.details.push({ id: job.id, kind, outcome: "failed", error: "no handler" });
      continue;
    }
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(job.payload || "{}") as Record<string, unknown>;
    } catch {
      payload = {};
    }
    try {
      await handler(payload, { id: job.id, kind });
      await completeJob(job.id);
      summary.completed++;
      summary.details.push({ id: job.id, kind, outcome: "done" });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const updated = await failJob(job.id, message);
      const dead = updated?.status === "dead";
      if (dead) summary.dead++;
      else summary.failed++;
      summary.details.push({
        id: job.id,
        kind,
        outcome: dead ? "dead" : "retry_scheduled",
        error: message,
      });
      await recordAudit({
        action: dead ? "job.dead" : "job.retry",
        entityType: "job",
        entityId: job.id,
        details: { kind, attempts: job.attempts, maxAttempts: job.maxAttempts, error: message },
      });
    }
  }

  return summary;
}

// ---- interval worker (started from src/instrumentation.ts) -------------------

const globalForWorker = globalThis as unknown as { __shellJobWorker?: NodeJS.Timeout };

export function startJobWorker(intervalMs = 15_000): void {
  if (globalForWorker.__shellJobWorker) return; // singleton across HMR reloads
  const timer = setInterval(async () => {
    try {
      const summary = await drainJobs();
      if (summary.claimed > 0) {
        console.log(
          `[jobs] pass: claimed=${summary.claimed} done=${summary.completed} retry=${summary.failed} dead=${summary.dead}`
        );
      }
    } catch (err) {
      console.warn("[jobs] drain pass failed (non-fatal):", err instanceof Error ? err.message : err);
    }
  }, intervalMs);
  // never hold the process open on its own
  if (typeof timer.unref === "function") timer.unref();
  globalForWorker.__shellJobWorker = timer;
  console.log(`[jobs] worker started (interval ${Math.round(intervalMs / 1000)} s, kinds: ${registeredJobKinds().join(", ")})`);
}
