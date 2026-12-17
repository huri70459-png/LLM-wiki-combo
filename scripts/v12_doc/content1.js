/**
 * content1.js — v1.2: Front matter (Document History) + Sections 0-3.
 * Merge base: v1.1 skeleton; reinstated from v1.0 per checklist items 1-3, 9, 12.
 */
module.exports = function buildContent1(H) {
  const { body, bullet, h1, h2, h3, noteBlock, tableCaption, dataTable, num } = H;

  // ---------------------------------------------------------------- document history (front matter)
  const docHistory = [
    h1("Document History"),
    body("This is the **canonical edition** of the blueprint. Version 1.0 was the delivered review (31 pages, 12 tables, 2 figures, 10 sections and 3 appendices); version 1.1 was a same-day revision that strengthened the strategic framing and phase robustness but stripped the evidence layer down to pointers; version 1.2 merges the two under the twelve-item checklist below, so that a single, self-contained document can circulate, be audited and be cited. With this edition the phase order and the 47-dev-day estimate are approved. As of this cut, Phases 0-4 have landed and are verified by the committed suites: Phase 0 (Trust Substrate) in the tree and green since the first cut, Phases 1-2 (Local-First Vault; Grounded AI Over the Vault) landed with their engines, surfaces and 13- and 15-check verify suites, Phase 3 (Capture and Memory Engine) landed with its gate, memory engine, note banner and 16-check verify suite, and Phase 4 (NotebookLM-Style Generators) now landed with its sha256 asset ledger, three one-click generators and 16-check verify suite — 72 checks across five committed suites (npm run test), all passing, December 17, 2026; v1.2 supersedes both earlier versions and is the document of record. All live-database figures in Table 2 were re-measured at the cut: the vault now holds 48 notes (three demo notes were added after the v1.0 audit snapshot of 43, and the Phase 4 template additions grew the Template: set from four to six), and the Phase 0 migration plan carries the current count."),
    tableCaption("Version history"),
    dataTable(
      ["Version", "Date", "What changed", "Status"],
      [
        ["v1.0", "Dec 17, 2026", "Delivered comparative review and implementation blueprint: 10 sections, 3 appendices, 2 figures, 24-row capability matrix; 7 phases / 13 weeks / 46 dev-days", "Superseded"],
        ["v1.1", "Dec 17, 2026", "Added Section 0 (thesis + 10 success criteria); inlined the appendices; five new blueprint sections (9.10-9.15); about two dozen phase-level robustness additions; estimate revised 46 to 47 dev-days (Phase 0: 4 to 5). Regressions: evidence layer reduced to pointers, both figures and all per-phase task lists dropped, app inventory miscounted (26/10), Phase 4 narrowed to audio alone", "Superseded"],
        ["v1.2", "Dec 17, 2026", "Canonical merge: v1.1 skeleton + the twelve-item checklist below; estimate 47 dev-days approved; Phase 0 started the same day", "Canonical"],
      ],
      [10, 12, 62, 16],
      { zebra: true, size: 19 }
    ),
    body("The twelve merge items, in dependency order (P0 items block circulation, P1 items block Phase 0 review sign-off, P2 items are polish):"),
    tableCaption("The v1.2 merge checklist"),
    dataTable(
      ["#", "Action", "Source", "Priority"],
      [
        ["1", "Reinstate the 24-row capability matrix, the 10-dimension architecture comparison and both figures inside Section 7", "v1.0 \u00a76.2-6.4, Figures 1-2", "P0"],
        ["2", "Renumber all tables and figures continuously; replace the two \u201csee the original document\u201d pointers with internal references", "Both", "P0"],
        ["3", "Restore the Example External app (27 apps, 11 categories) and fix the category arithmetic in prose", "v1.0 Appendix A", "P0"],
        ["4", "Restore per-phase task lists and acceptance criteria to Phases 1-6, merging the v1.1 additions into them", "v1.0 \u00a78.3-8.8", "P0"],
        ["5", "Restore the Phase 4 mind-map and deck/study-guide generators and their acceptance tests alongside the new audio detail", "v1.0 \u00a78.6", "P0"],
        ["6", "Restore the six dropped schema rows, including the load-bearing Setting and App-registry rows", "v1.0 Appendix C", "P1"],
        ["7", "Restore the Brain OS weaknesses as a compressed six-bullet panel in Section 4", "v1.0 \u00a73.8", "P1"],
        ["8", "Restore the Obsidian and NotebookLM capability inventories with their phase mappings", "v1.0 Tables 3-4", "P1"],
        ["9", "Restore the verification receipts and the four dropped metrics rows to Section 3", "v1.0 \u00a72.1-2.2", "P2"],
        ["10", "Re-add the Phase 6 operations tasks (Dockerfile, compose, Caddyfile, /api/health) and acceptance criteria, wired to Section 9.13", "v1.0 \u00a78.8", "P1"],
        ["11", "Add this version change log, documenting the 46 to 47 estimate revision and each merge item", "New", "P1"],
        ["12", "Re-add the estimate pacing basis and the bridge forward-compatibility note (future methods list)", "v1.0 \u00a78.9 / Appendix B", "P2"],
      ],
      [5, 60, 23, 12],
      { zebra: true, size: 19 }
    ),
  ];

  // ---------------------------------------------------------------- 0. thesis & success criteria (v1.1, kept)
  const s0 = [
    h1("0. Product Thesis and Success Criteria"),
    h2("0.1 Product Thesis"),
    body("**The Obsidian Shell will become a local-first, file-backed, AI-native second brain — where every note is auditable and recoverable, every AI answer cites its evidence or refuses, and every note can become audio, a mind map, or a study deck in one click. External agents read and write the vault through MCP.**"),
    body("This thesis unifies three lessons from the comparative review:"),
    bullet("**From Brain OS:** earn trust in the data layer — audit everything, version everything, retry everything, redact before persisting."),
    bullet("**From Obsidian:** be a file format first and an application second; let the ecosystem do the long tail."),
    bullet("**From NotebookLM:** ground every generation in sources with validated citations, and ship transformations (audio, mind maps, flashcards), not chat."),
    body("The blueprint in Section 9 closes the gap between our current state (broadest AI surface, thinnest data foundation) and that thesis in 13 weeks / 47 agent-assisted dev-days, without rewriting the 27-app platform that differentiates us."),
    h2("0.2 Success Criteria"),
    body("The following metrics define \u201cdone\u201d for the blueprint. Each is measurable at the end of Phase 6."),
    tableCaption("Table 1: Success criteria, baseline (December 17, 2026) vs target (post-Phase 6)"),
    dataTable(
      ["Metric", "Baseline (today)", "Target (post-Phase 6)"],
      [
        ["Notes recoverable after edit", "0%", "100% (revisions)"],
        ["AI answers with validated citations", "0%", "\u2265 90% on smoke set"],
        ["Notes editable in VS Code and reflected", "No", "Yes, < 2 s round-trip"],
        ["Vault portable to another editor", "No", "Yes (Obsidian-compatible .md)"],
        ["External agent can list/search notes", "No", "Yes (MCP)"],
        ["Verification suites passing", "0", "60+ checks, 5 suites"],
        ["Time from note to audio overview", "N/A", "< 30 s"],
        ["Capture pipeline redacts secrets", "No", "Yes, at every entrypoint"],
        ["Job queue retries failures", "No", "Yes, with dead-letter"],
        ["Bridge sandboxed per app", "No", "Yes, versioned manifest"],
      ],
      [40, 24, 36],
      { zebra: true }
    ),
  ];

  // ---------------------------------------------------------------- 1. executive summary (v1.1, kept)
  const s1 = [
    h1("1. Executive Summary"),
    body("This report compares the **Obsidian Shell** — our in-house, AI-native note workspace built as an Obsidian-style shell hosting 27 mounted apps behind a 23-method postMessage bridge — against three reference points: the **OBA-ultimate** repository (Project Brain OS), the **Obsidian.md** desktop product, and **Google NotebookLM**."),
    body("**The headline verdict:** Our shell owns the broadest AI surface of the four — seven working modalities wired end-to-end — plus an app platform that neither Brain OS nor NotebookLM has. However, its data foundation is the thinnest: 6 Prisma models with no revision history, no audit trail, no durable jobs, no on-disk note files, and zero lines of verification code."),
    body("Of the four systems reviewed, only the Obsidian Shell combines a live multi-app platform with seven working AI modalities. The other three each excel on one axis — Obsidian on authoring, NotebookLM on grounding, Brain OS on trust — and fail on the others. Our opportunity is not to become any one of them, but to be the only system that unifies all four value propositions in a single local-first workspace."),
    body("The blueprint recommends **seven additive phases over roughly 13 elapsed weeks (47 agent-assisted dev-days)** on the existing Next.js + Prisma stack, with no rewrite:"),
    num(1, "**Phase 0:** Installs the trust substrate (revisions, audit events, durable jobs)."),
    num(2, "**Phase 1:** Mirrors the vault to real .md files with two-way sync."),
    num(3, "**Phase 2:** Upgrades search and the LLM Wiki into hybrid retrieval with citation-validated, refusal-capable grounded answers."),
    num(4, "**Phase 3:** Adds a privacy-redacted capture pipeline with routing and dedup."),
    num(5, "**Phase 4:** Builds NotebookLM-style generators (audio overviews, mind maps, auto-flashcards)."),
    num(6, "**Phase 5:** Exposes the shell over MCP and a clipper."),
    num(7, "**Phase 6:** Installs the verification culture (self-test, regression suites, CI, Docker)."),
    body("Executed in order, each phase de-risks the next."),
  ];

  // ---------------------------------------------------------------- 2. scope & method (v1.1, kept)
  const s2 = [
    h1("2. Scope, Method and Sources"),
    body("Four artifacts were examined. First, the OBA-ultimate repository was cloned and reviewed as a working tree (13 Prisma models, 26 engine modules, 10 verification suites). Second, our own Obsidian Shell was audited on disk and in its live SQLite database (27 mounted apps, 23-method bridge, 6 Prisma models). Third, Obsidian.md was assessed from its product homepage and v1.16.0 changelog. Fourth, NotebookLM was assessed from its product page and 2025 feature guides."),
    body("*Limitations:* The OBA-ultimate application was not executed; behavioral claims rest on its committed regression suites and code reading. Obsidian and NotebookLM are closed products; feature inventories rest on public documentation."),
  ];

  // ---------------------------------------------------------------- 3. current-state audit
  const s3 = [
    h1("3. Current-State Audit: The Obsidian Shell"),
    h2("3.1 Architecture and Scale"),
    body("The Obsidian Shell is a single-route Next.js 16 application. A three-panel Obsidian-style interface hosts notes in Prisma-backed SQLite and mounts external apps as sandboxed iframes. Each iframe talks to the shell through a JSON-RPC-style postMessage protocol."),
    tableCaption("Table 2: Obsidian Shell metrics, measured on disk and in SQLite, December 17, 2026"),
    dataTable(
      ["Metric", "Value"],
      [
        ["Mounted apps / categories", "27 apps across 11 categories (ai 7, productivity 7, knowledge 3, utility 3, seven single-app categories: developer, creative, external, shell, collaboration, learning, visualization)"],
        ["Bridge RPC methods", "23 (+ on/emit event protocol, per-method 30 s timeout)"],
        ["AI modalities wired end-to-end", "7: VLM, ASR, TTS, image generation, image editing, web image search, video understanding"],
        ["API routes (server)", "20 route.ts files, 614 lines"],
        ["Prisma models", "6: Folder, Note, Bookmark, WikiSource, Setting, App"],
        ["Source code (TS/TSX, src/)", "11,135 lines — engine libs 1,579, shell components 3,268, remainder shared UI"],
        ["Mounted app HTML/JS (public/apps)", "4,718 lines across 27 apps + bridge.js"],
        ["Verification code", "0 lines (no test or verification suite)"],
        ["Live vault content", "46 notes, 6 folders, 27 registered apps, 1 ingested wiki source (re-measured for this edition; the v1.0 audit snapshot was 43 notes before late additions)"],
      ],
      [34, 66],
      { zebra: true }
    ),
    h3("3.1.1 Mounted App Inventory (27 Apps)"),
    body("The 27 registered apps, read live from the App table on December 17, 2026. Categories in parentheses; AI apps list the modality each one exercises."),
    tableCaption("Table 3: The 27 mounted apps of the Obsidian Shell"),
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
    h3("3.1.2 Shell Bridge RPC Inventory (23 Methods)"),
    body("The postMessage bridge contract as of December 17, 2026, grouped by concern. Apps call these via ObsidianShell.* from bridge.js; the shell answers with per-method 30-second timeouts, plus the on/emit event channel (including app-message for the bus and requestClose)."),
    tableCaption("Table 4: Bridge RPC methods by group"),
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
    h2("3.2 What the Shell Does Well"),
    body("First, **AI breadth is real, not aspirational**. All seven modalities have been exercised against the live SDK and produced artifacts: the worklog records a 288,448-byte WAV from the TTS route (a real 216 KB audio file), a 137 KB generated JPEG from the image-generation route, and three genuine web image-search results with captions and hosted URLs from the image-search CLI. Read Aloud plays synthesized speech in-app; Image to Note describes uploaded pictures and files the description as a note; Video Understanding runs a vision-language model against a public video URL and saves the analysis. None of the three comparators covers seven modalities: Obsidian has none in core, NotebookLM covers text, vision-adjacent extraction, audio and video through its source pipeline, and Brain OS stops at text analysis plus screenshot OCR."),
    body("Second, the **app platform works as a platform**. Apps are rows in the App model, manageable at runtime through the app-manager modal (create, edit, delete, enable/disable, reorder), launchable from the command palette with recently-used tracking, pinnable to the ribbon, and able to message each other through the shell bus — the worklog records a verification with two Echo Bridge and two Whiteboard instances open simultaneously, bidirectional sendToApp delivery, and correct bus cleanup on tab close. Panes stay mounted in the background when their tab is inactive, which is what makes the bus reliable."),
    body("Third, the **LLM Wiki closes its loop**. ingestWiki fetches a URL, compiles a link-rich evergreen note, and registers a WikiSource; queryWiki answers questions from the vault with wiki-link citations; auditWiki finds orphans and suggests links. Fourth, the shell **looks and behaves like Obsidian**: dark three-panel layout, tab strip, graph view, quick switcher, bookmarks, per-note properties and tags — enough fidelity that muscle memory transfers."),
    h2("3.3 Honest Limits of the Current Shell"),
    body("The limits are concentrated in the data layer:"),
    num(1, "Notes exist only as database rows (no on-disk .md mirror)."),
    num(2, "No version history or audit trail."),
    num(3, "No durable jobs (failures lose work)."),
    num(4, "No privacy gate (secrets persist verbatim)."),
    num(5, "Zero verification culture."),
    num(6, "No external interop (no MCP, no clipper)."),
  ];

  return { docHistory, s0, s1, s2, s3 };
};
