/**
 * content3.js — Section 7 (Gap analysis) + Section 8 (Implementation Blueprint).
 */
module.exports = function buildContent3(H) {
  const { body, bullet, h1, h2, h3, noteBlock, tableCaption, dataTable } = H;

  // ---------------------------------------------------------------- 7. findings
  const s7 = [
    h1("7. Gap Analysis: Ten Key Findings"),
    body("The comparison yields ten findings, ordered by the damage they do to the product\u2019s core promise (a durable, AI-native second brain). Severity reflects the risk of leaving the gap unaddressed rather than the difficulty of fixing it; the exposure column names the comparator that makes the gap visible. Every blueprint task in Section 8 traces back to at least one finding ID."),
    tableCaption("Table 7: Findings register"),
    dataTable(
      ["ID", "Finding", "Severity", "Exposed by"],
      [
        ["F1", "No trust substrate: no revisions, no audit trail, no durable job queue — AI writes to the vault are unverifiable and unrecoverable", "Critical", "Brain OS"],
        ["F2", "Notes exist only as DB rows: no on-disk .md files, no import/export, no interop with real editors", "Critical", "Obsidian + Brain OS"],
        ["F3", "AI answers are not citation-validated and cannot refuse: queryWiki can assert things the vault does not support", "High", "NotebookLM + Brain OS"],
        ["F4", "Search is a full-table keyword scan (fixed substring weights, no index, no semantic tier)", "High", "Brain OS + NotebookLM"],
        ["F5", "No capture pipeline: no routing, no dedup, no privacy redaction before persistence", "High", "Brain OS"],
        ["F6", "Zero verification culture: 0 lines of tests vs Brain OS\u2019s 273-check committed board", "High", "Brain OS"],
        ["F7", "No external interop: nothing outside the browser can read or write the vault (no MCP, no clipper, no API surface)", "Medium", "Brain OS + Obsidian"],
        ["F8", "No version history or conflict detection on notes (saves overwrite silently)", "Medium-High", "Obsidian Sync + Brain OS"],
        ["F9", "AI outputs are single-format dead ends: seven modalities exist as separate apps, not as one-click transformations of sources", "Medium", "NotebookLM"],
        ["F10", "No operations story: no health endpoint, no self-test, no packaging, no deployment recipe", "Medium", "Brain OS"],
      ],
      [7, 53, 14, 26],
      { zebra: true, size: 19 }
    ),
    body("Two findings deserve narrative emphasis. **F1 and F2 are the same finding at two layers** — the vault is neither trustworthy (no history) nor portable (no files), which together mean a user\u2019s knowledge cannot be verified, recovered, or taken elsewhere. This is the difference between a demo and a brain, and it is why Phases 0 and 1 lead the roadmap. **F9 reframes our biggest asset**: the seven AI modalities were built as apps, but NotebookLM\u2019s lesson is that value concentrates in transformations of a source — the same machinery, reoriented from \u201crun an app, paste something in\u201d to \u201ctake this note and make audio, a mind map, and flashcards from it\u201d. Phase 4 is deliberately cheap because the machinery already exists; it rewires intent, not code, around existing routes."),
    body("Findings F3 and F4 define the quality bar for AI answers. NotebookLM\u2019s entire product depends on never asserting what sources do not support; Brain OS demonstrates the implementation pattern (evidence wrapped as untrusted data, required citations, validation against source spans, explicit refusal with an offline badge). Our queryWiki currently retrieves notes and asks the model to cite wiki links, but nothing checks that a citation covers the claim beside it, and nothing stops a confident answer on an empty vault. The grounded-answer upgrade in Phase 2 — retrieval, span-validated citations, refusal — is what turns the LLM Wiki from a party trick into a research tool."),
  ];

  // ---------------------------------------------------------------- 8. blueprint
  const s8 = [
    h1("8. Implementation Blueprint"),
    h2("8.1 Guiding Principles and Target Architecture"),
    body("The blueprint is governed by five principles. **Additive, not rewrite**: every phase is new tables, new modules and new routes on the existing Next.js 16 + Prisma + bridge architecture; no mounted app is redeveloped. **Trust before intelligence**: the data substrate (Phase 0) lands before any AI upgrade (Phase 2 onward), because grounded answers that cannot be audited or recovered are worthless. **Files as the interface**: once Phase 1 lands, .md files on disk are the truth and the database is the index — the Obsidian lesson. **Ground everything**: every generation cites note ids and text spans, and refuses when evidence is thin — the NotebookLM lesson. **Steal proven designs**: queue, audit, redaction, revision and provenance follow Brain OS\u2019s committed, battle-tested shapes (leases + backoff + dead-letter; never-throw audit writers; redact-before-persist at a single shared gate) rather than novel designs."),
    body("Target architecture after Phase 6: the shell remains the interface; a vault engine (files, revisions, audit, jobs) sits under it; a retrieval layer (hybrid search + embeddings) feeds both the command palette and the grounded-answer service; generators compose existing AI routes over notes; and an MCP server exposes the whole thing to external agents. The app registry and bridge stay untouched at the contract level — only bridge.js grows new optional methods behind a version check."),
    h2("8.2 Phase 0 — Trust Substrate (Week 1, ~4 dev-days, fixes F1, F8)"),
    body("Install the Brain OS trust plane, adapted to our models. Schema: add **NoteRevision** (previous content + hash, source: editor/disk, created timestamp), **AuditEvent** (actor, event type, entity id, details JSON, append-only) and **JobQueue** (kind, payload, status, attempts, maxAttempts, runAfter, lockedAt/By, lastError — generic queue, capture-idempotency later in Phase 3). Engine: src/lib/audit.ts with never-throw writers; src/lib/jobs.ts with leases, exponential backoff and dead-letter. Wire audit + revision into the existing note mutation paths so nothing else changes."),
    bullet("Tasks: prisma/schema.prisma + db push; src/lib/audit.ts; src/lib/jobs.ts + src/lib/job-worker.ts (registered handlers: REINDEX_FOLDER, SYNC_VAULT); POST /api/jobs (action: enqueue|drain); hook saveNote/createNote/deleteNote and ingestWiki to write audit events and revisions."),
    bullet("Acceptance: every note save writes exactly one revision row and one audit event; a failed job retries with visible backoff and reaches dead-letter after max attempts; type-check + lint clean."),
    h2("8.3 Phase 1 — Local-First Vault (Weeks 2-3, ~6 dev-days, fixes F2)"),
    body("Mirror the vault to disk with two-way sync, following Brain OS\u2019s atomic-writer pattern. Add VAULT_ROOT to .env; src/lib/vault.ts renders Note to a .md file (YAML frontmatter from tags/properties, wiki-link bodies preserved), writes via tmp-file + rename, and mirrors deletes. Notes gain a vaultSyncStatus field (pending/synced/failed) with a boot reconciliation pass and a manual /api/vault/sync trigger. The import side walks an existing .md folder into notes (folders become Folder rows, frontmatter becomes tags/properties). Export is the same mirror read backwards — trivial once files exist."),
    bullet("Tasks: src/lib/vault.ts (writeNoteFile, readNoteFile, reconcileVault); src/app/api/vault/sync/route.ts; src/app/api/vault/import/route.ts; editor status chip (synced/pending/failed) in editor-pane.tsx; boot reconciliation hooked into the app layout."),
    bullet("Acceptance: editing a note in the shell updates the .md file on disk within one save; editing the .md in VS Code and pressing Sync updates the DB row (revision recorded, source: disk-sync); a folder of 100 external .md files imports with tags and links intact."),
    h2("8.4 Phase 2 — Grounded AI Over the Vault (Weeks 3-5, ~8 dev-days, fixes F3, F4)"),
    body("Replace the keyword scan with hybrid retrieval, and make queryWiki citation-honest. Retrieval: src/lib/embeddings.ts (deterministic hashed-vector baseline, model tag shell-hash-v1, a NoteVector sidecar table) plus a RRF fusion of keyword score, cosine similarity and recency in /api/search v2 — the same three signals Brain OS fuses, and deliberately behind a provider flag so a neural embedding model can drop in later. Grounding: rewrite queryWiki to retrieve top-k evidence chunks, wrap them as untrusted data, require answers to cite [note-id + span], validate each citation against the retrieved spans, and refuse with an evidence-list response when no chunk scores above threshold (NotebookLM\u2019s contract; Brain OS\u2019s offline-badge pattern). Add suggested questions: a cheap LLM pass per note/folder, cached in note metadata, surfaced in the editor and right sidebar."),
    bullet("Tasks: src/lib/embeddings.ts; src/lib/retrieval.ts (RRF hybrid); /api/search v2 with mode=keyword|semantic|hybrid; src/lib/wiki.ts grounding rewrite; src/app/api/questions/route.ts (suggested questions, cached); command-palette.tsx to surface hybrid results."),
    bullet("Acceptance: a 10-query smoke set answers only from the retrieved notes with valid citations; a question the vault cannot support returns a refusal with the closest evidence list; hybrid mode beats keyword-only on the smoke set; suggested questions render within a second from cache."),
    h2("8.5 Phase 3 — Capture and Memory Engine (Weeks 5-7, ~8 dev-days, fixes F5)"),
    body("Port the capture pipeline, scoped to our model. src/lib/privacy-redactor.ts runs first at every entrypoint (saveNote, capture, ingest): secret patterns (API key prefixes, Bearer headers, PEM blocks, env assignments) are replaced before persistence with a redaction count stamped into metadata. The Zero-Save Capture dialog (Alt+S hotkey) posts to /api/capture, where src/lib/capture-router.ts scores Folder matches (title, keyword fingerprints, existing note titles) with a confidence value and falls back to the Inbox folder; exact duplicates inside a 36-hour window fold into the existing note. Memory: a rolling summary per Folder (recompressed after each capture, token-budgeted) reuses the Phase 0 queue (kind: COMPRESS_FOLDER). Fixes extracted by the LLM land as Action rows (detected, suggested, attempted, verified, failed) so a suggested fix is never counted as a resolution until the user verifies it."),
    bullet("Tasks: src/lib/privacy-redactor.ts; src/lib/capture-router.ts + src/lib/capture.ts; src/app/api/capture/route.ts; Action model + note banner in editor-pane.tsx; Quick Capture app switched to the new endpoint (bridge method capture(text))."),
    bullet("Acceptance: pasting a terminal error creates a note in the right folder with an extracted fix and an Action row; a pasted sk-… key is redacted before the row exists; the same paste twice inside 36 hours folds (occurrence count 2, one note); folder summary regenerates on the queue."),
    h2("8.6 Phase 4 — NotebookLM-Style Generators (Weeks 7-9, ~8 dev-days, fixes F9)"),
    body("Reorient existing AI routes into one-click transformations. **Audio Overview**: an LLM pass turns a note (or a folder digest) into a two-host podcast script, then the existing TTS route synthesizes alternating male/female lines and the result is attached to the note as an asset — no new AI infrastructure, only composition. **Mind Map**: an LLM outline becomes an interactive, collapsible map rendered in-app (lightweight D3/markmap-style component), with a saved Mermaid mindmap block for portability. **Study materials**: extend the Flashcards app to auto-generate a deck from any note (cloze + Q/A via LLM), and add a study-guide/report template to the existing templates engine. Each generator is one command in the palette and one button in the editor."),
    bullet("Tasks: /api/generators/audio (script + TTS composition), /api/generators/mindmap, /api/generators/deck; generator panel component in editor-pane.tsx; flashcards/index.html auto-deck mode; templates seed additions (study guide, meeting report)."),
    bullet("Acceptance: any note can become playable audio in two clicks; mind map renders from a 3-level outline and exports as a Mermaid note; a 500-word note yields a working 8-card deck; all outputs cite their source note."),
    h2("8.7 Phase 5 — Interoperability and Extensibility (Weeks 9-11, ~6 dev-days, fixes F7)"),
    body("Open the shell to the outside world, reusing Brain OS\u2019s proven surfaces. A JSON-RPC 2.0 stdio **MCP server** (scripts/mcp_server.mjs) exposes list_notes, get_note, search, create_note, query_wiki and generate (text/audio/image) by proxying our HTTP API with an ingest token from Settings. A **clipper** bookmarklet posts a page\u2019s title, URL, selection and frontmatter to /api/clipper, which files it as a note through the Phase 3 capture gate (privacy redaction included). The bridge gets a **versioned manifest** (bridge.js v2: method allowlist per app from the App.permissions field) so future growth of the RPC surface stays sandboxed per app."),
    bullet("Tasks: scripts/mcp_server.mjs; src/app/api/clipper/route.ts + bookmarklet at /apps/clipper; bridge.js version + per-app allowlist enforcement in app-pane.tsx; README section on agent access."),
    bullet("Acceptance: an external MCP client lists and searches notes and triggers one wiki query; the bookmarklet clips a live page into the Inbox with source URL; an app whose allowlist omits a method receives a typed refusal."),
    h2("8.8 Phase 6 — Quality, Testing and Operations (Weeks 11-13, ~6 dev-days, fixes F6, F10)"),
    body("Install the verification culture, adapted from the Brain OS board. A **self-test app** (/apps/selftest) runs 10-12 live workflow checks from inside the shell (note CRUD, links, graph, wiki ingest/query, each AI route, vault sync, job drain) and renders pass/fail with details. **Committed suites** under scripts/verify-*.mjs mirror the Brain OS pattern against a fresh clone: core (notes, links, graph, bookmarks), trust (audit, revisions, queue mechanics), vault (sync round-trips), grounded (citation validation, refusal) and capture (routing, folding, redaction) — a target of 60+ checks in five suites, wired into npm run test. A **Dockerfile + compose recipe** packages the shell with the vault volume; a /api/health route reports DB, vault and queue status. CI gate: db:generate, lint, type-check, build, test."),
    bullet("Tasks: public/apps/selftest/index.html; scripts/verify-core.mjs, verify-trust.mjs, verify-vault.mjs, verify-grounded.mjs, verify-capture.mjs; Dockerfile + docker-compose.yml + Caddyfile update; /api/health/route.ts."),
    bullet("Acceptance: npm run test is green on a fresh clone with an empty database (seeding included); docker compose up serves the shell with a persisted vault volume; health endpoint answers with component status."),
    h2("8.9 Effort, Dependencies and Sequencing"),
    body("Table 8 consolidates the plan. Effort is expressed in agent-assisted dev-days on the current single-agent setup, matching the pace the worklog shows for comparable features (the 2-app + 2-route + bridge-method increment took roughly two days per iteration). The sequencing is strict where dependencies are real (0 must precede 1 and 2; 3 depends on 0) and can otherwise flex."),
    tableCaption("Table 8: Phase plan — effort, dependencies and the findings each phase closes"),
    dataTable(
      ["Phase", "Focus", "Elapsed", "Dev-days", "Depends on", "Closes"],
      [
        ["0", "Trust substrate (revisions, audit, jobs)", "Week 1", "4", "—", "F1, F8"],
        ["1", "Local-first vault (files + two-way sync + import)", "Weeks 2-3", "6", "Phase 0 (revisions record disk edits)", "F2"],
        ["2", "Hybrid search + grounded answers + suggested questions", "Weeks 3-5", "8", "Phases 0, 1", "F3, F4"],
        ["3", "Capture pipeline + privacy redaction + rolling summaries", "Weeks 5-7", "8", "Phase 0 (queue), Phase 1 (Inbox folder)", "F5"],
        ["4", "Generators (audio overview, mind map, decks, guides)", "Weeks 7-9", "8", "Phase 2 (grounding for outlines)", "F9"],
        ["5", "MCP server + clipper + bridge manifest", "Weeks 9-11", "6", "Phase 3 (capture gate for clipper)", "F7"],
        ["6", "Self-test, five verify suites, Docker, health", "Weeks 11-13", "6", "Phases 0-5 (what the suites assert)", "F6, F10"],
        ["", "Total", "13 weeks", "46", "", ""],
      ],
      [8, 34, 12, 10, 22, 14],
      { zebra: true, size: 19 }
    ),
    h2("8.10 Deliberately Out of Scope"),
    body("Five adjacent ambitions are consciously excluded, with reasons, so the roadmap stays honest. Multi-user accounts, roles and RBAC: the shell is a single-user local tool, and Brain OS\u2019s auth surface exists because it serves deployments we do not have; a single optional ingest token (Phase 5) is the only auth-shaped thing we add. End-to-end encrypted sync service: Obsidian sells this as a paid service for good reason — it is a product in itself; our answer is files + the user\u2019s own sync (git, Syncthing, a drive). Publishing/hosting: same argument. Native mobile apps: the responsive web shell is adequate, and Obsidian\u2019s v1.16 native-mobile investment shows what that lane actually costs. Realtime collaboration (presence, shared editing): socket.io relays are an operational burden with no current user; the app-to-app bus covers in-shell coordination. Each of these is revisitable after Phase 6 without rework, because none touches the phases\u2019 contracts."),
    noteBlock("Definition of done for the blueprint: all seven phases merged, npm run test green on a fresh clone, an external MCP client reading the vault, a note edited in VS Code reflected in the shell, and one notebook whose audio overview, mind map and flashcard deck were all generated from a single existing note."),
  ];

  return { s7, s8 };
};
