/**
 * content4.js — Sections 9-10 + Appendices A-C + Sources.
 */
module.exports = function buildContent4(H) {
  const { body, bullet, h1, h2, tableCaption, dataTable } = H;

  const s9 = [
    h1("9. Risks and Mitigations"),
    body("Six risks dominate the roadmap. Each is stated with its trigger and a concrete mitigation that is already part of a phase — none requires new invention beyond the plan, which is the point of sequencing the phases as Section 8 does."),
    tableCaption("Table 9: Risk register"),
    dataTable(
      ["Risk", "Likelihood", "Impact", "Mitigation (phase)"],
      [
        ["Vault sync conflicts: shell and disk editor write the same note concurrently", "High", "Data loss or silent divergence", "Revisions on every write; hash-based 409 conflict detection; boot reconciliation; conflict surface in the editor (Phase 0-1)"],
        ["Deterministic hashed embeddings underdeliver on recall, hurting grounded answers", "Medium", "F3/F4 fixes look done but are not", "Provider-flagged embedding interface from day one; hybrid RRF still includes keyword + recency signals; a 10-query golden set gates Phase 2 acceptance"],
        ["Generator cost/latency: audio overviews and decks multiply LLM calls per note", "Medium", "Slow, expensive one-click actions", "On-demand only (never background), script+asset caching by content hash, progress UI, asset reuse from Phase 0\u2019s sha256 ledger"],
        ["Privacy redaction false positives mangle legitimate notes (keys, code snippets)", "Medium", "User trust in capture pipeline", "Redaction counts stamped in metadata (never silent), patterns reviewable in Settings, audit event per redaction, original hash retained (Phase 3)"],
        ["Bridge surface growth outpaces sandboxing as apps multiply", "Medium", "A mounted app reaches methods it should not", "Versioned bridge manifest + per-app method allowlist from App.permissions (Phase 5), enforced in app-pane.tsx"],
        ["Scope creep: the 27-app platform tempts feature work before foundations land", "High", "Roadmap stalls at Phase 2", "App count frozen during Phases 0-2; new surface allowed only as generators/commands over existing routes (Phase 4 pattern)"],
      ],
      [34, 10, 14, 42],
      { zebra: true, size: 19 }
    ),
    body("The register is intentionally short. The classic failure mode for a plan like this is not any single technical risk — it is starting Phase 2 without Phase 0, or shipping generators without grounding. The dependency column of Table 8 exists to make that failure visible before it happens."),
  ];

  const s10 = [
    h1("10. Conclusions and Immediate Next Steps"),
    body("The comparison settles the strategic question this review was commissioned to answer. Our Obsidian Shell is not a worse Obsidian and not a worse NotebookLM — it is the only system of the four with **seven working AI modalities and a live multi-app platform**, and simultaneously the one with the least trustworthy data layer. Brain OS proves the missing layer can be built well on the identical stack, with committed code we can adapt pattern-for-pattern; Obsidian defines what local-first means in practice; NotebookLM defines what honest, source-grounded generation looks like. Nothing in this review suggests a rewrite. The right move is to port the trust plane, open the vault to the filesystem, ground the AI, and rewire our modalities into transformations."),
    body("The merged product thesis, stated as one sentence: **a local-first, file-backed Obsidian-style shell where every note is auditable and recoverable, every AI answer cites its evidence or refuses, and every note can become audio, a mind map or a study deck in one click — and where external agents can read and write the vault through MCP.** Phases 0-6 of Section 8 get there in roughly 13 weeks of agent-assisted effort without breaking any of the 27 existing apps."),
    body("Immediate next steps, in order:"),
    bullet("Approve the phase order (or reorder Phases 3-5 if capture matters more than generators); confirm no schema-breaking constraint exists for the 13-week window."),
    bullet("Stand up Phase 0 this week: three migrations (NoteRevision, AuditEvent, JobQueue), audit and jobs modules, wiring into the three note mutation paths — a four-day increment that de-risks everything after it."),
    bullet("Cut the gold-standard comparison artifact: keep one .md file round-tripping through the vault mirror from Phase 1 onward as the standing acceptance test."),
    bullet("Adopt the Brain OS test convention immediately (Phase 6 pattern early): one verify suite per phase, committed as it lands, npm run test green before any merge."),
    bullet("Re-run this comparative review after Phase 4 — the capability matrix (Table 5) and radar (Figure 2) are designed to be re-scored to show movement, and Brain OS itself should be re-audited against its roadmap (FTS5, neural embeddings) before we inherit its search design assumptions."),
  ];

  const sA = [
    h1("Appendix A: Mounted App Inventory (27 Apps)"),
    body("The 27 registered apps, read live from the App table on December 17, 2026. Categories in parentheses; AI apps list the modality each one exercises."),
    tableCaption("Table 10: The 27 mounted apps of the Obsidian Shell"),
    dataTable(
      ["App", "Category", "What it does (bridge methods used)"],
      [
        ["LLM Wiki", "knowledge", "Ingest a URL into a compiled, link-rich note; query the vault; audit orphans (ingestWiki, queryWiki, auditWiki)"],
        ["Echo Bridge", "developer", "Bridge test app: exercises every RPC method, logs events, demos the app-to-app bus (all, incl. sendToApp/broadcast/listOpenApps)"],
        ["Whiteboard", "creative", "Simple sketch canvas as an independent app"],
        ["Example External", "external", "Placeholder cross-origin site proving external iframes mount"],
        ["Vault Dashboard", "shell", "Vault statistics and health at a glance (getVaultStats, listNotes)"],
        ["Kanban", "productivity", "Markdown-backed kanban board (listNotes, saveNote, createNote)"],
        ["Blog Writer", "productivity", "LLM-assisted drafting saved into the vault (queryWiki-style LLM pass + saveNote)"],
        ["Live Canvas", "collaboration", "Shared canvas pane coordinating over the bus"],
        ["Daily Notes", "productivity", "Calendar-driven daily note creation and opening (createNote, openNote)"],
        ["Pomodoro", "productivity", "Focus timer that logs sessions into notes (saveNote)"],
        ["Find & Replace", "utility", "Search-and-replace across all notes (searchNotes, getNote, saveNote)"],
        ["Vault Analytics", "utility", "Usage statistics and charts (getVaultStats)"],
        ["Flashcards", "learning", "Spaced-repetition decks from notes (listNotes, getNote, saveNote)"],
        ["Ingest Queue", "knowledge", "RSS-like ingest queue feeding the wiki (ingestWiki, listNotes)"],
        ["Graph Explorer", "visualization", "Interactive graph of the vault (getGraph)"],
        ["Note Linker", "knowledge", "Suggests links between notes (listNotes, saveNote)"],
        ["Daily Review", "productivity", "Surfaces daily notes for review (listNotes, openNote)"],
        ["Quick Capture", "productivity", "Fast append-to-Inbox capture (createNote, saveNote)"],
        ["Tag Manager", "utility", "Rename/merge tags across notes with word-boundary regex (searchNotes, saveNote)"],
        ["Note Templates", "productivity", "Template notes (type: template frontmatter) with variable substitution (listNotes, createNote, saveNote)"],
        ["Image to Note", "ai", "VLM: describe an uploaded image, save as note (describeImage, saveNote)"],
        ["Voice Capture", "ai", "ASR: transcribe audio into a note (transcribeAudio, saveNote)"],
        ["Cover Art", "ai", "Generate cover art for a note (generateImage, saveNote)"],
        ["Read Aloud", "ai", "TTS: speak a note aloud with voice/speed control (listNotes, speak)"],
        ["Video Understanding", "ai", "Video VLM (glm-4.6v): analyze a public video, save the analysis (understandVideo, createNote, saveNote)"],
        ["Image Search", "ai", "Web image search, insert results into notes (searchImages, saveNote)"],
        ["Image Edit", "ai", "Edit an image by prompt with six presets (editImage, saveNote)"],
      ],
      [16, 13, 71],
      { zebra: true, size: 18 }
    ),
  ];

  const sB = [
    h1("Appendix B: Shell Bridge RPC Inventory (23 Methods)"),
    body("The postMessage bridge contract as of December 17, 2026, grouped by concern. Apps call these via ObsidianShell.* from bridge.js; the shell answers in app-pane.tsx with per-method 30-second timeouts, plus the on/emit event channel (including app-message for the bus and requestClose)."),
    tableCaption("Table 11: Bridge RPC methods by group"),
    dataTable(
      ["Group", "Methods (count)"],
      [
        ["Notes (6)", "openNote, searchNotes, listNotes, getNote, saveNote, createNote"],
        ["Wiki (3)", "queryWiki, ingestWiki, auditWiki"],
        ["AI (7)", "describeImage, transcribeAudio, generateImage, searchImages, editImage, speak, understandVideo"],
        ["Vault / shell data (4)", "getVaultStats, getGraph, getApps, openApp"],
        ["App bus (3)", "sendToApp, broadcast, listOpenApps"],
      ],
      [22, 78],
      { zebra: true }
    ),
    body("Blueprint additions (Phases 2-5) extend this contract without breaking it: capture(text), getQuestions(noteId), generateAudio/generateMindmap/generateDeck, and a versioned manifest with per-app method allowlists. Existing apps continue to work unmodified; new methods are opt-in."),
  ];

  const sC = [
    h1("Appendix C: Data Schema Comparison"),
    body("Our six Prisma models against Brain OS\u2019s thirteen, with the mapping that Phases 0-3 of the blueprint install. The pattern is consistent: each Brain OS trust primitive corresponds to one new table in our schema, and none of them requires changing existing columns."),
    tableCaption("Table 12: Schema comparison — Obsidian Shell (6 models) vs Project Brain OS (13 models)"),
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
        ["Users", "— (single-user local)", "UserAccount (scrypt + JWT, RBAC)", "Deliberately not adopted (Section 8.10)"],
        ["Settings", "Setting (key-value)", "Setting (key-value, masked secrets)", "Keep; add ingest-token + redaction-pattern keys"],
        ["App registry", "App (name, icon, url, category, permissions, order, enabled)", "—", "Keep; Phase 5 makes permissions a method allowlist"],
      ],
      [16, 30, 30, 24],
      { zebra: true, size: 18 }
    ),
  ];

  const sources = [
    h1("Sources and References"),
    body("Primary sources consulted for this review, December 17, 2026. Repository claims are verified against the working trees on disk; product claims are verified against the public pages listed here."),
    body("1. OBA-ultimate repository (Project Brain OS), cloned and audited December 17, 2026: github.com/huri70459-png/OBA-ultimate — including README.md, docs/USER-GUIDE.md, docs/OPERATIONS.md, docs/DEPLOYMENT.md, prisma/schema.prisma, src/lib/brain/* (26 modules), src/app/api/* (39 routes), scripts/verify-*.mjs (10 suites), scripts/mcp_server.mjs, scripts/desktop_agent.py, docker-compose.yml.", { size: 21 }),
    body("2. Obsidian.md product homepage (features, philosophy, Sync, Publish, plugins, mobile): obsidian.md", { size: 21 }),
    body("3. Obsidian changelog, current to Desktop v1.16.0 (December 2, 2026; native mobile interface, Bases and Properties fixes, Web Clipper references): obsidian.md/changelog", { size: 21 }),
    body("4. Google NotebookLM / Gemini Notebook product page (audio overviews, mind maps, slide decks, video overviews): notebook.google.com", { size: 21 }),
    body("5. Wonder Tools, \u201cNotebookLM: The Complete Guide\u201d (December 6, 2025) — source limits (50 free / 300 Pro sources; 100 / 500 notebooks; 200 MB / 500,000 words per source; 10 free Deep Research queries monthly, 20/day Pro), source types, collaboration and publishing: wondertools.substack.com/p/notebooklm-the-complete-guide", { size: 21 }),
    body("6. Google blog, \u201c6 ways to use NotebookLM to master any subject\u201d — flashcards, quizzes, reports and other study outputs: blog.google/innovation-and-ai/models-and-research/google-labs/notebooklm-student-features", { size: 21 }),
    body("7. Obsidian Observer (Medium), \u201cObsidian\u2019s New Bases Feature is The Biggest Update Since Properties\u201d — .base files as vault-resident database views: medium.com/obsidian-observer/obsidians-new-bases-feature-is-the-biggest-update-since-properties-2aad08a102eb", { size: 21 }),
    body("8. Obsidian Shell internal worklog.md (16 task entries, all build evidence: RPC method counts, AI route verification records with byte sizes, app-bus verification session) and live SQLite database (db/custom.db), audited December 17, 2026.", { size: 21 }),
  ];

  return { s9, s10, sA, sB, sC, sources };
};
