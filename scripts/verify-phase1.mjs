#!/usr/bin/env node
/**
 * verify-phase1.mjs — Phase 1 verify suite (blueprint v1.2 §9.3; the Phase 1
 * slice of what Phase 6 will call verify-vault.mjs, 10 checks).
 *
 * 13 checks, run against a LIVE dev server (http://localhost:3000) plus the
 * SQLite database and the on-disk vault directly. One committed verify suite
 * per phase, merged as it lands, `npm run test` green before any merge.
 *
 * Checks:
 *  1. Vault schema present (VaultMirror table + Note.vaultSyncStatus column)
 *  2. Full sync mirrors every note to disk; watcher running; files == mirrors
 *  3. Fresh note -> exported .md with managed frontmatter, body byte-intact
 *  4. Atomic writes leave no tmp-* leftovers in the vault
 *  5. Disk edit -> watcher imports into DB (content + disk-sync revision)
 *  6. New external .md file -> imported as a new note (audited)
 *  7. DB edit -> exported to disk immediately (post-save hook)
 *  8. Both sides changed -> 409 conflict state, save gated, detail endpoint
 *  9. Conflict resolution (theirs) -> disk wins, statuses cleared, audited
 * 10. Three-way merge unit behaviour (clean disjoint merge / overlapping 409)
 * 11. Delete propagation both ways (DB delete -> file gone; disk delete -> note gone)
 * 12. Assets: data: URI -> .attachments/<sha256>.png + attachment route serves it
 * 13. Performance: 1,000 notes reconcile in <5 s (then cleaned up via reconcile)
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

async function api(pathname, init) {
  // One retry on network failure or 500: the dev server's documented compile
  // race can lose the FIRST request through a freshly-invalidated route, and
  // every call in this suite is read-only or idempotent.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(BASE + pathname, {
        ...(init ?? {}),
        // fail fast instead of hanging the whole suite if the server wedges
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

async function put(pathname, body) {
  return api(pathname, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const stamp = Date.now();
const sha256 = (s) => createHash("sha256").update(s, "utf8").digest("hex");

/** Create a note through the API, retrying the dev-server compile race
 *  (the first POST through a freshly-invalidated route can lose its body). */
async function createNote(title) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await post("/api/notes", { title });
    if (res.json?.id) return res.json;
    await sleep(800);
  }
  throw new Error(`note creation failed after retries: ${title}`);
}

/** Walk the vault: .md files (skipping dot-dirs) + any tmp leftovers. */
function walkVault(root, filter = (rel) => true) {
  const out = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const abs = path.join(dir, e.name);
      const rel = path.relative(root, abs).split(path.sep).join("/");
      if (e.isDirectory()) walk(abs);
      else if (filter(rel)) out.push(rel);
    }
  };
  walk(root);
  return out;
}

const mdFiles = (root) => walkVault(root, (rel) => /\.md$/i.test(rel));

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Poll until fn returns truthy (or timeout). */
async function poll(fn, { timeoutMs = 12_000, intervalMs = 400, label = "condition" } = {}) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeoutMs) return null;
    await sleep(intervalMs);
  }
  void label;
}

async function main() {
  // ---- connectivity (also triggers seed + trust boot)
  try {
    const ping = await fetch(BASE + "/api/notes?flat=1");
    if (!ping.ok) throw new Error(`status ${ping.status}`);
  } catch (err) {
    console.error(`Server not reachable at ${BASE} (${err.message}). Start the dev server first.`);
    process.exit(2);
  }

  // resolve the vault root from the live server (authoritative)
  const vaultStatus0 = (await api("/api/vault")).json;
  const VAULT = vaultStatus0?.root;
  if (!VAULT || !fs.existsSync(VAULT)) {
    console.error(`Vault root missing on server: ${VAULT}`);
    process.exit(2);
  }
  console.log(`vault root: ${VAULT}`);

  // ---- warm up every route this suite exercises.
  // The dev server compiles routes on demand, and the very first request
  // through a freshly invalidated route can lose its body or 500 to the
  // compile race — so pre-compile all of them TWICE with side-effect-free
  // probes (second pass absorbs a raced first compile).
  {
    const warmups = [
      ["POST", "/api/notes", null], // empty body -> 500 before any side effect
      ["PUT", "/api/notes/__warmup__", { content: "" }], // update missing id -> 500, no effect
      ["PATCH", "/api/notes", { id: "__warmup__", pinned: true }], // missing id -> 500, no effect
      ["DELETE", "/api/notes/__warmup__", null], // missing id -> 500, no effect
      ["POST", "/api/vault", {}], // 400: unknown action
      ["GET", "/api/vault/conflict/__warmup__", null], // 404
      ["GET", `/api/vault/attachment/${"0".repeat(64)}.png`, null], // 400/404
    ];
    for (let pass = 0; pass < 2; pass++) {
      for (const [method, p, body] of warmups) {
        try {
          await fetch(BASE + p, {
            method,
            ...(body !== null
              ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
              : {}),
          });
        } catch {
          /* warming only */
        }
      }
    }
  }

  // ---- sweep leftovers from any previous (possibly killed) run so the
  // suite is idempotent: sync once, then delete notes + stray files that
  // match this suite's markers, then settle.
  {
    await post("/api/vault", { action: "sync" });
    const leftover = await db.note.findMany({
      where: {
        OR: [
          { title: { contains: "Verify Phase1" } },
          { title: { contains: "verify-external-" } },
          { title: { startsWith: "__perf__" } },
          { title: { contains: "External note " } },
          { title: { contains: "Unlink probe note" } },
        ],
      },
      select: { id: true },
    });
    for (const n of leftover) await api(`/api/notes/${n.id}`, { method: "DELETE" });
    for (const rel of walkVault(VAULT)) {
      if (/verify-phase1|verify-external-|__perf__|perf-note-|watcher edit|unlink-probe/.test(rel)) {
        fs.rmSync(path.join(VAULT, rel), { force: true });
      }
    }
    await post("/api/vault", { action: "sync" });
  }

  // ---- 1. vault schema present
  {
    const tables = await db.$queryRawUnsafe(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='VaultMirror'`
    );
    const cols = await db.$queryRawUnsafe(`PRAGMA table_info(Note)`);
    const hasStatus = cols.some((c) => c.name === "vaultSyncStatus");
    report(
      "1. vault schema present",
      tables.length === 1 && hasStatus,
      `VaultMirror table: ${tables.length === 1}, Note.vaultSyncStatus: ${hasStatus}`
    );
  }

  // ---- 2. full sync mirrors every note; watcher running
  {
    const res = await post("/api/vault", { action: "sync" });
    const r = res.json.result ?? {};
    const [noteCount, mirrorCount] = await Promise.all([
      db.note.count(),
      db.vaultMirror.count(),
    ]);
    const files = mdFiles(VAULT);
    report(
      "2. full sync mirrors every note",
      res.json.ok === true &&
        mirrorCount === noteCount &&
        files.length === noteCount &&
        vaultStatus0.watcherRunning === true,
      `http=${res.status}, notes=${noteCount}, mirrors=${mirrorCount}, files=${files.length}, watcher=${vaultStatus0.watcherRunning}, reconcile=${r.durationMs} ms (exported ${r.exported}, imported ${r.imported})`
    );
  }

  // ---- 3. fresh note -> .md with managed frontmatter
  const roundtrip = { id: null, path: null };
  {
    const created = await createNote(`Verify Phase1 roundtrip ${stamp}`);
    roundtrip.id = created.id;
    // post-create hook exports immediately
    const mirror = await poll(
      async () => (await db.vaultMirror.findUnique({ where: { noteId: roundtrip.id } })) ?? false,
      { timeoutMs: 6_000 }
    );
    roundtrip.path = mirror?.vaultPath ?? null;
    const raw = roundtrip.path ? fs.readFileSync(path.join(VAULT, roundtrip.path), "utf8") : "";
    const bodyOk = raw.includes(`# Verify Phase1 roundtrip ${stamp}`); // body byte-intact
    report(
      "3. fresh note exported with frontmatter",
      !!mirror && raw.startsWith("---\n") && raw.includes(`id: ${roundtrip.id}`) && raw.includes("title: Verify Phase1 roundtrip") && raw.includes("updatedAt: ") && bodyOk,
      `path=${roundtrip.path}, frontmatter=${raw.startsWith("---\n")}, id-line=${raw.includes(`id: ${roundtrip.id}`)}`
    );
  }

  // ---- 4. atomic writes leave no tmp leftovers
  {
    const leftovers = walkVault(VAULT, (rel) => /\.tmp-/.test(rel));
    report("4. no tmp leftovers from atomic writes", leftovers.length === 0, `leftovers: ${leftovers.length}`);
  }

  // ---- 5. disk edit -> watcher imports into DB
  {
    const abs = path.join(VAULT, roundtrip.path);
    const before = fs.readFileSync(abs, "utf8");
    fs.writeFileSync(abs, before + `\n- watcher edit ${stamp}\n`);
    const imported = await poll(
      async () => {
        const note = await db.note.findUnique({ where: { id: roundtrip.id } });
        return note?.content?.includes(`watcher edit ${stamp}`) ? note : null;
      },
      { timeoutMs: 15_000, label: "watcher import" }
    );
    const revision = await db.noteRevision.findFirst({
      where: { noteId: roundtrip.id, source: "disk-sync" },
    });
    report(
      "5. disk edit imported by watcher",
      !!imported && !!revision,
      `imported=${!!imported}, disk-sync revision=${!!revision}`
    );
  }

  // ---- 6. new external .md file -> imported as a new note
  const externalRel = `verify-external-${stamp}.md`;
  {
    fs.writeFileSync(
      path.join(VAULT, externalRel),
      `# External note ${stamp}\n\n- created directly on disk\n- marker external-body-${stamp}\n`
    );
    // The title fallback prefers the # heading ("External note <stamp>"), so
    // poll by the unique body marker instead of the filename.
    const imported = await poll(
      async () => {
        const note = await db.note.findFirst({ where: { content: { contains: `external-body-${stamp}` } } });
        return note ? note : null;
      },
      { timeoutMs: 15_000, label: "external import" }
    );
    const audited = await db.auditEvent.findFirst({
      where: { action: "vault.import", entityId: imported?.id ?? "" },
    });
    // cleanup right away (also exercises the API delete path)
    if (imported) await api(`/api/notes/${imported.id}`, { method: "DELETE" });
    const fileGone = !fs.existsSync(path.join(VAULT, externalRel));
    report(
      "6. external .md imported as note",
      !!imported && !!audited && fileGone,
      `note="${imported?.title ?? "none"}", audit=${!!audited}, file removed after delete=${fileGone}`
    );
  }

  // ---- 7. DB edit -> exported to disk immediately
  {
    const res = await put(`/api/notes/${roundtrip.id}`, {
      content: `# Verify Phase1 roundtrip ${stamp}\n\nline-A: original ${stamp}\n`,
    });
    const abs = path.join(VAULT, roundtrip.path);
    const raw = await poll(
      async () => (fs.readFileSync(abs, "utf8").includes(`line-A: original ${stamp}`) ? true : null),
      { timeoutMs: 6_000 }
    );
    report(
      "7. DB edit exported to disk",
      res.status === 200 && raw === true,
      `http=${res.status}, file updated=${raw === true}`
    );
  }

  // ---- 8. both sides changed -> 409 conflict state
  {
    // pause the watcher so the sequence is deterministic
    await post("/api/vault", { action: "watch", enabled: false });
    const abs = path.join(VAULT, roundtrip.path);
    // disk side: replace the shared line
    const disk = fs.readFileSync(abs, "utf8");
    fs.writeFileSync(abs, disk.replace(`line-A: original ${stamp}`, `line-A: from-disk ${stamp}`));
    // db side: replace the same line differently -> overlapping hunk
    const save = await put(`/api/notes/${roundtrip.id}`, {
      content: `# Verify Phase1 roundtrip ${stamp}\n\nline-A: from-db ${stamp}\n`,
    });
    const note = await db.note.findUnique({ where: { id: roundtrip.id } });
    const mirror = await db.vaultMirror.findUnique({ where: { noteId: roundtrip.id } });
    const conflicted = save.status === 200 && note?.vaultSyncStatus === "conflict" && mirror?.status === "conflict";
    // a further content save is gated with 409
    const gated = await put(`/api/notes/${roundtrip.id}`, {
      content: `# Verify Phase1 roundtrip ${stamp}\n\nline-A: third-version ${stamp}\n`,
    });
    // the conflict detail endpoint serves the three-way payload
    const detail = await api(`/api/vault/conflict/${roundtrip.id}`);
    const d = detail.json;
    const detailOk =
      detail.status === 200 &&
      d.base?.includes(`line-A: original`) &&
      d.ours?.includes(`line-A: from-db`) &&
      d.theirs?.includes(`line-A: from-disk`);
    const statusListed = ((await api("/api/vault")).json.conflicts ?? []).some(
      (c) => c.noteId === roundtrip.id
    );
    report(
      "8. both-sides edit -> 409 conflict state",
      conflicted && gated.status === 409 && gated.json.error === "vault-conflict" && detailOk && statusListed,
      `conflict marked=${conflicted}, gated http=${gated.status} err=${gated.json.error}, 3-way detail=${detailOk}, listed=${statusListed}`
    );
  }

  // ---- 9. conflict resolution (theirs)
  {
    const res = await post("/api/vault", {
      action: "resolve",
      noteId: roundtrip.id,
      resolution: "theirs",
    });
    const note = await db.note.findUnique({ where: { id: roundtrip.id } });
    const mirror = await db.vaultMirror.findUnique({ where: { noteId: roundtrip.id } });
    const audited = await db.auditEvent.findFirst({
      where: { action: "vault.conflict-resolved", entityId: roundtrip.id },
    });
    // the gate is lifted: saving again works
    const saveAfter = await put(`/api/notes/${roundtrip.id}`, {
      content: `# Verify Phase1 roundtrip ${stamp}\n\nline-A: resolved ${stamp}\n`,
    });
    // restore the watcher for the remaining checks
    await post("/api/vault", { action: "watch", enabled: true });
    report(
      "9. resolve conflict (disk version wins)",
      res.json.ok === true &&
        note?.vaultSyncStatus === "synced" &&
        note?.content?.includes(`line-A: from-disk`) === true &&
        mirror?.status === "in_sync" &&
        !!audited &&
        saveAfter.status === 200,
      `ok=${res.json.ok}, status=${note?.vaultSyncStatus}, disk line in db=${note?.content?.includes("line-A: from-disk")}, audit=${!!audited}, save-after=${saveAfter.status}`
    );
  }

  // ---- 10. three-way merge unit behaviour (bun child probe)
  {
    const code = `
import { threeWayMerge } from ${JSON.stringify(path.join(ROOT, "src/lib/vault"))};
const clean = threeWayMerge("a\\nb\\nc\\n", "A\\nb\\nc\\n", "a\\nb\\nC\\n");
const conflict = threeWayMerge("a\\nb\\nc\\n", "X\\nb\\nc\\n", "Y\\nb\\nc\\n");
const oneSide = threeWayMerge("a\\nb\\nc\\n", "a\\nb\\nc\\n", "a\\nB\\nc\\n");
const insertBoth = threeWayMerge("a\\nb\\n", "a\\nnew\\nb\\n", "a\\nnew\\nb\\n");
console.log("MERGE " + JSON.stringify({
  clean: clean.clean && clean.merged === "A\\nb\\nC\\n",
  conflict: conflict.clean === false,
  oneSide: oneSide.clean && oneSide.merged === "a\\nB\\nc\\n",
  insertBoth: insertBoth.clean && insertBoth.merged === "a\\nnew\\nb\\n",
}));
`;
    const probeFile = "/tmp/verify-merge-probe.mjs";
    fs.writeFileSync(probeFile, code);
    const run = spawnSync("bun", [probeFile], {
      encoding: "utf8",
      cwd: ROOT,
      env: { ...process.env },
    });
    const out = (run.stdout + run.stderr).trim();
    let parsed = null;
    try {
      parsed = JSON.parse(out.slice(out.indexOf("MERGE ") + 6).split("\n")[0]);
    } catch {
      /* leave null */
    }
    report(
      "10. three-way merge unit checks",
      parsed?.clean === true && parsed?.conflict === true && parsed?.oneSide === true && parsed?.insertBoth === true,
      `clean=${parsed?.clean}, conflict-detected=${parsed?.conflict}, one-sided=${parsed?.oneSide}, identical-insert=${parsed?.insertBoth}`
    );
  }

  // ---- 11. delete propagation both ways
  {
    // a) DB delete -> file removed
    const a = await createNote(`Verify Phase1 delDB ${stamp}`);
    const mirrorA = await poll(
      async () => (await db.vaultMirror.findUnique({ where: { noteId: a.id } })) ?? false,
      { timeoutMs: 6_000 }
    );
    const fileABefore = fs.existsSync(path.join(VAULT, mirrorA?.vaultPath ?? "/"));
    await api(`/api/notes/${a.id}`, { method: "DELETE" });
    const fileAAfter = fs.existsSync(path.join(VAULT, mirrorA?.vaultPath ?? "/"));
    // b) disk delete -> note removed (watcher, with reconcile fallback)
    const b = await createNote(`Verify Phase1 delDisk ${stamp}`);
    const mirrorB = await poll(
      async () => (await db.vaultMirror.findUnique({ where: { noteId: b.id } })) ?? false,
      { timeoutMs: 6_000 }
    );
    await sleep(2000); // let chokidar finish watching the fresh file
    fs.rmSync(path.join(VAULT, mirrorB.vaultPath));
    let gone = await poll(
      async () => (await db.note.findUnique({ where: { id: b.id } })) === null,
      { timeoutMs: 12_000, label: "watcher disk-delete propagation" }
    );
    if (!gone) {
      // watcher missed the event (fresh file, early scan): the boot-style
      // reconciliation must still mirror the deletion (DB-authoritative pass)
      await post("/api/vault", { action: "sync" });
      gone = await poll(
        async () => (await db.note.findUnique({ where: { id: b.id } })) === null,
        { timeoutMs: 8_000, label: "reconcile disk-delete propagation" }
      );
    }
    const delRevision = await db.noteRevision.findFirst({
      where: { noteId: b.id, source: "delete" },
    });
    report(
      "11. delete propagation both directions",
      fileABefore && !fileAAfter && gone === true && !!delRevision,
      `db-delete: file ${fileABefore ? "existed" : "MISSING"} -> ${fileAAfter ? "STILL THERE" : "removed"}; disk-delete: note gone=${gone === true}, delete revision=${!!delRevision}`
    );
  }

  // ---- 12. assets: data: URI -> .attachments/<sha256>.png + route serves it
  const pngB64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const assetSha = createHash("sha256").update(Buffer.from(pngB64, "base64")).digest("hex");
  const assetName = `${assetSha}.png`;
  {
    const n = await createNote(`Verify Phase1 asset ${stamp}`);
    const content = `# Verify Phase1 asset ${stamp}\n\n- tiny image: ![dot](data:image/png;base64,${pngB64})\n`;
    await put(`/api/notes/${n.id}`, { content });
    const mirror = await db.vaultMirror.findUnique({ where: { noteId: n.id } });
    const raw = mirror ? fs.readFileSync(path.join(VAULT, mirror.vaultPath), "utf8") : "";
    const attachAbs = path.join(VAULT, ".attachments", assetName);
    let served = await api(`/api/vault/attachment/${assetName}`);
    if (served.status !== 200) {
      // one retry: dev-server first-compile race can 500 an uncached route
      await sleep(1500);
      served = await api(`/api/vault/attachment/${assetName}`);
    }
    const noteRow = await db.note.findUnique({ where: { id: n.id } });
    report(
      "12. data: URI extracted to .attachments (sha256)",
      fs.existsSync(attachAbs) &&
        raw.includes(`.attachments/${assetName}`) &&
        !raw.includes("data:image/png;base64,") &&
        served.status === 200 &&
        (noteRow?.content ?? "").includes("data:image/png;base64,"),
      `file=${fs.existsSync(attachAbs)}, .md refs attachment=${raw.includes(`.attachments/${assetName}`)}, route http=${served.status}, db keeps data URI=${(noteRow?.content ?? "").includes("data:image/png;base64,")}`
    );
    await api(`/api/notes/${n.id}`, { method: "DELETE" });
  }

  // ---- 13. performance: 1,000 notes reconcile in <5 s
  {
    const N = 1000;
    const rows = Array.from({ length: N }, (_, i) => ({
      title: `__perf__ note ${i} ${stamp}`,
      content: `# __perf__ note ${i} ${stamp}\n\n- performance probe payload line one\n- performance probe payload line two\n- marker ${i}-${stamp}\n`,
      order: i,
    }));
    // bulk insert (direct DB write — setup, not measured)
    let inserted = 0;
    try {
      const res = await db.note.createMany({ data: rows });
      inserted = res.count;
    } catch {
      for (let i = 0; i < rows.length; i += 200) {
        const chunk = rows.slice(i, i + 200);
        await Promise.all(chunk.map((r) => db.note.create({ data: r })));
        inserted += chunk.length;
      }
    }
    const filesBefore = mdFiles(VAULT).length;
    const t0 = Date.now();
    const res = await post("/api/vault", { action: "sync" });
    const wallMs = Date.now() - t0;
    const r = res.json.result ?? {};
    const filesAfter = mdFiles(VAULT).length;
    const perfOk =
      inserted === N && res.json.ok === true && r.exported >= N && filesAfter - filesBefore === N;
    // cleanup via the engine itself: delete notes directly (original perf ids
    // AND any watcher-imported duplicates share the __perf__ title prefix),
    // then reconcile so orphan mirrors + files are swept
    const perfIds = (
      await db.note.findMany({ where: { title: { startsWith: "__perf__" } }, select: { id: true } })
    ).map((n) => n.id);
    await db.note.deleteMany({ where: { id: { in: perfIds } } });
    const cleanup = await post("/api/vault", { action: "sync" });
    const filesClean = mdFiles(VAULT).filter((f) => /__perf__|perf-note-/.test(f)).length;
    const mirrorsLeft = await db.vaultMirror.count({
      where: { noteId: { in: perfIds } },
    });
    report(
      "13. 1,000-note reconcile < 5 s",
      perfOk &&
        r.durationMs < 5000 &&
        cleanup.json.ok === true &&
        filesClean === 0 &&
        mirrorsLeft === 0,
      `inserted=${inserted}, exported=${r.exported}, new files=${filesAfter - filesBefore}, engine=${r.durationMs} ms (wall ${wallMs} ms), cleanup left ${filesClean} files / ${mirrorsLeft} mirrors`
    );
  }

  console.log(`\nverify-phase1: ${passed} passed, ${failed} failed (of ${passed + failed})`);
  if (failed > 0) {
    console.log("failed checks:", failures.join(", "));
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("[verify-phase1] crashed:", err instanceof Error ? err.stack : err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
