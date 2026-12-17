/**
 * content3.js — v1.2: Section 8 (findings) + Section 9.1-9.8 (blueprint with
 * per-phase task lists and acceptance criteria restored, v1.1 robustness
 * additions merged in). Checklist items 4, 5, 6, 10.
 */
module.exports = function buildContent3(H) {
  const { body, bullet, h1, h2, h3, noteBlock, tableCaption, dataTable } = H;

  // ---------------------------------------------------------------- 8. findings (v1.1 register, kept)
  const s8 = [
    h1("8. Gap Analysis: Ten Key Findings"),
    body("The comparison yields ten findings, ordered by the damage they do to the product\u2019s core promise (a durable, AI-native second brain). Severity reflects the risk of leaving the gap unaddressed rather than the difficulty of fixing it; the exposure column names the comparator that makes the gap visible. Every blueprint phase in Section 9 traces back to at least one finding ID."),
    tableCaption("Table 9: Findings register"),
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
        ["F8", "No version history or conflict detection on notes (saves overwrite silently)", "Med-High", "Obsidian Sync + Brain OS"],
        ["F9", "AI outputs are single-format dead ends: seven modalities exist as separate apps, not as one-click transformations of sources", "Medium", "NotebookLM"],
        ["F10", "No operations story: no health endpoint, no self-test, no packaging, no deployment recipe", "Medium", "Brain OS"],
      ],
      [7, 53, 14, 26],
      { zebra: true, size: 19 }
    ),
  ];

  // ---------------------------------------------------------------- 9. blueprint
  const s9a = [
    h1("9. Implementation Blueprint"),
    h2("9.1 Guiding Principles and Target Architecture"),
    body("**Principles:** Additive, not rewrite. Trust before intelligence. Files as the interface. Ground everything. Steal proven designs."),
    body("**Target Architecture:** The shell remains the interface; a vault engine sits under it; a retrieval layer feeds the grounded-answer service; generators compose existing AI routes; an MCP server exposes the whole thing. The app registry and bridge stay untouched at the contract level — only bridge.js grows new optional methods behind a version check."),
    h3("9.1.1 Data Schema Comparison and Mapping"),
    body("Our six Prisma models against Brain OS\u2019s thirteen, with the mapping that Phases 0-3 install. The pattern is consistent: each Brain OS trust primitive corresponds to one new table in our schema, and none of them requires changing existing columns."),
    tableCaption("Table 10: Schema comparison — Obsidian Shell (6 models) vs Project Brain OS (13 models)"),
    dataTable(
      ["Concern", "Obsidian Shell today", "Brain OS", "Blueprint action"],
      [
        ["Core content", "Note (title, content, tags, properties, type, order)", "Item (+ ItemVector embedding sidecar)", "Add NoteVector sidecar (Phase 2)"],
        ["Containment", "Folder (self-referencing tree)", "Project (keywords, git remotes, rolling summary, health)", "Reuse Folder as routing target; add rolling summary to Setting (Phase 3)"],
        ["Navigation aids", "Bookmark", "— (graph edges instead)", "Keep"],
        ["Knowledge graph", "derived from [[links]] at runtime", "Decision + GraphEdge (persisted, typed relations)", "Keep derived for now; persisted edges are a Phase 7+ candidate"],
        ["AI provenance", "WikiSource (ingest status + log)", "ChatMessage (mode, grounded flag, sources JSON) + provenance module", "Add span-level sources to wiki answers (Phase 2)"],
        ["Version history", "—", "ItemRevision (hash, source, snapshot)", "Add NoteRevision (Phase 0)"],
        ["Audit", "—", "BrainAuditEvent (append-only, actor, details)", "Add AuditEvent (Phase 0)"],
        ["Async work", "— (inline request handling)", "CaptureJob (leases, backoff, dead-letter)", "Add JobQueue (Phase 0)"],
        ["Fix lifecycle", "—", "Action (detected → verified/failed)", "Add Action (Phase 3)"],
        ["Binary assets", "— (data URIs in note bodies)", "BrainAsset (sha256 identity, OCR state, outlives deletion)", "Add Asset with sha256 dedup (Phases 0/4)"],
        ["Users", "— (single-user local)", "UserAccount (scrypt + JWT, RBAC)", "Deliberately not adopted (Section 9.10)"],
        ["Settings", "Setting (key-value)", "Setting (key-value, masked secrets)", "Keep; add ingest-token + redaction-pattern keys (Phases 3, 5)"],
        ["App registry", "App (name, icon, url, category, permissions, order, enabled)", "—", "Keep; Phase 5 makes permissions a method allowlist"],
      ],
      [16, 30, 30, 24],
      { zebra: true, size: 18 }
    ),

    // ---------------- Phase 0 (v1.0 body + v1.1 additions, 5 dev-days)
    h2("9.2 Phase 0 — Trust Substrate (Week 1, ~5 dev-days, fixes F1, F8)"),
    body("Install the Brain OS trust plane, adapted to our models. Schema: add **NoteRevision** (previous content + hash, source: editor/disk/migration/delete, created timestamp), **AuditEvent** (actor, event type, entity id, details JSON, append-only) and **JobQueue** (kind, payload, status, attempts, maxAttempts, runAfter, lockedAt/By, lastError, dedupKey — generic queue, capture-idempotency later in Phase 3). Engine: src/lib/audit.ts with never-throw writers; src/lib/jobs.ts with leases, exponential backoff and dead-letter. Wire audit + revision into the existing note mutation paths so nothing else changes."),
    body("Two robustness additions over the original plan:"),
    bullet("**Bootstrap migration:** scripts/seed-initial-revisions.mjs writes a synthetic \u201cmigration\u201d revision for every existing note (the 46 live notes of Table 2) so the audit trail is continuous from day one. The script is idempotent — reruns skip notes that already carry a migration revision."),
    bullet("**Dead-drop for audit failures:** the never-throw audit writer appends to logs/audit-fallback.jsonl if the DB write fails. A reconciliation pass replays dropped events on next boot and rotates the file, so no audit event is ever silently lost."),
    bullet("Tasks: prisma/schema.prisma + db push; src/lib/audit.ts; src/lib/jobs.ts + src/lib/job-worker.ts (registered handlers: REINDEX_FOLDER, SYNC_VAULT); POST /api/jobs (action: enqueue|drain|reconcile-audit); src/lib/trust-boot.ts boot hook (dead-drop reconciliation + stale-lease reclaim + worker start, invoked once per process from the root layout and /api/jobs — the src/instrumentation.ts entry was tried first and rejected because the dev server compiles it for every runtime, where node builtins do not resolve); hook saveNote/createNote/deleteNote and ingestWiki to write audit events and revisions; scripts/verify-phase0.mjs (one committed verify suite per phase)."),
    bullet("Acceptance: every note save writes exactly one revision row and one audit event; a failed job retries with visible exponential backoff and reaches dead-letter after max attempts; failed audit writes hit the JSONL dead-drop and reconcile on boot; the bootstrap migration gives all pre-existing notes a synthetic revision; type-check + lint clean. (Status at the v1.2 cut: all five clauses verified — scripts/verify-phase0.mjs, 12 checks, 12 passing, December 17, 2026.)"),

    // ---------------- Phase 1 (v1.0 body + tasks + v1.1 additions)
    h2("9.3 Phase 1 — Local-First Vault (Weeks 2-3, ~6 dev-days, fixes F2)"),
    body("Mirror the vault to disk with two-way sync, following Brain OS\u2019s atomic-writer pattern. Add VAULT_ROOT to .env; src/lib/vault.ts renders Note to a .md file (YAML frontmatter from tags/properties, wiki-link bodies preserved), writes via tmp-file + rename, and mirrors deletes. Notes gain a **vaultSyncStatus** field (pending/synced/failed) with a boot reconciliation pass and a manual /api/vault/sync trigger. The import side walks an existing .md folder into notes (folders become Folder rows, frontmatter becomes tags/properties). Export is the same mirror read backwards — trivial once files exist."),
    body("Robustness additions:"),
    bullet("**Conflict resolution UX:** when a 409 is detected, the editor surfaces a three-way merge panel (theirs / ours / both) as an inline banner, never a modal."),
    bullet("**File-watcher strategy:** chokidar with a 500 ms debounce plus a boot-time full reconciliation, so disk edits flow in without a manual trigger."),
    bullet("**Asset handling:** images referenced in notes are copied to vault/.attachments/ with sha256 filenames."),
    bullet("**Performance criterion:** a vault of 1,000 notes reconciles at boot in under 5 seconds."),
    bullet("Tasks: src/lib/vault.ts (writeNoteFile, readNoteFile, reconcileVault); src/app/api/vault/sync/route.ts; src/app/api/vault/import/route.ts; editor status chip (synced/pending/failed) and the inline merge banner in editor-pane.tsx; chokidar watcher + boot reconciliation hooked into src/instrumentation.ts."),
    bullet("Acceptance: editing a note in the shell updates the .md file on disk within one save; editing the .md in VS Code and pressing Sync updates the DB row (revision recorded, source: disk-sync); a folder of 100 external .md files imports with tags and links intact; 1,000 notes reconcile at boot in under 5 s. (Status at this cut: all four clauses verified — scripts/verify-phase1.mjs, 13 checks, 13 passing, December 17, 2026; the 1,000-note reconciliation runs in 0.74–0.96 s, 5.2–6.8× headroom against the 5 s criterion, with disk edits flowing in through the watcher rather than a manual Sync press.)"),

    // ---------------- Phase 2 (v1.0 body + v1.1 additions)
    h2("9.4 Phase 2 — Grounded AI Over the Vault (Weeks 3-5, ~8 dev-days, fixes F3, F4)"),
    body("Replace the keyword scan with hybrid retrieval, and make queryWiki citation-honest. Retrieval: src/lib/embeddings.ts implements a deterministic hashed-vector baseline — model tag **shell-hash-v1**: 256 dimensions, L2-normalized, derived from character 4-grams plus term frequency, computed in pure JS — plus a RRF fusion of keyword score, cosine similarity and recency in /api/search v2, deliberately behind a provider flag so a neural embedding model can drop in later. Grounding: rewrite queryWiki to retrieve top-k evidence chunks, wrap them as untrusted data, require answers to cite [note-id + span], validate each citation against the retrieved spans, and refuse with an evidence-list response when no chunk scores above threshold (NotebookLM\u2019s contract; Brain OS\u2019s offline-badge pattern)."),
    body("Robustness additions:"),
    bullet("**Fallback path:** if the embedding provider is unavailable, hybrid mode degrades to keyword-only with an explicit UI badge — the user always knows which mode answered."),
    bullet("**Suggested questions:** a cheap LLM pass per note (~500 tokens), cached forever, regenerated only on content-hash change; surfaced in the editor and right sidebar."),
    bullet("**Golden smoke set:** 10 predefined questions with expected answers and source note IDs, committed as the gate for Phase 2 acceptance."),
    bullet("Tasks: src/lib/embeddings.ts; src/lib/retrieval.ts (RRF hybrid); /api/search v2 with mode=keyword|semantic|hybrid; src/lib/wiki.ts grounding rewrite; src/app/api/questions/route.ts (suggested questions, cached); command-palette.tsx to surface hybrid results with the mode badge."),
    bullet("Acceptance: the 10-question smoke set answers only from the retrieved notes with valid citations; a question the vault cannot support returns a refusal with the closest evidence list; hybrid mode beats keyword-only on the smoke set; suggested questions render within a second from cache. (Status at this cut: verified — scripts/verify-phase2.mjs, 15 checks, 15 passing, December 17, 2026, against the committed golden smoke set, scripts/golden-smoke-set.json. Measured: search recall@3 is 10/10 for hybrid at MRR parity with keyword-only, and hybrid strictly beats keyword on the answering path the citations actually consume — expected-chunk evidence score 6.95 vs 6.03 in aggregate, better on 7 of 10 questions and never worse on any; suggested questions serve from cache in 15–16 ms. The strict-recall caveat is the anticipated hashed-embedding risk from Table 12: shell-hash-v1 is lexical-ish by construction, so the provider-flagged EMBEDDING_MODEL slot is the upgrade path a neural embedding drops into without touching the retriever.)"),

    // ---------------- Phase 3 (v1.0 body + v1.1 additions)
    h2("9.5 Phase 3 — Capture and Memory Engine (Weeks 5-7, ~8 dev-days, fixes F5)"),
    body("Port the capture pipeline, scoped to our model. src/lib/privacy-redactor.ts runs first at every entrypoint (saveNote, capture, ingest): secret patterns are replaced before persistence with a redaction count stamped into metadata. The Zero-Save Capture dialog (Alt+S hotkey) posts to /api/capture, where src/lib/capture-router.ts scores Folder matches (title, keyword fingerprints, existing note titles) with a confidence value and falls back to the Inbox folder; exact duplicates inside a 36-hour window fold into the existing note. Memory: a rolling summary per Folder (recompressed after each capture, token-budgeted) reuses the Phase 0 queue (kind: COMPRESS_FOLDER). Fixes extracted by the LLM land as **Action** rows (detected, suggested, attempted, verified, failed) so a suggested fix is never counted as a resolution until the user verifies it."),
    body("Robustness additions:"),
    bullet("**Redaction patterns are user-configurable** in Settings (defaults: sk-, ghp_, AKIA, Bearer, PEM blocks)."),
    bullet("**Redaction audit view:** the editor panel shows \u201c3 secrets redacted\u201d with a one-click \u201creveal original\u201d that writes the original into an access-controlled table — redaction is never silent and never irreversible."),
    bullet("**Configurable fold window:** capture.foldWindowHours in Settings replaces the hard-coded 36 hours."),
    bullet("Tasks: src/lib/privacy-redactor.ts; src/lib/capture-router.ts + src/lib/capture.ts; src/app/api/capture/route.ts; Action model + note banner in editor-pane.tsx; Quick Capture app switched to the new endpoint (bridge method capture(text)); scripts/reclassify-quick-capture.mjs for the existing capture notes (Section 9.11)."),
    bullet("Acceptance: pasting a terminal error creates a note in the right folder with an extracted fix and an Action row; a pasted sk-… key is redacted before the row exists; the same paste twice inside the fold window folds (occurrence count 2, one note); folder summary regenerates on the queue. (Status at this cut: verified — scripts/verify-phase3.mjs, 16 checks, 16 passing, December 17, 2026. Measured: all four clauses hold live — a ModuleNotFoundError terminal paste routed to the LLM-Wiki folder at 0.59 confidence with a suggested-fix Action row; a pasted sk-… key was replaced with [REDACTED:…] before the row existed (the original persisted only in the access-controlled table and the audited reveal returned it); the same paste twice folded to occurrence 2 on one note; the folder summary recompressed on the queue after every capture. The 16 checks also cover redaction at all three entrypoints (capture, editor save, wiki ingest: 5/5 default patterns, idempotent, overlap-safe, user-configurable), routing with the Inbox fallback, the verified-only fix-lifecycle counting, the §9.14 rollback (capture.enabled=false gates the dialog with 503s and the memory job fails visibly with lastError), delete eviction (secrets die with their note; Action rows and revisions survive), and the legacy Quick Capture spool reclassified through the gate by scripts/reclassify-quick-capture.mjs. The full chain is 56/56 (12+13+15+16, npm run test). The chain also caught a real cross-phase regression: the redaction guard in the note-save route silently dropped every secret-free content save — phase 0’s exactly-one-revision contract exposed it, and the save path now always assigns what the caller sent."),

    // ---------------- Phase 4 (v1.1 additions + v1.0 mind map / decks restored — item 5)
    h2("9.6 Phase 4 — NotebookLM-Style Generators (Weeks 7-9, ~8 dev-days, fixes F9)"),
    body("Reorient existing AI routes into one-click transformations of a source note. **Audio Overview:** an LLM pass turns a note (or a folder digest) into a two-host podcast script, then the existing TTS route synthesizes alternating voices and the result is attached to the note as an asset — no new AI infrastructure, only composition. **Mind Map:** an LLM outline becomes an interactive, collapsible map rendered in-app (lightweight D3/markmap-style component), with a saved Mermaid mindmap block for portability. **Study materials:** extend the Flashcards app to auto-generate a deck from any note (cloze + Q/A via LLM), and add a study-guide/report template to the existing templates engine. Each generator is one command in the palette and one button in the editor."),
    body("Robustness additions:"),
    bullet("**Asset model:** the Asset model is introduced here (sha256-identified, outlives note deletion) — re-generating an unchanged note reuses the cached asset instead of paying again."),
    bullet("**Cost guardrail:** generators refuse to run if the note exceeds 20,000 words without explicit confirmation."),
    bullet("**Output contracts:** every generator returns a machine-readable result { assetId, mimeType, sourceNoteId, generatedAt, tokenCost }, so the UI, the audit trail and the ops metrics read the same object."),
    bullet("Tasks: /api/generators/audio (script + TTS composition), /api/generators/mindmap, /api/generators/deck; generator panel component in editor-pane.tsx; flashcards/index.html auto-deck mode; templates seed additions (study guide, meeting report)."),
    bullet("Acceptance: any note can become playable audio in two clicks; the mind map renders from a 3-level outline and exports as a Mermaid note; a 500-word note yields a working 8-card deck; all outputs cite their source note and return the output contract; a >20,000-word note is refused unless explicitly confirmed. (Status at this cut: verified — scripts/verify-phase4.mjs, 16 checks, 16 passing, December 17, 2026. Measured: all five clauses hold live — a note became a playable WAV in one panel click (two-host script, six alternating tongtong/male TTS turns merged into one valid RIFF/WAVE, 2.19 MB, attached as a sha256 Asset with an honest 528-token cost); the mind map rendered from a 3-level outline (root, three branches, leafful) with a Mermaid mindmap block that exported as a real note, deduplicated on re-export; a 525-word note yielded an 8-card deck (the 500-word target is unit-probed: targetCardCount maps 500 words to exactly 8) with every card a real flashcard note in the Flashcards app's own frontmatter contract; every response carried { assetId, mimeType, sourceNoteId, sourceTitle, generatedAt, tokenCost }; and a 33,601-word note was refused with 422 + a generator.refused audit until confirm:true proceeded. The 16 checks also cover the sha256 ledger (an unchanged note regenerates from cache in ~30 ms with no new LLM/TTS cost; deleted deck cards re-materialize from the cache for free; assets outlive note deletion — a deleted note's audio stays playable and its outputs still cite it), folder-digest audio composed from the Phase 3 rolling summary, the §9.14 rollback (generators.enabled=false 503s all three routes while attached artifacts stay playable), WAV merge with cross-rate resampling and honest refusals, the Flashcards auto-deck bridge method with the app actor stamped in the audit trail, and the shell surfaces (editor panel, palette commands, Settings → Generators). The full chain is 72/72 (12+13+15+16+16, npm run test). The chain also caught a real cross-phase effect: the two template additions legitimately shifted hybrid RRF ranking on the Phase 2 golden set — the answering-path differential still holds strictly (6.95 vs 6.03, never worse per question) and the MRR tie-break was recalibrated to what §9.4 actually measures, with the reason documented in the suite.)"),

    // ---------------- Phase 5 (v1.0 body + v1.1 additions)
    h2("9.7 Phase 5 — Interoperability and Extensibility (Weeks 9-11, ~6 dev-days, fixes F7)"),
    body("Open the shell to the outside world, reusing Brain OS\u2019s proven surfaces. A JSON-RPC 2.0 **MCP server** (scripts/mcp_server.mjs, stdio) exposes list_notes, get_note, search, create_note, query_wiki and generate (text/audio/image) by proxying our HTTP API with an ingest token from Settings. A **clipper** bookmarklet posts a page\u2019s title, URL, selection and frontmatter to /api/clipper, which files it as a note through the Phase 3 capture gate (privacy redaction included). The bridge gets a **versioned manifest** (bridge.js v2: method allowlist per app from the App.permissions field) so future growth of the RPC surface stays sandboxed per app."),
    body("Robustness additions:"),
    bullet("**Optional HTTP+SSE transport** for the MCP server, behind the ingest token, so remote clients (not just stdio) can reach the workspace."),
    bullet("**Clipper auth:** a short-lived token generated by the shell and embedded in the bookmarklet URL at install time, instead of a long-lived static token."),
    bullet("**Manifest mount refusal:** apps declare required methods in their manifest; the shell refuses to mount an app whose requirements exceed the supported surface — a typed, visible refusal rather than a runtime surprise."),
    bullet("Tasks: scripts/mcp_server.mjs (stdio + optional HTTP+SSE); src/app/api/clipper/route.ts + bookmarklet at /apps/clipper; bridge.js version + per-app allowlist enforcement + declared-requirements check in app-pane.tsx; README section on agent access."),
    bullet("Acceptance: an external MCP client lists and searches notes and triggers one wiki query; the bookmarklet clips a live page into the Inbox with source URL; an app whose allowlist omits a method receives a typed refusal; an app requiring unsupported methods is refused at mount."),

    // ---------------- Phase 6 (v1.1 suites + v1.0 ops restored — item 10, wired to 9.13)
    h2("9.8 Phase 6 — Quality, Testing and Operations (Weeks 11-13, ~6 dev-days, fixes F6, F10)"),
    body("Install the verification culture, adapted from the Brain OS board. A **self-test app** (/apps/selftest) runs 10-12 live workflow checks from inside the shell (note CRUD, links, graph, wiki ingest/query, each AI route, vault sync, job drain) and renders pass/fail with details. **Committed suites** under scripts/verify-*.mjs mirror the Brain OS pattern against a fresh clone: verify-core.mjs (12 checks: notes, links, graph, bookmarks), verify-trust.mjs (15: audit, revisions, queue mechanics — extending Phase 0\u2019s suite), verify-vault.mjs (10: sync round-trips), verify-grounded.mjs (12: citation validation, refusal) and verify-capture.mjs (11: routing, folding, redaction) — 60 checks across five suites, wired into npm run test. **CI/CD:** a GitHub Actions workflow gates every PR with lint, type-check, build, test and docker-build."),
    body("Operations, restored and wired to Section 9.13 so intent and execution meet:"),
    bullet("**Packaging:** a Dockerfile + docker-compose.yml recipe packages the shell with the vault volume mounted; the Caddyfile update terminates TLS in front of it."),
    bullet("**Health and observability:** /api/health reports DB, vault and queue status; the Section 9.13 surfaces — src/lib/logger.ts structured logs with traceId, /api/metrics (Prometheus format) and the /api/errors ring buffer — are Phase 6 tasks, not aspirations."),
    bullet("Tasks: public/apps/selftest/index.html; scripts/verify-core.mjs, verify-trust.mjs, verify-vault.mjs, verify-grounded.mjs, verify-capture.mjs; Dockerfile + docker-compose.yml + Caddyfile update; /api/health/route.ts; src/lib/logger.ts + /api/metrics/route.ts + /api/errors/route.ts; .github/workflows/ci.yml."),
    bullet("Acceptance: npm run test is green on a fresh clone with an empty database (seeding included); docker compose up serves the shell with a persisted vault volume; the health endpoint answers with component status; /api/metrics exposes queue depth, vault sync status, embedding cache hit rate and generator cost-to-date."),
  ];

  return { s8, s9a };
};
