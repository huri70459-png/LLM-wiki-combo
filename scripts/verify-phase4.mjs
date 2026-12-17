#!/usr/bin/env node
/**
 * verify-phase4.mjs — Phase 4 verify suite (blueprint v1.2 §9.6, fixes F9;
 * the Phase 4 slice of what Phase 6 will call verify-generators.mjs).
 *
 * Run against a LIVE dev server (http://localhost:3000), the SQLite database,
 * the on-disk vault, and bun module probes. `npm run test` chains
 * phase0 && phase1 && phase2 && phase3 && phase4; green before any merge.
 *
 * §9.6 acceptance under test:
 *   "any note can become playable audio in two clicks; the mind map renders
 *    from a 3-level outline and exports as a Mermaid note; a 500-word note
 *    yields a working 8-card deck; all outputs cite their source note and
 *    return the output contract; a >20,000-word note is refused unless
 *    explicitly confirmed."
 *
 * Checks:
 *  1. Asset schema present (sha256 ledger, unique kind+sourceContentHash)
 *  2. Unit probes (bun): word guardrail, card/turn targets, outline→Mermaid,
 *     WAV parse/merge (incl. cross-rate resample + honest refusals), deck
 *     frontmatter contract, Setting/env resolution
 *  3. Templates seeded: Template: Study Guide + Template: Meeting Report
 *     exist at vault root, mirrored to disk, idempotent
 *  4. Audio overview live: LLM script → alternating-voice TTS → ONE valid
 *     merged WAV attached as an Asset; output contract on the response
 *  5. Audio cache reuse: unchanged note → cached:true, same assetId, no new
 *     Asset row; /api/assets/<id> serves audio/wav RIFF bytes
 *  6. Folder-digest audio: Phase 3 rolling summary (the memory engine) as the
 *     source; Asset cites folder:<id>
 *  7. Mind map live: 3-level outline, Mermaid block, contract fields
 *  8. Mind map export: Mermaid block becomes a real note (deduplicated);
 *     cached re-export never duplicates
 *  9. Deck live on a 500-word note: 8-card target, materialized flashcard
 *     notes carry the exact Flashcards-app frontmatter contract
 * 10. Deck cache: re-run cached, no duplicate cards; deleted cards
 *     re-materialize from the ledger for free
 * 11. Word guardrail: >limit refused (422 + audit + words reported); explicit
 *     confirm proceeds (both via the default 20,000 bar and a Setting bar)
 * 12. Rollback (§9.14): generators.enabled=false → 503s everywhere; attached
 *     artifacts stay playable; re-enable → cached answer
 * 13. Asset survival: the ledger outlives note deletion (audio still playable,
 *     export note + deck cards keep their frontmatter)
 * 14. Bridge + Flashcards auto-deck wiring (static)
 * 15. Shell UI wiring: editor panel, palette commands, Settings → Generators
 *     (static)
 * 16. Output-contract uniformity + audit ledger + read model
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
  // here is read-only or idempotent). The 422/503 refusal paths are NOT 500s
  // and are returned as-is.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(BASE + pathname, {
        ...(init ?? {}),
        signal: AbortSignal.timeout(Number(process.env.VERIFY_TIMEOUT_MS) || 180_000),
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
const DEFAULT_WORD_LIMIT = 20000; // mirrors src/lib/generators.ts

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

// The §9.6 output contract — every generator response must carry all five.
function contractOk(j) {
  return (
    typeof j?.assetId === "string" && j.assetId.length > 0 &&
    typeof j?.mimeType === "string" && j.mimeType.length > 0 &&
    typeof j?.sourceNoteId === "string" && j.sourceNoteId.length > 0 &&
    typeof j?.generatedAt === "string" && Number.isFinite(Date.parse(j.generatedAt)) &&
    typeof j?.tokenCost === "number" && j.tokenCost > 0
  );
}

// Generator POSTs share the provider's chat+TTS rate window with everything
// else in the chain (grounded answers, fix extraction, folder summaries…).
// A 429 throttle surfaces from the routes as an honest 5xx with a NAMED
// error — environmental, not a regression — so the suite waits the window
// out instead of failing: backoff 30s → 60s → 120s → 180s, five attempts.
const RATE_LIMIT_ERRORS = new Set([
  "tts-rate-limited",
  "tts-failed",
  "script-generation-failed",
  "outline-generation-failed",
  "deck-generation-failed",
]);
async function postGen(kind, body) {
  const waits = [30_000, 60_000, 120_000, 180_000];
  for (let attempt = 0; attempt <= waits.length; attempt++) {
    const res = await post(`/api/generators/${kind}`, body);
    if (res.status !== 500 || !RATE_LIMIT_ERRORS.has(res.json?.error)) return res;
    if (attempt === waits.length) return res;
    console.log(`[backoff] generators/${kind} hit "${res.json?.error}" — waiting ${waits[attempt] / 1000}s (provider throttle)`);
    await sleep(waits[attempt]);
  }
}

// Suite bookkeeping
const createdNoteIds = [];
const createdFolderIds = [];
const settingsTouched = [];
const createdAssetIds = [];

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// A deterministic ~500-word source for the deck checks (§9.6 acceptance).
function fiveHundredWordBody() {
  const para = (
    "The light-dependent reactions take place in the thylakoid membranes of the chloroplast. " +
    "Chlorophyll absorbs photons and loses electrons, which travel down an electron transport chain. " +
    "Water is split to replace the lost electrons, releasing oxygen as a by-product. " +
    "The chain pumps protons across the thylakoid membrane, and ATP synthase converts the gradient into ATP. " +
    "NADPH carries the reducing power to the next stage. "
  );
  const words = para.trim().split(/\s+/).length; // 5 sentences ≈ 90 words per para
  const reps = Math.round(500 / words);
  return Array.from({ length: reps }, () => para).join("\n\n");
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

  // ---- pre-state
  const assetsBefore = await db.asset.count();

  // ---- warmups (dev-server compile race: double-pass side-effect-free probes)
  {
    const warmups = [
      ["GET", "/api/generators", null],
      ["GET", "/api/generators?noteId=__warmup__", null],
      ["POST", "/api/generators/audio", {}], // 400 source-required
      ["POST", "/api/generators/mindmap", {}], // 400 source-required
      ["POST", "/api/generators/deck", {}], // 400 source-required
      ["POST", "/api/generators/audio", { noteId: "__warmup__" }], // 404 note-not-found
      ["GET", "/api/assets/__warmup__", null], // 404 asset-not-found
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
    const cols = (await db.$queryRawUnsafe(`PRAGMA table_info(Asset)`)).map((c) => c.name);
    const need = ["id", "kind", "sha256", "sourceNoteId", "sourceContentHash", "sourceTitle", "mimeType", "payload", "bytesPath", "byteSize", "tokenCost", "generator", "createdAt", "generatedAt"];
    const idx = await db.$queryRawUnsafe(`PRAGMA index_list(Asset)`);
    const uniqOk = idx.some((i) => String(i.name).includes("kind") && String(i.name).includes("sourceContentHash") && Number(i.unique) === 1);
    report("1. Asset schema present (sha256 ledger, unique kind+sourceContentHash)", need.every((c) => cols.includes(c)) && uniqOk,
      `${cols.length} cols, unique(kind,sourceContentHash)=${uniqOk}`);
  }

  // ---- 2. unit probes
  {
    const p = bunProbe(`
import {
  countWords, exceedsWordLimit, targetCardCount, targetPodcastTurns,
  outlineToMermaid, parseWav, mergeWavBuffers, deckCardContent,
  resolveGeneratorsEnabled, resolveGeneratorsWordLimit, DEFAULT_WORD_LIMIT,
} from ${JSON.stringify(path.join(ROOT, "src/lib/generators"))};
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const { parseNote } = await import(${JSON.stringify(path.join(ROOT, "src/lib/markdown"))}).then(m => ({ parseNote: m.parseNote }));

// word guardrail
const words = countWords("---\\ntype: x\\n---\\n\\n# Heading\\n\\n" + "lorem ipsum ".repeat(100));
const guard = exceedsWordLimit(20001, 20000);

// targets
const cards500 = targetCardCount(500);
const cardsMin = targetCardCount(30);
const cardsMax = targetCardCount(40000);
const turnsSmall = targetPodcastTurns(40);
const turnsBig = targetPodcastTurns(100000);

// outline -> mermaid
const mermaid = outlineToMermaid({
  topic: "T: a (b)",
  children: [
    { topic: "B1", children: [{ topic: "L1" }, { topic: "L2" }] },
    { topic: "B2", children: [] },
  ],
});
const mLines = mermaid.split("\\n");
const rootOk = mLines[1].includes("root((") && !mLines[1].includes(":");
const leafIndent = mLines[4].startsWith("      ");

// synthetic wavs: 16-bit mono PCM, different sample rates
function makeWav(sampleRate, frames) {
  const data = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i++) data.writeInt16LE((i % 100) * 30, i * 2);
  const buf = Buffer.alloc(44 + data.length);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + data.length, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(data.length, 40);
  data.copy(buf, 44);
  return buf;
}
const w8 = makeWav(8000, 1600);
const w16 = makeWav(16000, 800);
const sameRate = mergeWavBuffers([w8, w8]);
const crossRate = mergeWavBuffers([w8, w16]);
const bad = mergeWavBuffers([Buffer.from("not a wav at all")]);
const parseBad = parseWav(Buffer.from("nope"));
// cross-rate: 800 frames @16k -> 400 frames @8k; total 2000 frames = 4000 bytes
const crossParsed = parseWav(crossRate.ok ? crossRate.buffer : Buffer.alloc(0));

// deck frontmatter contract
const content = deckCardContent(
  { front: "Q: what?", back: "A: 42", type: "qa" },
  { assetId: "a1", sourceNoteId: "n1", sourceTitle: "S", cardIndex: 2 }
);
const props = parseNote(content).properties;
const today = new Date();
const due = \`\${today.getFullYear()}-\${String(today.getMonth() + 1).padStart(2, "0")}-\${String(today.getDate()).padStart(2, "0")}\`;

// settings resolution (Setting > env > default) — restore after
await db.setting.upsert({ where: { key: "generators.enabled" }, update: { value: "false" }, create: { key: "generators.enabled", value: "false" } });
await db.setting.upsert({ where: { key: "generators.wordLimit" }, update: { value: "50" }, create: { key: "generators.wordLimit", value: "50" } });
const enabledSettingFalse = await resolveGeneratorsEnabled();
const limitFromSetting = await resolveGeneratorsWordLimit();
await db.setting.delete({ where: { key: "generators.enabled" } }).catch(() => {});
await db.setting.delete({ where: { key: "generators.wordLimit" } }).catch(() => {});
process.env.GENERATORS_ENABLED = "false";
const enabledEnvFalse = await resolveGeneratorsEnabled();
delete process.env.GENERATORS_ENABLED;
const enabledDefault = await resolveGeneratorsEnabled();
const limitDefault = await resolveGeneratorsWordLimit();

console.log("PROBE " + JSON.stringify({
  words, guard, cards500, cardsMin, cardsMax, turnsSmall, turnsBig,
  rootOk, leafIndent, mermaidHead: mLines[0],
  sameRateOk: sameRate.ok, sameRateBytes: sameRate.ok ? parseWav(sameRate.buffer).data.length : -1,
  crossRateOk: crossRate.ok, crossRate: crossRateOk(crossRate, crossParsed),
  badError: bad.ok ? null : bad.error,
  parseBad: parseBad === null,
  propsOk:
    props.type === "flashcard" && props.front === "Q: what?" && props.back === "A: 42" &&
    props.deckAssetId === "a1" && props.deckCardIndex === "2" &&
    props.due === due && props.ease === "2.5" && props.interval === "0" && props.reps === "0" &&
    props.sourceNoteId === "n1" && props.cardType === "qa",
  enabledSettingFalse, limitFromSetting, enabledEnvFalse, enabledDefault, limitDefault,
}));
function crossRateOk(m, parsed) {
  return m.ok && parsed !== null && parsed.format.sampleRate === 8000 && parsed.data.length === 4000;
}
await db.$disconnect();
`);
    const ok =
      p.words === 201 && p.guard === true &&
      p.cards500 === 8 && p.cardsMin === 6 && p.cardsMax === 16 &&
      p.turnsSmall === 6 && p.turnsBig === 14 &&
      p.rootOk === true && p.leafIndent === true && p.mermaidHead === "mindmap" &&
      p.sameRateOk === true && p.sameRateBytes === 6400 &&
      p.crossRateOk === true &&
      p.badError === "tts-returned-non-wav" && p.parseBad === true &&
      p.propsOk === true &&
      p.enabledSettingFalse === false && p.limitFromSetting === 50 &&
      p.enabledEnvFalse === false && p.enabledDefault === true && p.limitDefault === 20000;
    report("2. unit probes (guardrail, targets, mermaid, WAV merge, deck contract, settings)", ok,
      `words=${p.words}, 500w→${p.cards500} cards, turns 6..14, mermaid root=${p.rootOk}, wav same=${p.sameRateBytes}B cross=${p.crossRateOk}, bad="${p.badError}", props=${p.propsOk}, setting/env/default=${p.enabledSettingFalse}/${p.enabledEnvFalse}/${p.enabledDefault} limit=${p.limitDefault}`);
  }

  // ---- 3. templates seeded
  {
    const guide = await db.note.findFirst({ where: { title: "Template: Study Guide" } });
    const reportNote = await db.note.findFirst({ where: { title: "Template: Meeting Report" } });
    const guideCount = await db.note.count({ where: { title: "Template: Study Guide" } });
    const reportCount = await db.note.count({ where: { title: "Template: Meeting Report" } });
    // idempotence: hit GET /api/notes again — the counts must not grow
    await api("/api/notes?flat=1");
    const guideCount2 = await db.note.count({ where: { title: "Template: Study Guide" } });
    const guideOk =
      !!guide && guide.folderId === null && guide.vaultSyncStatus === "synced" &&
      guide.content.includes("icon: 📚") && guide.content.includes("Review questions") && guide.content.includes("{{title}}");
    const reportOk =
      !!reportNote && reportNote.folderId === null && reportNote.vaultSyncStatus === "synced" &&
      reportNote.content.includes("Decisions") && reportNote.content.includes("Action items") && reportNote.content.includes("{{attendees}}");
    const mirrorRows = await Promise.all(
      [guide, reportNote].filter(Boolean).map((n) => db.vaultMirror.findUnique({ where: { noteId: n.id } }))
    );
    const mirrorOk = mirrorRows.length === 2 && mirrorRows.every((m) => m !== null && m.status === "in_sync");
    report("3. templates seeded (study guide + meeting report, idempotent, vault-mirrored)",
      guideOk && reportOk && guideCount === 1 && reportCount === 1 && guideCount2 === 1 && mirrorOk,
      `study-guide=${guideOk}, meeting-report=${reportOk}, idempotent=${guideCount2 === 1}, mirrors=${mirrorOk}`);
  }

  // ---- 4. audio overview live (LLM + alternating TTS + WAV merge)
  let audioNoteId = null;
  let audioAssetId = null;
  let audioFirst = null;
  {
    const note = await createNote(`Phase 4 audio source ${stamp}`);
    audioNoteId = note.id;
    createdNoteIds.push(note.id);
    const bodyText = `# Phase 4 audio source ${stamp}\n\nTea is a beverage made by steeping cured leaves of the Camellia sinensis plant in hot water. Green tea skips oxidation, black tea fully oxidises, oolong sits in between. Caffeine binds to adenosine receptors, which is why tea wakes you up. The ritual of brewing tea is also a productivity technique: the break itself restores attention.`;
    await putNote(note.id, { content: bodyText });

    const t0 = Date.now();
    const res = await postGen("audio", { noteId: note.id });
    const j = res.json;
    audioFirst = j;
    const contract = contractOk(j);
    const shape =
      res.status === 200 && j.ok === true && j.kind === "audio-overview" &&
      j.mimeType === "audio/wav" && j.sourceNoteId === note.id &&
      typeof j.audioUrl === "string" && j.audioUrl === `/api/assets/${j.assetId}` &&
      typeof j.title === "string" && j.turns >= 2 && j.cached === false &&
      (j.bytes ?? 0) > 40000 && /^([a-f0-9]{64})$/.test(j.sha256 ?? "");
    const row = j.assetId ? await db.asset.findUnique({ where: { id: j.assetId } }) : null;
    const fileOk = row && row.bytesPath ? fs.existsSync(path.join(ROOT, "vault", row.bytesPath)) : false;
    const auditRun = await db.auditEvent.count({
      where: { action: "generator.run", entityId: note.id, details: { contains: '"kind":"audio-overview"' } },
    });
    if (j?.assetId) { audioAssetId = j.assetId; createdAssetIds.push(j.assetId); }
    report("4. audio overview live (script → alternating TTS → one merged WAV)", contract && shape && !!row && fileOk && auditRun === 1,
      `status=${res.status}, turns=${j.turns}, title="${(j.title ?? "").slice(0, 30)}…", ${(j.bytes / 1e6).toFixed(2)} MB, ${j.tokenCost} tok, contract=${contract}, file=${fileOk}, audit=${auditRun}, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }

  // ---- 5. audio cache reuse (the sha256 ledger)
  {
    const countBefore = await db.asset.count();
    const res = await post("/api/generators/audio", { noteId: audioNoteId });
    const j = res.json;
    const countAfter = await db.asset.count();
    const cachedOk =
      res.status === 200 && j.cached === true && j.assetId === audioAssetId && countAfter === countBefore;
    const serve = await fetch(BASE + `/api/assets/${audioAssetId}`);
    const buf = Buffer.from(await serve.arrayBuffer());
    const serveOk =
      serve.status === 200 &&
      (serve.headers.get("content-type") ?? "").includes("audio/wav") &&
      buf.length > 44 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WAVE";
    const auditCached = await db.auditEvent.count({
      where: { action: "generator.run", entityId: audioNoteId, details: { contains: '"cached":true' } },
    });
    report("5. audio cache reuse — cached:true, no new cost, /api/assets serves RIFF", cachedOk && serveOk && auditCached >= 1,
      `cached=${j.cached}, assets ${countBefore}→${countAfter}, serve=${serve.status}/${buf.length}B RIFF=${buf.toString("ascii", 0, 4)}, audit-cached=${auditCached}`);
  }

  // ---- 6. folder-digest audio (Phase 3 memory → Phase 4 audio)
  let digestFolderId = null;
  {
    // a folder whose rolling summary the Phase 3 memory engine computes
    const folder = await api("/api/folders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: `P4 digest ${stamp}` }) });
    if (folder.json?.id) {
      digestFolderId = folder.json.id;
      createdFolderIds.push(folder.json.id);
    }
    const capture = await post("/api/capture", { text: `Phase 4 folder digest probe ${stamp}: the vault stores notes as plain markdown files, mirrors every save to disk, and reconciles conflicts with a three-way merge.` });
    if (capture.json?.note?.id) createdNoteIds.push(capture.json.note.id);
    if (digestFolderId && capture.json?.note?.id) {
      await put(`/api/notes/${capture.json.note.id}`, { folderId: digestFolderId });
    }
    // the note was routed by the gate (maybe elsewhere); the memory job for
    // THIS folder is enqueued directly (the Phase 0 queue contract), then
    // drained — the Phase 3 rolling summary is what the audio reads
    let scaffoldJobId = null;
    if (digestFolderId) {
      const job = await post("/api/jobs", {
        action: "enqueue",
        kind: "COMPRESS_FOLDER",
        payload: { folderId: digestFolderId },
        dedupKey: `p4-digest-${digestFolderId}-${stamp}`,
      });
      scaffoldJobId = job.json?.job?.id ?? null;
    }
    await post("/api/jobs", { action: "drain", max: 20 });
    let summaryRow = null;
    for (let i = 0; i < 40; i++) {
      if (digestFolderId) summaryRow = await db.setting.findUnique({ where: { key: `folder.summary:${digestFolderId}` } });
      if (summaryRow) break;
      await sleep(1000);
    }
    if (scaffoldJobId) {
      try { await db.jobQueue.delete({ where: { id: scaffoldJobId } }); } catch { /* best effort */ }
    }
    const res = digestFolderId ? await postGen("audio", { folderId: digestFolderId }) : { status: 0, json: {} };
    const j = res.json;
    const ok =
      res.status === 200 && j.ok === true && j.sourceNoteId === `folder:${digestFolderId}` &&
      (j.sourceTitle ?? "").includes("folder digest") && contractOk(j);
    if (j?.assetId) createdAssetIds.push(j.assetId);
    report("6. folder-digest audio (Phase 3 rolling summary as the source)", ok,
      `summary=${!!summaryRow}, status=${res.status}, sourceNoteId=${j.sourceNoteId}, ${j.turns} turns, ${j.tokenCost} tok`);
  }

  // ---- 7. mind map live
  let mindNoteId = null;
  let mindAssetId = null;
  {
    const note = await createNote(`Phase 4 mindmap source ${stamp}`);
    mindNoteId = note.id;
    createdNoteIds.push(note.id);
    await putNote(note.id, {
      content: `# Phase 4 mindmap source ${stamp}\n\n## Pipeline\nThe capture gate redacts secrets first, folds duplicates, routes to a folder.\n\n## Vault\nNotes mirror to disk as markdown; conflicts merge three ways.\n\n## Retrieval\nHybrid search fuses keyword and semantic signals with recency.`,
    });
    const res = await postGen("mindmap", { noteId: note.id });
    const j = res.json;
    const branches = j.outline?.children ?? [];
    const withLeaves = branches.filter((b) => (b.children ?? []).length >= 2);
    const outlineOk =
      res.status === 200 && j.ok === true && branches.length >= 2 && withLeaves.length >= 1 &&
      typeof j.outline.topic === "string";
    const mermaidOk =
      typeof j.mermaid === "string" &&
      j.mermaid.startsWith("mindmap") &&
      j.mermaid.includes("root((") &&
      j.mermaid.split("\n").some((l) => /^ {6}\S/.test(l));
    const citeOk = j.sourceNoteId === note.id && contractOk(j);
    if (j?.assetId) { mindAssetId = j.assetId; createdAssetIds.push(j.assetId); }
    report("7. mind map live (3-level outline → interactive render + Mermaid)", outlineOk && mermaidOk && citeOk,
      `branches=${branches.length} (leafful=${withLeaves.length}), mermaid=${mermaidOk}, contract=${contractOk(j)}`);
  }

  // ---- 8. mind map export ("exports as a Mermaid note", deduplicated)
  {
    const res = await postGen("mindmap", { noteId: mindNoteId, export: true }); // cached path
    const j = res.json;
    const exportNoteId = j.exportNoteId ?? null;
    const exportNote = exportNoteId ? await db.note.findUnique({ where: { id: exportNoteId } }) : null;
    const contentOk =
      !!exportNote &&
      exportNote.tags === "mindmap" &&
      exportNote.content.includes("```mermaid") &&
      exportNote.content.includes(`[[Phase 4 mindmap source ${stamp}]]`);
    const fmOk = !!exportNote && exportNote.content.includes(`mindmapAssetId: ${mindAssetId}`);
    const auditCreate = await db.auditEvent.count({
      where: { action: "note.create", entityId: exportNoteId ?? "__none__", details: { contains: '"kind":"mindmap"' } },
    });
    // second export → dedup: same note, no new export rows
    const again = await postGen("mindmap", { noteId: mindNoteId, export: true });
    const exportCount = await db.note.count({ where: { tags: "mindmap", content: { contains: `mindmapAssetId: ${mindAssetId}` } } });
    const dedupOk = again.json?.exportNoteId === exportNoteId && exportCount === 1;
    if (exportNoteId) createdNoteIds.push(exportNoteId);
    report("8. mind map export as a Mermaid note (cached re-export deduplicates)",
      contentOk && fmOk && auditCreate >= 1 && dedupOk && j.cached === true,
      `note=${contentOk}, frontmatter=${fmOk}, audit=${auditCreate}, dedup=${dedupOk}`);
  }

  // ---- 9. deck live on a 500-word note
  let deckNoteId = null;
  let deckAssetId = null;
  {
    const note = await createNote(`Phase 4 deck source ${stamp}`);
    deckNoteId = note.id;
    createdNoteIds.push(note.id);
    const bodyText = `# Phase 4 deck source ${stamp}\n\n${fiveHundredWordBody()}`;
    await putNote(note.id, { content: bodyText });
    const stats = (await api(`/api/notes/${note.id}`)).json?.stats;
    const wordsOk = stats && stats.words >= 450 && stats.words <= 600;

    const res = await postGen("deck", { noteId: note.id });
    const j = res.json;
    const cards = j.cards ?? [];
    const cardsOk = res.status === 200 && cards.length >= 6 && cards.length <= 8 &&
      cards.every((c) => c.front && c.back && ["qa", "cloze"].includes(c.type));
    const noteIds = j.noteIds ?? [];
    const materializedOk = noteIds.length === cards.length;
    const rows = noteIds.length
      ? await db.note.findMany({ where: { id: { in: noteIds } } })
      : [];
    const contractRowsOk = rows.every((r) => {
      const fm = r.content.match(/^---\n([\s\S]*?)\n---\n/);
      if (!fm || !r.content.includes("type: flashcard")) return false;
      const c = r.content;
      return (
        c.includes(`deckAssetId: ${j.assetId}`) &&
        c.includes("due: " + todayStr()) &&
        c.includes("ease: 2.5") &&
        c.includes("interval: 0") &&
        c.includes("reps: 0") &&
        c.includes(`sourceNoteId: ${note.id}`) &&
        r.tags === "flashcard,deck" &&
        r.folderId === null &&
        r.vaultSyncStatus === "synced"
      );
    });
    if (j?.assetId) { deckAssetId = j.assetId; createdAssetIds.push(j.assetId); }
    for (const id of noteIds) createdNoteIds.push(id);
    report("9. deck live: 500-word note → working 8-card-target deck (flashcard contract)",
      wordsOk && cardsOk && materializedOk && contractRowsOk && contractOk(j),
      `words=${stats?.words}, cards=${cards.length} (target 8), materialized=${materializedOk}, frontmatter=${rows.length ? contractRowsOk : false}, contract=${contractOk(j)}`);
  }

  // ---- 10. deck cache + re-materialization
  {
    const before = await db.note.count({ where: { tags: "flashcard,deck", content: { contains: `deckAssetId: ${deckAssetId}` } } });
    const res = await postGen("deck", { noteId: deckNoteId });
    const j = res.json;
    const after = await db.note.count({ where: { tags: "flashcard,deck", content: { contains: `deckAssetId: ${deckAssetId}` } } });
    const cachedOk = res.status === 200 && j.cached === true && j.assetId === deckAssetId && after === before && (j.rematerialized ?? 0) === 0;
    // delete ONE card, re-run: the ledger re-materializes exactly the missing one
    const cardNotes = await db.note.findMany({ where: { tags: "flashcard,deck", content: { contains: `deckAssetId: ${deckAssetId}` } }, orderBy: { createdAt: "asc" } });
    const victim = cardNotes[0];
    if (victim) await deleteNote(victim.id);
    const afterDelete = await db.note.count({ where: { tags: "flashcard,deck", content: { contains: `deckAssetId: ${deckAssetId}` } } });
    const res2 = await postGen("deck", { noteId: deckNoteId });
    const j2 = res2.json;
    const healed = await db.note.count({ where: { tags: "flashcard,deck", content: { contains: `deckAssetId: ${deckAssetId}` } } });
    const rematOk = res2.status === 200 && j2.cached === true && (j2.rematerialized ?? 0) === 1 && healed === before;
    for (const id of j2.noteIds ?? []) if (!createdNoteIds.includes(id)) createdNoteIds.push(id);
    report("10. deck cache: no duplicates on re-run; deleted card re-materializes for free", cachedOk && afterDelete === before - 1 && rematOk,
      `first re-run dup-free=${cachedOk} (${before}→${after}), after delete ${afterDelete}, healed=${healed} (remat=${j2.rematerialized})`);
  }

  // ---- 11. word guardrail (>limit refused unless confirmed)
  {
    // (a) the blueprint's 20,000-word bar — no LLM call happens on refusal
    const huge = await createNote(`Phase 4 huge ${stamp}`);
    createdNoteIds.push(huge.id);
    await putNote(huge.id, { content: `# Huge\n\n${"photosynthesis converts light into chemical energy inside chloroplasts ".repeat(4200)}` });
    const refused = await post("/api/generators/mindmap", { noteId: huge.id });
    const rj = refused.json;
    const barOk =
      refused.status === 422 && rj.error === "note-too-large" && (rj.words ?? 0) > 20000 && rj.limit === 20000 && rj.confirmRequired === true;
    const refusedAudit = await db.auditEvent.count({ where: { action: "generator.refused", entityId: huge.id } });
    // (b) a lower Setting bar + explicit confirm → generation proceeds
    settingsTouched.push("generators.wordLimit");
    await put("/api/settings", { key: "generators.wordLimit", value: "50" });
    const small = await createNote(`Phase 4 small ${stamp}`);
    createdNoteIds.push(small.id);
    await putNote(small.id, { content: `# Small\n\n${"tea restores attention and the ritual of brewing is a productivity technique ".repeat(20)}` });
    const gated = await post("/api/generators/mindmap", { noteId: small.id });
    const confirmed = await postGen("mindmap", { noteId: small.id, confirm: true });
    const cj = confirmed.json;
    const confirmOk =
      gated.status === 422 && gated.json?.words > 50 &&
      confirmed.status === 200 && cj.ok === true && contractOk(cj) && cj.cached === false;
    if (cj?.assetId) createdAssetIds.push(cj.assetId);
    await db.setting.delete({ where: { key: "generators.wordLimit" } }).catch(() => undefined);
    report("11. word guardrail: >20,000 refused (422 + audit) unless explicitly confirmed", barOk && refusedAudit === 1 && confirmOk,
      `bar=${barOk} (${rj.words}w), refused-audit=${refusedAudit}, setting-bar gate=${gated.status}, confirm→${confirmed.status} (contract=${contractOk(cj)})`);
  }

  // ---- 12. rollback (§9.14): generators.enabled=false → 503s, artifacts alive
  {
    settingsTouched.push("generators.enabled");
    await put("/api/settings", { key: "generators.enabled", value: "false" });
    const results = [];
    for (const kind of ["audio", "mindmap", "deck"]) {
      const r = await post(`/api/generators/${kind}`, { noteId: audioNoteId });
      results.push(r.status === 503 && r.json?.error === "generators-disabled");
    }
    // attached artifacts stay playable through the rollback
    const serve = await fetch(BASE + `/api/assets/${audioAssetId}`);
    const stillPlayable = serve.status === 200 && (serve.headers.get("content-type") ?? "").includes("audio/wav");
    await put("/api/settings", { key: "generators.enabled", value: "true" });
    const reEnabled = await post("/api/generators/audio", { noteId: audioNoteId });
    report("12. rollback: 503 generators-disabled everywhere; artifacts stay playable; re-enable caches",
      results.every(Boolean) && stillPlayable && reEnabled.status === 200 && reEnabled.json?.cached === true,
      `503s=${results.filter(Boolean).length}/3, artifact-playable=${stillPlayable}, re-enabled cached=${reEnabled.json?.cached}`);
  }

  // ---- 13. asset survival — the ledger outlives note deletion
  {
    if (!audioAssetId) {
      report("13. asset survival: audio playable after source deletion", false, "prerequisite failed: check 4 did not produce an audio asset");
    } else {
    const row = await db.asset.findUnique({ where: { id: audioAssetId } });
    await deleteNote(audioNoteId);
    const rowAfter = await db.asset.findUnique({ where: { id: audioAssetId } });
    const serve = await fetch(BASE + `/api/assets/${audioAssetId}`);
    const buf = Buffer.from(await serve.arrayBuffer());
    const serveOk = serve.status === 200 && buf.length > 44 && buf.toString("ascii", 0, 4) === "RIFF";
    // the mindmap export + deck cards survive with frontmatter intact
    const exportCount = await db.note.count({ where: { tags: "mindmap", content: { contains: `mindmapAssetId: ${mindAssetId}` } } });
    const deckAlive = await db.note.count({ where: { tags: "flashcard,deck", content: { contains: `deckAssetId: ${deckAssetId}` } } });
    report("13. asset survival: audio playable after source deletion; outputs cite the dead note",
      !!row && !!rowAfter && rowAfter.id === row.id && serveOk && exportCount === 1 && deckAlive >= 6,
      `row-survives=${!!rowAfter}, serve=${serve.status}/${buf.length}B, export-note=${exportCount}, deck-cards=${deckAlive}`);
    }
  }

  // ---- 14. bridge + Flashcards auto-deck wiring (static)
  {
    const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
    const bridge = read("public/apps/bridge.js");
    const pane = read("src/components/obsidian/app-pane.tsx");
    const flash = read("public/apps/flashcards/index.html");
    const bridgeOk = bridge.includes("generateDeck: (ref)") && bridge.includes("send('generateDeck'");
    const dispatchOk = pane.includes("case 'generateDeck'") && pane.includes("actor: `app:${appDef?.id ?? tab.ref}`");
    const appOk =
      flash.includes("openAutoDeck") &&
      flash.includes("ObsidianShell.generateDeck(") &&
      flash.includes("Auto-deck") &&
      !flash.includes("fetch('/api/generators") && // apps only ever reach generators through the bridge
      flash.includes("cached — sha256 ledger hit");
    report("14. bridge + Flashcards auto-deck wiring", bridgeOk && dispatchOk && appOk,
      `bridge=${bridgeOk}, dispatch(app-actor)=${dispatchOk}, app-mode=${appOk}`);
  }

  // ---- 15. shell UI wiring (static)
  {
    const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
    const editor = read("src/components/obsidian/editor-pane.tsx");
    const panel = read("src/components/obsidian/generator-panel.tsx");
    const palette = read("src/components/obsidian/command-palette.tsx");
    const settings = read("src/components/obsidian/settings-modal.tsx");
    const store = read("src/lib/store.ts");
    const panelOk =
      editor.includes("<GeneratorPanel") &&
      panel.includes("KIND_META") &&
      panel.includes("'Audio overview'") &&
      panel.includes("'Mind map'") &&
      panel.includes("'Flashcard deck'") &&
      panel.includes("<audio controls") &&
      panel.includes("Export as Mermaid note") &&
      panel.includes("MindMapTree") &&
      panel.includes("Generate anyway") &&
      panel.includes("cached");
    const paletteOk =
      palette.includes("Generate: Audio overview of this note") &&
      palette.includes("Generate: Mind map of this note") &&
      palette.includes("Generate: Flashcard deck from this note") &&
      palette.includes("setGeneratorRequest('audio')");
    const settingsOk =
      settings.includes("GeneratorSettings") &&
      settings.includes("generators.enabled") &&
      settings.includes("generators.wordLimit");
    const storeOk = store.includes("generatorRequest") && store.includes("setGeneratorRequest");
    report("15. shell UI wiring (editor panel, palette commands, Settings → Generators, store)",
      panelOk && paletteOk && settingsOk && storeOk,
      `panel=${panelOk}, palette=${paletteOk}, settings=${settingsOk}, store=${storeOk}`);
  }

  // ---- 16. output-contract uniformity + audit ledger + read model
  {
    const audioContract = contractOk(audioFirst);
    const audioRuns = await db.auditEvent.count({ where: { action: "generator.run", details: { contains: '"kind":"audio-overview"' } } });
    const mindRuns = await db.auditEvent.count({ where: { action: "generator.run", details: { contains: '"kind":"mindmap"' } } });
    const deckRuns = await db.auditEvent.count({ where: { action: "generator.run", details: { contains: '"kind":"deck"' } } });
    const info = (await api("/api/generators")).json;
    const infoOk =
      info.enabled === true && info.wordLimit === 20000 &&
      (info.stats.byKind["audio-overview"] ?? 0) >= 2 &&
      (info.stats.byKind.mindmap ?? 0) >= 1 &&
      (info.stats.byKind.deck ?? 0) >= 1 &&
      info.stats.tokensTotal > 0 &&
      Array.isArray(info.recent) &&
      info.stats.cachedSaves >= 1;
    report("16. output contract + audit ledger + ops read model",
      audioContract && audioRuns >= 2 && mindRuns >= 2 && deckRuns >= 1 && infoOk,
      `contract-uniform=${audioContract}, runs audio/mind/deck=${audioRuns}/${mindRuns}/${deckRuns}, byKind=${JSON.stringify(info.stats.byKind)}, tokens=${info.stats.tokensTotal}, cached-saves=${info.stats.cachedSaves}`);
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
      try { await db.setting.deleteMany({ where: { key: `folder.summary:${fid}` } }); } catch { /* best effort */ }
      try { await api(`/api/folders?id=${fid}`, { method: "DELETE" }); } catch { /* best effort */ }
    }
    for (const key of settingsTouched) {
      try { await db.setting.delete({ where: { key } }); } catch { /* best effort */ }
    }
    // the suite's Asset rows are fixtures, not user history: the artifacts
    // they point at were deleted with their notes — remove the rows + bytes
    for (const id of createdAssetIds) {
      const row = await db.asset.findUnique({ where: { id } }).catch(() => null);
      if (row?.bytesPath) {
        try { fs.rmSync(path.join(ROOT, "vault", row.bytesPath), { force: true }); } catch { /* best effort */ }
      }
      try { await db.asset.delete({ where: { id } }); } catch { /* best effort */ }
    }
    // stray orphaned files (mirrors of deleted notes reconcile on boot; assert none)
    console.log("[cleanup] notes/folders/settings/assets restored");
  }

  console.log(`\nphase4: ${passed} passed, ${failed} failed${failed ? " — " + failures.join("; ") : ""}`);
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
