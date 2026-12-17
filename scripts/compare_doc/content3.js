/**
 * content3.js — Section 5 (What v1.1 Improves) + Section 6 (What v1.1 Regresses or Breaks).
 */
module.exports = function buildContent3(H) {
  const { body, h1, h2, tableCaption, dataTable } = H;

  const s5 = [
    h1("5. What v1.1 Improves"),
    h2("5.1 Strategic framing: thesis and success criteria"),
    body("The single best addition in v1.1 is its Section 0. The product thesis — a local-first, file-backed, AI-native second brain with auditable notes, citing-or-refusing AI, one-click transformations and MCP access for external agents — existed in v1.0 only as a sentence in the conclusions. v1.1 puts it on page one and, more importantly, binds it to ten measurable success criteria, reproduced below. Each criterion is testable at Phase 6 exit, and the set aligns with the machinery the phases actually build: the suite criterion (\u201c60+ checks, 5 suites\u201d) matches the named Phase 6 counts exactly, the VS Code criterion is enabled by the Phase 1 file watcher, and the citation criterion is what the Phase 2 golden smoke set measures. This is the difference between a document that describes intent and a document that can be audited against its own promises.", { keepNext: true }),
    tableCaption("Table 4: v1.1 success criteria (Section 0.2), reproduced"),
    dataTable(
      ["Metric", "Baseline (today)", "Target (post-Phase 6)"],
      [
        ["Notes recoverable after edit", "0%", "100% (revisions)"],
        ["AI answers with validated citations", "0%", "\u226590% on smoke set"],
        ["Notes editable in VS Code and reflected", "No", "Yes, under 2 s round-trip"],
        ["Vault portable to another editor", "No", "Yes (Obsidian-compatible .md)"],
        ["External agent can list/search notes", "No", "Yes (MCP)"],
        ["Verification suites passing", "0", "60+ checks, 5 suites"],
        ["Time from note to audio overview", "N/A", "Under 30 s"],
        ["Capture pipeline redacts secrets", "No", "Yes, at every entrypoint"],
        ["Job queue retries failures", "No", "Yes, with dead-letter"],
        ["Bridge sandboxed per app", "No", "Yes, versioned manifest"],
      ],
      [40, 26, 34],
      { zebra: true }
    ),
    h2("5.2 Phase-level robustness additions"),
    body("Every phase except the vault mirror itself gains at least one concrete mechanism in v1.1, and each addition closes a question v1.0 left open. The bootstrap migration answers \u201cwhat happens to the 43 notes that already exist when revisions arrive\u201d; the audit dead-drop answers \u201cwhat happens when the never-throw audit writer itself fails\u201d; the keyword-only fallback answers \u201cwhat does the user see when the embedding provider is down\u201d; the redaction audit view answers \u201chow does a user trust a redactor that can make mistakes\u201d. The table lists every addition with the v1.0 gap it closes.", { keepNext: true }),
    tableCaption("Table 5: v1.1 phase additions and the v1.0 gaps they close"),
    dataTable(
      ["Phase", "Addition in v1.1", "What it closes over v1.0"],
      [
        ["0", "Bootstrap migration writes a synthetic revision for every existing note", "No story for the 43 pre-existing notes entering revision history"],
        ["0", "Audit dead-drop (logs/audit-fallback.jsonl) plus boot reconciliation", "Never-throw writer still silently lost events on DB failure"],
        ["0", "Acceptance extended to the dead-drop path", "Acceptance covered revisions and jobs only"],
        ["1", "Three-way merge conflict UI (theirs / ours / both), inline", "\u201cConflict surface in the editor\u201d had no designed interaction"],
        ["1", "chokidar file watcher, 500 ms debounce, boot-time reconciliation", "Disk edits required a manual Sync trigger"],
        ["1", "Assets copied to vault/.attachments/ with sha256 names", "No on-disk policy for images referenced by mirrored notes"],
        ["1", "Performance criterion: 1,000 notes reconcile at boot under 5 s", "No perf budget on the mirror"],
        ["2", "shell-hash-v1 fully specified: 256-dim, L2-normalized, char 4-grams + TF, pure JS", "v1.0 named the model tag only"],
        ["2", "Provider-unavailable fallback: keyword-only mode with explicit UI badge", "Provider flag existed; degraded mode had no UX"],
        ["2", "Golden smoke set: 10 questions with expected answers and source IDs gate acceptance", "Smoke set existed as an acceptance phrase, not a committed gate"],
        ["2", "Suggested-question economics: ~500-token pass, cached forever, regenerated on content-hash change", "\u201cCached\u201d with no cost or invalidation policy"],
        ["3", "Redaction patterns user-configurable in Settings (defaults: sk-, ghp_, AKIA, Bearer, PEM)", "Fixed patterns, reviewable but not editable"],
        ["3", "Redaction audit view with one-click reveal into an access-controlled table", "Counts were stamped but originals had no governed recovery path"],
        ["3", "Configurable fold window (capture.foldWindowHours)", "36-hour window hard-coded, \u201ctunable\u201d only in code"],
        ["4", "Asset model made explicit: sha256 identity, outlives note deletion", "Asset ledger existed only as an appendix schema row"],
        ["4", "Two-host podcast script detail over the existing TTS route", "Audio overview described in one line"],
        ["4", "Cost guardrail: generators refuse notes over 20,000 words without confirmation", "No generator cost control"],
        ["4", "Output contract: assetId, mimeType, sourceNoteId, generatedAt, tokenCost", "No machine-readable generator result"],
        ["5", "Optional HTTP+SSE MCP transport behind the ingest token", "stdio-only server excluded remote clients"],
        ["5", "Clipper auth: short-lived token embedded in the bookmarklet at install time", "Static settings token"],
        ["5", "Manifest mount refusal: apps declare required methods; shell refuses unsupported", "Allowlist enforcement without a declared-requirements contract"],
        ["6", "Named suite counts: 12 + 15 + 10 + 12 + 11 = 60 checks across 5 suites", "\u201cTarget of 60+\u201d with no allocation"],
        ["6", "GitHub Actions pipeline: lint, typecheck, build, test, docker-build per PR", "CI gate listed steps without a platform or PR scope"],
      ],
      [10, 45, 45],
      { size: 19 }
    ),
    h2("5.3 Five new blueprint sections"),
    body("v1.1 also adds five whole sections v1.0 lacked. The Data Migration Plan is the most important: it protects the 43 live notes across the exact transitions that could lose them (Phase 0 bootstrap, Phase 1 initial export with boot reconciliation, Phase 3 re-classification of existing Quick Capture notes through the new capture gate). v1.0's acceptance tests implicitly assumed a greenfield vault; the migration plan is what makes the blueprint safe to run against production data. The UX principles consolidate what v1.0 scattered through phase prose into standing policy — audit surfaces and citations never block authoring, conflicts are inline banners rather than modals, generators live one click away in the palette and one button away in the editor. Observability extends v1.0's health endpoint into traceId-structured logging, a Prometheus-format /api/metrics endpoint (queue depth, vault sync status, embedding cache hit rate, generator cost) and an /api/errors ring buffer. The Rollback Strategy gives every phase a kill switch through environment flags (VAULT_ENABLED, SEARCH_MODE, CAPTURE_ENABLED) with the database authoritative at all times — cheap insurance v1.0 never stated. The Post-Phase-6 Roadmap makes the earlier \u201cre-audit after Phase 4\u201d recommendation concrete by naming the five follow-on candidates, including the two search upgrades (FTS5, neural embeddings) that both versions agree are the known baseline limits."),
    h2("5.4 Effort honesty"),
    body("v1.1 re-estimates the plan from 46 to 47 dev-days, all of the increase landing on Phase 0 (4 to 5 days), which is exactly where the two new robustness items (bootstrap migration and audit dead-drop) were added. The arithmetic is honest and the scope change justifies it. Two nits: the revision never flags that the number moved, so anyone tracking estimates across versions must diff the tables to notice; and v1.0's pacing basis (roughly two dev-days per worklog iteration of comparable size), which made the original estimate arguable from evidence, was dropped, leaving the 47 days asserted rather than derived. Neither changes the verdict: **v1.1 is the more honest estimate**; it should simply carry a change log entry."),
  ];

  const s6 = [
    h1("6. What v1.1 Regresses or Breaks"),
    body("Ten regressions survive the revision. Two are outright defects (R3, R5); the rest are deletions whose cost the revision did not price in. Each item below states what was lost, why it mattered, and where the v1.2 merge in Section 9 repairs it.", { keepNext: true }),
    tableCaption("Table 6: Regression register"),
    dataTable(
      ["ID", "Regression", "Severity", "Repaired by"],
      [
        ["R1", "Evidence layer demoted to dangling \u201csee the original document\u201d pointers (24-row capability matrix, architecture comparison, code-allocation measurements)", "Critical (standalone use)", "Merge items 1\u20132"],
        ["R2", "Both figures lost: code-allocation chart and capability radar", "High", "Merge items 1\u20132"],
        ["R3", "App inventory lists 26 apps while the text claims 27 across 11 categories (Example External dropped, external category with it)", "High (factual)", "Merge item 3"],
        ["R4", "Per-phase file-level task lists and acceptance criteria stripped from Phases 1\u20136", "High", "Merge item 4"],
        ["R5", "Phase 4 body narrowed to the audio generator; mind map and deck/study-guide generators gone while \u00a70.1 and \u00a71 still promise them", "High (contradiction)", "Merge item 5"],
        ["R6", "Schema mapping cut from 13 rows to 7, dropping the Setting and App-registry rows that Phases 3 and 5 depend on", "Medium-High", "Merge item 6"],
        ["R7", "Brain OS weaknesses section dropped; the code review keeps only the praise", "Medium", "Merge item 7"],
        ["R8", "Obsidian and NotebookLM capability inventories and the Brain OS module LOC table dropped", "Medium", "Merge item 8"],
        ["R9", "Verification receipts and the live-vault metrics rows dropped from the audit (byte-size artifacts, bus session, 43-note vault contents)", "Medium", "Merge item 9"],
        ["R10", "Phase 6 loses its Docker/compose/Caddy and /api/health tasks and all acceptance criteria; new \u00a79.13 observability has no implementing phase", "Minor-Medium", "Merge item 10"],
      ],
      [7, 46, 17, 30],
      { size: 19 }
    ),
    body("**R1 — the evidence layer.** v1.0's central methodological promise was that every qualitative score and every finding traces to a matrix row: the Trust score of 1, the AI-breadth score of 5, all ten findings, and the \u201ccomplementary halves\u201d verdict all cited Table 5 or a figure. v1.1 retains the scores, the findings and the verdict, and replaces their evidence with two parenthetical pointers to the original document. Inside v1.1 those references cannot be resolved; a reader must hold both documents open to verify anything. For a blueprint seeking approval, that is the difference between an argument and an assertion."),
    body("**R2 — the figures.** The code-allocation chart (interface-plus-apps versus engine-plus-verification, measured by wc -l) and the eight-axis capability radar were the two fastest conveyors of the review's thesis: same total scale, opposite allocation; complementary halves, merge target visible. v1.1 compresses each to a sentence or a score pair. Charts are re-importable — the data is in v1.0 — but until the merge, v1.1 cannot be shown to a stakeholder and understood in ninety seconds."),
    body("**R3 — the app inventory.** v1.0's inventory carried 27 apps across 11 categories, including Example External under the external category — the placeholder that proves cross-origin iframes mount, which is a platform claim, not a demo. v1.1 repeats \u201c27 apps across 11 categories\u201d in its metrics table, its executive summary and its conclusions, but its own inventory in Section 3.1.1 lists 26 apps across 10 categories. This is the only outright factual error either version contains, and it sits in the section a skeptical reader checks first. Either the row comes back or every count comes down; the recommendation is to restore it, because external mounting is one of the platform's real capabilities."),
    body("**R4 — the implementation scaffolding.** v1.0 gave every phase a task list naming the files to create or touch (src/lib/audit.ts, src/lib/jobs.ts, /api/vault/sync/route.ts, /api/vault/import/route.ts, the editor status chip, the boot reconciliation hook, src/lib/embeddings.ts, src/lib/retrieval.ts, /api/search v2, src/lib/wiki.ts, /api/questions, src/lib/privacy-redactor.ts, src/lib/capture-router.ts, /api/capture, the Action banner, the capture(text) bridge method, /api/generators/*, scripts/mcp_server.mjs, /api/clipper, the self-test app, five verify scripts, Dockerfile and compose) and acceptance criteria that read as pass/fail tests. v1.1 scatters module names through prose and keeps only Phase 0's acceptance. A document titled Implementation Blueprint whose phases carry no task lists and no acceptance gates is a strategy memo; the executing half of v1.0 must come back."),
    body("**R5 — the Phase 4 narrowing.** Section 0.1 promises that every note can become audio, a mind map, or a study deck in one click; the executive summary lists \u201caudio overviews, mind maps, auto-flashcards\u201d as Phase 4 deliverables; and the success-criteria table implies all three. The Phase 4 body, however, now describes only the Asset model, the audio overview, the cost guardrail and the output contract. The mind-map generator (LLM outline into an interactive map, saved as a portable Mermaid block) and the deck and study-guide work (auto-generated flashcard decks, the study-guide template) silently vanished, along with their acceptance tests (a 3-level outline renders and exports; a 500-word note yields a working 8-card deck). F9 cannot be closed by audio alone; the phase body must match its own promises."),
    body("**R6 — the schema mapping.** Cutting Appendix C from 13 rows to 7 removed, among others, the two rows the new features depend on: the Setting model is where Phase 3 stores the user-configurable redaction patterns and capture.foldWindowHours, and where Phase 5 stores the ingest token; the App-registry row is where Phase 5 turns App.permissions into the per-app method allowlist. v1.1 added features that read and write exactly the schema rows it deleted — the strongest internal argument that the cut went too deep. The Users row (deliberately not adopted) and the derived-graph row (a Phase 7+ candidate) were safe to drop; Setting and App-registry are not."),
    body("**R7 — the Brain OS weaknesses.** v1.0 devoted a full section to what the benchmark does badly: the capture-first interface that competes with Obsidian on its weakest axis, the self-declared baseline retrieval (hashed vectors, no FTS5 — stated by the Brain OS team themselves), the modest bipartite graph, the homemade auth surface a local-first tool should not need, the optional socket.io dependency, and the repository hygiene issues including the unreproducible-verification note in the design plan. That section was the \u201csteal with eyes open\u201d safeguard for a blueprint whose core move is porting Brain OS patterns wholesale. v1.1 keeps only the verdict and one hashed-embeddings risk. The risk register partially compensates, but a compressed panel of the six weaknesses should return."),
    body("**R8 — the capability inventories.** The 11-row Obsidian table and 7-row NotebookLM table carried the receipts (source limits of 50 free / 300 Pro, 200 MB / 500,000 words per source, per-tier research quotas) and, more importantly, the third column that mapped every capability to a blueprint phase — the mechanism by which the baselines justified the roadmap rather than decorating it. The lessons paragraphs keep the morals and lose the traceability. Either the tables return or their numbers and phase-mappings fold into the baseline prose."),
    body("**R9 — the receipts.** v1.0's \u201cwhat the shell does well\u201d section cited the worklog evidence: a 288,448-byte WAV from the TTS route, a 137 KB generated JPEG, three genuine web image-search results, and the app-bus verification session with two Echo Bridge and two Whiteboard instances exchanging messages with correct cleanup. Its metrics table carried the live vault (43 notes, 6 folders, 27 registered apps, 1 ingested wiki source) and the code measurements (20 API routes / 614 lines; 11,135 lines of TS/TSX; 4,718 lines of mounted-app HTML). v1.1 asserts the strengths without the receipts, drops four of nine metrics rows, and the 43-note figure now first appears inside the migration plan with no audit provenance. v1.0's stance was \u201cmeasured, not asserted\u201d; the receipts are worth restoring."),
    body("**R10 — the Phase 6 operations story.** v1.1's Phase 6 keeps the self-test app, the five named suites and the CI pipeline, but loses the Dockerfile, compose recipe, Caddyfile update, the /api/health route and the entire acceptance block — docker-build survives only as a CI step. Meanwhile the new Section 9.13 promises structured logs, /api/metrics and /api/errors that no phase is tasked to build. The observability section is a genuine improvement; it simply needs its implementing tasks restored to Phase 6 so intent and execution meet."),
  ];

  return { s5, s6 };
};
