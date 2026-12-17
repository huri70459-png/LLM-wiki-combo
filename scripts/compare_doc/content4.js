/**
 * content4.js — Section 7 (Neutral Changes) + Section 8 (Consistency Audit) + Section 9 (Verdict and v1.2 Merge).
 */
module.exports = function buildContent4(H) {
  const { body, h1, h2, tableCaption, dataTable } = H;

  const s7 = [
    h1("7. Neutral Changes and Condensations"),
    body("Not every difference has a winner. The items below are condensations, relocations or rewordings where v1.1 neither gains nor loses material value, or where a small gain and a small loss cancel out. They are listed so the v1.2 editor knows they need no action beyond a deliberate keep/drop decision.", { keepNext: true }),
    tableCaption("Table 7: Neutral changes"),
    dataTable(
      ["Item", "v1.0 to v1.1", "Assessment"],
      [
        ["Executive summary", "5 paragraphs reduced to 4; comparator texture (2,955-line / 273-check contrast, Brain OS weakness teaser) traded for the crisper \u201cunify all four value propositions\u201d frame", "Wash — cleaner, thinner"],
        ["Conclusions", "Tightened; thesis sentence relocated to \u00a70.1, removing v1.0's duplication between Section 10 and the blueprint preamble", "Slight improvement"],
        ["Findings register", "Same 10 findings and severities; F8 rendered \u201cMed-High\u201d; the two narrative-emphasis paragraphs folded into the thesis", "Wash"],
        ["Risk register", "Same 6 risks, likelihoods and impacts; mitigations tightened, phase anchors kept", "Wash"],
        ["Sources", "8 items to 7; Obsidian homepage and changelog merged into one entry", "Wash — nothing lost"],
        ["Definition of done", "Prose paragraph in \u00a78.10 replaced by the \u00a70.2 criteria table", "Upgrade in measurability; the one-notebook end-state example is gone"],
        ["Bridge forward-compatibility note", "Appendix B's list of future methods (capture(text), getQuestions, generateAudio/Mindmap/Deck, manifest allowlists) dropped", "Slight loss for app authors"],
        ["Estimate pacing basis", "The worklog-derived \u201ctwo dev-days per comparable iteration\u201d note dropped from the effort table", "Slight loss — the number is now asserted, not derived"],
      ],
      [20, 52, 28],
      { size: 19 }
    ),
    body("One judgment call deserves a note. Folding the fourth one-line lesson (\u201cfrom ourselves: the mounted-app platform and the seven AI modalities are the assets the merged system keeps\u201d) out of Section 0.1 looks like a loss, but the same claim now opens and closes the v1.1 conclusions (\u201cthe only system of the four that combines a live multi-app platform with seven working AI modalities\u201d). The information survives; only the symmetry of \u201cfour lessons for four systems\u201d is gone. That is taste, not damage."),
  ];

  const s8 = [
    h1("8. Factual Consistency Audit"),
    body("Every count both versions assert was re-measured from the artifacts. The factual core of the review survived the revision intact; the failures are confined to the two defects already registered (R3, R5) plus deliberate, defensible compression.", { keepNext: true }),
    tableCaption("Table 8: Cross-version consistency of key claims"),
    dataTable(
      ["Claim", "v1.0", "v1.1", "Verdict"],
      [
        ["27 mounted apps", "Inventory lists 27 (incl. Example External)", "Text claims 27; inventory lists 26", "FAIL in v1.1 (R3)"],
        ["11 app categories", "Inventory shows 11 (incl. external)", "Text claims 11; inventory shows 10", "FAIL in v1.1 (R3)"],
        ["23 bridge RPC methods, 5 groups", "6 + 3 + 7 + 4 + 3 = 23", "Same groups, 23", "Consistent"],
        ["6 Prisma models", "Folder, Note, Bookmark, WikiSource, Setting, App", "Same", "Consistent"],
        ["7 AI modalities wired end-to-end", "Listed and evidenced", "Listed", "Consistent"],
        ["43 live notes", "Metrics row: 43 notes, 6 folders, 27 apps, 1 wiki source", "Appears only in \u00a79.11 migration plan", "Consistent claim, weaker provenance (R9)"],
        ["10 findings, F1\u2013F10", "Register with severities", "Same register, tightened text", "Consistent"],
        ["13 elapsed weeks", "Effort table", "Effort table", "Consistent"],
        ["Total effort", "46 dev-days", "47 dev-days", "Intentional change; delta undocumented in v1.1"],
        ["Phase 0 effort", "4 dev-days", "5 dev-days", "Intentional; matches the two added robustness items"],
        ["60+ verification checks in 5 suites", "\u201cTarget of 60+\u201d", "Named counts 12+15+10+12+11 = 60", "Consistent; v1.1 is more precise"],
        ["Schema mapping coverage", "13 concern rows", "7 rows", "Deliberate cut; two dropped rows are load-bearing (R6)"],
        ["Phase 4 generators", "Audio + mind map + decks/guides, with acceptance", "Body describes audio only", "Internal contradiction in v1.1 (R5)"],
        ["24-row capability matrix referenced", "Present as Table 5", "Pointer only, no matrix", "Dangling reference (R1)"],
      ],
      [24, 28, 28, 20],
      { size: 19 }
    ),
    body("The audit's summary reading: the numbers that describe the product (23 methods, 6 models, 7 modalities, 10 findings, 13 weeks) and the numbers that describe the plan (7 phases, 47 days, 60 checks) are sound in both versions. What the revision broke, it broke at the edges — an inventory row, a phase body, and the pointers to its own evidence — which is exactly the shape of a careful-but-hurried edit pass and exactly what the merge checklist repairs."),
  ];

  const s9 = [
    h1("9. Verdict and the v1.2 Merge Plan"),
    h2("9.1 Which text becomes canonical"),
    body("Adopt the **v1.1 skeleton as canonical**: the Section 0 thesis and success criteria, the inlined inventories, the renumbered sections, the phase additions, the five new operational sections and the 47-day estimate are all keepers, and reverting them would throw away the revision's real work. Re-import from **v1.0**: the capability matrix, architecture comparison and both figures (with continuous numbering so every finding can cite its evidence again), the per-phase task lists and acceptance criteria, the three Phase 4 generators, the six schema rows, the Brain OS weaknesses panel, the two capability inventories, the receipts and the live-vault metrics. Until that merge lands, v1.0 remains the document of record for anything that needs to be shown or audited, because v1.1 cannot stand alone. The merge is an editing task measured in hours, not an engineering task."),
    h2("9.2 The v1.2 merge checklist"),
    body("Twelve items, in dependency order; P0 items block circulation of the merged document, P1 items block Phase 0 review sign-off, P2 items are polish.", { keepNext: true }),
    tableCaption("Table 9: v1.2 merge checklist"),
    dataTable(
      ["#", "Action", "Source", "Priority"],
      [
        ["1", "Reinstate the 24-row capability matrix, the 10-dimension architecture comparison and both figures inside \u00a77 of the v1.1 skeleton", "v1.0 \u00a76.2\u20136.4, Figures 1\u20132", "P0"],
        ["2", "Renumber all tables and figures continuously; replace the two \u201csee the original document\u201d pointers with internal references", "Both", "P0"],
        ["3", "Fix the app inventory: restore Example External (27 apps, 11 categories) or correct every prose count to 26/10 — recommendation: restore", "v1.0 Appendix A", "P0"],
        ["4", "Restore per-phase task lists and acceptance criteria to Phases 1\u20136, merging the v1.1 additions into them", "v1.0 \u00a78.3\u20138.8", "P0"],
        ["5", "Restore the Phase 4 mind-map and deck/study-guide generators and their acceptance tests alongside the new audio detail", "v1.0 \u00a78.6", "P0"],
        ["6", "Restore the six dropped schema rows — Setting and App-registry at minimum; Users and derived-graph may stay out with a note", "v1.0 Appendix C", "P1"],
        ["7", "Restore the Brain OS weaknesses as a compressed six-bullet panel in \u00a74", "v1.0 \u00a73.8", "P1"],
        ["8", "Restore the Obsidian and NotebookLM capability inventories, or fold their key numbers and phase mappings into \u00a75\u20136 prose", "v1.0 Tables 3\u20134", "P1"],
        ["9", "Restore the verification receipts and the four dropped metrics rows (API routes, source lines, app HTML, live vault) to \u00a73", "v1.0 \u00a72.1\u20132.2", "P2"],
        ["10", "Re-add Phase 6 operations tasks (Dockerfile, compose, Caddyfile, /api/health) and its acceptance criteria, wired to the new \u00a79.13", "v1.0 \u00a78.8", "P1"],
        ["11", "Add a version change log (v1.0 \u2192 v1.1 \u2192 v1.2) documenting the 46 \u2192 47 estimate revision and each merge item", "New", "P1"],
        ["12", "Re-add the estimate pacing basis and the bridge forward-compatibility note (future methods list)", "v1.0 \u00a78.9 / Appendix B", "P2"],
      ],
      [5, 57, 24, 14],
      { size: 19 }
    ),
    h2("9.3 Decision recommendation"),
    body("The merge touches review text only. The Phase 0 work items are identical in both versions — the three-migration schema, the audit and jobs modules, the wiring into the note mutation paths — and v1.1's Phase 0 is strictly stronger, adding the bootstrap migration and the audit dead-drop that v1.0 lacked. Nothing in Sections 3 through 9 of this comparison changes what a Phase 0 engineer does on Monday morning."),
    body("The recommendation is therefore to decouple the decision from the document work: **approve the phase order and the 47-dev-day estimate now; start Phase 0 immediately; run the v1.2 merge in parallel** (items 1\u20135 first, roughly half a day of editing), and cut v1.2 before the Phase 0 review so the artifact in circulation is self-contained and factually clean. Two standing conventions should also start with Phase 0 regardless of the merge: one committed verify suite per phase, merged as it lands, and the gold-standard .md file round-tripping through the vault mirror as the standing acceptance test — both conventions are already common ground between the versions."),
  ];

  return { s7, s8, s9 };
};
