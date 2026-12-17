// Obsidian Shell — Phase 2 hybrid retrieval core (blueprint v1.2 §9.4, fixes F4).
//
// Replaces the full-table keyword scan with three fused signals:
//   keyword  — tokenized term matching with title/lead boosting (deterministic)
//   semantic — cosine similarity over the NoteVector sidecar (provider-flagged
//              embeddings; shell-hash-v1 baseline)
//   recency  — note updatedAt
// fused with Reciprocal Rank Fusion (RRF, k=60) — ranks, not raw scores, so
// incomparable score scales never fight each other.
//
// Two rollback switches (§9.14): SEARCH_MODE=keyword pins the whole retriever
// to keyword-only; EMBEDDINGS_ENABLED=false forces the provider-unavailable
// path (hybrid degrades to keyword-only and answers carry a degraded badge).
//
// Relative imports only (like vault.ts): the committed verify suites probe
// this module standalone under bun.

import { createHash } from "crypto";
import { db } from "./db";
import { getEmbeddingProvider, cosine } from "./embeddings";

export type SearchMode = "keyword" | "semantic" | "hybrid";

export const RRF_K = 60;

// Inclusion gate: a note must match at least one signal to enter fusion.
// Keyword matches always pass; semantic-only matches need a real cosine.
const SEMANTIC_MIN_COSINE = 0.25;

// Refusal gate for grounded answers (§9.4): below both thresholds the vault
// is considered unable to support the question, and queryWiki must refuse
// with the closest evidence list instead of hallucinating.
export const EVIDENCE_MIN_COVERAGE = 0.3; // fraction of question terms in the span
export const EVIDENCE_MIN_COSINE = 0.32;

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

// ---------------------------------------------------------------------------
// query terms
// ---------------------------------------------------------------------------

const STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "of", "in", "on", "to", "and",
  "or", "for", "with", "how", "what", "which", "who", "when", "where", "why",
  "do", "does", "did", "can", "could", "should", "would", "i", "you", "it",
  "that", "this", "there", "their", "my", "me", "we", "at", "by", "from", "as",
  // vault-generic vocabulary: in a note app every note is a "note", so the
  // word carries no ranking signal (calibrated on the golden smoke set)
  "about", "note", "notes",
]);

/** Content words of a query (lowercased, stopwords dropped). */
export function queryTerms(q: string): string[] {
  const toks = (q.toLowerCase().match(/[a-z0-9\u4e00-\u9fff]+/g) ?? []).filter(
    (t) => t.length >= 2 && !STOPWORDS.has(t)
  );
  return Array.from(new Set(toks));
}

// ---------------------------------------------------------------------------
// mode resolution: explicit request > Setting override > env > default hybrid
// ---------------------------------------------------------------------------

function validMode(m: string | undefined | null): SearchMode | null {
  if (m === "keyword" || m === "semantic" || m === "hybrid") return m;
  return null;
}

export async function resolveSearchMode(requested?: string | null): Promise<SearchMode> {
  const bySetting = await db.setting
    .findUnique({ where: { key: "search.mode" } })
    .catch(() => null);
  return (
    validMode(requested) ??
    validMode(bySetting?.value) ??
    validMode(process.env.SEARCH_MODE) ??
    "hybrid"
  );
}

// ---------------------------------------------------------------------------
// NoteVector sidecar maintenance
// ---------------------------------------------------------------------------

interface VectorCache {
  sig: string;
  at: number;
  vectors: Map<string, number[]>;
  computed: number;
  reused: number;
}

const globalForRetrieval = globalThis as unknown as {
  __noteVectorCache?: VectorCache | null;
};

/** Cheap cache signature: note count + newest updatedAt. */
async function vaultSignature(): Promise<string> {
  const agg = await db.note.aggregate({
    _count: { _all: true },
    _max: { updatedAt: true },
  });
  return `${agg._count._all}:${agg._max.updatedAt?.getTime() ?? 0}`;
}

/**
 * Bring the NoteVector sidecar up to date: sweep rows for deleted notes,
 * (re)embed every note whose contentHash changed, and return the live
 * noteId → vector map. Results are cached in-process keyed by a cheap vault
 * signature (count + max updatedAt), so the 15s status-bar poll and every
 * search share one pass. Hash-compare is always the recompute authority —
 * the signature only decides whether to re-check hashes at all.
 */
export async function ensureEmbeddingsFresh(): Promise<{
  vectors: Map<string, number[]>;
  provider: string | null;
  computed: number;
  reused: number;
  notes: number;
}> {
  const provider = getEmbeddingProvider();
  const notes = await db.note.findMany({
    where: { type: "markdown" },
    select: { id: true, title: true, content: true, updatedAt: true },
    orderBy: { updatedAt: "asc" },
  });

  if (!provider) {
    return { vectors: new Map(), provider: null, computed: 0, reused: 0, notes: notes.length };
  }

  const sig = await vaultSignature();
  const cached = globalForRetrieval.__noteVectorCache;
  const fresh =
    cached && cached.sig === sig && Date.now() - cached.at < 60_000 && cached.vectors.size > 0;
  if (fresh && cached) {
    // trust the cache only if it covers exactly the current note ids
    if (cached.vectors.size === notes.length) {
      // cheap correctness pass even on cache hits: sweep rows for notes that
      // vanished (crash leftovers, deletes from another process) so a stale
      // row can never outlive its note across the cache window
      const liveIds = new Set(notes.map((n) => n.id));
      const rows = await db.noteVector.findMany({ select: { noteId: true } });
      const strays = rows.filter((r) => !liveIds.has(r.noteId)).map((r) => r.noteId);
      if (strays.length) await db.noteVector.deleteMany({ where: { noteId: { in: strays } } });
      cached.reused += 1;
      return {
        vectors: cached.vectors,
        provider: provider.tag,
        computed: 0,
        reused: cached.reused,
        notes: notes.length,
      };
    }
  }

  const existing = await db.noteVector.findMany({
    select: { noteId: true, contentHash: true, model: true },
  });
  const existingByNote = new Map(existing.map((r) => [r.noteId, r]));
  const liveIds = new Set(notes.map((n) => n.id));

  // sweep: drop rows for deleted notes or a different provider tag
  const swept: string[] = [];
  for (const row of existing) {
    if (!liveIds.has(row.noteId) || row.model !== provider.tag) swept.push(row.noteId);
  }
  if (swept.length) {
    await db.noteVector.deleteMany({ where: { noteId: { in: swept } } });
  }

  const vectors = new Map<string, number[]>();
  let computed = 0;
  const upserts: { noteId: string; contentHash: string; vector: string }[] = [];
  for (const n of notes) {
    const hash = sha256(n.title + "\n" + n.content);
    const row = existingByNote.get(n.id);
    if (row && row.contentHash === hash && row.model === provider.tag) {
      const stored = await db.noteVector.findUnique({
        where: { noteId: n.id },
        select: { vector: true },
      });
      if (stored) {
        vectors.set(n.id, JSON.parse(stored.vector));
        continue;
      }
    }
    const vec = provider.embed(n.title + "\n" + n.content);
    vectors.set(n.id, vec);
    computed += 1;
    upserts.push({ noteId: n.id, contentHash: hash, vector: JSON.stringify(vec) });
  }
  for (const u of upserts) {
    await db.noteVector.upsert({
      where: { noteId: u.noteId },
      create: { ...u, model: provider.tag, dim: provider.dim },
      update: { ...u, model: provider.tag, dim: provider.dim },
    });
  }

  const cache: VectorCache = {
    sig,
    at: Date.now(),
    vectors,
    computed,
    reused: cached?.reused ?? 0,
  };
  globalForRetrieval.__noteVectorCache = cache;
  return { vectors, provider: provider.tag, computed, reused: cache.reused, notes: notes.length };
}

/** Embedding sidecar stats (Phase 6 metrics feed; also used by verify). */
export async function embeddingStats() {
  const [noteCount, vecCount, models] = await Promise.all([
    db.note.count({ where: { type: "markdown" } }),
    db.noteVector.count(),
    db.noteVector.groupBy({ by: ["model"], _count: { _all: true } }),
  ]);
  return {
    notes: noteCount,
    vectors: vecCount,
    models: models.map((m) => ({ model: m.model, count: m._count._all })),
  };
}

// ---------------------------------------------------------------------------
// keyword scoring (deterministic, replaces the old fixed-substring scan)
// ---------------------------------------------------------------------------

export interface ScoredNote {
  id: string;
  title: string;
  content: string;
  updatedAt: Date;
  keywordScore: number;
  cosine: number;
  matchedTerms: string[];
}

export function keywordScoreNote(query: string, title: string, content: string): {
  score: number;
  matched: string[];
} {
  const t = title.toLowerCase();
  const c = content.toLowerCase();
  const q = query.toLowerCase().trim();
  let score = 0;
  const matched: string[] = [];
  if (t === q) score += 100;
  else if (q && t.startsWith(q)) score += 50;
  else if (q && t.includes(q)) score += 20;
  if (q && c.includes(q)) score += 10;
  for (const term of queryTerms(query)) {
    let hit = false;
    // light plural stem: "strikes" also matches "Strikethrough"-style text
    const stem = term.endsWith("s") && term.length > 3 ? term.slice(0, -1) : term;
    if (t === term) { score += 30; hit = true; }
    else if (t.includes(term) || (stem !== term && t.includes(stem))) { score += 14; hit = true; }
    if (c.includes(term) || (stem !== term && c.includes(stem))) { score += 4; hit = true; }
    if (hit) matched.push(term);
  }
  return { score, matched };
}

// ---------------------------------------------------------------------------
// RRF fusion
// ---------------------------------------------------------------------------

/** Reciprocal Rank Fusion over ranked id lists (rank 0 = best). */
export function rrfFuse(rankedLists: string[][], weights?: number[]): Map<string, number> {
  const out = new Map<string, number>();
  rankedLists.forEach((list, i) => {
    const w = weights?.[i] ?? 1;
    list.forEach((id, rank) => {
      out.set(id, (out.get(id) ?? 0) + w / (RRF_K + rank));
    });
  });
  return out;
}

// ---------------------------------------------------------------------------
// hybrid search
// ---------------------------------------------------------------------------

export interface SearchHit {
  id: string;
  title: string;
  score: number;
  snippet: string;
  matchedTerms: string[];
  signals: { keyword: boolean; semantic: boolean };
}

export interface SearchResponse {
  mode: SearchMode; // mode in effect (requested or resolved default)
  effectiveMode: SearchMode; // mode actually answering (after degradation)
  degraded: boolean; // provider unavailable → keyword-only fallback
  provider: string | null;
  results: SearchHit[];
  took: number;
}

function makeSnippet(query: string, title: string, content: string): string {
  const c = content.replace(/```[\s\S]*?```/g, " ").replace(/[#>*`_-]/g, " ").replace(/\s+/g, " ");
  const terms = queryTerms(query);
  let best = -1;
  for (const t of terms) {
    const i = c.toLowerCase().indexOf(t);
    if (i >= 0 && (best < 0 || i < best)) best = i;
  }
  if (best < 0) return c.slice(0, 140).trim();
  const start = Math.max(0, best - 40);
  return c.slice(start, start + 150).trim();
}

/**
 * Hybrid search over all markdown notes.
 *  keyword  : keyword ranker only
 *  semantic : semantic + recency rankers (semantic mode still honest when the
 *             provider is gone — it degrades to keyword and says so)
 *  hybrid   : keyword + semantic + recency rankers
 */
export async function searchNotes(opts: {
  query: string;
  mode: SearchMode;
  limit?: number;
}): Promise<SearchResponse> {
  const t0 = Date.now();
  const limit = Math.min(50, Math.max(1, opts.limit ?? 20));
  const q = opts.query.trim();
  if (!q) {
    return {
      mode: opts.mode,
      effectiveMode: opts.mode,
      degraded: false,
      provider: null,
      results: [],
      took: 0,
    };
  }

  const notes = await db.note.findMany({
    where: { type: "markdown" },
    select: { id: true, title: true, content: true, updatedAt: true },
  });

  const emb = await ensureEmbeddingsFresh();
  const providerAvailable = emb.provider !== null && emb.vectors.size > 0;

  let mode = opts.mode;
  let degraded = false;
  if ((mode === "semantic" || mode === "hybrid") && !providerAvailable) {
    degraded = true;
    mode = "keyword";
  }

  const queryVec = providerAvailable ? getEmbeddingProvider()!.embed(q) : null;

  const scored: ScoredNote[] = notes.map((n) => {
    const { score, matched } = keywordScoreNote(q, n.title, n.content);
    const cos = queryVec ? cosine(queryVec, emb.vectors.get(n.id) ?? []) : 0;
    return {
      id: n.id,
      title: n.title,
      content: n.content,
      updatedAt: n.updatedAt,
      keywordScore: score,
      cosine: cos,
      matchedTerms: matched,
    };
  });

  // inclusion gate: must match at least one real signal
  const eligible = scored.filter(
    (n) => n.keywordScore > 0 || (queryVec !== null && n.cosine >= SEMANTIC_MIN_COSINE)
  );

  const keywordRanked = eligible
    .filter((n) => n.keywordScore > 0)
    .sort((a, b) => b.keywordScore - a.keywordScore)
    .map((n) => n.id);
  // the semantic ranker admits only notes with a REAL cosine — and the bar is
  // relative to the best cosine in the vault for this query. With hashed
  // embeddings the low end of the cosine list is noise, and letting it into
  // RRF smears keyword-anchored rankings (calibrated on the golden smoke set)
  const SEMANTIC_RANK_BAR = 0.3;
  const topCos = scored.reduce((m, n) => Math.max(m, n.cosine), 0);
  const bar = Math.max(SEMANTIC_RANK_BAR, 0.65 * topCos);
  const semanticRanked =
    queryVec && topCos >= SEMANTIC_RANK_BAR
      ? eligible
          .filter((n) => n.cosine >= bar)
          .sort((a, b) => b.cosine - a.cosine)
          .map((n) => n.id)
      : [];
  const recencyRanked = eligible
    .slice()
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .slice(0, 15)
    .map((n) => n.id);

  const rankers: string[][] = [];
  const weights: number[] = [];
  if (mode === "keyword") {
    rankers.push(keywordRanked);
    weights.push(1);
  } else if (mode === "semantic") {
    rankers.push(semanticRanked, recencyRanked);
    weights.push(1.6, 0.4); // recency is a tie-breaker, not a driver
  } else {
    // dynamic semantic weight: a weak best-cosine (0.30-0.40 — generic
    // vocabulary overlap) adds less than a strong one (>= 0.45 — the
    // question and the note really share phrasing)
    const wSem = topCos >= 0.45 ? 1.0 : topCos >= 0.4 ? 0.8 : 0.6;
    rankers.push(keywordRanked, semanticRanked, recencyRanked);
    weights.push(1.3, wSem, 0.3);
  }
  const fused = rrfFuse(rankers, weights);

  const byId = new Map(scored.map((n) => [n.id, n]));
  const results: SearchHit[] = Array.from(fused.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id, score]) => {
      const n = byId.get(id)!;
      return {
        id,
        title: n.title,
        score: Number(score.toFixed(6)),
        snippet: makeSnippet(q, n.title, n.content),
        matchedTerms: n.matchedTerms,
        signals: { keyword: n.keywordScore > 0, semantic: queryVec !== null && n.cosine >= SEMANTIC_MIN_COSINE },
      };
    });

  return {
    mode: opts.mode,
    effectiveMode: mode,
    degraded,
    provider: emb.provider,
    results,
    took: Date.now() - t0,
  };
}

// ---------------------------------------------------------------------------
// evidence spans for grounded answers
// ---------------------------------------------------------------------------

export interface EvidenceChunk {
  index: number; // 1-based citation id
  noteId: string;
  noteTitle: string;
  chunkIndex: number;
  span: string; // the excerpt, trimmed to a citable span
  coverage: number; // fraction of question terms present in the span
  cosine: number; // span-level cosine similarity
  score: number; // fused evidence score
}

export interface EvidenceBundle {
  evidence: EvidenceChunk[];
  bestCoverage: number;
  bestCosine: number;
  refuses: boolean;
  refusalReason: string | null;
  candidateNotes: number;
  mode: SearchMode;
  effectiveMode: SearchMode;
  degraded: boolean;
  took: number;
}

/** Split note content into citable paragraph-ish chunks (frontmatter stripped). */
export function chunkText(text: string, minChars = 160, maxChars = 900): string[] {
  let body = text;
  const fm = body.match(/^---\n[\s\S]*?\n---\n/);
  if (fm) body = body.slice(fm[0].length);
  // NOTE: fenced code blocks are KEPT as evidence — a kanban note's whole body
  // is a code fence, and it must remain citable like any other note content.
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 0);
  const chunks: string[] = [];
  let cur = "";
  for (const p of paragraphs) {
    if ((cur + " " + p).length > maxChars && cur.length >= minChars) {
      chunks.push(cur.trim());
      cur = p.length > maxChars ? p.slice(0, maxChars) : p;
    } else {
      cur = cur ? cur + " " + p : p;
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  // a leading H1 duplicating the title is noise in evidence spans
  return chunks.filter((c) => c.replace(/^#+\s*/, "").length > 40);
}

/** Fused evidence retrieval for one question. */
export async function retrieveEvidence(opts: {
  question: string;
  topK?: number;
  candidateNotes?: number;
  mode?: SearchMode; // keyword = keyword signals only (no cosine anywhere)
}): Promise<EvidenceBundle> {
  const t0 = Date.now();
  const topK = Math.min(8, Math.max(1, opts.topK ?? 5));
  const mode = opts.mode ?? "hybrid";
  const search = await searchNotes({
    query: opts.question,
    mode,
    limit: Math.max(topK * 2, opts.candidateNotes ?? 8),
  });

  const terms = queryTerms(opts.question);
  const useSemantic = mode !== "keyword" && search.provider && !search.degraded;
  const qVec = useSemantic ? getEmbeddingProvider()!.embed(opts.question) : null;
  const noteRows = await db.note.findMany({
    where: { id: { in: search.results.map((r) => r.id) } },
    select: { id: true, title: true, content: true },
  });
  const byId = new Map(noteRows.map((n) => [n.id, n]));

  interface RawChunk { noteId: string; noteTitle: string; chunkIndex: number; span: string; coverage: number; cosine: number }
  const raw: RawChunk[] = [];
  for (const hit of search.results) {
    const note = byId.get(hit.id);
    if (!note) continue;
    const chunks = chunkText(note.content);
    chunks.forEach((span, chunkIndex) => {
      const low = span.toLowerCase();
      let hits = 0;
      for (const t of terms) if (low.includes(t)) hits += 1;
      const titleBoost = terms.some((t) => note.title.toLowerCase().includes(t)) ? 0.15 : 0;
      const spanCos = qVec ? cosine(qVec, getEmbeddingProvider()!.embed(span)) : 0;
      raw.push({
        noteId: note.id,
        noteTitle: note.title,
        chunkIndex,
        span,
        coverage: terms.length ? hits / terms.length : 0,
        cosine: spanCos,
      });
    });
  }

  // score: coverage leads (question terms are the honest signal for hashed
  // embeddings), cosine refines, title match adds a nudge
  const scoredChunks = raw
    .map((c) => {
      const titleMatch = terms.some((t) => c.noteTitle.toLowerCase().includes(t)) ? 0.15 : 0;
      const score = c.coverage * 0.6 + Math.max(0, c.cosine) * 0.3 + titleMatch;
      return { ...c, score };
    })
    .sort((a, b) => b.score - a.score);
  // diversity: at most 2 spans per note so one long note cannot eat the window
  const perNote = new Map<string, number>();
  const evidence: EvidenceChunk[] = [];
  for (const c of scoredChunks) {
    if (evidence.length >= topK) break;
    const n = perNote.get(c.noteId) ?? 0;
    if (n >= 2) continue;
    perNote.set(c.noteId, n + 1);
    evidence.push({
      index: evidence.length + 1,
      noteId: c.noteId,
      noteTitle: c.noteTitle,
      chunkIndex: c.chunkIndex,
      span: c.span.length > 700 ? c.span.slice(0, 700) + "…" : c.span,
      coverage: Number(c.coverage.toFixed(3)),
      cosine: Number(c.cosine.toFixed(3)),
      score: Number(c.score.toFixed(3)),
    });
  }

  const bestCoverage = evidence.reduce((m, e) => Math.max(m, e.coverage), 0);
  const bestCosine = evidence.reduce((m, e) => Math.max(m, e.cosine), 0);
  const coveragePass = evidence.some((e) => e.coverage >= EVIDENCE_MIN_COVERAGE);
  const cosinePass = evidence.some((e) => e.cosine >= EVIDENCE_MIN_COSINE);
  const keywordDirect = search.results.some(
    (r) => r.signals.keyword && (r.matchedTerms ?? []).length >= Math.max(1, Math.floor(terms.length * 0.34))
  );
  const refuses = evidence.length === 0 || !(coveragePass || cosinePass || keywordDirect);

  return {
    evidence,
    bestCoverage,
    bestCosine,
    refuses,
    refusalReason: refuses
      ? evidence.length === 0
        ? "no note in the vault matches the question's terms or meaning"
        : "the closest spans fall below the evidence thresholds"
      : null,
    candidateNotes: search.results.length,
    mode: search.mode,
    effectiveMode: search.effectiveMode,
    degraded: search.degraded,
    took: Date.now() - t0,
  };
}

// ---------------------------------------------------------------------------
// citation validation (§9.4: every citation is checked against the retrieved
// spans — fabricated or out-of-range markers are stripped, and the surviving
// citations map back to the exact note + span that was shown to the model)
// ---------------------------------------------------------------------------

export interface ValidatedCitations {
  text: string; // answer text with invalid markers stripped
  citations: Array<{
    id: number;
    noteId: string;
    noteTitle: string;
    chunkIndex: number;
    span: string;
  }>;
  validIds: number[];
  strippedIds: number[];
}

export function validateCitations(answer: string, evidence: EvidenceChunk[]): ValidatedCitations {
  const byIndex = new Map(evidence.map((e) => [e.index, e]));
  const validIds: number[] = [];
  const strippedIds: number[] = [];
  const used = new Set<number>();

  const text = answer.replace(/\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g, (_full, group: string) => {
    const ids = group.split(",").map((s) => parseInt(s.trim(), 10));
    const keep = ids.filter((id) => byIndex.has(id));
    const drop = ids.filter((id) => !byIndex.has(id));
    for (const id of drop) if (!strippedIds.includes(id)) strippedIds.push(id);
    if (keep.length === 0) return "";
    for (const id of keep) validIds.push(id);
    return "[" + keep.join(",") + "]";
  });

  const citations = Array.from(new Set(validIds))
    .sort((a, b) => a - b)
    .map((id) => {
      const e = byIndex.get(id)!;
      used.add(id);
      return {
        id,
        noteId: e.noteId,
        noteTitle: e.noteTitle,
        chunkIndex: e.chunkIndex,
        span: e.span,
      };
    });

  return { text, citations, validIds: Array.from(new Set(validIds)), strippedIds };
}
