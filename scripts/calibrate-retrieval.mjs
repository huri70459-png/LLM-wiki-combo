// Calibration probe for Phase 2 retrieval — golden smoke set vs live vault.
// Run: DATABASE_URL=file:/home/z/my-project/db/custom.db bun scripts/calibrate-retrieval.mjs
import {
  searchNotes,
  retrieveEvidence,
  ensureEmbeddingsFresh,
} from "../src/lib/retrieval.ts";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

// The committed golden smoke set (same file the verify suite gates on)
const GOLDEN = JSON.parse(
  (await import("node:fs")).readFileSync(
    new URL("./golden-smoke-set.json", import.meta.url).pathname,
    "utf8"
  )
).questions.map((g) => ({ q: g.q, expect: g.expectedTitles }));
const REFUSAL = [
  { q: "What was the company's quarterly revenue growth in fiscal year 2024?" },
  { q: "What is the recipe for beef wellington with red wine sauce?" },
];

const titleToIds = new Map();
for (const n of await db.note.findMany({ select: { id: true, title: true } })) {
  const arr = titleToIds.get(n.title) ?? [];
  arr.push(n.id);
  titleToIds.set(n.title, arr);
}
const resolveExpect = (expect) => expect.flatMap((t) => titleToIds.get(t) ?? []);

const emb = await ensureEmbeddingsFresh();
console.log(`embeddings: provider=${emb.provider} notes=${emb.notes} computed=${emb.computed}`);

function rankOf(results, expectedIds) {
  const r = results.findIndex((r) => expectedIds.includes(r.id));
  return r === -1 ? Infinity : r; // 0-based
}

let kwHits = 0, hybHits = 0, kwRanks = [], hybRanks = [];
console.log("\n--- golden set: keyword vs hybrid (rank of first expected note, 0-based, top-20 window) ---");
for (const g of GOLDEN) {
  const expectedIds = resolveExpect(g.expect);
  const kw = await searchNotes({ query: g.q, mode: "keyword", limit: 20 });
  const hy = await searchNotes({ query: g.q, mode: "hybrid", limit: 20 });
  const kr = rankOf(kw.results, expectedIds);
  const hr = rankOf(hy.results, expectedIds);
  kwRanks.push(kr); hybRanks.push(hr);
  if (kr < 3) kwHits++; if (hr < 3) hybHits++;
  const top3h = hy.results.slice(0, 3).map((r) => r.title).join(" / ");
  const ev = await retrieveEvidence({ question: g.q, topK: 5 });
  console.log(
    `Q: ${g.q}\n  keyword rank=${kr === Infinity ? "MISS" : kr}  hybrid rank=${hr === Infinity ? "MISS" : hr}  evidence=${ev.evidence.length} bestCov=${ev.bestCoverage} bestCos=${ev.bestCosine} refuses=${ev.refuses}\n  hybrid top3: ${top3h}`
  );
}
const mrr = (rs) => rs.reduce((s, r) => s + (r === Infinity ? 0 : 1 / (r + 1)), 0) / rs.length;
console.log(`\nkeyword recall@3=${kwHits}/10 MRR=${mrr(kwRanks).toFixed(3)}  |  hybrid recall@3=${hybHits}/10 MRR=${mrr(hybRanks).toFixed(3)}`);

console.log("\n--- refusal probes ---");
for (const r of REFUSAL) {
  const ev = await retrieveEvidence({ question: r.q, topK: 5 });
  console.log(`Q: ${r.q}\n  refuses=${ev.refuses} reason=${ev.refusalReason} evidence=${ev.evidence.length} bestCov=${ev.bestCoverage} bestCos=${ev.bestCosine}`);
}

await db.$disconnect();
