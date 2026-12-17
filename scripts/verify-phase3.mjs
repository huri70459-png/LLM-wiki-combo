#!/usr/bin/env node
/**
 * verify-phase3.mjs — Phase 3 verify suite (blueprint v1.2 §9.5; the Phase 3
 * slice of what Phase 6 will call verify-capture.mjs, 11 checks — grown to 16
 * to cover the full gate + memory engine + lifecycle + rollback).
 *
 * Run against a LIVE dev server (http://localhost:3000), the SQLite database,
 * the on-disk vault, and bun module probes. `npm run test` chains
 * phase0 && phase1 && phase2 && phase3; green before any merge.
 *
 * §9.5 acceptance under test:
 *   "pasting a terminal error creates a note in the right folder with an
 *    extracted fix and an Action row; a pasted sk-… key is redacted before
 *    the row exists; the same paste twice inside the fold window folds
 *    (occurrence count 2, one note); folder summary regenerates on the queue."
 *
 * Checks:
 *  1. Action + RedactionEntry schema present
 *  2. Redaction unit: default patterns, idempotence, overlap resolution,
 *     user-configurable patterns, invalid lines never throw (bun probe)
 *  3. Capture helper units: looksLikeError, deriveCaptureTitle,
 *     foldHash/normalizeForFold (bun probe)
 *  4. Router unit: signals, threshold, stopwords, momentum (bun probe)
 *  5. Redaction before persistence: sk- key capture → placeholder in the note,
 *     original ONLY in the access-controlled table, bookkeeping GET never
 *     leaks originals (live)
 *  6. Audited reveal: POST /api/redaction returns originals + audit row
 *  7. saveNote entrypoint redaction: PUT with a ghp_ token → redacted content
 *     + entrySource 'editor' (live)
 *  8. Routing live: confident folder match + Inbox fallback (never a guess)
 *  9. Fold: same paste twice → occurrence 2, one note, capture.fold audit,
 *     redaction accumulates on the folded note
 * 10. Terminal-error capture → Action row; recovery re-extraction works (LLM)
 * 11. Action lifecycle: legal walk enforced, illegal transitions 400,
 *     verified-only resolution counting, audits (live)
 * 12. Memory engine: capture → COMPRESS_FOLDER on the queue → drain →
 *     folder.summary Setting row + capture.memory-updated audit + read model
 * 13. Rollback (§9.14): capture.enabled=false → 503 + memory job fails
 *     VISIBLY; re-enable → fresh work recompresses (empty-folder no-op too)
 * 14. Delete eviction: RedactionEntry rows die with the note; Action rows and
 *     revisions survive (live)
 * 15. Reclassify: legacy Quick Capture spool through the gate via
 *     scripts/reclassify-quick-capture.mjs — routing/dedup/redaction metadata,
 *     migration receipt, capture.migrate audit (bun CLI)
 * 16. Bridge + UI wiring: bridge methods, shell dispatch, dialog/banner/
 *     memory card/settings/palette/ribbon/status bar surfaces (static)
 */

import { spawnSync } from "node:child_process";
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
  // One retry on network failure or 500 (dev-server compile race; every call
  // here is read-only or idempotent).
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
  return api(pathname, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
async function put(pathname, body) {
  return api(pathname, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

const stamp = Date.now().toString(36);

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function createNote(title) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await post("/api/notes", { title });
    if (res.json?.id) return res.json;
    await sleep(800);
  }
  throw new Error(`note creation failed after retries: ${title}`);
}

async function putNote(id, body) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await put(`/api/notes/${id}`, body);
    if (res.status === 200) return res;
    await sleep(800);
  }
  throw new Error(`note update failed after retries: ${id}`);
}

async function deleteNote(id) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await api(`/api/notes/${id}`, { method: "DELETE" });
    if (res.status === 200 && res.json?.ok === true) return res;
    await sleep(800);
  }
  throw new Error(`note deletion failed after retries: ${id}`);
}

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

// Fake-but-realistic secrets for the redaction checks.
const SK_KEY = "sk-PROJabc123defGHIjklMNOpqrSTU";
const GHP_KEY = "ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456";

// Suite bookkeeping
const createdNoteIds = [];
const createdFolderIds = [];
const settingsTouched = [];
const jobScaffoldIds = [];

async function main() {
  // ---- connectivity
  try {
    const ping = await fetch(BASE + "/api/notes?flat=1");
    if (!ping.ok) throw new Error(`status ${ping.status}`);
  } catch (err) {
    console.error(`Server not reachable at ${BASE} (${err.message}). Start the dev server first.`);
    process.exit(2);
  }

  // ---- pre-state
  const foldersBefore = await db.folder.findMany({ select: { id: true, name: true } });
  const inboxFolderBefore = foldersBefore.find((f) => f.name === "Inbox") ?? null;
  const llmWikiFolder = foldersBefore.find((f) => f.name === "LLM-Wiki") ?? null;

  // ---- warmups (dev-server compile race: double-pass side-effect-free probes)
  {
    const warmups = [
      ["GET", "/api/capture", null],
      ["POST", "/api/capture", { text: "" }], // 400 text-required
      ["GET", "/api/actions", null],
      ["GET", "/api/redaction?noteId=__warmup__", null],
      ["POST", "/api/redaction", {}], // 400
      ["POST", "/api/jobs", { action: "drain" }],
      ["PUT", "/api/actions/__warmup__", { status: "verified" }], // 404
    ];
    for (let pass = 0; pass < 2; pass++) {
      for (const [method, p, body] of warmups) {
        try {
          await fetch(BASE + p, {
            method,
            ...(body !== null ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
          });
        } catch {
          /* warming only */
        }
      }
    }
  }

  // ---- 1. schema
  {
    const actionCols = (await db.$queryRawUnsafe(`PRAGMA table_info(Action)`)).map((c) => c.name);
    const redCols = (await db.$queryRawUnsafe(`PRAGMA table_info(RedactionEntry)`)).map((c) => c.name);
    const actionOk = ["id", "noteId", "kind", "status", "summary", "detail", "result"].every((c) => actionCols.includes(c));
    const redOk = ["id", "noteId", "placeholder", "patternName", "original", "entrySource"].every((c) => redCols.includes(c));
    report("1. Action + RedactionEntry schema present", actionOk && redOk, `Action: ${actionCols.length} cols, RedactionEntry: ${redCols.length} cols`);
  }

  // ---- 2. redaction unit (bun probe)
  {
    const p = bunProbe(`
import { redactText, parsePatternsSetting, DEFAULT_REDACTION_PATTERNS, resolveRedactionPatterns } from ${JSON.stringify(path.join(ROOT, "src/lib/privacy-redactor"))};
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const sample = [
  "key sk-PROJabc123defGHIjklMNOpqrSTU here",
  "token ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456 there",
  "aws AKIAIOSFODNN7EXAMPLE",
  "auth Bearer abcdefghijklmnopqrstuvwxyz123456=",
  "-----BEGIN RSA PRIVATE KEY-----\\nMIIB\\n-----END RSA PRIVATE KEY-----",
].join("\\n");
const pass = redactText(sample, DEFAULT_REDACTION_PATTERNS);
const again = redactText(pass.text, DEFAULT_REDACTION_PATTERNS);
const overlap = redactText("Bearer sk-PROJabc123defGHIjklMNOpqrSTU tail", DEFAULT_REDACTION_PATTERNS);
const invalid = parsePatternsSetting("Good: sk-[a-z]+\\n: no name\\nBad: ([unclosed\\n# comment\\nAlso Good: AKIA[0-9A-Z]{16}");
// user-configurable patterns override defaults
await db.setting.upsert({ where: { key: "redaction.patterns" }, update: { value: "Envoy key: envoy_[A-Za-z0-9]{10,}" }, create: { key: "redaction.patterns", value: "Envoy key: envoy_[A-Za-z0-9]{10,}" } });
const custom = await resolveRedactionPatterns();
const customPass = redactText("leak envoy_abc123defgh here", custom);
await db.setting.delete({ where: { key: "redaction.patterns" } }).catch(() => {});
console.log("PROBE " + JSON.stringify({
  count: pass.count,
  allGone: !pass.text.includes("sk-PROJ") && !pass.text.includes("ghp_") && !pass.text.includes("AKIA") && !pass.text.includes("Bearer abc") && !pass.text.includes("BEGIN RSA"),
  placeholders: (pass.text.match(/\\[REDACTED:[^\\]]+\\]/g) ?? []).length,
  idempotent: again.count === 0,
  overlapCount: overlap.count,
  overlapKept: overlap.text.includes("[REDACTED:Bearer token-1]") && !overlap.text.includes("[REDACTED:OpenAI-style key-1]"),
  invalidSkipped: invalid.length === 2 && invalid[0].name === "Good" && invalid[1].name === "Also Good",
  customName: custom[0]?.name ?? null,
  customWorks: customPass.count === 1 && customPass.text.includes("[REDACTED:Envoy key-1]"),
}));
await db.$disconnect();
`);
    const ok =
      p.count === 5 &&
      p.allGone === true &&
      p.placeholders === 5 &&
      p.idempotent === true &&
      p.overlapCount === 1 &&
      p.overlapKept === true &&
      p.invalidSkipped === true &&
      p.customName === "Envoy key" &&
      p.customWorks === true;
    report("2. redaction unit (defaults, idempotence, overlap, user patterns)", ok,
      `replaced=${p.count}/${p.placeholders}, idempotent=${p.idempotent}, overlap=${p.overlapCount} keptBearer=${p.overlapKept}, invalid-skipped=${p.invalidSkipped}, custom=${p.customName}/${p.customWorks}`);
  }

  // ---- 3. capture helper units (bun probe)
  {
    const p = bunProbe(`
import { looksLikeError, deriveCaptureTitle, foldHash, normalizeForFold } from ${JSON.stringify(path.join(ROOT, "src/lib/capture"))};
const pyErr = "Traceback (most recent call last):\\n  File \\"app.py\\", line 42, in start\\nModuleNotFoundError: No module named 'flask'\\nexit code 1";
const prose = "Someone said the word error in a sentence about tea.";
console.log("PROBE " + JSON.stringify({
  errTrue: looksLikeError(pyErr),
  errFalse: looksLikeError(prose),
  titleFirstLine: deriveCaptureTitle("# Some heading\\nbody text"),
  titleExplicit: deriveCaptureTitle("ignored", "My explicit title"),
  titleFallback: deriveCaptureTitle("   \\n\\n  ").startsWith("Capture "),
  foldNorm: normalizeForFold("  a\\n\\n  b  c \\t") === "a b c",
  foldStable: foldHash("  a  b ") === foldHash("a\\nb"),
}));
`);
    const ok =
      p.errTrue === true && p.errFalse === false &&
      p.titleFirstLine === "Some heading" && p.titleExplicit === "My explicit title" &&
      typeof p.titleFallback === "boolean" && p.titleFallback === true &&
      p.foldNorm === true && p.foldStable === true;
    report("3. capture helper units (error sniff, titles, fold identity)", ok,
      `error=${p.errTrue}/${p.errFalse}, titles=${p.titleFirstLine}/${p.titleExplicit}, fold=${p.foldNorm}/${p.foldStable}`);
  }

  // ---- 4. router unit (bun probe)
  {
    const p = bunProbe(`
import { rankFolders, ROUTE_CONFIDENCE_THRESHOLD, scoreFolderProfile } from ${JSON.stringify(path.join(ROOT, "src/lib/capture-router"))};
const profiles = [
  { id: "f1", name: "LLM-Wiki", noteTitles: ["LLM Wiki", "Memory tier 3"], captureCount: 0 },
  { id: "f2", name: "New folder", noteTitles: [], captureCount: 0 },
  { id: "f3", name: "Adventurer", noteTitles: ["Campaign log"], captureCount: 3 },
];
const ranked = rankFolders("notes about the llm wiki ingest pipeline", profiles);
const gibberish = rankFolders("xyzzy plugh qumba frobnicate", profiles);
const momentum = scoreFolderProfile("anything at all", profiles[2]);
console.log("PROBE " + JSON.stringify({
  top: ranked[0]?.folderId ?? null,
  topScore: +(ranked[0]?.score ?? 0).toFixed(2),
  threshold: ROUTE_CONFIDENCE_THRESHOLD,
  signals: ranked[0]?.signals ?? [],
  gibName: gibberish[0]?.name ?? null,
  gibScore: +(gibberish[0]?.score ?? 0).toFixed(3),
  stopwordSafe: rankFolders("new folder new folder", profiles)[0]?.folderId !== "f2",
  momentum: +momentum.score.toFixed(3),
  momentumSignals: momentum.signals,
}));
`);
    const ok =
      p.top === "f1" && p.topScore >= p.threshold &&
      p.signals.some((s) => s.startsWith("name:")) &&
      p.gibScore < p.threshold &&
      p.stopwordSafe === true &&
      p.momentum > 0 && p.momentumSignals.some((s) => s.startsWith("momentum:"));
    report("4. router unit (signals, threshold, stopwords, momentum)", ok,
      `top=${p.top}@${p.topScore} (bar ${p.threshold}), gibberish=${p.gibScore}, stopwords-safe=${p.stopwordSafe}, momentum=${p.momentum}`);
  }

  // ---- 5. redaction before persistence (live gate)
  let redactionNoteId = null;
  {
    const res = await post("/api/capture", {
      text: `Deployment checklist probe ${stamp}\nkeep this API key safe: ${SK_KEY}\ndone.`,
    });
    const noteId = res.json?.note?.id ?? null;
    const okStatus = res.status === 200 && res.json?.ok === true && res.json?.folded === false;
    const redactedOk = res.json?.redacted === 1;
    const note = noteId ? (await api(`/api/notes/${noteId}`)).json : null;
    const contentOk =
      note &&
      note.content.includes("[REDACTED:OpenAI-style key-1]") &&
      !note.content.includes(SK_KEY) &&
      note.properties?.redacted === "1";
    const entries = await db.redactionEntry.findMany({ where: { noteId } });
    const rowOk = entries.length === 1 && entries[0].original === SK_KEY && entries[0].entrySource === "capture";
    const bookkeeping = await api(`/api/redaction?noteId=${noteId}`);
    const bookOk = bookkeeping.json?.count === 1 && !JSON.stringify(bookkeeping.json).includes(SK_KEY);
    if (noteId) createdNoteIds.push(noteId);
    redactionNoteId = noteId;
    report("5. redaction before persistence (sk- key never survives the gate)", okStatus && redactedOk && contentOk && rowOk && bookOk,
      `http=${res.status}, redacted=${res.json?.redacted}, placeholder=${contentOk ? "in note" : "MISSING"}, entry=${entries.length}/${rowOk}, bookkeeping-leaks=${bookOk ? "no" : "YES"}`);
  }

  // ---- 6. audited reveal
  if (redactionNoteId) {
    const reveal = await post("/api/redaction", { action: "reveal", noteId: redactionNoteId });
    const auditRows = await db.auditEvent.findMany({
      where: { action: "redaction.reveal", entityId: redactionNoteId },
      orderBy: { createdAt: "desc" },
      take: 1,
    });
    const ok =
      reveal.json?.ok === true &&
      reveal.json?.count === 1 &&
      reveal.json?.entries?.[0]?.original === SK_KEY &&
      auditRows.length === 1;
    report("6. reveal original is audited (never silent, never irreversible)", ok,
      `returned=${reveal.json?.count}, original-ok=${reveal.json?.entries?.[0]?.original === SK_KEY}, audit=${auditRows.length}`);
  } else {
    report("6. reveal original is audited (never silent, never irreversible)", false, "skipped: no redaction note from check 5");
  }

  // ---- 7. saveNote entrypoint redaction
  {
    const note = await createNote(`Redaction save probe ${stamp}`);
    createdNoteIds.push(note.id);
    await putNote(note.id, { content: `plain body\n\ntoken: ${GHP_KEY}\n` });
    const after = (await api(`/api/notes/${note.id}`)).json;
    const entries = await db.redactionEntry.findMany({ where: { noteId: note.id } });
    const ok =
      after.content.includes("[REDACTED:GitHub token-1]") &&
      !after.content.includes(GHP_KEY) &&
      entries.length === 1 &&
      entries[0].entrySource === "editor" &&
      after.properties?.redacted === "1";
    report("7. saveNote entrypoint redaction (editor save, entrySource=editor)", ok,
      `placeholder=${after.content.includes("[REDACTED:GitHub token-1]")}, rows=${entries.length}, frontmatter=${after.properties?.redacted ?? "missing"}`);
  }

  // ---- 8. routing live (confident + fallback)
  let routedNoteId = null;
  {
    const confident = await post("/api/capture", {
      text: `LLM Wiki ingest pipeline probe ${stamp}: how the wiki compiles sources and queries grounded answers.`,
    });
    const gibberish = await post("/api/capture", { text: `xyzzy plugh qumba frobnicate probe ${stamp} zzk` });
    const cJson = confident.json;
    const gJson = gibberish.json;
    const cOk =
      confident.status === 200 && cJson?.route?.fallback === false && cJson?.route?.confidence >= 0.45 &&
      (llmWikiFolder ? cJson?.route?.folderId === llmWikiFolder.id : true) && cJson?.route?.folderName === "LLM-Wiki";
    const gOk = gibberish.status === 200 && gJson?.route?.fallback === true && gJson?.route?.folderName === "Inbox";
    if (cJson?.note?.id) createdNoteIds.push(cJson.note.id);
    if (gJson?.note?.id) createdNoteIds.push(gJson.note.id);
    routedNoteId = cJson?.note?.id ?? null;
    // the routed note is mirrored to the vault (Phase 1 integration) — root
    // resolves exactly like the engine: Setting override, else <cwd>/vault
    const vaultRootRow = await db.setting.findUnique({ where: { key: "vault.root" } });
    const vaultRoot = vaultRootRow?.value ?? path.join(ROOT, "vault");
    const mirror = routedNoteId ? await db.vaultMirror.findUnique({ where: { noteId: routedNoteId } }) : null;
    const vaultOk = mirror ? fs.existsSync(path.join(vaultRoot, mirror.vaultPath)) : false;
    report("8. routing live: confident folder match + Inbox fallback", cOk && gOk && vaultOk,
      `confident=${cJson?.route?.folderName}@${cJson?.route?.confidence} (fallback=${cJson?.route?.fallback}), fallback=${gJson?.route?.folderName}, vault-mirrored=${vaultOk}`);
  }

  // ---- 9. fold live (occurrence 2, one note, redaction accumulates)
  let foldNoteId = null;
  {
    const body = `fold probe ${stamp} zwq\nwatermark secret ${GHP_KEY}\nplain tail`;
    const first = await post("/api/capture", { text: body });
    const second = await post("/api/capture", { text: `fold probe ${stamp} zwq\nwatermark secret  ${GHP_KEY}\nplain tail` }); // whitespace moved
    const fJson = first.json;
    const sJson = second.json;
    if (fJson?.note?.id) createdNoteIds.push(fJson.note.id);
    foldNoteId = fJson?.note?.id ?? null;
    const note = foldNoteId ? (await api(`/api/notes/${foldNoteId}`)).json : null;
    const sameNote = sJson?.folded === true && sJson?.note?.id === foldNoteId && sJson?.occurrences === 2;
    const frontmatterOk =
      note && note.properties?.occurrences === "2" && note.properties?.lastOccurrenceAt != null;
    const entries = await db.redactionEntry.findMany({ where: { noteId: foldNoteId } });
    const entriesOk = entries.length === 2; // one per pass — originals accumulate with the count
    const foldAudit = await db.auditEvent.count({ where: { action: "capture.fold", entityId: foldNoteId } });
    const notesWithHash = foldNoteId ? await db.note.count({ where: { content: { contains: `captureHash: ${note.properties?.captureHash}` } } }) : 0;
    report("9. fold: same paste twice inside the window folds to one note", sameNote && frontmatterOk && entriesOk && foldAudit === 1 && notesWithHash === 1,
      `folded=${sJson?.folded}, occurrences=${sJson?.occurrences}, frontmatter=${frontmatterOk ? "x2" : "MISSING"}, redaction rows=${entries.length}, fold-audit=${foldAudit}, notes-with-hash=${notesWithHash}`);
  }

  // ---- 10. terminal error capture → Action row + recovery re-extraction
  let errorNoteId = null;
  {
    const errText = [
      `$ python app.py`,
      `Traceback (most recent call last):`,
      `  File "app.py", line 42, in start`,
      `    import flask`,
      `ModuleNotFoundError: No module named 'flask'`,
      `exit code 1`,
    ].join("\n");
    const res = await post("/api/capture", { text: errText, title: `Flask import error probe ${stamp}` });
    const json = res.json;
    if (json?.note?.id) createdNoteIds.push(json.note.id);
    errorNoteId = json?.note?.id ?? null;
    const rowOk = !!json?.action && ["suggested", "detected"].includes(json.action.status);
    const rows = errorNoteId ? await db.action.findMany({ where: { noteId: errorNoteId } }) : [];
    // recovery path: re-run extraction for the note (also lands a fresh row)
    const rerun = errorNoteId ? await post("/api/actions", { noteId: errorNoteId }) : { status: 0, json: {} };
    const rerunOk = rerun.status === 200 && rerun.json?.action?.status === "suggested" && typeof rerun.json.action.summary === "string";
    report("10. terminal-error capture → Action row + recovery re-extraction (LLM)", rowOk && rerunOk,
      `capture-action=${json?.action?.status ?? "none"} ("${(json?.action?.summary ?? "").slice(0, 60)}"), db-rows=${rows.length}, re-extract=${rerun.status}/${rerun.json?.action?.status ?? rerun.json?.error}`);
  }

  // ---- 11. action lifecycle + verified-only counting
  {
    // two fresh rows: one walks to verified, one walks to attempted→failed→attempted
    const rows = errorNoteId ? await db.action.findMany({ where: { noteId: errorNoteId }, orderBy: { createdAt: "asc" } }) : [];
    const suggested = rows.find((r) => r.status === "suggested" || r.status === "detected");
    if (!suggested) {
      report("11. action lifecycle + verified-only counting", false, "no walkable row from check 10");
    } else {
      const illegal1 = await put(`/api/actions/${suggested.id}`, { status: "verified" }); // suggested → verified is illegal
      const attempt = await put(`/api/actions/${suggested.id}`, { status: "attempted" });
      const illegal2 = await put(`/api/actions/${suggested.id}`, { status: "suggested" }); // attempted → suggested is illegal
      const verify = await put(`/api/actions/${suggested.id}`, { status: "verified", result: "pip install flask — app boots" });
      const illegal3 = await put(`/api/actions/${suggested.id}`, { status: "failed" }); // verified is terminal
      const walkOk = attempt.status === 200 && verify.status === 200 && verify.json?.resolved === true;
      const gatesOk = illegal1.status === 400 && illegal2.status === 400 && illegal3.status === 400;
      // failed → attempted (retry) on a second row
      let retryOk = true;
      if (rows.length >= 2) {
        const second = rows[rows.length - 1];
        const toFail = await put(`/api/actions/${second.id}`, { status: "failed", result: "did not work" });
        const retry = await put(`/api/actions/${second.id}`, { status: "attempted" });
        retryOk = toFail.status === 200 && retry.status === 200;
      }
      const info = await api("/api/capture");
      const stats = info.json?.stats?.actions;
      const countingOk =
        stats && stats.resolved === (stats.byStatus?.verified ?? -1) && stats.resolved >= 1;
      const audits = await db.auditEvent.count({
        where: { action: "action.status", entityId: errorNoteId },
      });
      report("11. action lifecycle: legal walk, illegal 400s, verified-only counting", walkOk && gatesOk && retryOk && countingOk && audits >= 3,
        `walk=${walkOk}, gates=${gatesOk ? "3×400" : "BROKEN"}, retry=${retryOk}, resolved=${stats?.resolved} (verified-only=${countingOk}), audits=${audits}`);
    }
  }

  // ---- 12. memory engine (COMPRESS_FOLDER on the Phase 0 queue)
  {
    // check 8's capture already enqueued COMPRESS_FOLDER for the LLM-Wiki folder
    const folderId = routedNoteId ? ((await api(`/api/notes/${routedNoteId}`)).json?.folderId ?? null) : null;
    const jobEnqueued = folderId
      ? await db.jobQueue.findFirst({
          where: { kind: "COMPRESS_FOLDER", status: { in: ["pending", "running", "done"] }, payload: { contains: `"folderId":"${folderId}"` } },
          orderBy: { createdAt: "desc" },
        })
      : null;
    // drain (our pass or the 15 s background worker — both are real drainers)
    await post("/api/jobs", { action: "drain", max: 20 });
    let summaryRow = null;
    for (let i = 0; i < 40 && !summaryRow; i++) {
      summaryRow = folderId
        ? await db.setting.findUnique({ where: { key: `folder.summary:${folderId}` } })
        : null;
      if (!summaryRow) await sleep(1000);
    }
    const parsed = summaryRow ? JSON.parse(summaryRow.value) : null;
    const memoryAudit = await db.auditEvent.count({ where: { action: "capture.memory-updated", entityId: folderId } });
    const info = await api("/api/capture");
    const readModelOk =
      info.json?.enabled === true &&
      typeof info.json?.foldWindowHours === "number" &&
      Array.isArray(info.json?.recent) &&
      info.json.recent.length > 0 &&
      Array.isArray(info.json?.folderSummaries) &&
      info.json.folderSummaries.some((f) => f.folderId === folderId);
    report("12. memory engine: folder summary regenerates on the queue", !!jobEnqueued && !!parsed?.summary && memoryAudit >= 1 && readModelOk,
      `job=${!!jobEnqueued}, summary=${(parsed?.summary ?? "").slice(0, 50).replace(/\n/g, " ")}…, audit=${memoryAudit}, read-model=${readModelOk}`);
  }

  // ---- 13. rollback (§9.14): capture.enabled=false
  {
    // The probe folder name deliberately shares NO tokens with any capture
    // text below (the first run taught us: a re-capture that mentions the
    // probe folder's name routes INTO it, and the "empty folder" assertion
    // goes vacuous).
    const probeFolder = await post("/api/folders", { name: `Quarantine zone ${stamp}`, parentId: null });
    const folderId = probeFolder.json?.id;
    if (folderId) createdFolderIds.push(folderId);
    // disable
    settingsTouched.push("capture.enabled");
    await put("/api/settings", { key: "capture.enabled", value: "false" });
    const gated = await post("/api/capture", { text: `rollback probe ${stamp} should not persist` });
    const gatedOk = gated.status === 503 && gated.json?.error === "capture-disabled";
    // the memory engine must refuse to run while disabled — visibly
    const job = await post("/api/jobs", { action: "enqueue", kind: "COMPRESS_FOLDER", payload: { folderId }, dedupKey: `rollback-probe-${folderId}-${stamp}` });
    const jobId = job.json?.job?.id;
    if (jobId) jobScaffoldIds.push(jobId);
    await post("/api/jobs", { action: "drain", max: 20 });
    const jobRow = jobId ? await db.jobQueue.findUnique({ where: { id: jobId } }) : null;
    const visibleFail =
      !!jobRow && jobRow.status !== "done" && (jobRow.lastError ?? "").includes("capture pipeline disabled");
    // re-enable → fresh capture re-enqueues fresh work; the emptied probe
    // folder gets an honest no-op summary from a fresh job
    await put("/api/settings", { key: "capture.enabled", value: "true" });
    const reCapture = await post("/api/capture", { text: `LLM Wiki capture pipeline re-enabled — fresh work follows` });
    if (reCapture.json?.note?.id) createdNoteIds.push(reCapture.json.note.id);
    const job2 = await post("/api/jobs", {
      action: "enqueue",
      kind: "COMPRESS_FOLDER",
      payload: { folderId },
      dedupKey: `rollback-probe2-${folderId}-${stamp}`,
    });
    if (job2.json?.job?.id) jobScaffoldIds.push(job2.json.job.id);
    await post("/api/jobs", { action: "drain", max: 20 });
    let emptySummary = null;
    for (let i = 0; i < 40; i++) {
      emptySummary = await db.setting.findUnique({ where: { key: `folder.summary:${folderId}` } });
      if (emptySummary) break;
      await sleep(1000);
    }
    const emptyParsed = emptySummary ? JSON.parse(emptySummary.value) : null;
    const emptyOk = emptyParsed?.noteCount === 0 && /no notes in this folder/i.test(emptyParsed?.summary ?? "");
    const reOk = reCapture.status === 200 && reCapture.json?.ok === true;
    report("13. rollback: disabled pipeline 503s, memory job fails VISIBLY, re-enable recovers", gatedOk && visibleFail && reOk && emptyOk,
      `gate=${gated.status}/${gated.json?.error}, job-visible-fail=${visibleFail} ("${(jobRow?.lastError ?? "").slice(0, 40)}…"), re-capture=${reOk}, empty-folder-summary=${emptyOk}`);
  }

  // ---- 14. delete eviction (secrets die with the note; actions/revisions survive)
  {
    const beforeEntries = await db.redactionEntry.count({ where: { noteId: foldNoteId } });
    const actionCount = errorNoteId ? await db.action.count({ where: { noteId: errorNoteId } }) : 0;
    if (foldNoteId) await deleteNote(foldNoteId);
    if (errorNoteId) await deleteNote(errorNoteId);
    const entriesAfter = await db.redactionEntry.count({ where: { noteId: foldNoteId } });
    const actionsAfter = errorNoteId ? await db.action.count({ where: { noteId: errorNoteId } }) : 0;
    const revisions = await db.noteRevision.count({ where: { noteId: errorNoteId, source: "delete" } });
    report("14. delete eviction: redaction rows die with the note; actions + revisions survive",
      beforeEntries >= 2 && entriesAfter === 0 && actionCount > 0 && actionsAfter === actionCount && revisions >= 1,
      `redaction rows ${beforeEntries}→${entriesAfter}, actions ${actionCount}→${actionsAfter} (survive), delete-revision=${revisions}`);
  }

  // ---- 15. reclassify: legacy Quick Capture spool through the gate (CLI)
  {
    // Build a legacy spool via direct DB insert — the OLD app appended through
    // saveNote before Phase 3 existed, so raw secrets could sit in the spool;
    // inserting directly simulates that pre-Phase-3 state honestly.
    const spoolTitle = `Reclassify spool ${stamp}`;
    const spoolBody = [
      `# ${spoolTitle}`,
      ``,
      `_A frictionless capture point. Quick Capture app appends here._`,
      ``,
      `## [2026-12-15T10:15:00]`,
      ``,
      `LLM Wiki note about the ingest pipeline and how compilation works`,
      ``,
      `---`,
      ``,
      `## [2026-12-16T18:30:00]`,
      ``,
      `Deploy failed; the deploy bot leaked ${SK_KEY} in its output. xyzzy plugh frobnicate ${stamp}.`,
      ``,
      `---`,
      ``,
    ].join("\n");
    const spool = await db.note.create({
      data: { title: spoolTitle, content: spoolBody, type: "markdown", tags: "", order: Date.now() },
    });
    const spoolNoteId = spool.id; // NOT createdNoteIds: pre-gate raw data, special cleanup below

    // run the committed migration CLI (no --prune: assert the receipt body too)
    const run = spawnSync("bun", ["scripts/reclassify-quick-capture.mjs", "--note", spool.id], {
      encoding: "utf8",
      cwd: ROOT,
      env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL },
    });
    const out = (run.stdout ?? "") + (run.stderr ?? "");

    // only notes the migration created (scoped by createdAt — earlier suite
    // captures are still alive here and must not be mistaken for migrants)
    const migrated = await db.note.findMany({
      where: { tags: "capture", createdAt: { gte: spool.createdAt } },
    });
    const wikiOne = migrated.find((n) => n.content.includes("compilation works"));
    const deployOne = migrated.find((n) => n.content.includes("Deploy failed"));
    const spoolAfter = await db.note.findUnique({ where: { id: spool.id } });
    const receiptOk = !!spoolAfter && spoolAfter.content.includes("migrated") && !spoolAfter.content.includes("## [");
    const wikiRouted = wikiOne ? (await api(`/api/notes/${wikiOne.id}`)).json : null;
    const wikiRoutedOk = wikiRouted?.folderId === llmWikiFolder?.id && wikiRouted?.properties?.route === "LLM-Wiki";
    const deployRedacted = deployOne ? !(await db.note.findUnique({ where: { id: deployOne.id } })).content.includes(SK_KEY) : false;
    const migrationEntries = deployOne ? await db.redactionEntry.findMany({ where: { noteId: deployOne.id, entrySource: "migration" } }) : [];
    const migrateAudit = await db.auditEvent.count({ where: { action: "capture.migrate", entityId: spool.id } });
    const cliOk = run.status === 0 && out.includes("migrated spool");
    for (const n of migrated) if (!createdNoteIds.includes(n.id)) createdNoteIds.push(n.id);
    // the spool itself is pre-gate data with a RAW secret: delete WITHOUT the
    // API's delete-snapshot (the snapshot would persist the secret into
    // NoteRevision — the one place the gate must never write it). No mirror
    // row exists (it was never exported), and no revisions exist (its content
    // never changed through any audited path).
    await db.note.delete({ where: { id: spoolNoteId } }).catch(() => undefined);
    await db.noteRevision.deleteMany({ where: { noteId: spoolNoteId } }).catch(() => undefined);
    await db.redactionEntry.deleteMany({ where: { noteId: spoolNoteId } }).catch(() => undefined);
    report("15. reclassify: legacy spool through the gate (routing + dedup + redaction metadata)", cliOk && receiptOk && wikiRoutedOk && deployRedacted && migrationEntries.length === 1 && migrateAudit === 1,
      `cli=${run.status}, receipt=${receiptOk}, routed=${wikiRouted?.properties?.route ?? "MISSING"}, secret-redacted=${deployRedacted}, migration-entries=${migrationEntries.length}, audit=${migrateAudit}`);
  }

  // ---- 16. bridge + UI wiring (static)
  {
    const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
    const bridge = read("public/apps/bridge.js");
    const pane = read("src/components/obsidian/app-pane.tsx");
    const app = read("src/components/obsidian/obsidian-app.tsx");
    const modal = read("src/components/obsidian/capture-modal.tsx");
    const banner = read("src/components/obsidian/capture-banner.tsx");
    const sidebar = read("src/components/obsidian/right-sidebar.tsx");
    const settings = read("src/components/obsidian/settings-modal.tsx");
    const palette = read("src/components/obsidian/command-palette.tsx");
    const status = read("src/components/obsidian/status-bar.tsx");
    const ribbon = read("src/components/obsidian/ribbon.tsx");
    const editor = read("src/components/obsidian/editor-pane.tsx");
    const quickApp = read("public/apps/capture/index.html");
    const bridgeOk = bridge.includes("capture: (text, title)") && bridge.includes("getCaptureInfo");
    const dispatchOk = pane.includes("case 'capture'") && pane.includes("case 'getCaptureInfo'");
    const hotkeyOk = app.includes("e.altKey") && app.includes("'capture'") && app.includes("<CaptureModal />");
    const modalOk = fs.existsSync(path.join(ROOT, "src/components/obsidian/capture-modal.tsx")) && modal.includes("Ctrl+Enter");
    const bannerOk = banner.includes("Reveal original") && banner.includes("verified") && editor.includes("<CaptureBanner");
    const sidebarOk = sidebar.includes("CaptureMemoryCard") && sidebar.includes("folderSummaries");
    const settingsOk = settings.includes("CaptureSettings") && settings.includes("redaction.patterns") && settings.includes("capture.enabled");
    const paletteOk = palette.includes("Quick capture") && palette.includes("Re-run fix extraction");
    const statusOk = status.includes("capture:");
    const ribbonOk = ribbon.includes("Quick capture");
    const quickAppOk = quickApp.includes("ObsidianShell.capture(") && !quickApp.includes("saveNote(");
    report("16. bridge + UI wiring (dialog, banner, memory card, settings, palette, status, ribbon, app)",
      bridgeOk && dispatchOk && hotkeyOk && modalOk && bannerOk && sidebarOk && settingsOk && paletteOk && statusOk && ribbonOk && quickAppOk,
      `bridge=${bridgeOk}, dispatch=${dispatchOk}, hotkey=${hotkeyOk}, banner=${bannerOk}, memory-card=${sidebarOk}, settings=${settingsOk}, palette=${paletteOk}, status=${ribbonOk && statusOk}, quick-app=${quickAppOk}`);
  }

  // ---- cleanup (restore pristine state; failures here do not void checks)
  {
    const cleanupNotes = async () => {
      for (const id of createdNoteIds) {
        try { await deleteNote(id); } catch { /* already gone */ }
      }
    };
    await cleanupNotes();
    for (const fid of createdFolderIds) {
      try {
        await db.setting.deleteMany({ where: { key: `folder.summary:${fid}` } });
      } catch { /* best effort */ }
      try { await api(`/api/folders?id=${fid}`, { method: "DELETE" }); } catch { /* best effort */ }
    }
    // the Inbox fallback folder: delete if THIS suite created it and it is now empty
    if (!inboxFolderBefore) {
      const inbox = await db.folder.findFirst({ where: { name: "Inbox" } });
      if (inbox) {
        const remaining = await db.note.count({ where: { folderId: inbox.id } });
        if (remaining === 0) {
          await db.setting.deleteMany({ where: { key: `folder.summary:${inbox.id}` } }).catch(() => undefined);
          try { await api(`/api/folders?id=${inbox.id}`, { method: "DELETE" }); } catch { /* best effort */ }
        }
      }
    }
    // scaffolding job rows from the rollback check (test fixtures, not history)
    for (const id of jobScaffoldIds) {
      try { await db.jobQueue.delete({ where: { id } }); } catch { /* best effort */ }
    }
    // settings rows this suite wrote — restore pristine
    for (const key of settingsTouched) {
      try { await db.setting.delete({ where: { key } }); } catch { /* best effort */ }
    }
    // done COMPRESS_FOLDER history rows created by this suite's captures fold
    // into the next real capture (enqueueFolderCompress prunes them) — left as
    // operational history per the Phase 0 contract.
    console.log("[cleanup] notes/folders/settings restored");
  }

  console.log(`\nphase3: ${passed} passed, ${failed} failed${failed ? " — " + failures.join("; ") : ""}`);
  process.exit(failed === 0 ? 0 : 1);
}

main()
  .catch(async (err) => {
    console.error("suite crashed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
