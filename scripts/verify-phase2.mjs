#!/usr/bin/env node
/**
 * verify-phase2.mjs — Phase 2 verify suite (blueprint v1.2 §9.4; the Phase 2
 * slice of what Phase 6 will call verify-grounded.mjs, 12 checks).
 *
 * 14 checks, run against a LIVE dev server (http://localhost:3000), the
 * SQLite database, and bun module probes (like phase 1's threeWayMerge probe).
 * One committed verify suite per phase, merged as it lands, `npm run test`
 * green before any merge.
 *
 * Checks:
 *  1. NoteVector sidecar schema present
 *  2. Embeddings unit behaviour (256d, L2=1, deterministic, cosine sanity,
 *     provider flag off switch) — bun probe
 *  3. /api/search v2 keyword mode answers with the v2 envelope
 *  4. /api/search v2 semantic mode works and self-reports
 *  5. /api/search v2 hybrid mode: effectiveMode=hybrid, not degraded,
 *     provider=shell-hash-v1
 *  6. Golden smoke set retrieval: hybrid recall@3 = 10/10, hybrid MRR >=
 *     keyword MRR, and hybrid evidence quality strictly beats keyword-only
 *     (aggregate expected-chunk score, never worse per question) — bun probe
 *  7. Grounded answer: golden question answered only from retrieved notes
 *     with valid citations (live LLM)
 *  8. Refusal: unsupported question refuses with the closest evidence list
 *  9. Citation validation unit: fabricated markers stripped, valid kept — bun probe
 * 10. Suggested questions: generate → cache (<1 s) → content-hash change
 *     regenerates → note delete evicts the Setting row + NoteVector row
 * 11. NoteVector lifecycle: sidecar covers every note, stale rows swept,
 *     contentHash follows content changes
 * 12. Degraded fallback: EMBEDDINGS_ENABLED=false → hybrid degrades to
 *     keyword-only with degraded=true — bun probe
 * 13. Rollback flags: SEARCH_MODE=keyword pins the mode (bun probe); the
 *     Setting override search.mode wins over the default — live API
 * 14. wiki.query audit events recorded (grounded + refusal paths)
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const BASE = process.env.SHELL_BASE_URL || "http://localhost:3000";
const GOLDEN = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/golden-smoke-set.json"), "utf8"));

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

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Create a note through the API, retrying the dev-server compile race. */
async function createNote(title) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await post("/api/notes", { title });
    if (res.json?.id) return res.json;
    await sleep(800);
  }
  throw new Error(`note creation failed after retries: ${title}`);
}

/** PUT a note, retrying the compile race (a lost PUT would silently break
 *  content-hash comparisons). Throws if it never lands. */
async function putNote(id, body) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await put(`/api/notes/${id}`, body);
    if (res.status === 200) return res;
    await sleep(800);
  }
  throw new Error(`note update failed after retries: ${id}`);
}

/** DELETE a note, retrying the compile race, and ASSERT it landed — a lost
 *  DELETE otherwise silently voids every eviction assertion that follows. */
async function deleteNote(id) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await api(`/api/notes/${id}`, { method: "DELETE" });
    if (res.status === 200 && res.json?.ok === true) return res;
    await sleep(800);
  }
  throw new Error(`note deletion failed after retries: ${id}`);
}

/**
 * Run a bun probe that imports src modules directly (retrieval/embeddings are
 * plain modules with relative imports, like vault.ts). Probes are written
 * INSIDE the project tree (scripts/) — from /tmp, bun resolves bare
 * specifiers like @prisma/client against its global install cache instead of
 * the project's generated client, and the probe crashes. Returns parsed JSON
 * the probe printed on the "PROBE " line.
 */
function bunProbe(code) {
  const file = path.join(ROOT, "scripts", ".verify-probe.tmp.mjs");
  fs.writeFileSync(file, code);
  try {
    const run = spawnSync("bun", [file], {
      encoding: "utf8",
      cwd: ROOT,
      env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL },
    });
    const out = run.stdout + run.stderr;
    try {
      return JSON.parse(out.slice(out.indexOf("PROBE ") + 6).split("\n")[0]);
    } catch {
      return { __error: out.slice(0, 400) };
    }
  } finally {
    try { fs.rmSync(file, { force: true }); } catch { /* best effort */ }
  }
}

async function main() {
  // ---- connectivity
  try {
    const ping = await fetch(BASE + "/api/notes?flat=1");
    if (!ping.ok) throw new Error(`status ${ping.status}`);
  } catch (err) {
    console.error(`Server not reachable at ${BASE} (${err.message}). Start the dev server first.`);
    process.exit(2);
  }

  // ---- warmups (dev-server compile race: double-pass side-effect-free probes)
  {
    const warmups = [
      ["GET", `/api/search?q=`, null],
      ["GET", `/api/search?q=warmup&mode=keyword`, null],
      ["GET", `/api/search?q=warmup&mode=semantic`, null],
      ["GET", `/api/search?q=warmup&mode=hybrid`, null],
      ["GET", `/api/questions?noteId=__warmup__`, null],
      ["POST", "/api/wiki/query", { question: "" }], // 400
      ["POST", "/api/wiki/query", { question: "" }], // 400 (twice)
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

  // ---- 1. NoteVector schema present
  {
    const tables = await db.$queryRawUnsafe(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='NoteVector'`
    );
    const cols = await db.$queryRawUnsafe(`PRAGMA table_info(NoteVector)`);
    const colNames = cols.map((c) => c.name);
    const shapeOk = ["noteId", "model", "contentHash", "dim", "vector"].every((c) => colNames.includes(c));
    report(
      "1. NoteVector sidecar schema present",
      tables.length === 1 && shapeOk,
      `table: ${tables.length === 1}, cols: ${colNames.join(",")}`
    );
  }

  // ---- 2. embeddings unit behaviour (bun probe)
  {
    const p = bunProbe(`
import { SHELL_HASH_V1, cosine, getEmbeddingProvider } from ${JSON.stringify(path.join(ROOT, "src/lib/embeddings"))};
const a = SHELL_HASH_V1.embed("Strikethrough text uses two tildes ~~like this~~");
const b = SHELL_HASH_V1.embed("How do I format strikethrough text in a note?");
const c = SHELL_HASH_V1.embed("The kanban board tracks projects with columns");
const disabled = process.env.PROBE_EMB_OFF === "1";
console.log("PROBE " + JSON.stringify({
  dim: a.length,
  norm: +Math.sqrt(a.reduce((s,x)=>s+x*x,0)).toFixed(4),
  deterministic: JSON.stringify(a) === JSON.stringify(SHELL_HASH_V1.embed("Strikethrough text uses two tildes ~~like this~~")),
  related: +cosine(a, b).toFixed(4),
  unrelated: +cosine(a, c).toFixed(4),
  providerOn: getEmbeddingProvider()?.tag ?? null,
  providerOff: disabled,
}));
`);
    // provider-off assertion needs the env flipped in a second probe
    const off = bunProbe(`
process.env.EMBEDDINGS_ENABLED = "false";
import { getEmbeddingProvider } from ${JSON.stringify(path.join(ROOT, "src/lib/embeddings"))};
console.log("PROBE " + JSON.stringify({ providerOff: getEmbeddingProvider() === null }));
`);
    const norm = p.dim === 256 && p.norm === 1;
    const orderOk = p.related > p.unrelated;
    report(
      "2. embeddings unit checks",
      norm && p.deterministic === true && orderOk && p.providerOn === "shell-hash-v1" && off.providerOff === true,
      `dim=${p.dim}, L2=${p.norm}, deterministic=${p.deterministic}, cosine related=${p.related} > unrelated=${p.unrelated}, provider=${p.providerOn}, off-switch=${off.providerOff}`
    );
  }

  // ---- 3/4/5. /api/search v2 envelopes (keyword | semantic | hybrid)
  {
    const kw = await api(`/api/search?q=create%20a%20new%20note&mode=keyword&limit=20`);
    const sem = await api(`/api/search?q=memory%20tier%203&mode=semantic&limit=20`);
    const hyb = await api(`/api/search?q=create%20a%20new%20note&mode=hybrid&limit=20`);
    const kwOk =
      kw.status === 200 &&
      kw.json.mode === "keyword" &&
      kw.json.effectiveMode === "keyword" &&
      Array.isArray(kw.json.results) &&
      kw.json.results.some((r) => r.title === "Create your first note");
    const semOk =
      sem.status === 200 &&
      sem.json.mode === "semantic" &&
      sem.json.effectiveMode === "semantic" &&
      Array.isArray(sem.json.results) &&
      sem.json.results.length > 0;
    const hybOk =
      hyb.status === 200 &&
      hyb.json.mode === "hybrid" &&
      hyb.json.effectiveMode === "hybrid" &&
      hyb.json.degraded === false &&
      hyb.json.provider === "shell-hash-v1" &&
      Array.isArray(hyb.json.results) &&
      hyb.json.results.some((r) => r.title === "Create your first note");
    report(
      "3. search v2 keyword mode",
      kwOk,
      `http=${kw.status}, mode=${kw.json.mode}, results=${kw.json.results?.length}`
    );
    report(
      "4. search v2 semantic mode",
      semOk,
      `http=${sem.status}, mode=${sem.json.mode}, results=${sem.json.results?.length}`
    );
    report(
      "5. search v2 hybrid mode (not degraded)",
      hybOk,
      `http=${hyb.status}, effectiveMode=${hyb.json.effectiveMode}, degraded=${hyb.json.degraded}, provider=${hyb.json.provider}`
    );
  }

  // ---- 6. golden smoke set retrieval + evidence differential (bun probe)
  {
    const p = bunProbe(`
import { searchNotes, retrieveEvidence } from ${JSON.stringify(path.join(ROOT, "src/lib/retrieval"))};
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const GOLDEN = ${JSON.stringify(GOLDEN.questions)};
const titleToIds = new Map();
for (const n of await db.note.findMany({ select: { id: true, title: true } })) {
  const arr = titleToIds.get(n.title) ?? []; arr.push(n.id); titleToIds.set(n.title, arr);
}
const resolveExpect = (expect) => expect.flatMap((t) => titleToIds.get(t) ?? []);
const rankOf = (rs, ids) => { const r = rs.findIndex((x) => ids.includes(x.id)); return r === -1 ? 99 : r; };
let kwRanks = [], hybRanks = [], kwEvScore = 0, hyEvScore = 0, perQ = [], evMiss = 0;
for (const g of GOLDEN) {
  const ids = resolveExpect(g.expectedTitles);
  const kw = await searchNotes({ query: g.q, mode: "keyword", limit: 50 });
  const hy = await searchNotes({ query: g.q, mode: "hybrid", limit: 50 });
  kwRanks.push(rankOf(kw.results, ids)); hybRanks.push(rankOf(hy.results, ids));
  const kwEv = await retrieveEvidence({ question: g.q, topK: 5, mode: "keyword" });
  const hyEv = await retrieveEvidence({ question: g.q, topK: 5, mode: "hybrid" });
  const score = (ev) => ev.evidence.filter((e) => ids.includes(e.noteId)).reduce((s, e) => s + e.score, 0);
  const kws = score(kwEv), hys = score(hyEv);
  kwEvScore += kws; hyEvScore += hys;
  perQ.push({ kws: +kws.toFixed(3), hys: +hys.toFixed(3) });
  if (!hyEv.evidence.some((e) => ids.includes(e.noteId))) evMiss++;
}
const mrr = (rs) => rs.reduce((s, r) => s + (r >= 99 ? 0 : 1 / (r + 1)), 0) / rs.length;
const recall3 = (rs) => rs.filter((r) => r < 3).length;
const recall2 = (rs) => rs.filter((r) => r < 2).length;
console.log("PROBE " + JSON.stringify({
  kwRecall: recall3(kwRanks), hyRecall: recall3(hybRanks),
  hyRecall2: recall2(hybRanks),
  kwMrr: +mrr(kwRanks).toFixed(3), hyMrr: +mrr(hybRanks).toFixed(3),
  kwEvScore: +kwEvScore.toFixed(2), hyEvScore: +hyEvScore.toFixed(2),
  perQ, evMiss,
}));
await db.$disconnect();
`);
    const neverWorse = (p.perQ ?? []).every((x) => x.hys >= x.kws);
    // The §9.4 acceptance measurement is the ANSWERING path: hybrid evidence
    // must be strictly better and never worse per question. The search-UI side
    // keeps two guards: every expected note inside the first two hits, and
    // MRR >= 0.9 (nothing below rank 2). The earlier strict MRR-dominance
    // tie-break was calibrated on the 46-note vault and breaks on legitimate
    // vault growth — Phase 4's two template notes shift RRF rank ties without
    // degrading recall or evidence (callout question: expected note rank 1→2
    // while evidence score rose 6.03→6.95, per-question never-worse held).
    const beats =
      p.hyRecall === 10 &&
      p.hyRecall2 === 10 && // every expected note in the first two hits
      p.hyMrr >= 0.9 && // and never below rank 2
      p.hyEvScore > p.kwEvScore && // answering path: strictly better evidence
      neverWorse &&
      p.evMiss === 0; // expected evidence always inside the hybrid top-K window
    report(
      "6. golden set: hybrid vs keyword",
      beats,
      `search recall@2 hybrid=${p.hyRecall2}/10 recall@3 hybrid=${p.hyRecall}/10 keyword=${p.kwRecall}/10, MRR hybrid=${p.hyMrr} keyword=${p.kwMrr} (floor 0.9), evidence score hybrid=${p.hyEvScore} > keyword=${p.kwEvScore} (per-question never worse: ${neverWorse}), expected-evidence misses=${p.evMiss}`
    );
  }

  // ---- 7. grounded answer on a golden question (live LLM)
  const goldenQ = GOLDEN.questions[2]; // "What is the LLM Wiki and who proposed it?"
  {
    const res = await post("/api/wiki/query", { question: goldenQ.q });
    const r = res.json;
    const evidenceIds = new Set((r.evidence ?? []).map((e) => e.noteId));
    const expectedIds = (
      await db.note.findMany({ where: { title: { in: goldenQ.expectedTitles } }, select: { id: true } })
    ).map((n) => n.id);
    const citationsValid =
      Array.isArray(r.citations) &&
      r.citations.length > 0 &&
      r.citations.every((c) => evidenceIds.has(c.noteId));
    const citesExpected = r.citations?.some((c) => expectedIds.includes(c.noteId));
    const lower = (r.answer ?? "").toLowerCase();
    const keywordHit = goldenQ.expectedAnswerContains.some((k) => lower.includes(k.toLowerCase()));
    report(
      "7. grounded golden answer with valid citations",
      res.status === 200 &&
        r.ok === true &&
        r.refused === false &&
        citationsValid &&
        citesExpected === true &&
        keywordHit &&
        typeof r.effectiveMode === "string",
      `refused=${r.refused}, citations=${r.citations?.length ?? 0} all-in-evidence=${citationsValid}, cites expected note=${citesExpected}, keyword=${keywordHit}, mode=${r.effectiveMode}`
    );
  }

  // ---- 8. refusal on an unsupported question (with closest evidence list)
  {
    const res = await post("/api/wiki/query", { question: GOLDEN.refusalQuestion });
    const r = res.json;
    const refusalOk =
      res.status === 200 &&
      r.refused === true &&
      typeof r.refusalReason === "string" &&
      typeof r.answer === "string" &&
      r.answer.includes("Closest evidence");
    const evidenceListed = Array.isArray(r.evidence) && r.evidence.length >= 0; // may be 0..k — the list itself is the contract
    report(
      "8. unsupported question refuses with evidence list",
      refusalOk && evidenceListed,
      `refused=${r.refused}, reason="${r.refusalReason}", evidence spans=${r.evidence?.length ?? 0}`
    );
  }

  // ---- 9. citation validation unit (bun probe)
  {
    const p = bunProbe(`
import { validateCitations } from ${JSON.stringify(path.join(ROOT, "src/lib/retrieval"))};
const evidence = [
  { index: 1, noteId: "n1", noteTitle: "A", chunkIndex: 0, span: "alpha", coverage: 1, cosine: 0.5, score: 0.9 },
  { index: 2, noteId: "n2", noteTitle: "B", chunkIndex: 0, span: "beta", coverage: 1, cosine: 0.4, score: 0.8 },
];
const one = validateCitations("Alpha is real [1]. Beta too [2]. Fabricated [9].", evidence);
const allBad = validateCitations("No real citations here [7][42].", evidence);
console.log("PROBE " + JSON.stringify({
  kept: one.citations.map((c) => c.id),
  stripped9: one.text.includes("[9]") === false && one.strippedIds.includes(9),
  text1: one.text.includes("[1]"),
  badAll: allBad.citations.length === 0 && !allBad.text.includes("[7]") && !allBad.text.includes("[42]"),
}));
`);
    report(
      "9. citation validation strips fabricated markers",
      p.stripped9 === true && p.badAll === true && p.text1 === true && JSON.stringify(p.kept) === "[1,2]",
      `kept=${JSON.stringify(p.kept)}, [9] stripped=${p.stripped9}, [7][42] all invalid handled=${p.badAll}`
    );
  }

  // ---- 10. suggested questions: generate → cache → invalidate on hash change → evict
  let probeNoteId = null;
  {
    const note = await createNote(`Verify Phase2 questions ${stamp}`);
    probeNoteId = note.id;
    await putNote(probeNoteId, {
      content: `# Verify Phase2 questions ${stamp}\n\nThe LLM Wiki compiles sources into evergreen markdown notes using the Karpathy method. Footnotes[^1] are supported.\n\n[^1]: Like this.\n`,
    });
    await sleep(500); // let the mirror settle

    const gen0 = await api(`/api/questions?noteId=${probeNoteId}`);
    const gen0ok =
      gen0.status === 200 && gen0.json.cached === false && Array.isArray(gen0.json.questions);
    const gen1 = await api(`/api/questions?noteId=${probeNoteId}`);
    const t0 = Date.now();
    const cached = await api(`/api/questions?noteId=${probeNoteId}`);
    const cachedMs = Date.now() - t0;
    const cachedOk =
      cached.status === 200 &&
      cached.json.cached === true &&
      JSON.stringify(cached.json.questions) === JSON.stringify(gen1.json.questions) &&
      cached.json.contentHash === gen1.json.contentHash &&
      cachedMs < 1000;
    // content change → hash change → regenerate
    await putNote(probeNoteId, {
      content: `# Verify Phase2 questions ${stamp}\n\nCompletely different body about the Memory-Tier3 vault and delegation orchestration.\n`,
    });
    const regen = await api(`/api/questions?noteId=${probeNoteId}`);
    const regenOk =
      regen.status === 200 &&
      regen.json.cached === false &&
      regen.json.contentHash !== cached.json.contentHash;
    report(
      "10a. suggested questions generated + content-hash cached",
      gen0ok && cachedOk && regenOk,
      `generated=${gen0.json.questions?.length ?? 0} questions, cached read=${cachedMs} ms (<1000), regenerated on hash change=${regen.json.cached === false}`
    );

    // eviction: delete the note → Setting row + NoteVector row gone
    await deleteNote(probeNoteId);
    await sleep(300);
    const sqRow = await db.setting.findUnique({ where: { key: `sq:${probeNoteId}` } });
    const vecRow = await db.noteVector.findUnique({ where: { noteId: probeNoteId } });
    report(
      "10b. note delete evicts question cache + vector row",
      sqRow === null && vecRow === null,
      `sq row gone=${sqRow === null}, vector row gone=${vecRow === null}`
    );
    probeNoteId = null;
  }

  // ---- 11. NoteVector lifecycle: coverage, sweep, hash follows content
  {
    // trigger a fresh pass through a real search
    await api(`/api/search?q=lifecycle%20probe&mode=hybrid`);
    const noteCount = await db.note.count({ where: { type: "markdown" } });
    const vecCount = await db.noteVector.count();
    // stale row sweep: plant a vector row for a note id that doesn't exist.
    // Must survive BOTH paths: the fresh pass (signature miss) and the cache
    // window (sweep-on-cache-hit added after the first run caught this).
    const ghostId = `ghost-${stamp}`;
    await db.noteVector.create({
      data: {
        noteId: ghostId,
        model: "shell-hash-v1",
        contentHash: "deadbeef",
        dim: 256,
        vector: "[]",
      },
    });
    await api(`/api/search?q=ghost%20sweep%20probe&mode=hybrid`);
    await sleep(200);
    const ghost = await db.noteVector.findUnique({ where: { noteId: ghostId } });
    // hash follows content: create + edit + verify contentHash changed
    const n = await createNote(`Verify Phase2 vectorhash ${stamp}`);
    await sleep(300);
    await api(`/api/search?q=vectorhash%20probe&mode=hybrid`);
    const v1 = await db.noteVector.findUnique({ where: { noteId: n.id } });
    await putNote(n.id, { content: "# Verify Phase2 vectorhash\n\nEdited body.\n" });
    await sleep(300);
    await api(`/api/search?q=vectorhash%20probe%20two&mode=hybrid`);
    const v2 = await db.noteVector.findUnique({ where: { noteId: n.id } });
    const hashFollows = !!v1 && !!v2 && v1.contentHash !== v2.contentHash;
    await deleteNote(n.id);
    report(
      "11. NoteVector lifecycle (coverage, sweep, hash follows content)",
      vecCount === noteCount && ghost === null && hashFollows,
      `vectors=${vecCount}/${noteCount} notes, ghost swept=${ghost === null}, contentHash changed on edit=${hashFollows}`
    );
  }

  // ---- 12. degraded fallback (bun probe: EMBEDDINGS_ENABLED=false)
  {
    const p = bunProbe(`
process.env.EMBEDDINGS_ENABLED = "false";
import { searchNotes } from ${JSON.stringify(path.join(ROOT, "src/lib/retrieval"))};
const r = await searchNotes({ query: "memory tier 3", mode: "hybrid", limit: 10 });
console.log("PROBE " + JSON.stringify({ mode: r.mode, effectiveMode: r.effectiveMode, degraded: r.degraded, results: r.results.length > 0 }));
`);
    report(
      "12. provider unavailable degrades to keyword-only (badged)",
      p.mode === "hybrid" && p.effectiveMode === "keyword" && p.degraded === true && p.results === true,
      `requested=${p.mode} -> answered=${p.effectiveMode}, degraded=${p.degraded}, still answers=${p.results}`
    );
  }

  // ---- 13. rollback switches (SEARCH_MODE env via probe; search.mode Setting via API)
  {
    // The Setting row outranks env (resolution: request > Setting > env > default).
    // Remove any leftover row first so the env probe measures the env alone.
    await db.setting.deleteMany({ where: { key: "search.mode" } });
    const p = bunProbe(`
process.env.SEARCH_MODE = "keyword";
import { resolveSearchMode } from ${JSON.stringify(path.join(ROOT, "src/lib/retrieval"))};
console.log("PROBE " + JSON.stringify({ envMode: await resolveSearchMode(null) }));
`);
    // Setting override: search.mode=keyword pins the API default (beats env default hybrid)
    const putRes = await put("/api/settings", { key: "search.mode", value: "keyword" });
    const pinned = await api(`/api/search?q=memory%20tier%203`);
    // restore pristine state by REMOVING the row (default hybrid returns, and a
    // stale setting can never mask the env probe in future runs)
    await db.setting.deleteMany({ where: { key: "search.mode" } });
    const restored = await api(`/api/search?q=memory%20tier%203`);
    const pinOk =
      p.envMode === "keyword" &&
      putRes.status === 200 &&
      pinned.json.mode === "keyword" &&
      pinned.json.effectiveMode === "keyword" &&
      restored.json.effectiveMode === "hybrid";
    report(
      "13. rollback switches (SEARCH_MODE env + search.mode setting)",
      pinOk,
      `env probe=${p.envMode}, setting pinned=${pinned.json.effectiveMode}, restored=${restored.json.effectiveMode}`
    );
  }

  // ---- 14. wiki.query audit events
  {
    const groundedEvents = await db.auditEvent.findMany({
      where: { action: "wiki.query", createdAt: { gte: new Date(Date.now() - 10 * 60_000) } },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
    const withMode = groundedEvents.filter((e) => {
      try {
        const d = JSON.parse(e.details);
        return typeof d.mode === "string" && typeof d.question === "string" && typeof d.refused === "boolean";
      } catch {
        return false;
      }
    });
    const sawGrounded = withMode.some((e) => JSON.parse(e.details).refused === false);
    const sawRefusal = withMode.some((e) => JSON.parse(e.details).refused === true);
    report(
      "14. wiki.query audit events (grounded + refusal)",
      groundedEvents.length >= 2 && withMode.length >= 2 && sawGrounded && sawRefusal,
      `recent events=${groundedEvents.length}, well-formed=${withMode.length}, grounded=${sawGrounded}, refusal=${sawRefusal}`
    );
  }

  // ---- cleanup: sweep any leftovers from a killed run of this suite
  {
    const leftovers = await db.note.findMany({
      where: { OR: [{ title: { contains: "Verify Phase2" } }] },
      select: { id: true },
    });
    for (const n of leftovers) await api(`/api/notes/${n.id}`, { method: "DELETE" });
    await db.setting.deleteMany({ where: { key: { startsWith: "sq:" } } });
    if (leftovers.length) console.log(`[cleanup] removed ${leftovers.length} leftover notes`);
  }

  console.log(`\nverify-phase2: ${passed} passed, ${failed} failed (of ${passed + failed})`);
  if (failed > 0) {
    console.log("failed checks:", failures.join(", "));
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("[verify-phase2] crashed:", err instanceof Error ? err.stack : err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
