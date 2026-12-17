---
id: cmxqpegbk0004mh2gn0ainl2d
title: "**Image type:** UML-style sequence diagram (light purple/blu"
createdAt: 2026-12-16T22:30:12.513Z
updatedAt: 2026-12-16T23:30:59.916Z
---
# **Image type:** UML-style sequence diagram (light purple/blu

![image](.attachments/f3f2d5a494581b742caa193ac8d3f68a984821e6971b9e549bf2f1b29565885f.png)

## Description

**Image type:** UML-style sequence diagram (light purple/blue palette, lavender participant boxes, solid arrows for calls, dashed arrows for responses/events, self-loops for internal processing).

**Participants (left → right):**
1. User (/chat)
2. Next.js + assistant-ui
3. Orchestrator (Mastra)
4. packages/core
5. Librarian :4319
6. Desk iframe / deck

**Message flow:**
1. User → Next.js: "merge duplicates in my vault"
2. Next.js → Orchestrator: `POST /agent/runs (SSE stream back)`
3. Orchestrator → packages/core: `recall() → pgvector + graph edges`
4. packages/core → Librarian (dashed): `emit GRAPH_MEMORY_RECALL (seq n)`
5. Librarian → Next.js (dashed): `/telemetry SSE (per-stream cursor)`
6. Next.js → Desk iframe (dashed): `postMessage (same origin) → activity row`
7. Orchestrator self-loop: `plan (LLM via LiteLLM)`
8. Orchestrator → packages/core: `sandbox.run() → E2B microVM`
9. packages/core → Librarian (dashed): `SANDBOX_STDOUT / SANDBOX_EXIT`
10. Orchestrator → packages/core: `exit gate → write-back → entity merge`
11. packages/core → Librarian (dashed): `GRAPH_MEMORY_WRITEBACK / ENTITY_MERGED`
12. Orchestrator → Next.js (dashed): `AG-UI: tool_call, state_delta, text_delta`
13. Next.js self-loop: `translator → legacy types → deck bridge`
14. Next.js → User (dashed): `streamed answer + run timeline + artifacts`

**Summary:** The diagram depicts an AI agent pipeline where a user request ("merge duplicates in my vault") flows through a Next.js UI to a Mastra orchestrator, which performs graph memory recall, LLM planning, E2B sandboxed execution, entity write-back, and streams telemetry/results back to the user and a Desk iframe via AG-UI and postMessage.

_Image captured and analysed by the Image to Note app._
