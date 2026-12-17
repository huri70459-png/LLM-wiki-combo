/**
 * content1.js — Executive Summary (front matter) + Sections 1-2.
 */
module.exports = function buildContent1(H) {
  const { body, h1, h2, tableCaption, dataTable } = H;

  const execSummary = [
    h1("Executive Summary"),
    body("This document compares the two existing revisions of the **Comparative Review and Implementation Blueprint** for the Obsidian Shell and recommends which text becomes canonical. Version 1.0 is the delivered artifact set: a 31-page DOCX/PDF dated December 17, 2026, carrying 12 numbered content tables, 2 figures, 3 appendices and a 46-dev-day, 7-phase plan. Version 1.1 is the revised draft supplied the same day, presented as fully integrating the strategic, structural and technical improvements discussed after delivery: the appendices are inlined, a new opening section states the product thesis and ten measurable success criteria, and roughly two dozen concrete robustness additions are woven into the phases."),
    body("The comparison finds that **v1.1 is the better plan and v1.0 is the better record**. v1.1 genuinely strengthens the blueprint: it adds a bootstrap migration for the 43 existing notes and an audit dead-drop to Phase 0, a three-way merge UI, file watching and asset handling to Phase 1, an embedding specification with a keyword-only fallback and a golden smoke set to Phase 2, user-configurable redaction to Phase 3, cost guardrails and output contracts to Phase 4, hardened interop to Phase 5, and named verification-suite counts plus a CI pipeline to Phase 6 — re-estimating the effort honestly from 46 to 47 dev-days. It also adds five new sections (data migration, UX principles, observability, rollback strategy, post-Phase-6 roadmap) that v1.0 lacked entirely."),
    body("But the revision pays for its focus by demoting v1.0's evidence apparatus: the 24-row capability matrix, the architecture comparison and both figures are replaced with pointers to \u201cthe original document\u201d; the per-phase file-level task lists and acceptance criteria are stripped from six of seven phases; the Phase 4 body narrows to audio-only while its own thesis still promises mind maps and study decks; and the app inventory now lists 26 apps while claiming 27 — the one outright factual error introduced by the revision."),
    body("The recommendation is therefore not to choose between the drafts but to **cut a v1.2 merge**: adopt the v1.1 skeleton, re-import the v1.0 evidence and implementation scaffolding, and fix the two defects. Section 9 provides a twelve-item merge checklist. Because the merge touches only review text — the Phase 0 work items are identical in both versions, and v1.1 actually strengthens Phase 0 — the phase order and the 47-day estimate can be approved now, with Phase 0 started immediately and v1.2 finished in parallel before the Phase 0 review."),
  ];

  const s1 = [
    h1("1. Purpose, Basis and Method"),
    body("Two revisions of the same blueprint now circulate. Version 1.0 was delivered as the finished review artifact — a Word document and its rendered PDF, 31 A4 pages, approximately 10,000 words, with 12 numbered content tables, 2 embedded figures and 3 appendices (mounted-app inventory, bridge RPC inventory, schema comparison). Version 1.1 arrived as a revised draft text, roughly one third the prose volume, describing itself as the complete revision that inlines the appendices, adds the agreed sections and tightens the executive summary and conclusions. Before the team approves the phase sequence and starts Phase 0, it needs to know which text is canonical, exactly what changed between them, and whether anything broke in transit. This document answers those three questions."),
    h2("1.1 Basis of each version"),
    body("For v1.0, the delivered DOCX was extracted programmatically — every paragraph, heading, table and image reference read in document order — so the structure and every quantitative claim cited here come from the artifact itself, not from memory of writing it. The rendered PDF was checked independently for page count and caption numbering. For v1.1, the audited object is the draft text exactly as supplied. Every count in this comparison — apps listed, tables, figures, dev-day sums, schema rows, suite check counts — was verified by script against both texts rather than read by eye; the two failures that verification surfaced are reported in Sections 6 and 8."),
    h2("1.2 Reading conventions"),
    body("Throughout this comparison, \u201cv1.0\u201d is the delivered artifact set and \u201cv1.1\u201d is the revised draft. Changes are typed as **Added** (new in v1.1), **Changed** (present in both, altered), **Moved** (relocated, including the appendix inlining), **Removed** (deleted without replacement), and **Regression** (a removal or alteration that damages the document). Regressions are numbered R1 through R10 and each carries a severity and a pointer into the v1.2 merge checklist. This document compares the two versions of the blueprint; it does not re-argue the underlying product comparison against OBA-ultimate, Obsidian.md and NotebookLM, which both versions share and which v1.0 evidences in full."),
  ];

  const s2 = [
    h1("2. The Two Versions at a Glance"),
    body("The quantitative deltas between the versions are small in count and large in kind. Nothing was randomized: the prose shrank by design, the blueprint grew by design, and the losses concentrate in two places — the evidence layer and the implementation scaffolding.", { keepNext: true }),
    tableCaption("Table 1: Quantitative deltas between v1.0 and v1.1"),
    dataTable(
      ["Property", "v1.0 (delivered artifacts)", "v1.1 (revised draft)", "Reading"],
      [
        ["Rendered length", "31 A4 pages", "Text-only draft (roughly one third the prose)", "Deliberate condensation"],
        ["Prose volume", "~10,000 words", "~2,900 words", "Compressed throughout"],
        ["Top-level structure", "10 sections + 3 appendices", "13 sections (0\u201312), no appendices", "Appendices inlined"],
        ["Content tables", "12, numbered Table 1\u201312", "8, only one numbered", "Numbering discipline lost"],
        ["Figures", "2 (code allocation, capability radar)", "0, two pointers to the original", "Evidence layer demoted"],
        ["Findings", "10 (F1\u2013F10)", "10, text tightened", "Unchanged"],
        ["Risk register", "6 risks", "6 risks, tightened", "Unchanged"],
        ["Phases", "7, 46 dev-days (Phase 0: 4)", "7, 47 dev-days (Phase 0: 5)", "Honest re-estimate"],
        ["Per-phase task lists", "7 of 7 phases", "0 of 7 phases", "Scaffolding stripped (R4)"],
        ["Per-phase acceptance criteria", "7 of 7 phases", "1 of 7 (Phase 0 only)", "Scaffolding stripped (R4)"],
        ["App inventory", "27 apps, 11 categories", "26 apps listed; claims 27", "Factual mismatch (R3)"],
        ["Schema mapping", "13 concern rows", "7 rows", "Cut too deep (R6)"],
        ["Sources", "8 items", "7 items (two merged)", "Condensed"],
      ],
      [22, 28, 28, 22]
    ),
    body("Three stories explain the whole table. First, v1.1 deliberately condenses the shared narrative — the baselines, the Brain OS code review and the comparative analysis — to make room at the front for strategy and to keep the document readable; most of that compression is fine and some is an improvement. Second, v1.1 deliberately strengthens the blueprint — every phase gains concrete robustness additions, five new sections cover migration, UX, observability, rollback and the longer roadmap, and the estimate honestly moves from 46 to 47 dev-days. Third, the collateral damage is real but traceable: the evidence apparatus that grounded v1.0's findings now lives only in the v1.0 artifacts, and the file-level task lists and acceptance criteria that made the blueprint executable were not carried over. Sections 5 and 6 itemize the second and third stories; Section 9 turns them into the merge plan."),
  ];

  return { execSummary, s1, s2 };
};
