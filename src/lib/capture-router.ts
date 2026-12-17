// Obsidian Shell — Phase 3 Capture and Memory Engine (blueprint v1.2 §9.5):
// the capture ROUTER. Ported from the Brain OS zero-save flow, scoped to our
// Folder model: candidate folders are scored from (a) their name, (b) their
// keyword fingerprint (name + note-title tokens), (c) existing note titles
// appearing verbatim in the capture, and (d) capture momentum (where previous
// captures were filed). Low-confidence captures fall back to the Inbox
// folder — never a wrong guess. Deterministic and cheap: no LLM in routing.
//
// Imports use RELATIVE paths on purpose so this module also runs standalone
// (bun) inside scripts/verify-phase3.mjs probes.

import { db } from "./db";
import { queryTerms } from "./retrieval";

export const ROUTE_CONFIDENCE_THRESHOLD = 0.45;

/** Routing-generic words that must never make a folder look like a match
 *  (the seed vault has two folders literally named "New folder"). */
const ROUTING_STOPWORDS = new Set([
  "new", "folder", "note", "notes", "file", "files", "misc", "general",
  "docs", "doc", "untitled", "capture", "inbox", "the", "and",
]);

export interface FolderProfile {
  id: string;
  name: string;
  noteTitles: string[];
  captureCount: number; // prior captures already filed here (momentum signal)
}

export interface FolderMatch {
  folderId: string;
  name: string;
  score: number; // 0..1 confidence value (§9.5)
  signals: string[]; // which evidence contributed
}

const tokens = (s: string): string[] =>
  (s.toLowerCase().match(/[a-z0-9\u4e00-\u9fff]+/g) ?? []).filter(
    (t) => t.length >= 3 && !ROUTING_STOPWORDS.has(t)
  );

/**
 * Score one folder against the capture text. Weights:
 *   name signal        0.45 × (fraction of the folder-name tokens present)
 *                      (+0.10 when the full name appears verbatim)
 *   note-title signal  0.30 flat when an existing note title appears in the
 *                      text (first match counts; more matches add nothing)
 *   fingerprint         0.15 × (fraction of the folder's distinctive
 *                      name+title tokens present)
 *   momentum            0.05 × min(1, captures/3) — where captures went before
 * The score is capped at 1.0 and reported as the routing confidence.
 */
export function scoreFolderProfile(text: string, profile: FolderProfile): FolderMatch {
  const haystack = text.toLowerCase();
  const textToks = new Set(queryTerms(text));
  const signals: string[] = [];

  // (a) folder name signal
  const nameToks = tokens(profile.name);
  let nameScore = 0;
  if (nameToks.length > 0) {
    const present = nameToks.filter((t) => textToks.has(t));
    if (present.length === nameToks.length) nameScore += 0.1; // full-name (word) match
    nameScore += 0.45 * (present.length / nameToks.length);
  }
  if (nameScore > 0) signals.push(`name:${profile.name}`);

  // (b) existing note titles appearing verbatim in the capture
  const titleHit = profile.noteTitles.find((t) => {
    const trimmed = t.trim();
    return trimmed.length >= 4 && haystack.includes(trimmed.toLowerCase());
  });
  const titleScore = titleHit ? 0.3 : 0;
  if (titleHit) signals.push(`title:${titleHit}`);

  // (c) keyword fingerprint: distinctive tokens of name + note titles
  const fingerprint = Array.from(new Set(nameToks.concat(profile.noteTitles.flatMap(tokens))));
  let fpScore = 0;
  if (fingerprint.length > 0) {
    const present = fingerprint.filter((t) => textToks.has(t));
    fpScore = 0.15 * (present.length / fingerprint.length);
  }

  // (d) capture momentum
  const momentum = 0.05 * Math.min(1, profile.captureCount / 3);
  if (momentum > 0) signals.push(`momentum:${profile.captureCount}`);

  return {
    folderId: profile.id,
    name: profile.name,
    score: Math.min(1, nameScore + titleScore + fpScore + momentum),
    signals,
  };
}

/** Pure ranking used by both the live router and the verify probes. */
export function rankFolders(text: string, profiles: FolderProfile[]): FolderMatch[] {
  return profiles
    .map((p) => scoreFolderProfile(text, p))
    .sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// live resolution (DB)
// ---------------------------------------------------------------------------

export interface RouteResolution {
  folderId: string;
  folderName: string;
  confidence: number;
  fallback: boolean; // true = routed to Inbox because nothing cleared the bar
  ranked: FolderMatch[];
}

/** Load every folder with the fields the scorer needs (cheap: one pass). */
export async function loadFolderProfiles(): Promise<FolderProfile[]> {
  const folders = await db.folder.findMany({
    orderBy: { order: "asc" },
    select: {
      id: true,
      name: true,
      notes: { select: { title: true, tags: true }, orderBy: { updatedAt: "desc" }, take: 50 },
    },
  });
  return folders.map((f) => ({
    id: f.id,
    name: f.name,
    noteTitles: f.notes.map((n) => n.title),
    captureCount: f.notes.filter((n) => (n.tags ?? "").split(",").map((t) => t.trim()).includes("capture")).length,
  }));
}

/**
 * Route a capture to a folder with a confidence value (§9.5). Below the
 * threshold the capture falls back to the Inbox folder (created lazily on
 * first use — the Phase 1 dependency of this phase).
 */
export async function resolveRoute(text: string): Promise<RouteResolution> {
  const profiles = await loadFolderProfiles();
  const ranked = rankFolders(text, profiles);
  const top = ranked[0];
  if (top && top.score >= ROUTE_CONFIDENCE_THRESHOLD) {
    return {
      folderId: top.folderId,
      folderName: top.name,
      confidence: Math.round(top.score * 100) / 100,
      fallback: false,
      ranked: ranked.slice(0, 3),
    };
  }
  const inbox = await ensureInboxFolder();
  return {
    folderId: inbox.id,
    folderName: inbox.name,
    confidence: top ? Math.round(top.score * 100) / 100 : 0,
    fallback: true,
    ranked: ranked.slice(0, 3),
  };
}

/** The Inbox folder: fallback target for low-confidence captures. */
export async function ensureInboxFolder(): Promise<{ id: string; name: string }> {
  const existing = await db.folder.findFirst({ where: { name: "Inbox" }, select: { id: true, name: true } });
  if (existing) return existing;
  const created = await db.folder.create({ data: { name: "Inbox", order: Date.now() } });
  return { id: created.id, name: created.name };
}
