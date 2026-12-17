// Obsidian Shell — Phase 0 Trust substrate (blueprint v1.2 §9.2): durable job
// queue on the JobQueue table. Ported from the Brain OS v2.6 queue with the
// same non-negotiables:
//   - every job is idempotent (unique dedupKey, upsert semantics)
//   - workers claim with a LEASE (lockedAt/lockedBy) + stale-lease reclaim,
//     so a crashed worker cannot wedge a job forever
//   - failures back off exponentially and dead-letter after maxAttempts
//   - every failed job stays VISIBLE (status/lastError) and retryable
//
// Imports use RELATIVE paths so this module also runs standalone under bun.

import { randomUUID } from "crypto";
import { db } from "./db";

export const JOB_KINDS = ["REINDEX_FOLDER", "SYNC_VAULT", "COMPRESS_FOLDER"] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export function isJobKind(value: unknown): value is JobKind {
  return typeof value === "string" && (JOB_KINDS as readonly string[]).includes(value);
}

const LEASE_STALE_MS = 5 * 60_000; // leases older than this are reclaimed on the next pass
const BASE_BACKOFF_MS = 30_000; // first retry waits 30 s, then 60 s, 120 s ...

// --------------------------------------------------------------------------
// enqueue (idempotent on dedupKey)

export interface EnqueueResult {
  job: { id: string; kind: string; status: string; attempts: number; runAfter: string };
  deduped: boolean;
}

export async function enqueueJob(params: {
  kind: JobKind;
  payload?: Record<string, unknown>;
  dedupKey?: string;
  runAfter?: Date;
  maxAttempts?: number;
}): Promise<EnqueueResult> {
  const dedupKey = params.dedupKey
    ? params.dedupKey.slice(0, 190)
    : `job_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const existing = await db.jobQueue.findUnique({ where: { dedupKey } });
  if (existing) {
    return {
      job: {
        id: existing.id,
        kind: existing.kind,
        status: existing.status,
        attempts: existing.attempts,
        runAfter: existing.runAfter.toISOString(),
      },
      deduped: true,
    };
  }
  const created = await db.jobQueue.create({
    data: {
      kind: params.kind,
      payload: JSON.stringify(params.payload ?? {}).slice(0, 8000),
      status: "pending",
      attempts: 0,
      maxAttempts: Math.min(Math.max(params.maxAttempts ?? 3, 1), 20),
      runAfter: params.runAfter ?? new Date(),
      dedupKey,
    },
  });
  return {
    job: {
      id: created.id,
      kind: created.kind,
      status: created.status,
      attempts: created.attempts,
      runAfter: created.runAfter.toISOString(),
    },
    deduped: false,
  };
}

// --------------------------------------------------------------------------
// lease-based claiming

export interface ClaimedJob {
  id: string;
  kind: string;
  payload: string;
  attempts: number;
  maxAttempts: number;
}

/**
 * Claim one runnable job (lease acquisition). Only claims kinds that a
 * handler is registered for when `kinds` is provided — unregistered kinds
 * stay pending and visible instead of crash-looping.
 */
export async function claimJob(workerId: string, kinds?: JobKind[]): Promise<ClaimedJob | null> {
  const now = new Date();
  const staleBefore = new Date(Date.now() - LEASE_STALE_MS);
  const where = {
    status: "pending" as const,
    runAfter: { lte: now },
    OR: [{ lockedAt: null }, { lockedAt: { lt: staleBefore } }],
    ...(kinds && kinds.length ? { kind: { in: kinds } } : {}),
  };
  const job = await db.jobQueue.findFirst({ where, orderBy: { runAfter: "asc" } });
  if (!job) return null;
  // ATOMIC claim: updateMany re-checks the claimable predicate at write time
  // (SQLite serializes the UPDATE against the committed row), so two concurrent
  // claimers — the API drain and the 15 s background worker — can never both
  // win the same job. The old read-then-write inside a $transaction could read
  // a stale snapshot and double-increment attempts (found by the phase 2 full
  // chain run: a job dead-lettered at attempts=4 with maxAttempts=3).
  const claimed = await db.jobQueue.updateMany({
    where: { id: job.id, ...where },
    data: {
      status: "running",
      lockedAt: new Date(),
      lockedBy: workerId,
      attempts: { increment: 1 },
    },
  });
  if (claimed.count === 0) return null; // lost the race — let the caller re-scan
  const updated = await db.jobQueue.findUnique({ where: { id: job.id } });
  if (!updated) return null;
  return {
    id: updated.id,
    kind: updated.kind,
    payload: updated.payload,
    attempts: updated.attempts,
    maxAttempts: updated.maxAttempts,
  };
}

export async function completeJob(id: string): Promise<void> {
  await db.jobQueue.update({
    where: { id },
    data: { status: "done", lockedAt: null, lockedBy: null, lastError: null },
  });
}

/**
 * Failure path: exponential backoff while attempts remain, dead-letter
 * afterwards. The error is always persisted (failure-visibility rule).
 */
export async function failJob(id: string, error: string): Promise<{ status: string } | null> {
  const job = await db.jobQueue.findUnique({ where: { id } });
  if (!job) return null;
  if (job.attempts >= job.maxAttempts) {
    const dead = await db.jobQueue.update({
      where: { id },
      data: { status: "dead", lastError: error.slice(0, 2000), lockedAt: null, lockedBy: null },
    });
    return { status: dead.status };
  }
  const backoffMs = BASE_BACKOFF_MS * Math.pow(2, Math.max(job.attempts - 1, 0));
  const pending = await db.jobQueue.update({
    where: { id },
    data: {
      status: "pending",
      lastError: error.slice(0, 2000),
      runAfter: new Date(Date.now() + backoffMs),
      lockedAt: null,
      lockedBy: null,
    },
  });
  return { status: pending.status };
}

/** Reclaim leases held by crashed workers (called at the top of every pass). */
export async function requeueStaleJobs(): Promise<number> {
  const staleBefore = new Date(Date.now() - LEASE_STALE_MS);
  const res = await db.jobQueue.updateMany({
    where: { status: "running", lockedAt: { lt: staleBefore } },
    data: { status: "pending", lockedAt: null, lockedBy: null },
  });
  return res.count;
}

// --------------------------------------------------------------------------
// read model

export interface JobView {
  id: string;
  kind: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  runAfter: string;
  lastError: string | null;
  dedupKey: string | null;
  updatedAt: string;
}

export async function recentJobs(limit = 20): Promise<JobView[]> {
  const rows = await db.jobQueue.findMany({
    orderBy: { updatedAt: "desc" },
    take: Math.min(Math.max(limit, 1), 100),
  });
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    status: r.status,
    attempts: r.attempts,
    maxAttempts: r.maxAttempts,
    runAfter: r.runAfter.toISOString(),
    lastError: r.lastError,
    dedupKey: r.dedupKey,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function jobStats(): Promise<{
  counts: Record<string, number>;
  pendingRunnable: number;
  deadLettered: number;
}> {
  const grouped = await db.jobQueue.groupBy({ by: ["status"], _count: { status: true } });
  const counts: Record<string, number> = {};
  for (const g of grouped) counts[g.status] = g._count.status;
  const runnable = await db.jobQueue.count({
    where: { status: "pending", runAfter: { lte: new Date() } },
  });
  return { counts, pendingRunnable: runnable, deadLettered: counts.dead ?? 0 };
}
