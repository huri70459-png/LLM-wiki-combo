#!/usr/bin/env node
/**
 * seed-initial-revisions.mjs — Phase 0 bootstrap migration (blueprint v1.2 §9.2/§9.11).
 *
 * Writes a synthetic "migration" revision for every existing note that does not
 * have one yet, so the revision chain (and the audit trail) is continuous from
 * day one. Idempotent: reruns skip notes that already carry a migration
 * revision. Ends by appending one revision.bootstrap audit event.
 *
 * Run:  node scripts/seed-initial-revisions.mjs   (or: bun scripts/seed-initial-revisions.mjs)
 */

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// ---- load DATABASE_URL from .env (works under plain node; bun loads .env itself)
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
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

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set (.env missing?)");
  process.exit(1);
}

const { PrismaClient } = await import("@prisma/client");
const db = new PrismaClient();

const sha256 = (s) => createHash("sha256").update(s, "utf8").digest("hex");

async function main() {
  const notes = await db.note.findMany({ select: { id: true, title: true, content: true } });
  let created = 0;
  let skipped = 0;

  for (const note of notes) {
    const existing = await db.noteRevision.findFirst({
      where: { noteId: note.id, source: "migration" },
      select: { id: true },
    });
    if (existing) {
      skipped++;
      continue;
    }
    await db.noteRevision.create({
      data: {
        noteId: note.id,
        title: note.title.slice(0, 500),
        content: note.content.slice(0, 500_000),
        contentHash: sha256(note.content),
        source: "migration",
      },
    });
    created++;
  }

  await db.auditEvent.create({
    data: {
      actor: "system",
      action: "revision.bootstrap",
      entityType: "audit",
      entityId: null,
      status: "ok",
      details: JSON.stringify({
        totalNotes: notes.length,
        revisionsCreated: created,
        revisionsSkipped: skipped,
        ranAt: new Date().toISOString(),
      }).slice(0, 8000),
    },
  });

  console.log(
    `[bootstrap] notes=${notes.length} migration-revisions-created=${created} skipped(already-had-one)=${skipped}`
  );
}

main()
  .catch((err) => {
    console.error("[bootstrap] failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
