/**
 * content2.js — Section 3 (Executive Verdict and Scorecard) + Section 4 (Structural Comparison).
 */
module.exports = function buildContent2(H) {
  const { body, h1, h2, tableCaption, dataTable } = H;

  const s3 = [
    h1("3. Executive Verdict and Scorecard"),
    h2("3.1 The verdict"),
    body("Read as a plan, v1.1 is the stronger document. It states the product thesis before any evidence, converts the blueprint's definition of done into ten measurable baseline-to-target metrics, and hardens every phase with specific, testable mechanisms: a bootstrap migration so the 43 existing notes enter the revision history on day one, an audit dead-drop so a failed audit write is replayed rather than lost, a three-way merge UI for sync conflicts, chokidar-based file watching, a fully specified shell-hash-v1 embedding with a keyword-only degraded mode, a golden smoke set gating Phase 2, user-configurable redaction patterns and fold windows, a 20,000-word generator guardrail with a machine-readable output contract, an optional HTTP+SSE transport for MCP, and named suite counts (60 checks across five suites) wired into a GitHub Actions pipeline. Its five new sections — migration, UX principles, observability, rollback and the post-Phase-6 roadmap — close holes that v1.0 acknowledged only implicitly, and its re-estimate from 46 to 47 dev-days is honest arithmetic for the added Phase 0 scope."),
    body("Read as a record, v1.0 remains the stronger document, and by a wider margin. The revision demoted exactly the parts that made the original review auditable: the 24-row capability matrix, the architecture comparison and both figures survive only as \u201csee the original document\u201d pointers that cannot be resolved inside v1.1; the per-phase task lists and acceptance criteria — the file paths, routes and pass/fail gates an executing engineer works from — were stripped from six of the seven phases; the Phase 4 body now describes only the audio generator while the thesis three paragraphs earlier still promises mind maps and study decks; and the mounted-app inventory lists 26 apps against a repeated claim of 27. A document whose stated method is that \u201cevery finding cites the matrix row or table that evidences it\u201d cannot, in the same draft, delete the matrix. The canonical blueprint therefore has to be a merge: v1.1's skeleton and additions, v1.0's evidence and scaffolding, plus two defect fixes.", { keepNext: true }),
    h2("3.2 Scorecard"),
    tableCaption("Table 2: Version scorecard by dimension"),
    dataTable(
      ["Dimension", "v1.0 (delivered artifacts)", "v1.1 (revised draft)", "Advantage"],
      [
        ["Strategic framing", "Thesis buried in conclusions; no numeric targets", "Section 0 thesis plus 10 measurable success criteria", "v1.1"],
        ["Evidence and traceability", "Complete: 24-row matrix, radar, charts, inventories, receipts, numbered and cross-referenced", "Demoted to two dangling pointers; 0 figures; key inventories cut", "v1.0"],
        ["Blueprint robustness", "Sound phase narrative; no migration, rollback or ops story", "~24 concrete additions plus 5 new operational sections", "v1.1"],
        ["Implementation-grade detail", "File-level task lists and acceptance criteria in 7 of 7 phases", "0 of 7 task lists; acceptance survives in Phase 0 only", "v1.0"],
        ["Internal consistency", "All counts reconcile; continuous numbering", "26 apps listed vs 27 claimed; Phase 4 narrower than its own thesis", "v1.0"],
        ["Standalone completeness", "Self-contained 31-page artifact", "Depends on v1.0 for matrix, radar, architecture table and figures", "v1.0"],
        ["Effort honesty", "46 dev-days with pacing basis", "47 dev-days matching the added Phase 0 scope (delta undocumented)", "v1.1"],
        ["Executive readability", "Dense but complete", "Front-loaded, crisp, roughly one third the length", "v1.1"],
      ],
      [17, 33, 33, 17],
      { zebra: true }
    ),
    h2("3.3 Bottom line"),
    body("**v1.1 is the better plan; v1.0 is the better record; neither supersedes the other.** The v1.2 merge in Section 9 takes fifteen minutes of editing decisions, touches no engineering, and produces the artifact both drafts are trying to be."),
  ];

  const s4 = [
    h1("4. Structural Comparison: How the Skeleton Changed"),
    h2("4.1 Section map"),
    body("The table below maps every v1.0 element to its v1.1 location. Three structural moves account for the layout change: the thesis and success criteria were pulled from the conclusions into a new Section 0 at the very front; the three appendices were inlined into the sections that use them (the app and bridge inventories into the current-state audit, the schema comparison into the blueprint's principles section); and the gap analysis, blueprint, risks and conclusions were each renumbered one step down, leaving the blueprint as Section 9.", { keepNext: true }),
    tableCaption("Table 3: Section map, v1.0 to v1.1"),
    dataTable(
      ["v1.0 element", "v1.1 location", "Change"],
      [
        ["Executive Summary", "1. Executive Summary", "Condensed (kept)"],
        ["1. Scope, Method and Sources", "2. Scope, Method and Sources", "Condensed; convention paragraph dropped"],
        ["2. Current-State Audit (\u00a72.1\u20132.3)", "3. Current-State Audit (\u00a73.1\u20133.3)", "Renumbered; receipts and 4 metrics rows dropped (R9)"],
        ["\u2014 (new)", "0. Product Thesis and Success Criteria", "Added (thesis relocated + criteria new)"],
        ["Appendix A: Mounted App Inventory (27 apps)", "3.1.1 Mounted App Inventory (26 listed)", "Moved and reduced (R3)"],
        ["Appendix B: Bridge RPC Inventory", "3.1.2 Shell Bridge RPC Inventory", "Moved; forward-compatibility note dropped"],
        ["3. Code Review: Brain OS (\u00a73.1\u20133.9)", "4. Code Review (\u00a74.1\u20134.6)", "Merged and condensed; weaknesses dropped (R7)"],
        ["Table 2: Brain OS module LOC", "\u2014", "Removed (R8)"],
        ["4. Obsidian.md baseline + Table 3 (11 capabilities)", "5. Obsidian.md baseline (no table)", "Condensed; inventory dropped (R8)"],
        ["5. NotebookLM baseline + Table 4 (7 capabilities)", "6. NotebookLM baseline (no table)", "Condensed; inventory dropped (R8)"],
        ["6.1 Code allocation + Figure 1", "7.1 (one sentence)", "Figure lost, pointer only (R1, R2)"],
        ["6.2 Capability matrix (24 rows)", "7.2 (pointer plus two scores)", "Evidence demoted (R1)"],
        ["6.3 Capability profile + Figure 2 (radar)", "7.2 (pointer)", "Figure lost (R1, R2)"],
        ["6.4 Architecture comparison (10 dimensions)", "7.3 (pointer)", "Evidence demoted (R1)"],
        ["6.5 One-line lessons (4 lessons)", "0.1 thesis (3 lessons) + conclusions", "Moved; fourth lesson folded away"],
        ["7. Gap Analysis: Ten Key Findings", "8. Gap Analysis: Ten Key Findings", "Kept; text tightened"],
        ["8.1 Principles and target architecture", "9.1 Guiding Principles and Target Architecture", "Renumbered (kept)"],
        ["Appendix C: Schema comparison (13 rows)", "9.1.1 Data Schema Comparison (7 rows)", "Moved and reduced (R6)"],
        ["8.2\u20138.8 Phases 0\u20136 with Tasks and Acceptance", "9.2\u20139.8 Phases 0\u20136, no task lists", "Scaffolding stripped (R4); additions inserted"],
        ["8.9 Effort table (46 dev-days)", "9.9 Effort table (47 dev-days)", "Re-estimated"],
        ["8.10 Out of scope + definition of done", "9.10 Deliberately Out of Scope", "Definition of done replaced by \u00a70.2 criteria"],
        ["\u2014 (new)", "9.11 Data Migration Plan", "Added"],
        ["\u2014 (new)", "9.12 UX/UI Design Principles", "Added"],
        ["\u2014 (new)", "9.13 Observability", "Added"],
        ["\u2014 (new)", "9.14 Rollback Strategy", "Added"],
        ["\u2014 (new)", "9.15 Post-Phase-6 Roadmap", "Added"],
        ["9. Risks and Mitigations (6 risks)", "10. Risks and Mitigations (6 risks)", "Kept; tightened"],
        ["10. Conclusions and Immediate Next Steps", "11. Conclusions and Immediate Next Steps", "Condensed; thesis moved to \u00a70.1"],
        ["Sources and References (8 items)", "Sources and References (7 items)", "Two Obsidian items merged"],
      ],
      [40, 34, 26]
    ),
    h2("4.2 The three structural moves, assessed"),
    body("Front-loading the thesis is the best structural decision in v1.1. In v1.0 the product thesis appeared as one sentence on the penultimate page; a reader had to absorb 27 pages of audit before learning what the document was building toward. As Section 0, the same sentence plus ten success criteria now define the frame everything else fills, and the success-criteria table gives the phase plan a measurable exit gate that v1.0's prose definition of done only gestured at. Inlining the appendices is more mixed: it improves narrative flow — the app and bridge inventories genuinely belong beside the architecture metrics they summarize — but the appendices also served a reference purpose (the schema mapping especially reads like a lookup table, not prose), and inlining coincided with cutting their content. The renumbering itself is internally consistent; no v1.1 cross-reference points at a v1.0 number."),
    h2("4.3 Numbering discipline"),
    body("v1.0 numbered every artifact continuously — Table 1 through 12, Figure 1 and 2 — and every in-text reference resolved inside the document. v1.1 numbers exactly one table (\u201cTable 1: Obsidian Shell metrics\u201d), leaves its other seven tables unnumbered, carries no figures, and twice points the reader to the original document for the matrix, radar and architecture comparison. For a working draft that is a style lapse; for a document that circulates as the standalone blueprint of record, it is a defect: the reader of v1.1 cannot check a single capability claim against the matrix that allegedly evidences it. Restoring continuous numbering is merge item 2, and it is a prerequisite for merge item 1, because re-importing the evidence only helps if the findings can cite it."),
  ];

  return { s3, s4 };
};
