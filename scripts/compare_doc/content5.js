/**
 * content5.js — Appendix A: Master Change Register + Sources and References.
 */
module.exports = function buildContent5(H) {
  const { body, h1, tableCaption, dataTable } = H;

  const sA = [
    h1("Appendix A: Master Change Register"),
    body("The exhaustive diff behind Sections 4 through 8, in document order. Type codes: Added (new in v1.1), Changed (altered), Moved (relocated), Removed (deleted without replacement), Regression (damaging removal or alteration). R-numbers refer to the regression register in Section 6.", { keepNext: true }),
    tableCaption("Table 10: Master change register, v1.0 to v1.1"),
    dataTable(
      ["#", "Area", "v1.0 to v1.1", "Type"],
      [
        ["1", "Document header", "v1.0 internal \u2192 v1.1 internal, same date", "Changed"],
        ["2", "Table of contents", "10 sections + 3 appendices \u2192 13 sections (0\u201312)", "Changed"],
        ["3", "Product thesis", "One sentence in conclusions \u2192 new \u00a70.1 with three lessons", "Moved"],
        ["4", "Success criteria", "\u2014 \u2192 \u00a70.2 table, 10 measurable metrics", "Added"],
        ["5", "Fourth lesson (from ourselves)", "Standalone bullet \u2192 folded into conclusions", "Removed"],
        ["6", "Scope and method", "LOC-level audit detail \u2192 condensed to counts", "Changed"],
        ["7", "Naming convention paragraph", "Dropped (we/Brain OS, Yes-Partial-No scale)", "Removed"],
        ["8", "Metrics table", "9 rows \u2192 5 rows (routes, source lines, app HTML, live vault dropped)", "Changed"],
        ["9", "Verification receipts", "Byte-size artifacts and bus session cited \u2192 assertions only", "Regression (R9)"],
        ["10", "App inventory (Appendix A)", "27 rows \u2192 inlined as \u00a73.1.1 with 26 rows (Example External dropped)", "Moved + Regression (R3)"],
        ["11", "Bridge inventory (Appendix B)", "\u2192 inlined as \u00a73.1.2; future-methods note dropped", "Moved"],
        ["12", "Brain OS module LOC table", "10 rows \u2192 dropped", "Removed (R8)"],
        ["13", "Brain OS pipeline + privacy", "Two sections \u2192 merged \u00a74.4", "Changed"],
        ["14", "Brain OS interop + quality", "Two sections \u2192 merged \u00a74.5", "Changed"],
        ["15", "Brain OS weaknesses", "Six-weakness section \u2192 dropped", "Regression (R7)"],
        ["16", "Obsidian capability inventory", "11-row table with phase mappings \u2192 feature list", "Regression (R8)"],
        ["17", "NotebookLM capability inventory", "7-row table with source limits \u2192 feature list", "Regression (R8)"],
        ["18", "Code-allocation figure", "Figure 1 (measured LOC) \u2192 one sentence", "Regression (R1, R2)"],
        ["19", "Capability matrix", "24-row Table 5 \u2192 pointer plus two scores", "Regression (R1)"],
        ["20", "Capability radar", "Figure 2 \u2192 pointer", "Regression (R1, R2)"],
        ["21", "Architecture comparison", "10-dimension table \u2192 pointer", "Regression (R1)"],
        ["22", "Findings register", "F1\u2013F10 kept; text tightened; F8 \u201cMedium-High\u201d \u2192 \u201cMed-High\u201d", "Changed"],
        ["23", "Findings narrative emphasis", "Two paragraphs (F1/F2 unity, F9 reframe) \u2192 folded into thesis", "Changed"],
        ["24", "Blueprint principles", "\u00a78.1 \u2192 \u00a79.1", "Moved"],
        ["25", "Schema mapping (Appendix C)", "13 rows \u2192 \u00a79.1.1 with 7 rows (Setting, App-registry dropped)", "Moved + Regression (R6)"],
        ["26", "Phase 0 scope", "+ bootstrap migration, + audit dead-drop with boot reconciliation; 4 \u2192 5 days", "Added"],
        ["27", "Phase 0 task list", "Dropped (audit.ts, jobs.ts, worker handlers, mutation hooks)", "Regression (R4)"],
        ["28", "Phase 1 scope", "+ three-way merge UI, chokidar watcher, .attachments/ sha256, 1,000-note <5 s criterion", "Added"],
        ["29", "Phase 1 task list", "Dropped (vault.ts, sync route, import route, editor chip, boot hook)", "Regression (R4)"],
        ["30", "Phase 2 scope", "+ shell-hash-v1 spec, keyword-only fallback badge, golden smoke set, question cache policy", "Added"],
        ["31", "Phase 2 task list", "Dropped (embeddings.ts, retrieval.ts, search v2, wiki.ts, questions route)", "Regression (R4)"],
        ["32", "Phase 3 scope", "+ configurable patterns, configurable fold window, redaction audit view", "Added"],
        ["33", "Phase 3 task list", "Dropped (capture-router.ts, capture.ts, capture route, Action banner, capture(text) bridge method)", "Regression (R4)"],
        ["34", "Phase 4 scope", "+ Asset model, two-host script detail, 20k-word guardrail, output contracts", "Added"],
        ["35", "Phase 4 generators", "Mind map + decks/study guides dropped from body and acceptance", "Regression (R5)"],
        ["36", "Phase 4 task list", "Dropped (generator routes, generator panel, flashcard auto-deck, template seeds)", "Regression (R4)"],
        ["37", "Phase 5 scope", "+ HTTP+SSE transport, clipper short-lived token, manifest mount refusal", "Added"],
        ["38", "Phase 5 task list", "Dropped (mcp_server.mjs path, clipper route, bookmarklet page, README section)", "Regression (R4)"],
        ["39", "Phase 6 scope", "+ named suite counts (60 checks), GitHub Actions pipeline", "Added"],
        ["40", "Phase 6 tasks", "Dockerfile, compose, Caddyfile, /api/health and acceptance criteria", "Regression (R10)"],
        ["41", "Effort estimate", "46 \u2192 47 dev-days; pacing basis note dropped", "Changed"],
        ["42", "Definition of done", "Prose in \u00a78.10 \u2192 replaced by \u00a70.2 criteria table", "Changed"],
        ["43", "Out of scope", "Five items kept, tightened", "Changed"],
        ["44", "Data migration plan", "\u2014 \u2192 \u00a79.11 (43 notes across Phases 0/1/3)", "Added"],
        ["45", "UX principles", "\u2014 \u2192 \u00a79.12", "Added"],
        ["46", "Observability", "\u2014 \u2192 \u00a79.13 (traceId logs, /api/metrics, /api/errors)", "Added"],
        ["47", "Rollback strategy", "\u2014 \u2192 \u00a79.14 (environment kill switches)", "Added"],
        ["48", "Post-Phase-6 roadmap", "\u2014 \u2192 \u00a79.15 (five candidates incl. FTS5, neural embeddings)", "Added"],
        ["49", "Risk register", "6 risks kept; mitigations tightened with phase anchors", "Changed"],
        ["50", "Conclusions", "Tightened; thesis relocated; five next steps kept", "Changed"],
        ["51", "Sources", "8 \u2192 7 items (Obsidian homepage and changelog merged)", "Changed"],
        ["52", "Table and figure numbering", "Continuous Table 1\u201312, Figures 1\u20132 \u2192 one numbered table, dangling pointers", "Regression (R1)"],
      ],
      [5, 26, 51, 18],
      { size: 18 }
    ),
  ];

  const sources = [
    h1("Sources and References"),
    body("1. Comparative Review and Implementation Blueprint, v1.0 — delivered DOCX and PDF artifacts, December 17, 2026 (31 rendered pages; 12 content tables; Figures 1\u20132; Appendices A\u2013C). Extracted programmatically and machine-audited for this comparison.", { after: 100 }),
    body("2. Comparative Review and Implementation Blueprint, v1.1 — revised draft text as supplied December 17, 2026 (13 sections; 8 tables; no figures; appendices inlined). Audited as supplied; all counts re-measured by script.", { after: 100 }),
    body("3. Verification tooling for this comparison: document-structure extractor over the v1.0 DOCX (paragraphs, tables and image references in document order) and a count-audit pass over both texts (apps listed, tables, figures, dev-day sums, schema rows, suite check counts), December 17, 2026.", { after: 100 }),
    body("4. Underlying sources cited identically by both versions: the OBA-ultimate working tree (Project Brain OS, cloned December 17, 2026); the Obsidian.md product homepage and v1.16.0 changelog; the Google NotebookLM product page and 2025 feature guides (Wonder Tools; Google student-features blog); and the Obsidian Shell internal worklog and live SQLite database.", { after: 100 }),
  ];

  return { sA, sources };
};
