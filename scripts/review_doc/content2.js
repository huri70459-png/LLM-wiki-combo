/**
 * content2.js — Sections 4-6: Obsidian baseline, NotebookLM baseline, comparative analysis.
 */
module.exports = function buildContent2(H) {
  const { body, bullet, h1, h2, noteBlock, tableCaption, dataTable, figure } = H;

  const ASSETS = "/home/z/my-project/scripts/review_doc/assets";

  // ---------------------------------------------------------------- 4. Obsidian baseline
  const s4 = [
    h1("4. Product Baseline: Obsidian.md"),
    h2("4.1 Feature Inventory"),
    body("Obsidian is the reference product for local-first note-taking, and its homepage states the philosophy plainly: notes are plain-text Markdown files stored privately on the device, offline-first, in an open format with no lock-in. Around that core sits the feature set summarized in Table 3, drawn from the product homepage and the public changelog current to the v1.16.0 desktop/mobile releases of December 2026."),
    tableCaption("Table 3: Obsidian.md capability inventory and what each means for the Obsidian Shell"),
    dataTable(
      ["Obsidian capability", "What it is", "Implication for our shell"],
      [
        ["Markdown vault as files", "Notes are local .md files in a folder the user owns; any editor can open them", "The single biggest gap we must close (blueprint Phase 1)"],
        ["Links, backlinks, graph", "Wiki links create automatic backlinks; graph view visualizes relationships", "We already ship link parsing, backlinks and a graph view; keep and deepen"],
        ["Tags and properties", "Frontmatter properties power search and structured data", "We have tags + a properties field; a Bases-like query layer is the next step"],
        ["Bases", "Separate .base files that query the vault as database views (cards, tables, boards)", "A lightweight Bases equivalent over our App/Note models is a fast follower"],
        ["Canvas", "Infinite space to research, brainstorm and diagram", "Our Live Canvas and Whiteboard apps partially cover this today"],
        ["Plugin ecosystem", "Thousands of community plugins, open API, themes; core plugins toggle independently", "Our mounted-app registry is the analogue; an SDK and manifest would harden it"],
        ["Web Clipper + CLI", "Browser extension for clippings; command-line interface", "A clipper entrypoint is cheap for us (Phase 5); we already have a URL-ingesting wiki"],
        ["Sync (paid)", "End-to-end encrypted sync with one-year version history per note, selective sync, shared vaults", "We do not need the service, but we do need the version-history pattern (Phase 0)"],
        ["Publish (paid)", "Turn notes into hosted sites with themes and custom domains", "Explicitly out of scope for our local-first shell"],
        ["Mobile", "iOS and Android apps; v1.16.0 shipped a native mobile interface and Markdown Gamepad", "Our responsive web shell covers mobile browsers at Partial fidelity"],
        ["Free core", "No restrictions on the free version; paid services fund the business", "Our positioning can mirror this: free local-first core"],
      ],
      [22, 42, 36],
      { zebra: true, size: 19 }
    ),
    h2("4.2 What Obsidian Teaches Us"),
    body("Three lessons matter more than any single feature. First, **files are the moat**: because every note is a real file, Obsidian gains an entire ecosystem of tools (editors, git, sync services, scripts) for free, and users trust it with decades of knowledge. Our database-only vault forfeits that trust and that ecosystem, which is why Phase 1 of the blueprint mirrors every note to disk with two-way sync rather than adding yet another view. Second, **the plugin boundary made the product**: Obsidian\u2019s decision to expose a stable internal API let a thousand community developers do the long tail of features. Our iframe bridge and app registry are the same bet made earlier in our lifecycle; hardening the contract (versioned manifest, per-app permission allowlist) costs little and protects the platform as the app count grows. Third, **editor craft compounds**: live preview, properties rendering, link autocompletes and keyboard-first flows are why users stay. Our reading and editing modes are functional, not yet excellent; the blueprint deliberately spends no phase on cosmetics, but flags editor polish as a standing workstream after Phase 4."),
  ];

  // ---------------------------------------------------------------- 5. NotebookLM baseline
  const s5 = [
    h1("5. Product Baseline: Google NotebookLM"),
    h2("5.1 Feature Inventory"),
    body("NotebookLM (now presented as Gemini Notebook) is a research and thinking partner \u201cgrounded in the information you trust\u201d: notebooks hold **sources**, and everything the product does is derived from those sources with citations. Its homepage pitches turning files into slide decks, brainstorms into mind maps, and textbooks into audio or video overviews. Table 4 consolidates the capability set from the product page and two 2025 feature guides (Wonder Tools; Google\u2019s student-features post)."),
    tableCaption("Table 4: NotebookLM capability inventory and what each means for the Obsidian Shell"),
    dataTable(
      ["NotebookLM capability", "What it is", "Implication for our shell"],
      [
        ["Source-grounded notebooks", "Up to 50 sources per notebook free (300 on the $20/month Pro tier); Google Drive files, PDFs, images incl. handwritten, Word, YouTube links, audio/video with transcript extraction, URLs; per-source limit 200 MB / 500,000 words", "Our WikiSource model is the seed of this; per-note source registries and span-level citations upgrade it (Phase 2)"],
        ["Source discovery", "Fast Research surfaces ~10 candidate sources in under 30 s; Deep Research gathers more (20/day Pro, 10/month free)", "Lower priority for a local shell; our image-search and wiki ingest cover adjacent needs"],
        ["Grounded chat", "Questions answered only from the notebook\u2019s sources, with inline citations to specific passages", "The exact behaviour our queryWiki must adopt: retrieval, citation validation, and refusal when evidence is insufficient (Phase 2)"],
        ["Suggested questions", "After sources are added, the system proposes questions derived from them", "A cheap, high-leverage engagement loop to add to note and folder views (Phase 2)"],
        ["Semantic search", "Natural-language queries understood beyond exact keywords (abstract queries such as moments of anger)", "Confirms the Phase 2 hybrid-search upgrade is table stakes"],
        ["Multi-format generation", "Audio Overviews (two-host podcast style), Video Overviews, mind maps, slide decks, infographics, reports, flashcards, quizzes, study guides", "Our AI routes already have the raw machinery (TTS, LLM, image generation); Phase 4 turns them into one-click generators"],
        ["Collaboration and publishing", "Viewer/editor invitations like Google Docs; public notebook publishing", "Out of scope for local-first; noted as a deliberate non-goal"],
      ],
      [22, 46, 32],
      { zebra: true, size: 19 }
    ),
    h2("5.2 What NotebookLM Teaches Us"),
    body("NotebookLM\u2019s lesson is focus. Every capability is an answer to one question — \u201cwhat do my sources say?\u201d — and every output is traceable to them, which is why the product can generate a podcast about a textbook without becoming a hallucination machine. Our equivalent focus question is \u201cwhat does my vault say?\u201d, and today our LLM Wiki answers it only loosely: queryWiki passes retrieved notes to the model, but nothing validates that each cited wiki link actually supports the sentence next to it, and nothing stops an answer when the vault genuinely does not contain the evidence. The second lesson is that **transformations are the product**: users do not want chat, they want flashcards for Friday\u2019s exam. Our seven AI modalities are currently seven dead-end apps; Phase 4 re-wires them as one-click transformations of existing notes (a note becomes a spoken overview, a mind map, a flashcard deck), which is a product pivot worth more than any single new app."),
  ];

  // ---------------------------------------------------------------- 6. comparative analysis
  const s6 = [
    h1("6. Comparative Analysis"),
    h2("6.1 Where the Code Actually Went"),
    body("The two buildable systems under review have almost identical total size but radically different allocation: our shell spends its code on interface and mounted apps, Brain OS spends its code on engine and verification. The numbers in Figure 1 were measured with wc -l on both working trees on December 17, 2026 and are exact, not estimates."),
    ...figure(ASSETS + "/fig1_loc.png",
      "Figure 1: Code allocation by layer, measured lines of code (December 17, 2026). The two systems are the same total scale (~11.5k TS/TSX) but allocate it in opposite directions."),
    body("Three observations follow. Our 4,718 lines of mounted app HTML are client payloads — the actual product breadth of 27 apps — while Brain OS has none, because its interface is a single workspace page. Its 6,785 engine lines against our 1,579 is the trust-and-memory gap quantified: everything Section 3 described (queue, audit, privacy, compression, grounding) lives in that difference. And its 2,955 verification lines against our zero is the single most portable number in this report — the suites are committed scripts that we could adapt, not folklore."),
    h2("6.2 Capability Matrix"),
    body("Table 5 compares the four systems across 24 capabilities. The two consumer products are assessed on observable behaviour only; N/A marks capabilities that do not apply to a hosted or closed product. The matrix is the evidence base for the qualitative radar in Figure 2 and for every finding in Section 7."),
    tableCaption("Table 5: Capability matrix — Obsidian Shell vs Project Brain OS vs Obsidian.md vs NotebookLM"),
    dataTable(
      ["Capability", "Shell (ours)", "Brain OS", "Obsidian", "NotebookLM"],
      [
        ["Markdown editing + live preview", "Yes", "Partial (evidence editor)", "Yes", "No"],
        ["Wiki links + backlinks", "Yes", "No", "Yes", "No"],
        ["Graph visualization", "Yes", "Partial (bipartite graph)", "Yes", "No"],
        ["Tags + note properties", "Yes", "Partial (JSON metadata)", "Yes (+ Bases)", "No"],
        ["Local .md files on disk", "No", "Yes (two-way sync)", "Yes", "No (cloud)"],
        ["Note version history", "No", "Yes (revisions + 409)", "Yes (Sync, 1 year)", "No"],
        ["Append-only audit trail", "No", "Yes", "No", "No"],
        ["Durable job queue with retries", "No", "Yes (leases, backoff)", "No", "No"],
        ["AI text generation (compile/answer)", "Yes (LLM Wiki)", "Partial (analyzer, grounded chat)", "No (community plugins)", "Yes"],
        ["Grounded answers with validated citations", "Partial (wiki links, unvalidated)", "Yes", "No", "Yes"],
        ["Refusal when evidence is insufficient", "No", "Yes (offline badge, evidence list)", "N/A", "Yes"],
        ["Semantic / hybrid search", "No (keyword scan)", "Partial (hash-vector hybrid, self-declared baseline)", "Partial (built-in search)", "Yes (NL queries)"],
        ["Suggested questions from content", "No", "No", "No", "Yes"],
        ["AI vision (VLM / OCR)", "Yes (describeImage)", "Yes (screenshot OCR)", "No", "Partial (images incl. handwritten)"],
        ["Speech-to-text", "Yes", "No", "No", "Partial (audio/video transcripts)"],
        ["Text-to-speech / audio overview", "Yes (Read Aloud)", "No", "No", "Yes (Audio Overviews)"],
        ["Image generation / editing", "Yes", "No", "No", "No"],
        ["Web image search", "Yes", "No", "No", "No"],
        ["Video understanding", "Yes", "No", "No", "Yes (video sources)"],
        ["Zero-save capture with routing + dedup", "Partial (Quick Capture app)", "Yes (router, 36 h folding)", "Partial (Web Clipper)", "Partial (source upload)"],
        ["Privacy redaction before persistence", "No", "Yes (422 blocks + secret redaction)", "N/A (local)", "No (cloud trust)"],
        ["Extensibility platform", "Partial (27-app registry + bridge)", "Partial (MCP + desktop agent)", "Yes (plugins, API, themes)", "No"],
        ["External interop (MCP / agent / CLI)", "No", "Yes (MCP server, ingest token)", "Partial (CLI, URI handler)", "Partial (public notebooks)"],
        ["Regression / verification suites", "No", "Yes (10 suites, 273 checks)", "N/A", "N/A"],
      ],
      [32, 17, 17, 17, 17],
      { zebra: true, size: 18 }
    ),
    h2("6.3 Capability Profile"),
    body("Figure 2 condenses the matrix into eight dimensions with qualitative scores assigned by this review (0 = absent, 5 = best in class). The scores are judgments, and each traces back to a row of Table 5: for example, our Trust & auditability score of 1 reflects no revisions, no audit events and no queue (matrix rows 6-8), while our AI modality breadth score of 5 reflects seven working modalities (rows 14-19)."),
    ...figure(ASSETS + "/fig2_radar.png",
      "Figure 2: Qualitative capability assessment (0-5), assigned by this review from the evidence in Table 5. Consumer products are scored only on observable behaviour."),
    body("The picture is of two complementary halves: our polygon is strong exactly where Brain OS is weak (AI breadth, authoring UX, extensibility surface) and weak exactly where it is strong (trust, local-first storage, capture pipeline). NotebookLM\u2019s profile shows what the merged shape should look like on the grounding and outputs axes — and both Obsidian and NotebookLM confirm that authoring UX and multi-format generation are where user value concentrates after the foundation is fixed."),
    h2("6.4 Architecture Comparison"),
    body("Table 6 compares the four systems structurally. The rows that decide our roadmap are persistence (rows 2-3), trust (row 7) and quality (row 9), because they determine whether the shell can absorb the rest without rework."),
    tableCaption("Table 6: Architecture comparison"),
    dataTable(
      ["Dimension", "Obsidian Shell", "Project Brain OS", "Obsidian.md", "NotebookLM"],
      [
        ["Runtime / stack", "Next.js 16 App Router, React 19, Bun dev server, browser only", "Next.js 16 App Router, React 19, Docker + Caddy deploy", "Electron desktop + native mobile apps", "Hosted Google service"],
        ["Persistence", "Prisma + SQLite (db/custom.db), 6 models", "Prisma + SQLite + on-disk .md vault, 13 models", "Plain .md files on disk", "Google cloud storage"],
        ["AI backend", "z-ai-web-dev-sdk: 7 modalities, 7 server routes", "Deterministic offline core; optional Ollama / OpenAI-compatible", "None in core", "Gemini models"],
        ["App / extensibility model", "27 iframe apps + 23-method postMessage bridge; runtime CRUD app manager", "Single workspace; MCP tools + Python desktop agent", "Plugin API + themes + community store", "None"],
        ["Trust features", "None", "Audit events, sha256 assets, durable jobs, revisions + 409, provenance", "Sync version history (paid)", "Citations to sources"],
        ["Interoperability", "postMessage bridge (in-app only)", "MCP stdio server (6 tools), ingest token, JSONL spool agent", "CLI, URI handler, Web Clipper", "Sharing + public notebooks"],
        ["Quality engineering", "None (0 test LOC)", "10 suites, 273 checks, CI gate on push/PR", "Not observable", "Not observable"],
        ["Auth", "None (single-user local)", "scrypt + HMAC JWT cookie, RBAC, PIN, recovery code", "None required (local files)", "Google accounts"],
        ["Internationalization", "None", "EN + Chinese UI dictionaries", "Many languages", "Many languages"],
        ["Licensing / cost", "Internal project, no cost", "Open repo, self-hosted", "Free core; paid Sync/Publish", "Free tier; Pro via Google AI Pro ($20/month)"],
      ],
      [16, 24, 24, 18, 18],
      { zebra: true, size: 18 }
    ),
    h2("6.5 What Each System Teaches, in One Line Each"),
    bullet("**From Brain OS:** earn trust in the data layer — audit everything, version everything, retry everything, redact before persisting."),
    bullet("**From Obsidian:** be a file format first and an application second; let the ecosystem do the long tail."),
    bullet("**From NotebookLM:** ground every generation in sources with validated citations, and ship transformations (audio, mind maps, flashcards), not chat."),
    bullet("**From ourselves:** the mounted-app platform and the seven AI modalities are the assets the merged system keeps — they are what none of the three references has."),
    noteBlock("Reading note: sections 7-8 build directly on this comparison — every finding cites the matrix row or table that evidences it, and every blueprint phase traces to at least one finding."),
  ];

  return { s4, s5, s6 };
};
