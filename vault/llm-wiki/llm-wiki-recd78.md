---
id: cmuxpxyy5001nna5irzrecd78
title: LLM-Wiki
folder: llm-wiki
tags: [llm-wiki]
createdAt: 2026-10-07T06:20:39.341Z
updatedAt: 2026-12-16T23:30:59.916Z
---
# LLM-Wiki

An LLM Wiki is a [[Karpathy]]-style second brain: a vault of [[Markdown]] notes that an LLM actively maintains.

Unlike a [[RAG]] system that retrieves chunks at query time, the LLM Wiki **compiles** sources into evergreen notes — the AI writes the knowledge base itself.

## Commands
- **ingest <url>** — read a source, compile a note
- **query <question>** — answer from the vault, citing [[wiki links]]
- **audit** — find orphan notes, suggest links
- **close** — finalise a research thread

## Principles
1. **Compilation over summarisation** — keep terminology & structure
2. **Link-rich** — every concept points to another note via [[Internal link]]
3. **Zero-RAG** — the vault IS the context
4. **Human-in-the-loop** — you can edit any compiled note

See [[Memory-Tier3]] for the tiered-memory variant and [[OMNI-BRAIN-Apex]] for the master brain.

#knowledge-base #llm #second-brain
