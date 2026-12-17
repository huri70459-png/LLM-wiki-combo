#!/usr/bin/env bun
/**
 * reclassify-quick-capture.mjs — Phase 3 (blueprint v1.2 §9.11 item 3):
 * re-classify the legacy Quick Capture spool through the new capture gate, so
 * old captures gain routing, dedup and redaction metadata.
 *
 * The legacy Quick Capture app (pre-Phase 3) appended entries into a single
 * note titled "Inbox", formatted as:
 *
 *     ## [<local timestamp>]
 *
 *     <text>
 *
 *     ---
 *
 * This script:
 *   1. finds the spool note (--note <title|id> overrides; default: the note
 *      titled "Inbox" that parses into legacy entries),
 *   2. parses every legacy entry,
 *   3. pushes each entry through captureText() — THE gate, exactly like a live
 *      capture: redact first (secrets replaced before the row exists,
 *      originals into the access-controlled RedactionEntry table with
 *      entrySource='migration'), fold exact duplicates, route with a
 *      confidence value (Inbox fallback), stamp capture metadata in
 *      frontmatter, mirror to the vault (Phase 1), audit, and enqueue the
 *      COMPRESS_FOLDER memory job,
 *   4. replaces the spool body with a migration receipt (--prune instead:
 *      deletes the spool note and propagates the delete to the vault mirror).
 *
 * Historical timestamps are preserved via capturedAt, so migrated notes keep
 * their original capture times. Entries are processed oldest-first.
 *
 * Usage:
 *   bun scripts/reclassify-quick-capture.mjs [--dry-run] [--prune] [--note <title|id>]
 *
 * Exit code 0 = migration ok (even if there was nothing to migrate), 1 = error.
 * Exported for scripts/verify-phase3.mjs: reclassifyQuickCapture({ prune, noteRef, dryRun }).
 */

import { db } from "../src/lib/db";
import { captureText } from "../src/lib/capture";
import { recordAudit } from "../src/lib/audit";
import { removeNoteFromVault } from "../src/lib/vault";

// The legacy app's entry format (see the pre-Phase 3 public/apps/capture).
const LEGACY_ENTRY_RE = /## \[([^\]]+)\]\n\n([\s\S]*?)(?=\n---|\n## \[|$)/g;

/** Parse the legacy spool into { at, text } entries, oldest-first. */
export function parseLegacySpool(content) {
  const entries = [];
  LEGACY_ENTRY_RE.lastIndex = 0;
  let m;
  while ((m = LEGACY_ENTRY_RE.exec(content)) !== null) {
    const text = m[2].trim();
    if (!text) continue;
    entries.push({ at: m[1], text });
  }
  return entries;
}

/**
 * Run the migration.
 * @returns {Promise<{spoolId: string|null, spoolTitle: string|null, parsed: number,
 *   created: number, folded: number, occurrences: number, redacted: number,
 *   routed: Record<string, number>, fallbacks: number, failures: Array<{at: string, error: string}>,
 *   pruned: boolean, dryRun: boolean}>}
 */
export async function reclassifyQuickCapture(opts = {}) {
  const prune = !!opts.prune;
  const dryRun = !!opts.dryRun;
  const noteRef = typeof opts.noteRef === "string" ? opts.noteRef : null;

  // 1. resolve the spool note
  let spool = null;
  if (noteRef) {
    spool = (await db.note.findUnique({ where: { id: noteRef } })) ?? null;
    if (!spool) {
      const byTitle = await db.note.findMany({ where: { title: noteRef } });
      // prefer a spool-looking one (has legacy entries) over an arbitrary match
      spool =
        byTitle.find((n) => parseLegacySpool(n.content).length > 0) ??
        byTitle[0] ??
        null;
    }
  } else {
    const candidates = await db.note.findMany({ where: { title: "Inbox" }, orderBy: { updatedAt: "desc" } });
    spool = candidates.find((n) => parseLegacySpool(n.content).length > 0) ?? candidates[0] ?? null;
  }

  const out = {
    spoolId: spool?.id ?? null,
    spoolTitle: spool?.title ?? null,
    parsed: 0,
    created: 0,
    folded: 0,
    occurrences: 0,
    redacted: 0,
    routed: {},
    fallbacks: 0,
    failures: [],
    pruned: false,
    dryRun,
  };
  if (!spool) return out;

  // 2. parse legacy entries (oldest-first — timestamps are local strings, so
  //    keep the spool order which the app appended chronologically)
  const entries = parseLegacySpool(spool.content);
  out.parsed = entries.length;
  if (dryRun || entries.length === 0) return out;

  // 3. push every entry through the gate
  let totalRedacted = 0;
  for (const e of entries) {
    const capturedAt = new Date(e.at);
    try {
      const res = await captureText({
        text: e.text,
        actor: "agent",
        source: "migration",
        ...(Number.isFinite(capturedAt.getTime()) ? { capturedAt } : {}),
      });
      if (!res.ok) {
        out.failures.push({ at: e.at, error: res.error ?? "capture failed" });
        continue;
      }
      if (res.folded) out.folded++;
      else out.created++;
      out.occurrences += res.occurrences;
      totalRedacted += res.redacted;
      if (res.route) {
        const key = res.route.fallback ? `${res.route.folderName} (fallback)` : res.route.folderName;
        out.routed[key] = (out.routed[key] ?? 0) + 1;
        if (res.route.fallback) out.fallbacks++;
      }
    } catch (err) {
      out.failures.push({ at: e.at, error: err instanceof Error ? err.message : String(err) });
    }
  }
  out.redacted = totalRedacted;

  // 4. retire the spool
  const receipt =
    `# ${spool.title}\n\n` +
    `_Legacy Quick Capture spool — ${out.parsed} entries migrated through the Phase 3 capture gate on ${new Date().toISOString()} ` +
    `(${out.created} routed notes, ${out.folded} folded; see the audit trail, action capture.migrate)._\n`;
  if (prune) {
    await db.note.delete({ where: { id: spool.id } });
    // propagate to the on-disk vault mirror (Phase 1 delete contract)
    await removeNoteFromVault(spool.id).catch(() => undefined);
    out.pruned = true;
  } else {
    await db.note.update({ where: { id: spool.id }, data: { content: receipt, vaultSyncStatus: "pending" } });
  }
  await recordAudit({
    actor: "agent",
    action: "capture.migrate",
    entityType: "note",
    entityId: spool.id,
    details: {
      parsed: out.parsed,
      created: out.created,
      folded: out.folded,
      redacted: out.redacted,
      fallbacks: out.fallbacks,
      pruned: prune,
      failures: out.failures.length,
    },
  });
  return out;
}

// ---- CLI ---------------------------------------------------------------------
const isMain =
  typeof process !== "undefined" &&
  (process.argv[1] ?? "").endsWith("reclassify-quick-capture.mjs");

if (isMain) {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const prune = args.includes("--prune");
  const noteIdx = args.indexOf("--note");
  const noteRef = noteIdx >= 0 ? args[noteIdx + 1] : null;

  reclassifyQuickCapture({ dryRun, prune, noteRef })
    .then((r) => {
      if (r.dryRun) {
        const spoolName = r.spoolTitle ?? "(none)";
        console.log(`dry-run: spool "${spoolName}" parses into ${r.parsed} legacy entries`);
        process.exit(0);
      }
      if (!r.spoolId) {
        console.log("no legacy Quick Capture spool found — nothing to migrate");
        process.exit(0);
      }
      console.log(`migrated spool "${r.spoolTitle}" (${r.spoolId}):`);
      console.log(`  parsed    : ${r.parsed} legacy entries`);
      console.log(`  created   : ${r.created} routed notes`);
      console.log(`  folded    : ${r.folded} (occurrences total: ${r.occurrences})`);
      console.log(`  redacted  : ${r.redacted} secrets (originals in the access-controlled table)`);
      const routedDesc = Object.entries(r.routed).map(([k, v]) => `${k} x${v}`).join(", ");
      console.log(`  routing   : ${routedDesc || "(none)"}`);
      if (r.failures.length > 0) {
        console.log(`  failures  : ${r.failures.length}`);
        for (const f of r.failures) console.log(`    - [${f.at}] ${f.error}`);
      }
      console.log(`  spool     : ${r.pruned ? "deleted (delete propagated to the vault mirror)" : "kept, body replaced with a migration receipt"}`);
      process.exit(r.failures.length > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error("reclassify failed:", err);
      process.exit(1);
    });
}
