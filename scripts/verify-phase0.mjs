#!/usr/bin/env node
/**
 * verify-phase0.mjs — Phase 0 verify suite (blueprint v1.2 §9.2; the Phase 0
 * slice of what Phase 6 will call verify-trust.mjs, 15 checks).
 *
 * 12 checks, run against a LIVE dev server (http://localhost:3000) plus the
 * SQLite database directly. Follows the Brain OS convention: one committed
 * verify suite per phase, merged as it lands, `npm run test` green before any
 * merge.
 *
 * Checks:
 *  1. Trust schema present (NoteRevision / AuditEvent / JobQueue tables)
 *  2. Bootstrap migration is idempotent (every note has a migration revision)
 *  3. note.create writes exactly one audit event
 *  4. Content save writes exactly one revision + one audit event
 *  5. Metadata-only save writes zero revisions, one audit event
 *  6. Delete snapshots a recoverable revision + one audit event
 *  7. Valid REINDEX_FOLDER job completes (attempts=1, status done)
 *  8. Failing job dead-letters after maxAttempts (status dead, lastError set)
 *  9. Retry chain: failure -> visible exponential backoff -> dead-letter
 * 10. DedupKey folds duplicate enqueues into the existing row
 * 11. Never-throw audit writer dead-drops on DB failure (child process probe)
 * 12. Reconcile replays the dead-drop into the DB and rotates the file
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const BASE = process.env.SHELL_BASE_URL || "http://localhost:3000";

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) {
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      process.env[m[1]] = val;
    }
  }
}
loadEnvFile(path.join(ROOT, ".env"));

const { PrismaClient } = await import("@prisma/client");
const db = new PrismaClient();

let passed = 0;
let failed = 0;
const failures = [];

function report(name, ok, detail) {
  const tag = ok ? "PASS" : "FAIL";
  console.log(`[${tag}] ${name}${detail ? " — " + detail : ""}`);
  if (ok) passed++;
  else {
    failed++;
    failures.push(name);
  }
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function api(pathname, init) {
  // One retry on network failure or 500: the dev server's documented compile
  // race can lose the FIRST request through a freshly-invalidated route, and
  // every call in this suite is read-only or idempotent.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(BASE + pathname, {
        ...(init ?? {}),
        signal: AbortSignal.timeout(Number(process.env.VERIFY_TIMEOUT_MS) || 120_000),
      });
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: text.slice(0, 200) };
      }
      if (res.status === 500 && attempt === 0) {
        await sleep(1200);
        continue;
      }
      return { status: res.status, json };
    } catch (err) {
      if (attempt === 0) {
        await sleep(1200);
        continue;
      }
      throw err;
    }
  }
  throw new Error(`unreachable: ${pathname}`);
}

async function post(pathname, body) {
  return api(pathname, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const stamp = Date.now();
const sha256 = (s) => createHash("sha256").update(s, "utf8").digest("hex");

async function main() {
  // ---- connectivity
  try {
    const ping = await fetch(BASE + "/api/audit?limit=1", { method: "GET" });
    if (!ping.ok) throw new Error(`status ${ping.status}`);
  } catch (err) {
    console.error(`Server not reachable at ${BASE} (${err.message}). Start the dev server first.`);
    process.exit(2);
  }

  // ---- warm up routes: the dev server compiles on demand and the very
  // first request through a freshly invalidated route can 500 to the compile
  // race. All probes are side-effect-free (missing id / empty body / bad action).
  {
    const probes = [
      ["POST", "/api/notes", null],
      ["PATCH", "/api/notes", JSON.stringify({ id: "__warmup__", pinned: true })],
      ["PUT", "/api/notes/__warmup__", JSON.stringify({ content: "" })],
      ["DELETE", "/api/notes/__warmup__", null],
      ["POST", "/api/jobs", JSON.stringify({})],
    ];
    for (let pass = 0; pass < 2; pass++) {
      for (const [method, p, body] of probes) {
        try {
          await fetch(BASE + p, {
            method,
            ...(body !== null ? { headers: { "content-type": "application/json" }, body } : {}),
          });
        } catch {
          /* warming only */
        }
      }
    }
  }

  // ---- 1. trust schema present
  {
    const tables = await db.$queryRawUnsafe(
      `SELECT name FROM sqlite_master WHERE type='table' AND name IN ('NoteRevision','AuditEvent','JobQueue')`
    );
    const names = tables.map((t) => t.name).sort();
    report(
      "1. trust schema present",
      names.length === 3,
      `tables: ${names.join(", ") || "none"}`
    );
  }

  // ---- 2. bootstrap idempotent
  {
    const run = spawnSync("node", [path.join(ROOT, "scripts/seed-initial-revisions.mjs")], {
      encoding: "utf8",
      cwd: ROOT,
    });
    const out = run.stdout + run.stderr;
    // NoteRevision has NO Prisma relation to Note by design (revisions outlive
    // deletion), so compare id sets instead of using a relation filter.
    const notes = await db.note.findMany({ select: { id: true } });
    const migrated = await db.noteRevision.findMany({ where: { source: "migration" }, select: { noteId: true } });
    const migratedSet = new Set(migrated.map((r) => r.noteId));
    const unbooted = notes.filter((n) => !migratedSet.has(n.id)).length;
    report(
      "2. bootstrap migration idempotent",
      run.status === 0 && unbooted === 0,
      `${(out.trim().split("\n").pop() || "no output").slice(0, 80)}; notes without migration revision: ${unbooted}`
    );
  }

  // ---- 3-6. note lifecycle through the real HTTP routes
  const noteA = { id: null };
  {
    // 3. create -> exactly one audit event
    const res = await post("/api/notes", { title: `Verify Phase0 lifecycle ${stamp}` });
    noteA.id = res.json.id;
    const created = await db.auditEvent.count({ where: { action: "note.create", entityId: noteA.id } });
    report("3. note.create audited exactly once", res.status === 200 && created === 1, `events: ${created}`);
  }
  {
    // 4. content save -> exactly one revision + one audit event
    const beforeRev = await db.noteRevision.count({ where: { noteId: noteA.id } });
    const beforeEvt = await db.auditEvent.count({ where: { action: "note.update", entityId: noteA.id } });
    const newContent = `# Verify Phase0 lifecycle ${stamp}\n\n- phase 0 trust substrate probe\n- sha ${sha256(String(stamp)).slice(0, 12)}\n`;
    const res = await api(`/api/notes/${noteA.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: newContent, tags: "verify,phase-0" }),
    });
    const afterRev = await db.noteRevision.count({ where: { noteId: noteA.id } });
    const afterEvt = await db.auditEvent.count({ where: { action: "note.update", entityId: noteA.id } });
    const lastAudit = await db.auditEvent.findFirst({
      where: { action: "note.update", entityId: noteA.id },
      orderBy: { createdAt: "desc" },
    });
    const revisionFlag = JSON.parse(lastAudit?.details || "{}").revision;
    report(
      "4. content save -> one revision + one audit event",
      res.status === 200 && afterRev - beforeRev === 1 && afterEvt - beforeEvt === 1 && revisionFlag === true,
      `http=${res.status}, revisions +${afterRev - beforeRev}, audit +${afterEvt - beforeEvt}, audit.revision=${revisionFlag}, body=${JSON.stringify(res.json).slice(0, 60)}`
    );
  }
  {
    // 5. metadata-only save -> zero revisions, one audit event
    const beforeRev = await db.noteRevision.count({ where: { noteId: noteA.id } });
    const beforeEvt = await db.auditEvent.count({ where: { action: "note.update", entityId: noteA.id } });
    const res = await api("/api/notes", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: noteA.id, pinned: true }),
    });
    const afterRev = await db.noteRevision.count({ where: { noteId: noteA.id } });
    const afterEvt = await db.auditEvent.count({ where: { action: "note.update", entityId: noteA.id } });
    report(
      "5. metadata save -> zero revisions, one audit event",
      res.status === 200 && afterRev === beforeRev && afterEvt - beforeEvt === 1,
      `http=${res.status}, revisions +${afterRev - beforeRev}, audit +${afterEvt - beforeEvt}, body=${JSON.stringify(res.json).slice(0, 60)}`
    );
  }
  {
    // 6. delete -> one delete revision (recoverable) + one audit event
    const lastContent = `# Verify Phase0 lifecycle ${stamp}\n\n- phase 0 trust substrate probe\n`;
    const putRes = await api(`/api/notes/${noteA.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: lastContent }),
    });
    const beforeRev = await db.noteRevision.count({ where: { noteId: noteA.id, source: "delete" } });
    const res = await api(`/api/notes/${noteA.id}`, { method: "DELETE" });
    const delRevisions = await db.noteRevision.findMany({ where: { noteId: noteA.id, source: "delete" } });
    const delEvents = await db.auditEvent.count({ where: { action: "note.delete", entityId: noteA.id } });
    const recoverable = delRevisions.some((r) => r.content === lastContent);
    report(
      "6. delete is recoverable (snapshot + audit)",
      putRes.status === 200 && res.status === 200 && delRevisions.length - beforeRev === 1 && delEvents === 1 && recoverable,
      `put http=${putRes.status}, delete http=${res.status}, delete revisions: ${delRevisions.length}, audit events: ${delEvents}, content recoverable: ${recoverable}`
    );
  }

  // ---- 7. valid REINDEX_FOLDER completes
  {
    const folder = await db.folder.findFirst({ orderBy: { order: "asc" } });
    const res = await post("/api/jobs", { action: "enqueue", kind: "REINDEX_FOLDER", payload: { folderId: folder.id } });
    const jobId = res.json.job.id;
    await post("/api/jobs", { action: "drain" });
    const job = await db.jobQueue.findUnique({ where: { id: jobId } });
    report(
      "7. valid REINDEX_FOLDER completes",
      job?.status === "done" && job.attempts === 1,
      `status: ${job?.status}, attempts: ${job?.attempts}`
    );
  }

  // ---- 8. failing job dead-letters after maxAttempts
  {
    const res = await post("/api/jobs", {
      action: "enqueue",
      kind: "REINDEX_FOLDER",
      payload: { folderId: "nonexistent-folder-xyz" },
      maxAttempts: 1,
    });
    const jobId = res.json.job.id;
    await post("/api/jobs", { action: "drain" });
    const job = await db.jobQueue.findUnique({ where: { id: jobId } });
    report(
      "8. failing job dead-letters",
      job?.status === "dead" && (job?.lastError || "").includes("folder not found"),
      `status: ${job?.status}, lastError: ${(job?.lastError || "").slice(0, 60)}`
    );
  }

  // ---- 9. retry chain with visible backoff
  {
    const res = await post("/api/jobs", {
      action: "enqueue",
      kind: "REINDEX_FOLDER",
      payload: { folderId: "nonexistent-folder-abc" },
      maxAttempts: 3,
      dedupKey: `verify-backoff-${stamp}`,
    });
    const jobId = res.json.job.id;
    await post("/api/jobs", { action: "drain" });
    let job = await db.jobQueue.findUnique({ where: { id: jobId } });
    const afterFirst =
      job?.status === "pending" && job.attempts === 1 && job.runAfter.getTime() > Date.now() && !!job.lastError;
    // fast-forward the backoff clock, retry -> attempt 2, backoff again
    await db.jobQueue.update({ where: { id: jobId }, data: { runAfter: new Date(Date.now() - 1000) } });
    await post("/api/jobs", { action: "drain" });
    job = await db.jobQueue.findUnique({ where: { id: jobId } });
    const afterSecond = job?.status === "pending" && job.attempts === 2 && job.runAfter.getTime() > Date.now();
    // exhaust attempts -> dead-letter
    await db.jobQueue.update({
      where: { id: jobId },
      data: { runAfter: new Date(Date.now() - 1000), attempts: 3 },
    });
    await post("/api/jobs", { action: "drain" });
    job = await db.jobQueue.findUnique({ where: { id: jobId } });
    report(
      "9. retry -> visible backoff -> dead-letter",
      afterFirst && afterSecond && job?.status === "dead",
      `attempt1 pending+backoff=${afterFirst}, attempt2 pending+backoff=${afterSecond}, final=${job?.status}`
    );
  }

  // ---- 10. dedupKey folds duplicates
  {
    const key = `verify-dedup-${stamp}`;
    const first = await post("/api/jobs", { action: "enqueue", kind: "SYNC_VAULT", dedupKey: key });
    const second = await post("/api/jobs", { action: "enqueue", kind: "SYNC_VAULT", dedupKey: key });
    const rows = await db.jobQueue.count({ where: { dedupKey: key } });
    report(
      "10. dedupKey folds duplicate enqueues",
      first.json.deduped === false && second.json.deduped === true && rows === 1,
      `rows for key: ${rows}, second.deduped: ${second.json.deduped}`
    );
    // drain the probe so the queue is left clean
    await post("/api/jobs", { action: "drain", max: 20 });
  }

  // ---- 11. never-throw writer dead-drops on DB failure (child process probe)
  {
    const deadDrop = path.join(ROOT, "logs", "audit-fallback.jsonl");
    const before = fs.existsSync(deadDrop)
      ? fs.readFileSync(deadDrop, "utf8").split("\n").filter((l) => l.trim()).length
      : 0;
    const code = `
import { recordAudit } from ${JSON.stringify(path.join(ROOT, "src/lib/audit"))};
const res = await recordAudit({ action: "verify.never-throw-probe", entityType: "audit", details: { via: "child", stamp: ${stamp} } });
console.log("RESULT " + JSON.stringify(res));
`;
    const probeFile = "/tmp/verify-never-throw-probe.mjs";
    fs.writeFileSync(probeFile, code);
    const run = spawnSync("bun", [probeFile], {
      encoding: "utf8",
      cwd: ROOT,
      env: { ...process.env, DATABASE_URL: "file:/nonexistent-dir-xyz/probe.db" },
    });
    const out = (run.stdout + run.stderr).trim();
    const after = fs.existsSync(deadDrop)
      ? fs.readFileSync(deadDrop, "utf8").split("\n").filter((l) => l.trim()).length
      : 0;
    report(
      "11. never-throw dead-drops on DB failure",
      run.status === 0 && out.includes("RESULT") && out.includes('"deadDropped":true') && after === before + 1,
      `child exit=${run.status}, dead-drop lines ${before} -> ${after}`
    );
  }

  // ---- 12. reconcile replays + rotates
  {
    const deadDrop = path.join(ROOT, "logs", "audit-fallback.jsonl");
    fs.appendFileSync(
      deadDrop,
      JSON.stringify({
        actor: "verify",
        action: "verify.synthetic-dead-drop",
        entityType: "audit",
        entityId: null,
        details: { stamp },
        droppedAt: new Date().toISOString(),
      }) + "\n",
      "utf8"
    );
    const linesBefore = fs.readFileSync(deadDrop, "utf8").split("\n").filter((l) => l.trim()).length;
    const res = await post("/api/jobs", { action: "reconcile-audit" });
    const probe = await db.auditEvent.findFirst({
      where: { action: "verify.never-throw-probe" },
      orderBy: { createdAt: "desc" },
    });
    const synthetic = await db.auditEvent.findFirst({
      where: { action: "verify.synthetic-dead-drop" },
      orderBy: { createdAt: "desc" },
    });
    const fileGone = !fs.existsSync(deadDrop);
    report(
      "12. reconcile replays dead-drop and rotates file",
      res.json.replayed === linesBefore &&
        probe?.status === "reconciled" &&
        synthetic?.status === "reconciled" &&
        fileGone,
      `replayed=${res.json.replayed}/${linesBefore}, probe=${probe?.status}, synthetic=${synthetic?.status}, rotated=${fileGone}`
    );
  }

  console.log(`\nverify-phase0: ${passed} passed, ${failed} failed (of ${passed + failed})`);
  if (failed > 0) {
    console.log("failed checks:", failures.join(", "));
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("[verify-phase0] crashed:", err instanceof Error ? err.stack : err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
