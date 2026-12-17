/**
 * content4.js — v1.2: Section 9.9-9.15 (effort with pacing basis restored —
 * item 12; v1.1's five new sections kept) + Sections 10-12.
 */
module.exports = function buildContent4(H) {
  const { body, bullet, num, h1, h2, tableCaption, dataTable } = H;

  const s9b = [
    h2("9.9 Effort, Dependencies and Sequencing"),
    body("Table 11 consolidates the plan. Effort is expressed in agent-assisted dev-days on the current single-agent setup, matching the pace the worklog shows for comparable features (the 2-app + 2-route + bridge-method increment took roughly two days per iteration) — the number is derived, not asserted. The v1.0 estimate of 46 dev-days was revised to 47 in v1.1, the whole increase landing on Phase 0 (4 to 5 dev-days) to cover the two new robustness items (bootstrap migration, audit dead-drop); this change log records the revision rather than leaving it to a table diff. The sequencing is strict where dependencies are real (Phase 0 must precede 1 and 2; Phase 3 depends on 0) and can otherwise flex."),
    tableCaption("Table 11: Phase plan — effort, dependencies and the findings each phase closes"),
    dataTable(
      ["Phase", "Focus", "Elapsed", "Dev-days", "Depends on", "Closes"],
      [
        ["0", "Trust substrate (revisions, audit, jobs)", "Week 1", "5", "—", "F1, F8"],
        ["1", "Local-first vault (files + two-way sync + import)", "Weeks 2-3", "6", "Phase 0 (revisions record disk edits)", "F2"],
        ["2", "Hybrid search + grounded answers + suggested questions", "Weeks 3-5", "8", "Phases 0, 1", "F3, F4"],
        ["3", "Capture pipeline + privacy redaction + rolling summaries", "Weeks 5-7", "8", "Phase 0 (queue), Phase 1 (Inbox folder)", "F5"],
        ["4", "Generators (audio overview, mind map, decks, guides)", "Weeks 7-9", "8", "Phase 2 (grounding for outlines)", "F9"],
        ["5", "MCP server + clipper + bridge manifest", "Weeks 9-11", "6", "Phase 3 (capture gate for clipper)", "F7"],
        ["6", "Self-test, five verify suites, Docker, health, observability", "Weeks 11-13", "6", "Phases 0-5 (what the suites assert)", "F6, F10"],
        ["", "Total", "13 weeks", "47", "", ""],
      ],
      [10, 27, 15, 12, 21, 15],
      { zebra: true, size: 19 }
    ),
    h2("9.10 Deliberately Out of Scope"),
    body("Five adjacent ambitions are consciously excluded so the roadmap stays honest: multi-user accounts, roles and RBAC (the shell is a single-user local tool; a single optional ingest token in Phase 5 is the only auth-shaped thing we add); an end-to-end encrypted sync service (our answer is files plus the user\u2019s own sync: git, Syncthing, a drive); publishing/hosting (same argument); native mobile apps (the responsive web shell is adequate); and realtime collaboration (the app-to-app bus covers in-shell coordination without an operational relay). Each is revisitable after Phase 6 without rework, because none touches the phases\u2019 contracts. Brain OS\u2019s auth surface and socket.io dependency (Section 4.6) are specifically what we decline to inherit."),
    h2("9.11 Data Migration Plan"),
    body("The 46 existing notes (Table 2) must be migrated without data loss, and each transition that could lose them is covered:"),
    num(1, "**Phase 0:** bootstrap revisions for existing notes via scripts/seed-initial-revisions.mjs (idempotent; every note gets a synthetic migration revision, so history is continuous from day one)."),
    num(2, "**Phase 1:** initial vault export of all 46 notes to VAULT_ROOT; boot reconciliation verifies sync and repairs stuck rows."),
    num(3, "**Phase 3:** re-classify existing Quick Capture notes through the new capture gate via scripts/reclassify-quick-capture.mjs, so old captures gain routing, dedup and redaction metadata."),
    h2("9.12 UX/UI Design Principles"),
    body("Audit and citations are **secondary surfaces** (right sidebar, hover-reveal) — they never block authoring. Conflicts surface as **inline banners**, not modals. Generators are **one-click from the command palette** and **one button in the editor toolbar**. The 409 three-way merge (theirs / ours / both) is the only conflict UI the vault needs."),
    h2("9.13 Observability"),
    body("**Structured logs:** JSON-formatted via src/lib/logger.ts with traceId. **Metrics endpoint:** /api/metrics exposes Prometheus-compatible metrics (queue depth, vault sync status, embedding cache hit rate, generator cost-to-date). **Error tracking:** /api/errors returns the last 100 unhandled exceptions. These surfaces are built by Phase 6 (Section 9.8) — intent and execution meet in the same plan."),
    h2("9.14 Rollback Strategy"),
    body("Every phase is additive, so every phase can be rolled back by disabling the new features via environment variables (VAULT_ENABLED=false, SEARCH_MODE=keyword, CAPTURE_ENABLED=false) — cheap insurance, no migration reversal. The DB remains authoritative at all times; the vault mirror can always be rebuilt from it."),
    h2("9.15 Post-Phase-6 Roadmap (Phase 7+ Candidates)"),
    num(1, "Persisted knowledge graph (replacing derived [[links]])."),
    num(2, "FTS5 keyword search replacing the substring scan."),
    num(3, "Neural embedding model swap (behind the provider flag)."),
    num(4, "Bases-like query views over the vault."),
    num(5, "Native mobile shell (React Native or Capacitor)."),
  ];

  // ---------------------------------------------------------------- 10. risks (v1.1 register kept)
  const s10 = [
    h1("10. Risks and Mitigations"),
    body("Six risks dominate the roadmap. Each is stated with its likelihood, impact and a concrete mitigation that is already part of a phase — none requires new invention beyond the plan, which is the point of sequencing the phases as Section 9 does."),
    tableCaption("Table 12: Risk register"),
    dataTable(
      ["Risk", "Likelihood", "Impact", "Mitigation (phase)"],
      [
        ["Vault sync conflicts: shell and disk editor write the same note concurrently", "High", "Data loss or silent divergence", "Revisions on every write; hash-based 409 detection; boot reconciliation; three-way merge banner in the editor (Phases 0-1)"],
        ["Deterministic hashed embeddings underdeliver on recall, hurting grounded answers", "Medium", "F3/F4 fixes look done but are not", "Provider-flagged embedding interface from day one; hybrid RRF still includes keyword + recency signals; the 10-question golden set gates Phase 2 acceptance"],
        ["Generator cost/latency: audio overviews and decks multiply LLM calls per note", "Medium", "Slow, expensive one-click actions", "On-demand only (never background); script + asset caching by content hash; 20,000-word guardrail; asset reuse via the sha256 ledger (Phase 4)"],
        ["Privacy redaction false positives mangle legitimate notes (keys, code snippets)", "Medium", "User trust in the capture pipeline", "Redaction counts stamped in metadata (never silent); patterns configurable in Settings; audit event per redaction; reveal-original into an access-controlled table (Phase 3)"],
        ["Bridge surface growth outpaces sandboxing as apps multiply", "Medium", "A mounted app reaches methods it should not", "Versioned bridge manifest + per-app method allowlist from App.permissions + declared-requirements mount refusal (Phase 5)"],
        ["Scope creep: the 27-app platform tempts feature work before foundations land", "High", "Roadmap stalls at Phase 2", "App count frozen during Phases 0-2; new surface allowed only as generators/commands over existing routes (Phase 4 pattern)"],
      ],
      [34, 10, 14, 42],
      { zebra: true, size: 19 }
    ),
    body("The register is intentionally short. The classic failure mode for a plan like this is not any single technical risk — it is starting Phase 2 without Phase 0, or shipping generators without grounding. The dependency column of Table 11 exists to make that failure visible before it happens."),
  ];

  // ---------------------------------------------------------------- 11. conclusions (v1.1 kept + status)
  const s11 = [
    h1("11. Conclusions and Immediate Next Steps"),
    body("The comparison settles the strategic question this review was commissioned to answer. Of the four systems reviewed, only the Obsidian Shell combines a live multi-app platform with seven working AI modalities. The other three each excel on one axis — Obsidian on authoring, NotebookLM on grounding, Brain OS on trust — and fail on the others. Our opportunity is not to become any one of them, but to be the only system that unifies all four value propositions in a single local-first workspace."),
    body("The right move is to port the trust plane, open the vault to the filesystem, ground the AI, and rewire our modalities into transformations. Phases 0-6 get there in roughly 13 weeks of agent-assisted effort without breaking any of the 27 existing apps."),
    body("Immediate next steps, in order:"),
    num(1, "Approve the phase order and the 47-day estimate. (Approved with this edition — see Document History.)"),
    num(2, "Stand up Phase 0 (5 days): schema, audit, jobs, bootstrap migration. (Started December 17, 2026 — see Document History.)"),
    num(3, "Cut the gold-standard comparison artifact: keep one .md file round-tripping through the vault mirror as the standing acceptance test."),
    num(4, "Adopt the Brain OS test convention immediately: one verify suite per phase, committed as it lands (Phase 0\u2019s suite ships with the phase)."),
    num(5, "Re-run this comparative review after Phase 4 to re-score the capability matrix (Table 7) and radar (Figure 2) — they are designed to be re-scored to show movement."),
  ];

  // ---------------------------------------------------------------- 12. sources (v1.1 list kept)
  const s12 = [
    h1("12. Sources and References"),
    body("Primary sources consulted for this review, December 17, 2026. Repository claims are verified against the working trees on disk; product claims are verified against the public pages listed here."),
    body("1. OBA-ultimate repository (Project Brain OS), cloned and audited December 17, 2026 — including the Prisma schema (13 models), 26 engine modules, 39 API routes, 10 verification suites (2,955 lines, 273 checks), the MCP server, the Python desktop agent, and the Docker/Caddy deployment set.", { size: 21 }),
    body("2. Obsidian.md product homepage (features, philosophy, Sync, Publish, plugins, mobile) and public changelog current to Desktop v1.16.0 (December 2, 2026).", { size: 21 }),
    body("3. Google NotebookLM / Gemini Notebook product page (audio overviews, mind maps, slide decks, video overviews): notebook.google.com.", { size: 21 }),
    body("4. Wonder Tools, \u201cNotebookLM: The Complete Guide\u201d (December 6, 2025) — source limits (50 free / 300 Pro sources; 100 / 500 notebooks; 200 MB / 500,000 words per source; per-tier research quotas), source types, collaboration and publishing.", { size: 21 }),
    body("5. Google blog, \u201c6 ways to use NotebookLM to master any subject\u201d — flashcards, quizzes, reports and other study outputs.", { size: 21 }),
    body("6. Obsidian Observer (Medium), \u201cObsidian\u2019s New Bases Feature is The Biggest Update Since Properties\u201d — .base files as vault-resident database views.", { size: 21 }),
    body("7. Obsidian Shell internal worklog.md (build evidence: RPC method counts, AI route verification records with byte sizes, app-bus verification session) and live SQLite database (db/custom.db), audited December 17, 2026.", { size: 21 }),
  ];

  return { s9b, s10, s11, s12 };
};
