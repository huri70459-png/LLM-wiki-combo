# Comparative Review and Implementation Blueprint — Obsidian Shell (v1.1, revised draft as pasted by user)
**Obsidian Shell — Comparative Review & Implementation Blueprint**
**Subject:** Obsidian Shell — AI-native notes workspace
**Benchmarks:** OBA-ultimate, Obsidian.md, NotebookLM
**Prepared by:** Z.ai Engineering
**Date:** December 17, 2026 (v1.1, internal)

## Table of Contents
0. Product Thesis & Success Criteria
1. Executive Summary
2. Scope, Method and Sources
3. Current-State Audit: The Obsidian Shell
4. Code Review: OBA-ultimate (Project Brain OS)
5. Product Baseline: Obsidian.md
6. Product Baseline: Google NotebookLM
7. Comparative Analysis
8. Gap Analysis: Ten Key Findings
9. Implementation Blueprint
10. Risks and Mitigations
11. Conclusions and Immediate Next Steps
12. Sources and References

## 0. Product Thesis & Success Criteria

### 0.1 Product Thesis
**The Obsidian Shell will become a local-first, file-backed, AI-native second brain — where every note is auditable and recoverable, every AI answer cites its evidence or refuses, and every note can become audio, a mind map, or a study deck in one click. External agents read and write the vault through MCP.**

This thesis unifies three lessons from the comparative review:
*   **From Brain OS:** Earn trust in the data layer — audit everything, version everything, retry everything, redact before persisting.
*   **From Obsidian:** Be a file format first and an application second; let the ecosystem do the long tail.
*   **From NotebookLM:** Ground every generation in sources with validated citations, and ship transformations (audio, mind maps, flashcards), not chat.

The blueprint in Section 9 closes the gap between our current state (broadest AI surface, thinnest data foundation) and that thesis in 13 weeks / 47 agent-assisted dev-days, without rewriting the 27-app platform that differentiates us.

### 0.2 Success Criteria
The following metrics define "done" for the blueprint. Each is measurable at the end of Phase 6.

| Metric | Baseline (today) | Target (post-Phase 6) |
|---|---|---|
| Notes recoverable after edit | 0% | 100% (revisions) |
| AI answers with validated citations | 0% | ≥90% on smoke set |
| Notes editable in VS Code & reflected | No | Yes, <2s round-trip |
| Vault portable to another editor | No | Yes (Obsidian-compatible .md) |
| External agent can list/search notes | No | Yes (MCP) |
| Verification suites passing | 0 | 60+ checks, 5 suites |
| Time from note → audio overview | N/A | <30s |
| Capture pipeline redacts secrets | No | Yes, at every entrypoint |
| Job queue retries failures | No | Yes, with dead-letter |
| Bridge sandboxed per app | No | Yes, versioned manifest |

## 1. Executive Summary

This report compares the **Obsidian Shell** — our in-house, AI-native note workspace built as an Obsidian-style shell hosting 27 mounted apps behind a 23-method postMessage bridge — against three reference points: the **OBA-ultimate** repository (Project Brain OS), the **Obsidian.md** desktop product, and **Google NotebookLM**.

**The headline verdict:** Our shell owns the broadest AI surface of the four — seven working modalities wired end-to-end — plus an app platform that neither Brain OS nor NotebookLM has. However, its data foundation is the thinnest: 6 Prisma models with no revision history, no audit trail, no durable jobs, no on-disk note files, and zero lines of verification code.

Of the four systems reviewed, only the Obsidian Shell combines a live multi-app platform with seven working AI modalities. The other three each excel on one axis — Obsidian on authoring, NotebookLM on grounding, Brain OS on trust — and fail on the others. Our opportunity is not to become any one of them, but to be the only system that unifies all four value propositions in a single local-first workspace.

The blueprint recommends **seven additive phases over roughly 13 elapsed weeks (47 agent-assisted dev-days)** on the existing Next.js + Prisma stack, with no rewrite:
1.  **Phase 0:** Installs the trust substrate (revisions, audit events, durable jobs).
2.  **Phase 1:** Mirrors the vault to real `.md` files with two-way sync.
3.  **Phase 2:** Upgrades search and the LLM Wiki into hybrid retrieval with citation-validated, refusal-capable grounded answers.
4.  **Phase 3:** Adds a privacy-redacted capture pipeline with routing and dedup.
5.  **Phase 4:** Builds NotebookLM-style generators (audio overviews, mind maps, auto-flashcards).
6.  **Phase 5:** Exposes the shell over MCP and a clipper.
7.  **Phase 6:** Installs the verification culture (self-test, regression suites, CI, Docker).

Executed in order, each phase de-risks the next.

## 2. Scope, Method and Sources

Four artifacts were examined. First, the OBA-ultimate repository was cloned and reviewed as a working tree (13 Prisma models, 26 engine modules, 10 verification suites). Second, our own Obsidian Shell was audited on disk and in its live SQLite database (27 mounted apps, 23-method bridge, 6 Prisma models). Third, Obsidian.md was assessed from its product homepage and v1.16.0 changelog. Fourth, NotebookLM was assessed from its product page and 2025 feature guides.

*Limitations:* The OBA-ultimate application was not executed; behavioral claims rest on its committed regression suites and code reading. Obsidian and NotebookLM are closed products; feature inventories rest on public documentation.

## 3. Current-State Audit: The Obsidian Shell

### 3.1 Architecture and Scale
The Obsidian Shell is a single-route Next.js 16 application. A three-panel Obsidian-style interface hosts notes in Prisma-backed SQLite and mounts external apps as sandboxed iframes. Each iframe talks to the shell through a JSON-RPC-style postMessage protocol.

**Table 1: Obsidian Shell metrics (December 17, 2026)**
| Metric | Value |
|---|---|
| Mounted apps / categories | 27 apps across 11 categories |
| Bridge RPC methods | 23 (+ on/emit event protocol) |
| AI modalities wired end-to-end | 7: VLM, ASR, TTS, image gen/edit/search, video |
| Prisma models | 6: Folder, Note, Bookmark, WikiSource, Setting, App |
| Verification code | 0 lines |

#### 3.1.1 Mounted App Inventory (27 Apps)
The 27 registered apps, read live from the App table. AI apps list the modality each one exercises.
| App | Category | What it does (bridge methods used) |
|---|---|---|
| LLM Wiki | knowledge | Ingest URL, query vault, audit orphans |
| Echo Bridge | developer | Bridge test app: exercises every RPC method |
| Whiteboard | creative | Simple sketch canvas |
| Vault Dashboard | shell | Vault statistics (getVaultStats) |
| Kanban | productivity | Markdown-backed kanban board |
| Blog Writer | productivity | LLM-assisted drafting |
| Live Canvas | collaboration | Shared canvas pane over the bus |
| Daily Notes | productivity | Calendar-driven daily note creation |
| Pomodoro | productivity | Focus timer logging sessions |
| Find & Replace | utility | Search-and-replace across all notes |
| Vault Analytics | utility | Usage statistics and charts |
| Flashcards | learning | Spaced-repetition decks from notes |
| Ingest Queue | knowledge | RSS-like ingest queue feeding the wiki |
| Graph Explorer | visualization | Interactive graph of the vault |
| Note Linker | knowledge | Suggests links between notes |
| Daily Review | productivity | Surfaces daily notes for review |
| Quick Capture | productivity | Fast append-to-Inbox capture |
| Tag Manager | utility | Rename/merge tags across notes |
| Note Templates | productivity | Template notes with variable substitution |
| Image to Note | ai | VLM: describe uploaded image |
| Voice Capture | ai | ASR: transcribe audio into a note |
| Cover Art | ai | Generate cover art for a note |
| Read Aloud | ai | TTS: speak a note aloud |
| Video Understanding | ai | Video VLM: analyze a public video |
| Image Search | ai | Web image search, insert into notes |
| Image Edit | ai | Edit an image by prompt |

#### 3.1.2 Shell Bridge RPC Inventory (23 Methods)
The postMessage bridge contract. Apps call these via `ObsidianShell.*` from `bridge.js`.
| Group | Methods (count) |
|---|---|
| Notes (6) | openNote, searchNotes, listNotes, getNote, saveNote, createNote |
| Wiki (3) | queryWiki, ingestWiki, auditWiki |
| AI (7) | describeImage, transcribeAudio, generateImage, searchImages, editImage, speak, understandVideo |
| Vault / shell data (4) | getVaultStats, getGraph, getApps, openApp |
| App bus (3) | sendToApp, broadcast, listOpenApps |

### 3.2 What the Shell Does Well
First, **AI breadth is real, not aspirational**. All seven modalities have been exercised against the live SDK and produced artifacts. Second, the **app platform works as a platform**. Apps are manageable at runtime, pinnable to the ribbon, and message each other through the shell bus. Third, the **LLM Wiki closes its loop**. Fourth, the shell **looks and behaves like Obsidian**.

### 3.3 Honest Limits of the Current Shell
The limits are concentrated in the data layer:
1. Notes exist only as database rows (no on-disk `.md` mirror).
2. No version history or audit trail.
3. No durable jobs (failures lose work).
4. No privacy gate (secrets persist verbatim).
5. Zero verification culture.
6. No external interop (no MCP, no clipper).

## 4. Code Review: OBA-ultimate (Project Brain OS)

### 4.1 Identity and Lineage
Project Brain OS is a local-first universal knowledge capture, memory and execution system. It reached v2.6 across a disciplined sequence of audited upgrades.

### 4.2 Engine Architecture
The engine lives in 26 modules (5,742 lines). The dominant object is the `Item` attached to a `Project`, with `Decision` and `GraphEdge` models forming a knowledge graph. Memory is layered: Tier 1 is a rolling summary per project, Tier 2 the decision graph, Tier 3 relevant-evidence retrieval.

### 4.3 The Trust and Control Plane
Every state-changing operation rides on an auditable substrate: an append-only `BrainAuditEvent` table. Screenshot assets are stored once with sha256 identity. A generic `CaptureJob` table carries any job kind with leases, exponential backoff and a dead-letter state. Item edits are guarded by optimistic concurrency (409 on stale hash).

### 4.4 The Capture Pipeline & Privacy Engineering
Zero-save capture routes, dedup-folds (36-hour window), analyzes, and saves. Privacy is enforced as a pipeline stage: secret patterns are redacted *before* anything persists, at every entrypoint.

### 4.5 Interoperability & Quality Engineering
A stdio MCP server exposes six tools. The vault is a real directory of Obsidian-compatible `.md` files with two-way sync. The repository carries 10 committed verification suites (2,955 lines, 273 checks).

### 4.6 Verdict
Project Brain OS is the best-engineered foundation under review. Its trust plane, capture pipeline, privacy gate and two-way vault are directly portable to our stack.

## 5. Product Baseline: Obsidian.md

### 5.1 Feature Inventory & Lessons
Obsidian is the reference for local-first note-taking. Notes are plain-text Markdown files. Key features: Links/backlinks/graph, Tags/properties, Bases (database views), Plugin ecosystem, Web Clipper.
**What Obsidian Teaches Us:** Files are the moat. The plugin boundary made the product. Editor craft compounds.

## 6. Product Baseline: Google NotebookLM

### 6.1 Feature Inventory & Lessons
NotebookLM is a research partner "grounded in the information you trust". Key features: Source-grounded notebooks, Grounded chat (with citations), Suggested questions, Semantic search, Multi-format generation (Audio Overviews, mind maps, flashcards).
**What NotebookLM Teaches Us:** Focus on one question ("what do my sources say?"). Transformations are the product, not chat.

## 7. Comparative Analysis

### 7.1 Where the Code Actually Went
Our shell spends its code on interface and mounted apps (4,718 lines of app HTML); Brain OS spends its code on engine (6,785 lines) and verification (2,955 lines).

### 7.2 Capability Matrix & Profile
*(See original document for full 24-row matrix and radar chart data. Shell scores 5 on AI Breadth, 1 on Trust/Auditability. Brain OS scores 4 on Trust, 2 on AI Breadth.)*

### 7.3 Architecture Comparison
*(See original document for full structural comparison. Shell uses Prisma+SQLite; Brain OS uses Prisma+SQLite+on-disk vault; Obsidian uses plain .md; NotebookLM uses Google Cloud.)*

## 8. Gap Analysis: Ten Key Findings

| ID | Finding | Severity | Exposed by |
|---|---|---|---|
| F1 | No trust substrate: no revisions, audit trail, or durable job queue | Critical | Brain OS |
| F2 | Notes exist only as DB rows: no on-disk .md files | Critical | Obsidian + Brain OS |
| F3 | AI answers are not citation-validated and cannot refuse | High | NotebookLM + Brain OS |
| F4 | Search is a full-table keyword scan | High | Brain OS + NotebookLM |
| F5 | No capture pipeline: no routing, dedup, or privacy redaction | High | Brain OS |
| F6 | Zero verification culture | High | Brain OS |
| F7 | No external interop (no MCP, clipper, API) | Medium | Brain OS + Obsidian |
| F8 | No version history or conflict detection | Med-High | Obsidian Sync + Brain OS |
| F9 | AI outputs are single-format dead ends | Medium | NotebookLM |
| F10 | No operations story (no health, self-test, Docker) | Medium | Brain OS |

## 9. Implementation Blueprint

### 9.1 Guiding Principles and Target Architecture
**Principles:** Additive, not rewrite. Trust before intelligence. Files as the interface. Ground everything. Steal proven designs.

**Target Architecture:** The shell remains the interface; a vault engine sits under it; a retrieval layer feeds the grounded-answer service; generators compose existing AI routes; an MCP server exposes the whole thing.

#### 9.1.1 Data Schema Comparison & Mapping
Our six Prisma models against Brain OS's thirteen, with the mapping that Phases 0-3 install.
| Concern | Obsidian Shell today | Brain OS | Blueprint action |
|---|---|---|---|
| Core content | Note | Item (+ ItemVector) | Add NoteVector sidecar (Phase 2) |
| Containment | Folder | Project | Reuse Folder; add rolling summary (Phase 3) |
| Version history | — | ItemRevision | Add NoteRevision (Phase 0) |
| Audit | — | BrainAuditEvent | Add AuditEvent (Phase 0) |
| Async work | — | CaptureJob | Add JobQueue (Phase 0) |
| Fix lifecycle | — | Action | Add Action (Phase 3) |
| Binary assets | — | BrainAsset | Add Asset with sha256 dedup (Phases 0/4) |

### 9.2 Phase 0 — Trust Substrate (Week 1, ~5 dev-days, fixes F1, F8)
Install the Brain OS trust plane. Schema: add `NoteRevision`, `AuditEvent`, and `JobQueue`. Engine: `src/lib/audit.ts` with never-throw writers; `src/lib/jobs.ts` with leases, exponential backoff and dead-letter.

**Additions for robustness:**
*   **Bootstrap migration:** `scripts/seed-initial-revisions.mjs` writes a synthetic "migration" revision for every existing note so the audit trail is continuous from day one.
*   **Dead-drop for audit failures:** The never-throw audit writer appends to `logs/audit-fallback.jsonl` if the DB write fails. A reconciliation job replays dropped events on next boot.

**Acceptance:** Every note save writes exactly one revision row and one audit event. Failed jobs retry and reach dead-letter. Failed audit writes hit the JSONL dead-drop and reconcile on boot.

### 9.3 Phase 1 — Local-First Vault (Weeks 2-3, ~6 dev-days, fixes F2)
Mirror the vault to disk with two-way sync. `src/lib/vault.ts` renders `Note` to `.md` (YAML frontmatter, wiki-links preserved), writes via tmp-file + rename. Notes gain `vaultSyncStatus` (pending/synced/failed).

**Additions for robustness:**
*   **Conflict resolution UX:** When a 409 is detected, the editor surfaces a three-way merge UI (theirs/ours/both) inline.
*   **File-watcher strategy:** Use `chokidar` with a 500ms debounce and a boot-time full reconciliation.
*   **Asset handling:** Images referenced in notes are copied to `vault/.attachments/` with sha256 filenames.
*   **Performance criterion:** A vault of 1,000 notes reconciles at boot in <5s.

### 9.4 Phase 2 — Grounded AI Over the Vault (Weeks 3-5, ~8 dev-days, fixes F3, F4)
Replace the keyword scan with hybrid retrieval.
*   **Retrieval:** `shell-hash-v1` = 256-dim, L2-normalized, derived from character 4-grams + term-frequency, computed in pure JS. Fuses keyword, cosine, and recency via RRF.
*   **Fallback path:** If the embedding provider is unavailable, hybrid mode degrades to keyword-only with an explicit UI badge.
*   **Grounding:** `queryWiki` retrieves top-k chunks, requires `[note-id + span]` citations, validates them, and refuses if no chunk scores above threshold.
*   **Suggested questions:** Cheap LLM pass per note (~500 tokens), cached forever, regenerated only on content hash change.
*   **Golden smoke set:** 10 predefined questions with expected answers and source note IDs gate Phase 2 acceptance.

### 9.5 Phase 3 — Capture and Memory Engine (Weeks 5-7, ~8 dev-days, fixes F5)
Port the capture pipeline.
*   **Privacy redaction:** `src/lib/privacy-redactor.ts` runs first. **Redaction patterns are user-configurable** in Settings (defaults: `sk-`, `ghp_`, `AKIA`, Bearer, PEM).
*   **Redaction audit view:** Editor panel shows "3 secrets redacted" with a one-click "reveal original" (writes to access-controlled table).
*   **Zero-Save Capture:** `Alt+S` posts to `/api/capture`. Router scores Folder matches. Exact duplicates inside a **user-configurable 36-hour window** (`capture.foldWindowHours`) fold into the existing note.
*   **Memory:** Rolling summary per Folder reuses the Phase 0 queue. Fixes land as `Action` rows.

### 9.6 Phase 4 — NotebookLM-Style Generators (Weeks 7-9, ~8 dev-days, fixes F9)
Reorient existing AI routes into one-click transformations.
*   **Asset model:** Introduce the `Asset` model (sha256-identified, outlives note deletion).
*   **Audio Overview:** LLM pass turns a note into a two-host podcast script; TTS route synthesizes alternating voices.
*   **Cost guardrail:** Generators refuse to run if the note exceeds 20,000 words without explicit confirmation.
*   **Output contracts:** Each generator returns `{ assetId, mimeType, sourceNoteId, generatedAt, tokenCost }`.

### 9.7 Phase 5 — Interoperability and Extensibility (Weeks 9-11, ~6 dev-days, fixes F7)
*   **MCP server:** JSON-RPC 2.0 **stdio** server. **Optional HTTP+SSE transport** behind the ingest token for remote clients.
*   **Clipper:** Bookmarklet posts to `/api/clipper`. **Clipper auth:** Uses a short-lived token generated by the shell and embedded in the bookmarklet URL at install time.
*   **Bridge manifest:** Versioned manifest (`bridge.js` v2). Apps declare required methods; the shell refuses to mount apps requiring unsupported methods.

### 9.8 Phase 6 — Quality, Testing and Operations (Weeks 11-13, ~6 dev-days, fixes F6, F10)
*   **Self-test app:** `/apps/selftest` runs 10-12 live workflow checks.
*   **Committed suites:** `scripts/verify-*.mjs`.
    *   `verify-core.mjs` (12 checks)
    *   `verify-trust.mjs` (15 checks)
    *   `verify-vault.mjs` (10 checks)
    *   `verify-grounded.mjs` (12 checks)
    *   `verify-capture.mjs` (11 checks)
*   **CI/CD:** **GitHub Actions** workflow: `lint → typecheck → build → test → docker-build` on every PR.

### 9.9 Effort, Dependencies and Sequencing

| Phase | Focus | Elapsed | Dev-days | Depends on | Closes |
|---|---|---|---|---|---|
| 0 | Trust substrate | Week 1 | **5** | — | F1, F8 |
| 1 | Local-first vault | Weeks 2-3 | 6 | Phase 0 | F2 |
| 2 | Hybrid search + grounded AI | Weeks 3-5 | 8 | Phases 0, 1 | F3, F4 |
| 3 | Capture + memory engine | Weeks 5-7 | 8 | Phase 0, 1 | F5 |
| 4 | Generators | Weeks 7-9 | 8 | Phase 2 | F9 |
| 5 | Interoperability (MCP) | Weeks 9-11 | 6 | Phase 3 | F7 |
| 6 | Quality & Operations | Weeks 11-13 | 6 | Phases 0-5 | F6, F10 |
| **Total** | | **13 weeks** | **47** | | |

### 9.10 Deliberately Out of Scope
Multi-user accounts/RBAC, E2E encrypted sync service, Publishing/hosting, Native mobile apps, Realtime collaboration. Each is revisitable after Phase 6 without rework.

### 9.11 Data Migration Plan
The 43 existing notes must be migrated without data loss.
*   **Phase 0:** Bootstrap revisions for existing notes via script.
*   **Phase 1:** Initial vault export of all 43 notes to `VAULT_ROOT`. Boot reconciliation verifies sync.
*   **Phase 3:** Re-classify existing Quick Capture notes through the new capture gate via `scripts/reclassify-quick-capture.mjs`.

### 9.12 UX/UI Design Principles
*   Audit and citations are **secondary surfaces** (right sidebar, hover-reveal) — never block authoring.
*   Conflicts surface as **inline banners**, not modals.
*   Generators are **one-click from the command palette** and **one-button in the editor toolbar**.

### 9.13 Observability
*   **Structured logs:** JSON-formatted via `src/lib/logger.ts` with `traceId`.
*   **Metrics endpoint:** `/api/metrics` exposes Prometheus-compatible metrics (queue depth, vault sync status, embedding cache hit rate, generator cost-to-date).
*   **Error tracking:** `/api/errors` returns the last 100 unhandled exceptions.

### 9.14 Rollback Strategy
Every phase is additive, so every phase can be rolled back by disabling the new features via environment variables (e.g., `VAULT_ENABLED=false`, `SEARCH_MODE=keyword`, `CAPTURE_ENABLED=false`). The DB remains authoritative at all times.

### 9.15 Post-Phase-6 Roadmap (Phase 7+ Candidates)
1. Persisted knowledge graph (replacing derived `[[links]]`).
2. FTS5 keyword search replacing substring scan.
3. Neural embedding model swap (behind provider flag).
4. Bases-like query views over the vault.
5. Native mobile shell (React Native or Capacitor).

## 10. Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation (phase) |
|---|---|---|---|
| Vault sync conflicts | High | Data loss | Revisions, 409 detection, 3-way merge UI (Phase 0-1) |
| Hashed embeddings underdeliver | Medium | F3/F4 look done but aren't | Provider-flagged interface; hybrid RRF; golden smoke set (Phase 2) |
| Generator cost/latency | Medium | Slow actions | On-demand only; caching by content hash; 20k word guardrail (Phase 4) |
| Privacy redaction false positives | Medium | User trust | Configurable patterns; redaction audit view; never silent (Phase 3) |
| Bridge surface growth | Medium | Sandbox escape | Versioned manifest + per-app allowlist (Phase 5) |
| Scope creep | High | Roadmap stalls | App count frozen during Phases 0-2 (Phase 4 pattern) |

## 11. Conclusions and Immediate Next Steps

The comparison settles the strategic question this review was commissioned to answer. Of the four systems reviewed, only the Obsidian Shell combines a live multi-app platform with seven working AI modalities. The other three each excel on one axis — Obsidian on authoring, NotebookLM on grounding, Brain OS on trust — and fail on the others. Our opportunity is not to become any one of them, but to be the only system that unifies all four value propositions in a single local-first workspace.

The right move is to port the trust plane, open the vault to the filesystem, ground the AI, and rewire our modalities into transformations. Phases 0-6 get there in roughly 13 weeks of agent-assisted effort without breaking any of the 27 existing apps.

**Immediate next steps:**
1. Approve the phase order and the 47-day estimate.
2. Stand up Phase 0 this week (5 days): schema, audit, jobs, bootstrap migration.
3. Cut the gold-standard comparison artifact: keep one `.md` file round-tripping through the vault mirror.
4. Adopt the Brain OS test convention immediately: one verify suite per phase, committed as it lands.
5. Re-run this comparative review after Phase 4 to re-score the capability matrix.

## 12. Sources and References

1. OBA-ultimate repository (Project Brain OS), cloned and audited December 17, 2026.
2. Obsidian.md product homepage and v1.16.0 changelog.
3. Google NotebookLM / Gemini Notebook product page.
4. Wonder Tools, "NotebookLM: The Complete Guide" (December 6, 2025).
5. Google blog, "6 ways to use NotebookLM to master any subject".
6. Obsidian Observer (Medium), "Obsidian's New Bases Feature...".
7. Obsidian Shell internal worklog.md and live SQLite database, audited December 17, 2026.
