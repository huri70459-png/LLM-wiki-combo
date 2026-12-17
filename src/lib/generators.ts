// Obsidian Shell — Phase 4 NotebookLM-Style Generators (blueprint v1.2 §9.6,
// fixes F9). One-click transformations of a source note (or a folder digest)
// into audio overviews, mind maps and flashcard decks — a COMPOSITION of the
// existing AI routes (chat completions + TTS), not new AI infrastructure.
//
// Cost discipline (§9.6 robustness + Table 12 risk register):
//   - on-demand only, never background (no queue rows are created here);
//   - the word guardrail refuses sources above the limit without an explicit
//     confirm (default 20,000 words);
//   - the sha256 Asset ledger caches by (kind, sourceContentHash) —
//     re-generating an unchanged note returns the cached asset instead of
//     paying the LLM/TTS cost again;
//   - every route answers the same machine-readable output contract:
//     { assetId, mimeType, sourceNoteId, generatedAt, tokenCost } — the UI,
//     the audit trail and the ops metrics read the same object.
//
// The LLM passes (podcast script, outline, deck) deliberately live OUTSIDE
// this module (src/lib/wiki.ts is 'server-only'): routes orchestrate them,
// while this engine stays importable by bun probes and the verify suite.
//
// Privacy: generator input is the note content AT REST, which the Phase 3
// gate already redacted before the row existed — no new raw text enters the
// system here, so unlike capture/ingest there is no redaction stage to run
// (the wiki compile pass follows the same argument).

import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { db } from "./db";
import { recordAudit } from "./audit";
import { syncNoteToDisk, getVaultConfig } from "./vault";
import { parseNote, serializeNote, countStats, type ParsedProperties } from "./markdown";

export const GENERATOR_KINDS = ["audio-overview", "mindmap", "deck"] as const;
export type GeneratorKind = (typeof GENERATOR_KINDS)[number];

export function isGeneratorKind(v: unknown): v is GeneratorKind {
  return typeof v === "string" && (GENERATOR_KINDS as readonly string[]).includes(v);
}

export const DEFAULT_WORD_LIMIT = 20_000;
export const DEFAULT_PODCAST_HOSTS = ["tongtong", "male"] as const;

// ---------------------------------------------------------------------------
// settings (§9.14 rollback stack: Setting > env > default, like capture)
// ---------------------------------------------------------------------------

function envFlag(name: string): boolean | null {
  const v = (process.env[name] ?? "").trim().toLowerCase();
  if (!v) return null;
  if (["false", "0", "off", "no"].includes(v)) return false;
  if (["true", "1", "on", "yes"].includes(v)) return true;
  return null;
}

/** GENERATORS_ENABLED=false rolls the whole phase off with honest 503s. */
export async function resolveGeneratorsEnabled(): Promise<boolean> {
  try {
    const row = await db.setting.findUnique({ where: { key: "generators.enabled" } });
    if (row) {
      const v = row.value.trim().toLowerCase();
      if (v === "false" || v === "0") return false;
      if (v === "true" || v === "1") return true;
    }
  } catch {
    /* fall through to env/default */
  }
  return envFlag("GENERATORS_ENABLED") ?? true;
}

/** The cost guardrail: sources above this many words are refused without an
 *  explicit confirm (§9.6). Setting `generators.wordLimit` overrides the
 *  default so the bar is testable and tunable per deployment. */
export async function resolveGeneratorsWordLimit(): Promise<number> {
  try {
    const row = await db.setting.findUnique({ where: { key: "generators.wordLimit" } });
    if (row) {
      const v = Number.parseInt(row.value, 10);
      if (Number.isFinite(v) && v >= 10) return Math.min(v, 1_000_000);
    }
  } catch {
    /* fall through */
  }
  return DEFAULT_WORD_LIMIT;
}

// ---------------------------------------------------------------------------
// pure helpers (probed by the verify suite)
// ---------------------------------------------------------------------------

/** Word count of a note (frontmatter and code fences excluded — the guardrail
 *  measures what the model will actually read as prose). */
export function countWords(content: string): number {
  return countStats(content).words;
}

export function exceedsWordLimit(words: number, limit: number): boolean {
  return words > limit;
}

/** The two-host podcast script length scales with the source: a short note is
 *  a tight 6-turn exchange, a long one up to 14 turns (TTS calls multiply, so
 *  the cap is part of the cost guardrail). */
export function targetPodcastTurns(words: number): number {
  return Math.max(6, Math.min(14, Math.round(words / 90) + 4));
}

/** A 500-word note yields an 8-card deck (§9.6 acceptance): ~62.5 words per
 *  card, clamped to a working range — shorter notes still get 6 cards. */
export function targetCardCount(words: number): number {
  return Math.max(6, Math.min(16, Math.round(words / 62.5)));
}

// ---------------------------------------------------------------------------
// WAV composition (pure) — the TTS route returns base64 RIFF/WAV buffers,
// one per podcast turn; the overview is ONE attached asset, so the segments
// must become ONE valid WAV.
// ---------------------------------------------------------------------------

export interface WavFormat {
  audioFormat: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
}

export interface ParsedWav {
  format: WavFormat;
  data: Buffer;
}

/** Parse a RIFF/WAVE buffer (PCM only). Returns null when the buffer is not a
 *  WAV we understand — the caller then fails honestly instead of shipping
 *  garbage bytes as an asset. */
export function parseWav(buf: Buffer): ParsedWav | null {
  if (buf.length < 44) return null;
  if (buf.toString("ascii", 0, 4) !== "RIFF") return null;
  if (buf.toString("ascii", 8, 12) !== "WAVE") return null;
  let off = 12;
  let format: WavFormat | null = null;
  let data: Buffer | null = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = buf.subarray(off + 8, off + 8 + size);
    if (id === "fmt ") {
      if (size < 16) return null;
      format = {
        audioFormat: buf.readUInt16LE(off + 8),
        channels: buf.readUInt16LE(off + 10),
        sampleRate: buf.readUInt32LE(off + 12),
        bitsPerSample: buf.readUInt16LE(off + 22),
      };
    } else if (id === "data") {
      data = Buffer.from(body);
    }
    off += 8 + size + (size % 2); // chunks are word-aligned
  }
  if (!format || !data) return null;
  return { format, data };
}

function buildWav(format: WavFormat, pcm: Buffer): Buffer {
  const byteRate = format.sampleRate * format.channels * (format.bitsPerSample / 8);
  const blockAlign = format.channels * (format.bitsPerSample / 8);
  const out = Buffer.alloc(44 + pcm.length);
  out.write("RIFF", 0, "ascii");
  out.writeUInt32LE(36 + pcm.length, 4);
  out.write("WAVE", 8, "ascii");
  out.write("fmt ", 12, "ascii");
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(format.audioFormat, 20);
  out.writeUInt16LE(format.channels, 22);
  out.writeUInt32LE(format.sampleRate, 24);
  out.writeUInt32LE(byteRate, 28);
  out.writeUInt16LE(blockAlign, 32);
  out.writeUInt16LE(format.bitsPerSample, 34);
  out.write("data", 36, "ascii");
  out.writeUInt32LE(pcm.length, 40);
  pcm.copy(out, 44);
  return out;
}

/** Linear-interpolation resample of 16-bit PCM to `toRate` (mono/stereo
 *  agnostic: operates on frames). Used when the two TTS voices answered with
 *  different sample rates — cheap and honest, with the caveat that the lower
 *  rate bounds the quality either way. */
function resample16(pcm: Buffer, channels: number, fromRate: number, toRate: number): Buffer {
  if (fromRate === toRate || fromRate <= 0) return pcm;
  const frameBytes = 2 * channels;
  const inFrames = Math.floor(pcm.length / frameBytes);
  const outFrames = Math.max(1, Math.round((inFrames * toRate) / fromRate));
  const out = Buffer.alloc(outFrames * frameBytes);
  for (let f = 0; f < outFrames; f++) {
    const pos = (f * fromRate) / toRate;
    const i0 = Math.floor(pos);
    const i1 = Math.min(inFrames - 1, i0 + 1);
    const frac = pos - i0;
    for (let c = 0; c < channels; c++) {
      const s0 = pcm.readInt16LE(i0 * frameBytes + c * 2);
      const s1 = pcm.readInt16LE(i1 * frameBytes + c * 2);
      const v = Math.round(s0 + (s1 - s0) * frac);
      out.writeInt16LE(Math.max(-32768, Math.min(32767, v)), f * frameBytes + c * 2);
    }
  }
  return out;
}

export type WavMergeResult = { ok: true; buffer: Buffer } | { ok: false; error: string };

/** Merge per-turn WAV segments into one playable WAV. All segments must be
 *  16-bit PCM; differing sample rates are resampled to the first segment's
 *  rate. Anything else is refused with a named error — a broken overview is
 *  worse than a failed request. */
export function mergeWavBuffers(buffers: Buffer[]): WavMergeResult {
  const parsed = buffers.map((b) => parseWav(b));
  if (parsed.some((p) => p === null)) {
    return { ok: false, error: "tts-returned-non-wav" };
  }
  const valid = parsed as ParsedWav[];
  const first = valid[0];
  if (first.format.audioFormat !== 1 || first.format.bitsPerSample !== 16) {
    return { ok: false, error: "unsupported-wav-format" };
  }
  const pcms = valid.map((p) =>
    p.format.bitsPerSample === 16 && p.format.channels === first.format.channels
      ? p.format.sampleRate === first.format.sampleRate
        ? p.data
        : resample16(p.data, p.format.channels, p.format.sampleRate, first.format.sampleRate)
      : null
  );
  if (pcms.some((p) => p === null)) {
    return { ok: false, error: "mixed-wav-formats" };
  }
  const total = (pcms as Buffer[]).reduce((n, p) => n + p.length, 0);
  const merged = Buffer.concat(pcms as Buffer[], total);
  return { ok: true, buffer: buildWav(first.format, merged) };
}

// ---------------------------------------------------------------------------
// outline → Mermaid (pure) — the mind map renders interactively in-app from
// the outline; the Mermaid mindmap block is the portability format, saved as
// a note on export (§9.6: "exports as a Mermaid note").
// ---------------------------------------------------------------------------

export interface MindmapBranch {
  topic: string;
  children?: Array<{ topic: string; children?: Array<{ topic: string }> }>;
}

export interface MindmapOutline {
  topic: string;
  children: MindmapBranch[];
}

function mermaidEscape(text: string): string {
  // Mermaid mindmap node text: strip characters that would break the block
  return text
    .replace(/[\r\n]+/g, " ")
    .replace(/[[\](){}]/g, "")
    .replace(/: /g, " — ")
    .trim();
}

export function outlineToMermaid(outline: MindmapOutline): string {
  const lines: string[] = ["mindmap", `  root((${mermaidEscape(outline.topic) || "Topic"}))`];
  for (const branch of outline.children ?? []) {
    lines.push(`    ${mermaidEscape(branch.topic)}`);
    for (const leaf of branch.children ?? []) {
      lines.push(`      ${mermaidEscape(leaf.topic)}`);
    }
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Asset ledger (the sha256 cache — "re-generating an unchanged note reuses
// the cached asset instead of paying again")
// ---------------------------------------------------------------------------

export function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

export interface AssetRow {
  id: string;
  kind: GeneratorKind | string;
  sha256: string;
  sourceNoteId: string;
  sourceContentHash: string;
  sourceTitle: string;
  mimeType: string;
  payload: string;
  bytesPath: string;
  byteSize: number;
  tokenCost: number;
  generator: string;
  createdAt: string;
  generatedAt: string;
}

function toAssetRow(a: {
  id: string; kind: string; sha256: string; sourceNoteId: string; sourceContentHash: string;
  sourceTitle: string; mimeType: string; payload: string; bytesPath: string; byteSize: number;
  tokenCost: number; generator: string; createdAt: Date; generatedAt: Date;
}): AssetRow {
  return {
    id: a.id,
    kind: a.kind,
    sha256: a.sha256,
    sourceNoteId: a.sourceNoteId,
    sourceContentHash: a.sourceContentHash,
    sourceTitle: a.sourceTitle,
    mimeType: a.mimeType,
    payload: a.payload,
    bytesPath: a.bytesPath,
    byteSize: a.byteSize,
    tokenCost: a.tokenCost,
    generator: a.generator,
    createdAt: a.createdAt.toISOString(),
    generatedAt: a.generatedAt.toISOString(),
  };
}

export async function findCachedAsset(kind: GeneratorKind, sourceContentHash: string): Promise<AssetRow | null> {
  const row = await db.asset.findUnique({
    where: { kind_sourceContentHash: { kind, sourceContentHash } },
  });
  return row ? toAssetRow(row) : null;
}

export interface PutAssetInput {
  kind: GeneratorKind;
  sourceNoteId: string;
  sourceContentHash: string;
  sourceTitle: string;
  mimeType: string;
  payload?: string; // text artifacts (outline/cards JSON) — also the base64 fallback for audio
  bytes?: Buffer; // binary artifacts (audio) — written to .assets/<sha>.<ext> when the vault is on
  byteSize?: number;
  tokenCost?: number;
}

export const ASSETS_DIR = ".assets"; // inside VAULT_ROOT, next to .attachments

export async function putAsset(input: PutAssetInput): Promise<AssetRow> {
  const artifact = input.bytes ?? Buffer.from(input.payload ?? "", "utf8");
  const sha = sha256Hex(artifact);
  let bytesPath = "";
  let payload = input.payload ?? "";
  let byteSize = input.byteSize ?? artifact.length;

  if (input.bytes) {
    const cfg = await getVaultConfig();
    if (cfg.enabled) {
      const ext = input.mimeType === "audio/wav" ? "wav" : "bin";
      const dir = path.join(cfg.root, ASSETS_DIR);
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${sha}.${ext}`);
      fs.writeFileSync(file, input.bytes);
      bytesPath = path.join(ASSETS_DIR, `${sha}.${ext}`);
    } else {
      // §9.14: VAULT_ENABLED=false rolls the MIRROR off, not the generators —
      // audio bytes fall back to the DB row so the overview still attaches.
      payload = input.bytes.toString("base64");
    }
  }

  const row = await db.asset.create({
    data: {
      kind: input.kind,
      sha256: sha,
      sourceNoteId: input.sourceNoteId,
      sourceContentHash: input.sourceContentHash,
      sourceTitle: input.sourceTitle.slice(0, 300),
      mimeType: input.mimeType,
      payload,
      bytesPath,
      byteSize,
      tokenCost: Math.max(0, Math.round(input.tokenCost ?? 0)),
    },
  });
  return toAssetRow(row);
}

export async function getAsset(id: string): Promise<AssetRow | null> {
  const row = await db.asset.findUnique({ where: { id } });
  return row ? toAssetRow(row) : null;
}

export async function listAssetsForNote(noteId: string): Promise<AssetRow[]> {
  const rows = await db.asset.findMany({
    where: { sourceNoteId: noteId },
    orderBy: { generatedAt: "desc" },
  });
  return rows.map(toAssetRow);
}

// ---------------------------------------------------------------------------
// deck materialization — cards become real flashcard notes with the exact
// frontmatter contract the Flashcards app already reads
// (properties.type === 'flashcard', front/back/due/interval/ease/reps)
// ---------------------------------------------------------------------------

export interface DeckCard {
  front: string;
  back: string;
  type: "qa" | "cloze";
}

export interface DeckPayload {
  cards: DeckCard[];
}

export const DECK_TAG = "flashcard,deck";
export const MINDMAP_TAG = "mindmap";

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fmValue(v: string): string {
  // JSON-stringify keeps colons/quotes/newlines out of the YAML values while
  // parseNote strips the outer quotes on read (the Flashcards app contract).
  return JSON.stringify(v);
}

export function deckCardContent(card: DeckCard, meta: { assetId: string; sourceNoteId: string; sourceTitle: string; cardIndex: number }): string {
  const props: ParsedProperties = {
    type: "flashcard",
    front: fmValue(card.front),
    back: fmValue(card.back),
    due: todayStr(),
    interval: "0",
    ease: "2.5",
    reps: "0",
    deckAssetId: meta.assetId,
    deckCardIndex: String(meta.cardIndex),
    sourceNoteId: meta.sourceNoteId,
    sourceNoteTitle: fmValue(meta.sourceTitle),
    cardType: card.type,
  };
  const body = `# ${card.front}\n\n${card.back}\n`;
  return serializeNote(props, body);
}

export interface DeckMaterialization {
  noteIds: string[];
  created: number;
}

/** Create the flashcard notes for a deck (folder = the source note's folder,
 *  so a deck lives next to what it studies). Each note is audited as a
 *  generator creation and mirrored to the vault. `onlyIndices` lets a cached
 *  re-run re-materialize just the cards the user deleted in the meantime. */
export async function materializeDeckNotes(
  assetId: string,
  source: { noteId: string; title: string; folderId: string | null },
  cards: DeckCard[],
  actor: string,
  onlyIndices?: Set<number>
): Promise<DeckMaterialization> {
  const noteIds: string[] = [];
  for (let i = 0; i < cards.length; i++) {
    if (onlyIndices && !onlyIndices.has(i)) continue;
    const card = cards[i];
    const title = `FC: ${card.front.slice(0, 40)}`.trim();
    const content = deckCardContent(card, {
      assetId,
      sourceNoteId: source.noteId,
      sourceTitle: source.title,
      cardIndex: i,
    });
    const note = await db.note.create({
      data: {
        title,
        content,
        folderId: source.folderId,
        type: "markdown",
        tags: DECK_TAG,
        order: Date.now(),
      },
    });
    await recordAudit({
      actor,
      action: "note.create",
      entityType: "note",
      entityId: note.id,
      details: { generator: true, kind: "deck", deckAssetId: assetId, sourceNoteId: source.noteId, cardIndex: i },
    });
    await syncNoteToDisk(note.id);
    noteIds.push(note.id);
  }
  return { noteIds, created: noteIds.length };
}

export interface ExistingDeckCard {
  noteId: string;
  cardIndex: number;
}

/** Cached re-runs must not duplicate cards: find notes this asset already
 *  materialized, mapped to their card index so only missing cards are
 *  re-created. Tags prefilter, frontmatter decides. */
export async function findExistingDeckCards(assetId: string): Promise<ExistingDeckCard[]> {
  const candidates = await db.note.findMany({
    where: { tags: DECK_TAG },
    select: { id: true, content: true },
    orderBy: { createdAt: "asc" },
  });
  const out: ExistingDeckCard[] = [];
  for (const n of candidates) {
    const { properties } = parseNote(n.content);
    if (properties.deckAssetId !== assetId) continue;
    const idx = Number.parseInt(String(properties.deckCardIndex ?? ""), 10);
    out.push({ noteId: n.id, cardIndex: Number.isFinite(idx) ? idx : -1 });
  }
  return out;
}

// ---------------------------------------------------------------------------
// mind map export — the Mermaid block becomes a real note ("exports as a
// Mermaid note"), deduplicated per asset so cached re-exports never duplicate
// ---------------------------------------------------------------------------

export function mindmapNoteContent(
  mermaid: string,
  meta: { assetId: string; sourceNoteId: string; sourceTitle: string }
): string {
  const props: ParsedProperties = {
    mindmap: "true",
    mindmapAssetId: meta.assetId,
    sourceNoteId: meta.sourceNoteId,
    sourceNoteTitle: fmValue(meta.sourceTitle),
  };
  const body = [
    `# ${meta.sourceTitle} — Mind map`,
    "",
    `Generated from [[${meta.sourceTitle}]] by the Mind map generator. The block below is portable Mermaid — any Mermaid-aware editor renders it.`,
    "",
    "```mermaid",
    mermaid,
    "```",
    "",
  ].join("\n");
  return serializeNote(props, body);
}

export async function materializeMindmapNote(
  assetId: string,
  source: { noteId: string; title: string; folderId: string | null },
  mermaid: string,
  actor: string
): Promise<{ noteId: string }> {
  const title = `${source.title} — Mind map`;
  const content = mindmapNoteContent(mermaid, {
    assetId,
    sourceNoteId: source.noteId,
    sourceTitle: source.title,
  });
  const note = await db.note.create({
    data: {
      title,
      content,
      folderId: source.folderId,
      type: "markdown",
      tags: MINDMAP_TAG,
      order: Date.now(),
    },
  });
  await recordAudit({
    actor,
    action: "note.create",
    entityType: "note",
    entityId: note.id,
    details: { generator: true, kind: "mindmap", mindmapAssetId: assetId, sourceNoteId: source.noteId },
  });
  await syncNoteToDisk(note.id);
  return { noteId: note.id };
}

export async function findExistingMindmapExport(assetId: string): Promise<string | null> {
  const candidates = await db.note.findMany({
    where: { tags: MINDMAP_TAG },
    select: { id: true, content: true },
    take: 200,
    orderBy: { createdAt: "desc" },
  });
  for (const n of candidates) {
    const { properties } = parseNote(n.content);
    if (properties.mindmapAssetId === assetId) return n.id;
  }
  return null;
}

// ---------------------------------------------------------------------------
// payload codecs (text artifacts live inline in Asset.payload)
// ---------------------------------------------------------------------------

export function decodeAssetPayload<T>(asset: AssetRow): T | null {
  try {
    return JSON.parse(asset.payload) as T;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// read model (GET /api/generators — the editor panel and the ops stats)
// ---------------------------------------------------------------------------

export interface GeneratorsReadModel {
  enabled: boolean;
  wordLimit: number;
  hosts: string[];
  stats: {
    assets: number;
    byKind: Record<string, number>;
    tokensTotal: number;
    cachedSaves: number; // audit count of generator.run rows with cached:true
  };
  recent: Array<{
    id: string;
    kind: string;
    mimeType: string;
    sourceTitle: string;
    sourceNoteId: string;
    byteSize: number;
    tokenCost: number;
    generatedAt: string;
  }>;
}

export async function getGeneratorsInfo(): Promise<GeneratorsReadModel> {
  const [enabled, wordLimit] = await Promise.all([resolveGeneratorsEnabled(), resolveGeneratorsWordLimit()]);
  const grouped = await db.asset.groupBy({ by: ["kind"], _count: { kind: true } });
  const byKind: Record<string, number> = {};
  for (const g of grouped) byKind[g.kind] = g._count.kind;
  const agg = await db.asset.aggregate({ _sum: { tokenCost: true } });
  const cachedRows = await db.auditEvent.count({
    where: { action: "generator.run", details: { contains: '"cached":true' } },
  });
  const recentRows = await db.asset.findMany({ orderBy: { generatedAt: "desc" }, take: 12 });
  return {
    enabled,
    wordLimit,
    hosts: [...DEFAULT_PODCAST_HOSTS],
    stats: {
      assets: Object.values(byKind).reduce((a, b) => a + b, 0),
      byKind,
      tokensTotal: agg._sum.tokenCost ?? 0,
      cachedSaves: cachedRows,
    },
    recent: recentRows.map((a) => ({
      id: a.id,
      kind: a.kind,
      mimeType: a.mimeType,
      sourceTitle: a.sourceTitle,
      sourceNoteId: a.sourceNoteId,
      byteSize: a.byteSize,
      tokenCost: a.tokenCost,
      generatedAt: a.generatedAt.toISOString(),
    })),
  };
}
