/**
 * content2.js — v1.2: Sections 4-7 (Brain OS review with restored weaknesses
 * panel; both baseline inventories restored; full evidence layer re-imported).
 * Checklist items 1, 7, 8.
 */
module.exports = function buildContent2(H) {
  const { body, bullet, h1, h2, h3, noteBlock, tableCaption, dataTable, figure } = H;

  const ASSETS = "/home/z/my-project/scripts/review_doc/assets";

  // ---------------------------------------------------------------- 4. Brain OS review (v1.1 kept + weaknesses panel restored)
  const s4 = [
    h1("4. Code Review: OBA-ultimate (Project Brain OS)"),
    h2("4.1 Identity and Lineage"),
    body("Project Brain OS presents itself as a **local-first universal knowledge capture, memory and execution system** — a single workspace that watches what a developer does, remembers what mattered, and hands verified context back to any AI agent. It is a faithful TypeScript port of an earlier Python engine, and the engine reached v2.6 across a disciplined sequence of audited upgrades: v2.1 dedup folding, v2.2 runtime settings, v2.5 privacy guard, vision OCR, closed-loop fix verification and MCP, and v2.6 a boundary-hardening plus trust-and-control plane."),
    h2("4.2 Engine Architecture"),
    body("The engine lives in 26 modules (5,742 lines), persisted through 13 Prisma models and served by 39 API routes. The dominant object is the **Item** attached to a **Project**, with **Decision** and **GraphEdge** models forming a knowledge graph and **Action** rows tracking fix lifecycles. Memory is layered: Tier 1 is a rolling summary per project (re-compressed on every capture, budgeted to about 2,500 tokens), Tier 2 the decision graph, Tier 3 relevant-evidence retrieval."),
    h2("4.3 The Trust and Control Plane"),
    body("Every state-changing operation rides on an auditable substrate: an append-only **BrainAuditEvent** table records actor, event type and structured details, and the writers are deliberately never-throw so auditing cannot break the operation it observes. Screenshot assets are stored once with **sha256 identity** — re-posting the same bytes reuses the file and its OCR result instead of duplicating them, and asset rows outlive note deletion so visual evidence survives cleanup. A generic **CaptureJob** table carries any job kind with leases, exponential backoff and a dead-letter state, so every failure stays visible and retryable. Item edits are guarded by optimistic concurrency: a PATCH with a stale hash returns **409**, and every content change snapshots the previous text into **ItemRevision** for audit and conflict detection. Derived artifacts must embed serialized **provenance** source references (item ids plus text spans), so the question of which items supported a summary always has an answer."),
    h2("4.4 The Capture Pipeline and Privacy Engineering"),
    body("Zero-save capture is the product\u2019s signature flow: the router scores candidate projects from title, slug, keyword and git-remote fingerprints with a confidence value, and low-confidence captures fall to the Inbox. Exact duplicates within a tunable 36-hour window fold into the existing item, and the user is told so. The analyzer extracts fixes, decisions and entities; suggested fixes are materialized as **Action** rows that walk detected, suggested, attempted, verified or failed — health scoring counts only verified fixes, so a suggestion is never counted as a resolution until the user verifies it. Privacy is enforced as a pipeline stage, not a policy: sensitive contexts are blocked outright, and secret patterns are redacted **before anything persists**, at every entrypoint — the UI route, the MCP tool and the desktop agent all pass through the same ingest gate, so none can bypass redaction."),
    h2("4.5 Interoperability and Quality Engineering"),
    body("A JSON-RPC 2.0 stdio **MCP server** exposes six tools so any MCP-capable client can capture, list, search and resolve context against the running workspace, authenticated by a dedicated ingest token. A stdlib-only Python desktop agent watches the clipboard, takes screenshots, runs them through the same OCR pipeline, and spools failed uploads as JSONL for offline retry. Most importantly for us, the vault is a **real directory of Obsidian-compatible .md files**: every item is written atomically (tmp file plus rename), carries a durable vaultSyncStatus, stuck rows are reconciled against the filesystem once per boot, and edits made on disk in Obsidian or VS Code flow back into SQLite. The repository carries ten committed verification suites (2,955 lines, 273 checks), and CI runs generate, lint, type-check and build on every push."),
    h2("4.6 Weaknesses and Risks"),
    body("The review also surfaced genuine weaknesses, compressed here to six bullets so the port below steals with eyes open:"),
    bullet("**Authoring is thin:** the interface is organized around captured evidence (vault views, timelines, dashboards) rather than around writing, so the product competes with Obsidian on the axis it is weakest on."),
    bullet("**Retrieval is a self-declared baseline:** hashed-feature vectors cap semantic quality, and without FTS5 the keyword half is a scan — the team says so themselves and flags both as roadmap items."),
    bullet("**The graph is modest:** one GraphEdge table rendered as an SVG bipartite layout, next to Obsidian\u2019s interactive force-directed graph."),
    bullet("**Homemade auth surface:** scrypt password hashing, HMAC-SHA256 JWT in an httpOnly cookie, RBAC roles, PIN unlock and recovery codes are real security surface that a single-user local-first tool would not otherwise need to own."),
    bullet("**Optional socket.io realtime relay** adds an operational dependency for presence and typing indicators."),
    bullet("**Repository hygiene:** upload/ holds about forty loose working files with numbered duplicates, and designplan.md embeds an unresolved external audit note stating that verification scores could not be reproduced from the public repository."),
    h2("4.7 Verdict"),
    body("Project Brain OS is the best-engineered foundation under review and the clearest source of borrowable patterns. Its trust plane, capture pipeline, privacy gate and two-way vault are each directly portable to our stack (identical: Next.js 16, React 19, Prisma, SQLite, Tailwind). Its product shape — capture-first, evidence-centric — is the opposite of ours, which is exactly why the two systems are complementary. The weaknesses panel above marks what not to inherit: the auth surface and socket.io dependency are deliberate non-adoptions in Section 9.10, and the retrieval baseline is why Section 9.15 keeps FTS5 and neural embeddings as post-Phase-6 candidates."),
  ];

  // ---------------------------------------------------------------- 5. Obsidian baseline (inventory restored — item 8)
  const s5 = [
    h1("5. Product Baseline: Obsidian.md"),
    h2("5.1 Feature Inventory"),
    body("Obsidian is the reference product for local-first note-taking, and its homepage states the philosophy plainly: notes are plain-text Markdown files stored privately on the device, offline-first, in an open format with no lock-in. Around that core sits the feature set summarized in Table 5, drawn from the product homepage and the public changelog current to the v1.16.0 desktop/mobile releases of December 2026."),
    tableCaption("Table 5: Obsidian.md capability inventory and what each means for the Obsidian Shell"),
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
    h2("5.2 What Obsidian Teaches Us"),
    body("Three lessons matter more than any single feature. First, **files are the moat**: because every note is a real file, Obsidian gains an entire ecosystem of tools (editors, git, sync services, scripts) for free, and users trust it with decades of knowledge. Our database-only vault forfeits that trust and that ecosystem, which is why Phase 1 of the blueprint mirrors every note to disk with two-way sync rather than adding yet another view. Second, **the plugin boundary made the product**: Obsidian\u2019s decision to expose a stable internal API let a thousand community developers do the long tail of features. Our iframe bridge and app registry are the same bet made earlier in our lifecycle; hardening the contract (versioned manifest, per-app permission allowlist) costs little and protects the platform as the app count grows. Third, **editor craft compounds**: live preview, properties rendering, link autocompletes and keyboard-first flows are why users stay. Our reading and editing modes are functional, not yet excellent; the blueprint deliberately spends no phase on cosmetics, but flags editor polish as a standing workstream after Phase 4."),
  ];

  // ---------------------------------------------------------------- 6. NotebookLM baseline (inventory restored — item 8)
  const s6 = [
    h1("6. Product Baseline: Google NotebookLM"),
    h2("6.1 Feature Inventory"),
    body("NotebookLM (now presented as Gemini Notebook) is a research and thinking partner \u201cgrounded in the information you trust\u201d: notebooks hold **sources**, and everything the product does is derived from those sources with citations. Its homepage pitches turning files into slide decks, brainstorms into mind maps, and textbooks into audio or video overviews. Table 6 consolidates the capability set from the product page and two 2025 feature guides (Wonder Tools; Google\u2019s student-features post)."),
    tableCaption("Table 6: NotebookLM capability inventory and what each means for the Obsidian Shell"),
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
    h2("6.2 What NotebookLM Teaches Us"),
    body("NotebookLM\u2019s lesson is focus. Every capability is an answer to one question — \u201cwhat do my sources say?\u201d — and every output is traceable to them, which is why the product can generate a podcast about a textbook without becoming a hallucination machine. Our equivalent focus question is \u201cwhat does my vault say?\u201d, and today our LLM Wiki answers it only loosely: queryWiki passes retrieved notes to the model, but nothing validates that each cited wiki link actually supports the sentence next to it, and nothing stops an answer when the vault genuinely does not contain the evidence. The second lesson is that **transformations are the product**: users do not want chat, they want flashcards for Friday\u2019s exam. Our seven AI modalities are currently seven dead-end apps; Phase 4 re-wires them as one-click transformations of existing notes (a note becomes a spoken overview, a mind map, a flashcard deck), which is a product pivot worth more than any single new app."),
  ];

  // ---------------------------------------------------------------- 7. comparative analysis (evidence layer restored — item 1)
  const s7 = [
    h1("7. Comparative Analysis"),
    h2("7.1 Where the Code Actually Went"),
    body("The two buildable systems under review have almost identical total size but radically different allocation: our shell spends its code on interface and mounted apps, Brain OS spends its code on engine and verification. The numbers in Figure 1 were measured with wc -l on both working trees on December 17, 2026 and are exact, not estimates."),
    ...figure(ASSETS + "/fig1_loc.png",
      "Figure 1: Code allocation by layer, measured lines of code (December 17, 2026). The two systems are the same total scale (~11.5k TS/TSX) but allocate it in opposite directions."),
    body("Three observations follow. Our 4,718 lines of mounted app HTML are client payloads — the actual product breadth of 27 apps — while Brain OS has none, because its interface is a single workspace page. Its 6,785 engine lines against our 1,579 is the trust-and-memory gap quantified: everything Section 4 described (queue, audit, privacy, compression, grounding) lives in that difference. And its 2,955 verification lines against our zero is the single most portable number in this report — the suites are committed scripts that we could adapt, not folklore."),
    h2("7.2 Capability Matrix and Profile"),
    body("Table 7 compares the four systems across 24 capabilities. The two consumer products are assessed on observable behaviour only; N/A marks capabilities that do not apply to a hosted or closed product. The matrix is the evidence base for the qualitative radar in Figure 2 and for every finding in Section 8."),
    tableCaption("Table 7: Capability matrix — Obsidian Shell vs Project Brain OS vs Obsidian.md vs NotebookLM"),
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
    body("Figure 2 condenses the matrix into eight dimensions with qualitative scores assigned by this review (0 = absent, 5 = best in class). The scores are judgments, and each traces back to a row of Table 7: for example, our Trust & auditability score of 1 reflects no revisions, no audit events and no queue (matrix rows 6-8), while our AI modality breadth score of 5 reflects seven working modalities (rows 14-19)."),
    ...figure(ASSETS + "/fig2_radar.png",
      "Figure 2: Qualitative capability assessment (0-5), assigned by this review from the evidence in Table 7. Consumer products are scored only on observable behaviour."),
    body("The picture is of two complementary halves: our polygon is strong exactly where Brain OS is weak (AI breadth, authoring UX, extensibility surface) and weak exactly where it is strong (trust, local-first storage, capture pipeline). NotebookLM\u2019s profile shows what the merged shape should look like on the grounding and outputs axes — and both Obsidian and NotebookLM confirm that authoring UX and multi-format generation are where user value concentrates after the foundation is fixed."),
    h2("7.3 Architecture Comparison"),
    body("Table 8 compares the four systems structurally. The rows that decide our roadmap are persistence, trust and quality, because they determine whether the shell can absorb the rest without rework."),
    tableCaption("Table 8: Architecture comparison"),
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
    noteBlock("Reading note: Sections 8-9 build directly on this comparison — every finding cites the matrix row or table that evidences it, and every blueprint phase traces to at least one finding."),
  ];

  return { s4, s5, s6, s7 };
};
