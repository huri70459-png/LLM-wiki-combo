---
id: cmuxpxyyb001vna5i3b372w67
title: Obsidian-Ingest
folder: llm-wiki
tags: [llm-wiki]
createdAt: 2026-10-07T06:20:39.347Z
updatedAt: 2026-12-16T23:30:59.916Z
---
# Obsidian-Ingest

The ingest pipeline: turns a raw source (URL, YouTube transcript, PDF, text) into a compiled [[LLM-Wiki]] note.

## Flow
1. Fetch / extract text
2. [[compile]] via LLM with link-rich markdown
3. Write to vault
4. Update [[Backlinks]] graph

See the **Wiki** panel in the right sidebar to ingest a URL.

#ingest #pipeline
