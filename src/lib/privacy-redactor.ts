// Obsidian Shell — Phase 3 Capture and Memory Engine (blueprint v1.2 §9.5,
// fixes F5): the privacy stage of the capture pipeline. Ported from the Brain
// OS rule "privacy is enforced as a pipeline stage, not a policy" — secret
// patterns are replaced BEFORE anything persists, at every entrypoint
// (saveNote, capture, ingest), with the redaction count stamped into the
// note's frontmatter metadata so redaction is never silent.
//
// The ORIGINAL text of every replaced secret persists exactly once, in the
// access-controlled RedactionEntry table (written by the routes after the
// note row exists). It is never mirrored to the vault, never indexed, never
// returned by a GET — only by the audited reveal action — and it is deleted
// with the note (secrets must not outlive their note).
//
// Imports use RELATIVE paths on purpose so this module also runs standalone
// (bun) inside scripts/verify-phase3.mjs probes.

import { db } from "./db";
import { recordAudit } from "./audit";
import { parseNote, serializeNote, type ParsedProperties } from "./markdown";

// ---------------------------------------------------------------------------
// patterns — defaults from the blueprint (§9.5): sk-, ghp_, AKIA, Bearer, PEM
// ---------------------------------------------------------------------------

export interface RedactionPattern {
  name: string; // human label, e.g. "OpenAI-style key"
  source: string; // regex source; compiled with the g flag
}

export const DEFAULT_REDACTION_PATTERNS: RedactionPattern[] = [
  { name: "OpenAI-style key", source: "sk-[A-Za-z0-9_-]{20,}" },
  { name: "GitHub token", source: "ghp_[A-Za-z0-9]{20,}" },
  { name: "AWS access key", source: "AKIA[0-9A-Z]{16}" },
  { name: "Bearer token", source: "Bearer\\s+[A-Za-z0-9._~+/-]{20,}=*" },
  {
    name: "PEM private key",
    source:
      "-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----[\\s\\S]*?-----END (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----",
  },
];

/** Setting row the user-editable pattern list lives in (Settings → Capture). */
export const PATTERNS_SETTING_KEY = "redaction.patterns";

/**
 * Parse the user-editable pattern config. One pattern per line, written as
 *   Name: regex
 * Invalid lines (bad regex, no separator, empty name) are skipped, never
 * thrown — a typo in Settings must not take down every save in the app.
 */
export function parsePatternsSetting(raw: string): RedactionPattern[] {
  const patterns: RedactionPattern[] = [];
  for (const line of (raw ?? "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const sep = trimmed.indexOf(":");
    if (sep < 1) continue;
    const name = trimmed.slice(0, sep).trim().slice(0, 60);
    const source = trimmed.slice(sep + 1).trim();
    if (!name || !source) continue;
    try {
      // compile once to validate; discarded — scanning recompiles per pass
      new RegExp(source, "g");
    } catch {
      continue;
    }
    patterns.push({ name, source });
  }
  return patterns;
}

/** Serialize patterns back into the editable "Name: regex" line format. */
export function serializePatternsSetting(patterns: RedactionPattern[]): string {
  return patterns.map((p) => `${p.name}: ${p.source}`).join("\n");
}

/**
 * Resolve the active pattern list: the Setting row if it parses into at
 * least one pattern, else the defaults. DB failure falls back to defaults
 * (redaction must still run).
 */
export async function resolveRedactionPatterns(): Promise<RedactionPattern[]> {
  try {
    const row = await db.setting.findUnique({ where: { key: PATTERNS_SETTING_KEY } });
    if (row?.value) {
      const parsed = parsePatternsSetting(row.value);
      if (parsed.length > 0) return parsed;
    }
  } catch {
    /* fall through to defaults */
  }
  return DEFAULT_REDACTION_PATTERNS;
}

// ---------------------------------------------------------------------------
// redaction pass
// ---------------------------------------------------------------------------

export interface RedactionEntryDraft {
  placeholder: string; // the [REDACTED:<name>-<seq>] marker written into the text
  patternName: string;
  original: string; // the secret — persists only in the access-controlled table
  start?: number; // offset in the ORIGINAL text — set within one redactText
  // pass (drives deterministic ordering/overlap); absent when a caller merges
  // entries from several passes (e.g. ingest redacts text + url + title)
}

export interface RedactionResult {
  text: string; // redacted text (identical to the input when nothing matched)
  count: number;
  entries: RedactionEntryDraft[];
}

/**
 * Replace every secret-pattern match with a countable placeholder. Matches
 * are collected against the ORIGINAL text and spliced once (first-come wins
 * on overlaps), so a placeholder produced by one pattern can never be
 * re-matched by a later pattern — the pass is deterministic and idempotent
 * (redacting already-redacted text is a no-op because placeholders do not
 * match the defaults; user patterns that match "[REDACTED:...]" would still
 * be honest — count stamps only newly replaced spans).
 */
export function redactText(text: string, patterns: RedactionPattern[]): RedactionResult {
  // one pass ⇒ every entry carries its offset (start is only optional on the
  // draft type for callers that MERGE entries from several passes)
  type PassEntry = RedactionEntryDraft & { start: number };
  const entries: PassEntry[] = [];
  for (const pattern of patterns) {
    let re: RegExp;
    try {
      re = new RegExp(pattern.source, "g");
    } catch {
      continue;
    }
    let m: RegExpExecArray | null;
    let seq = 0;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) break; // zero-width guard (no infinite loop)
      seq++;
      entries.push({
        placeholder: `[REDACTED:${pattern.name}-${seq}]`,
        patternName: pattern.name,
        original: m[0],
        start: m.index,
      });
    }
  }
  if (entries.length === 0) return { text, count: 0, entries: [] };

  // resolve overlaps: keep earlier matches (start asc, then pattern order)
  entries.sort((a, b) => a.start - b.start);
  const kept: PassEntry[] = [];
  let cursor = -1;
  for (const e of entries) {
    if (e.start > cursor) {
      kept.push(e);
      cursor = e.start + e.original.length;
    }
  }

  // splice placeholders from the end so earlier offsets stay valid
  let out = text;
  for (let i = kept.length - 1; i >= 0; i--) {
    const e = kept[i];
    out = out.slice(0, e.start) + e.placeholder + out.slice(e.start + e.original.length);
  }
  return { text: out, count: kept.length, entries: kept.map(({ start, ...rest }) => rest) };
}

/** One redaction pass over a string with the currently active patterns. */
export async function redactString(text: string): Promise<RedactionResult> {
  if (!text) return { text, count: 0, entries: [] };
  return redactText(text, await resolveRedactionPatterns());
}

// ---------------------------------------------------------------------------
// note-level redaction (content + optional title) with metadata stamping
// ---------------------------------------------------------------------------

export const REDACTED_PROPERTY = "redacted"; // frontmatter key carrying the count

export interface NoteRedactionReport {
  content: string; // redacted + frontmatter-stamped content
  title: string | null; // redacted title (null when no title was passed)
  count: number; // secrets replaced in THIS pass
  total: number; // accumulated count now stamped in metadata
  entries: RedactionEntryDraft[];
}

/**
 * Redact a note's content (and title when provided) and stamp the
 * accumulated redaction count into the frontmatter metadata — the
 * "3 secrets redacted" banner reads exactly this value.
 *
 * The count ACCUMULATES across saves (properties.redacted is the running
 * total for the note), because the access-controlled table accumulates rows
 * the same way. Content with no frontmatter keeps working — the properties
 * block is created only when there is something to stamp.
 */
export async function redactNote(
  content: string,
  opts: { title?: string; extraProperties?: ParsedProperties } = {}
): Promise<NoteRedactionReport> {
  const patterns = await resolveRedactionPatterns();
  const contentPass = redactText(content, patterns);
  const titlePass = opts.title !== undefined ? redactText(opts.title, patterns) : null;

  let total = contentPass.count + (titlePass?.count ?? 0);
  const { properties, body } = parseNote(contentPass.text);
  const prev = properties[REDACTED_PROPERTY];
  if (prev !== undefined) {
    const prevCount = Number.parseInt(Array.isArray(prev) ? prev[0] : prev, 10);
    if (Number.isFinite(prevCount) && prevCount > 0) total += prevCount;
  }
  let outContent = contentPass.text;
  if (total > 0) {
    const nextProps: ParsedProperties = { ...properties, ...opts.extraProperties };
    nextProps[REDACTED_PROPERTY] = String(total);
    outContent = serializeNote(nextProps, body);
  } else if (Object.keys(opts.extraProperties ?? {}).length > 0) {
    outContent = serializeNote({ ...properties, ...opts.extraProperties }, body);
  }

  return {
    content: outContent,
    title: titlePass ? titlePass.text : null,
    count: contentPass.count + (titlePass?.count ?? 0),
    total,
    entries: [...contentPass.entries, ...(titlePass?.entries ?? [])],
  };
}

// ---------------------------------------------------------------------------
// redaction persistence — shared by every entrypoint (saveNote, capture, ingest)
// ---------------------------------------------------------------------------

/**
 * Persist the redaction originals into the access-controlled RedactionEntry
 * table and record ONE audit event for the pass (pattern names + count — the
 * secrets themselves never enter the audit trail). Never throws: a failing
 * audit must not break the save (same contract as recordAudit), and a
 * failing entry write is logged loudly (the note is already redacted, so the
 * secret is not at risk — only the reveal is).
 */
export async function persistRedactionEntries(
  noteId: string,
  entries: RedactionEntryDraft[],
  entrySource: string
): Promise<number> {
  let written = 0;
  if (entries.length > 0) {
    try {
      await db.redactionEntry.createMany({
        data: entries.map((e) => ({
          noteId,
          placeholder: e.placeholder.slice(0, 200),
          patternName: e.patternName.slice(0, 120),
          original: e.original.slice(0, 50_000),
          entrySource: entrySource.slice(0, 60),
        })),
      });
      written = entries.length;
    } catch (err) {
      console.warn(
        "[redaction] entry persistence failed (note stays redacted; reveal unavailable):",
        err instanceof Error ? err.message : err
      );
    }
  }
  await recordAudit({
    action: "redaction.apply",
    entityType: "note",
    entityId: noteId,
    details: {
      count: entries.length,
      patterns: Array.from(new Set(entries.map((e) => e.patternName))),
      source: entrySource,
    },
  });
  return written;
}

// ---------------------------------------------------------------------------
// capture pipeline configuration (§9.14 rollback stack: Setting > env > default)
// ---------------------------------------------------------------------------

function envFlag(name: string): boolean | null {
  const v = process.env[name];
  if (v === undefined || v === "") return null;
  return !(v.trim().toLowerCase() === "false" || v.trim() === "0");
}

/**
 * Is the Phase 3 capture pipeline armed? The rollback switch from §9.14:
 * CAPTURE_ENABLED=false rolls the whole phase (capture route + memory jobs +
 * the redaction hooks on save/ingest) back off without touching the DB.
 * Resolution: Setting `capture.enabled` > env CAPTURE_ENABLED > default on.
 */
export async function resolveCaptureEnabled(): Promise<boolean> {
  try {
    const row = await db.setting.findUnique({ where: { key: "capture.enabled" } });
    if (row) {
      const v = row.value.trim().toLowerCase();
      if (v === "false" || v === "0") return false;
      if (v === "true" || v === "1") return true;
    }
  } catch {
    /* fall through to env/default */
  }
  return envFlag("CAPTURE_ENABLED") ?? true;
}

/** The configurable fold window (§9.5): Setting `capture.foldWindowHours`
 *  replaces the hard-coded 36 hours. Clamped to [0, 87600] (10 years). */
export async function resolveFoldWindowHours(): Promise<number> {
  try {
    const row = await db.setting.findUnique({ where: { key: "capture.foldWindowHours" } });
    if (row) {
      const v = Number.parseFloat(row.value);
      if (Number.isFinite(v) && v >= 0) return Math.min(v, 87_600);
    }
  } catch {
    /* fall through */
  }
  return 36;
}

/** Token budget for the rolling folder summary (Brain OS tier-1: ~2,500). */
export async function resolveSummaryBudgetTokens(): Promise<number> {
  try {
    const row = await db.setting.findUnique({ where: { key: "capture.summaryBudgetTokens" } });
    if (row) {
      const v = Number.parseInt(row.value, 10);
      if (Number.isFinite(v) && v >= 200) return Math.min(v, 8000);
    }
  } catch {
    /* fall through */
  }
  return 2500;
}
