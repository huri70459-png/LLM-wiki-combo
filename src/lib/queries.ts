'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'

export const qk = {
  tree: ['tree'] as const,
  notesFlat: ['notes-flat'] as const,
  bookmarks: ['bookmarks'] as const,
  note: (id: string) => ['note', id] as const,
  graph: ['graph'] as const,
  wikiSources: ['wiki-sources'] as const,
  settings: ['settings'] as const,
  apps: ['apps'] as const,
  allApps: ['all-apps'] as const,
  vault: ['vault'] as const,
}

export async function fetchJSON(url: string, opts?: RequestInit) {
  const r = await fetch(url, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts?.headers || {}) },
  })
  if (!r.ok) {
    // Phase 1: attach status + parsed payload so callers can react to 409
    // vault-conflict responses without losing the error body.
    let payload: unknown = null
    try {
      payload = await r.json()
    } catch {
      payload = null
    }
    const err = new Error(`${r.status} ${r.statusText}`) as Error & {
      status?: number
      payload?: unknown
    }
    err.status = r.status
    err.payload = payload
    throw err
  }
  return r.json()
}

export function useTree() {
  return useQuery({
    queryKey: qk.tree,
    queryFn: () => fetchJSON('/api/notes'),
    staleTime: 30_000,
  })
}

export function useNote(id: string | null) {
  return useQuery({
    queryKey: id ? qk.note(id) : ['note', 'none'],
    queryFn: () => (id ? fetchJSON(`/api/notes/${id}`) : null),
    enabled: !!id,
  })
}

export function useBookmarks() {
  return useQuery({
    queryKey: qk.bookmarks,
    queryFn: () => fetchJSON('/api/bookmarks'),
  })
}

export function useGraph() {
  return useQuery({
    queryKey: qk.graph,
    queryFn: () => fetchJSON('/api/graph'),
  })
}

export function useWikiSources() {
  return useQuery({
    queryKey: qk.wikiSources,
    queryFn: () => fetchJSON('/api/wiki/ingest'),
    staleTime: 10_000,
  })
}

export function useSearch(q: string, mode?: 'keyword' | 'semantic' | 'hybrid') {
  return useQuery({
    queryKey: ['search', q, mode ?? 'default'],
    queryFn: () =>
      fetchJSON(
        `/api/search?q=${encodeURIComponent(q)}${mode ? `&mode=${mode}` : ''}`
      ) as Promise<SearchResponseEnvelope>,
    enabled: q.trim().length > 0,
  })
}

// Phase 2 (§9.4): search v2 envelope — the consumer always knows which mode
// answered. degraded=true = embedding provider unavailable, keyword-only
// answered with a badge, never silently.
export interface SearchResponseEnvelope {
  mode: 'keyword' | 'semantic' | 'hybrid'
  effectiveMode: 'keyword' | 'semantic' | 'hybrid'
  degraded: boolean
  provider: string | null
  results: Array<{ id: string; title: string; score: number; snippet: string; matchedTerms?: string[] }>
  took: number
  stats?: { notes: number; vectors: number; models: Array<{ model: string; count: number }> }
}

export function useSettings() {
  return useQuery({
    queryKey: qk.settings,
    queryFn: () => fetchJSON('/api/settings'),
  })
}

export function useCreateNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { title?: string; folderId?: string | null; type?: string }) =>
      fetchJSON('/api/notes', { method: 'POST', body: JSON.stringify(vars) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.tree })
      qc.invalidateQueries({ queryKey: qk.notesFlat })
    },
  })
}

export function useUpdateNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; title?: string; content?: string; tags?: string; folderId?: string | null; pinned?: boolean; type?: string }) =>
      fetchJSON(`/api/notes/${vars.id}`, { method: 'PUT', body: JSON.stringify(vars) }),
    onMutate: async (vars) => {
      if (!vars.id) return
      await qc.cancelQueries({ queryKey: qk.note(vars.id) })
      const prev = qc.getQueryData(qk.note(vars.id))
      if (prev && typeof prev === 'object') {
        qc.setQueryData(qk.note(vars.id), (old: any) => ({
          ...old,
          ...(vars.title !== undefined ? { title: vars.title } : {}),
          ...(vars.content !== undefined ? { content: vars.content, body: vars.content } : {}),
        }))
      }
      return { prev }
    },
    onError: (_e, vars, ctx) => {
      if (vars.id && ctx?.prev) qc.setQueryData(qk.note(vars.id), ctx.prev)
    },
    onSettled: (data, _e, vars) => {
      if (vars.id) {
        qc.invalidateQueries({ queryKey: qk.note(vars.id) })
        qc.invalidateQueries({ queryKey: qk.tree })
        qc.invalidateQueries({ queryKey: qk.graph })
      }
    },
  })
}

export function useDeleteNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => fetchJSON(`/api/notes/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.tree })
      qc.invalidateQueries({ queryKey: qk.graph })
      qc.invalidateQueries({ queryKey: qk.bookmarks })
      qc.invalidateQueries({ queryKey: qk.vault })
    },
  })
}

export function useCreateFolder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { name: string; parentId?: string | null }) =>
      fetchJSON('/api/folders', { method: 'POST', body: JSON.stringify(vars) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.tree }),
  })
}

export function useToggleFolder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; collapsed: boolean }) =>
      fetchJSON('/api/folders', { method: 'PATCH', body: JSON.stringify(vars) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.tree }),
  })
}

export function useDeleteFolder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => fetchJSON(`/api/folders?id=${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.tree }),
  })
}

export function useAddBookmark() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { title: string; path: string; noteId?: string }) =>
      fetchJSON('/api/bookmarks', { method: 'POST', body: JSON.stringify(vars) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.bookmarks }),
  })
}

export function useDeleteBookmark() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => fetchJSON(`/api/bookmarks?id=${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.bookmarks }),
  })
}

export function useIngestWiki() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { url?: string; title?: string; raw?: string }) =>
      fetchJSON('/api/wiki/ingest', { method: 'POST', body: JSON.stringify(vars) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.tree })
      qc.invalidateQueries({ queryKey: qk.graph })
      qc.invalidateQueries({ queryKey: qk.wikiSources })
    },
  })
}

export function useQueryWiki() {
  return useMutation({
    mutationFn: (vars: { question: string }) =>
      fetchJSON('/api/wiki/query', { method: 'POST', body: JSON.stringify(vars) }),
  })
}

export function useAuditWiki() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => fetchJSON('/api/wiki/audit', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.graph }),
  })
}

export function useUpdateSetting() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { key: string; value: string }) =>
      fetchJSON('/api/settings', { method: 'PUT', body: JSON.stringify(vars) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.settings }),
  })
}

export function useApps() {
  return useQuery({
    queryKey: qk.apps,
    queryFn: () => fetchJSON('/api/apps'),
    staleTime: 60_000,
  })
}

export function useAllApps() {
  return useQuery({
    queryKey: qk.allApps,
    queryFn: () => fetchJSON('/api/apps?all=1'),
    staleTime: 60_000,
  })
}

export function useCreateApp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { name: string; url: string; icon?: string; category?: string; description?: string }) =>
      fetchJSON('/api/apps', { method: 'POST', body: JSON.stringify(vars) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.apps })
      qc.invalidateQueries({ queryKey: qk.allApps })
    },
  })
}

export function useUpdateApp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; name?: string; icon?: string; url?: string; category?: string; description?: string; enabled?: boolean; order?: number }) =>
      fetchJSON(`/api/apps/${vars.id}`, { method: 'PUT', body: JSON.stringify(vars) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.apps })
      qc.invalidateQueries({ queryKey: qk.allApps })
    },
  })
}

export function useDeleteApp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => fetchJSON(`/api/apps/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.apps })
      qc.invalidateQueries({ queryKey: qk.allApps })
    },
  })
}

// ---- Phase 2 (§9.4): suggested questions (cached per content-hash server-side) --

export interface SuggestedQuestions {
  questions: string[]
  cached: boolean
  contentHash: string
  generatedAt: string
}

export function useQuestions(noteId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['questions', noteId],
    queryFn: () => fetchJSON(`/api/questions?noteId=${noteId}`) as Promise<SuggestedQuestions>,
    enabled: !!noteId && enabled,
    staleTime: 5 * 60_000,
  })
}

// ---- Phase 1: local-first vault (blueprint v1.2 §9.3) -----------------------

export interface VaultStatusView {
  enabled: boolean
  root: string
  watcherRunning: boolean
  counts: {
    notes: number
    files: number
    mirrors: number
    synced: number
    pending: number
    conflict: number
    failed: number
  }
  conflicts: Array<{ noteId: string; title: string; vaultPath: string }>
  lastReconcile: { at: string; result: Record<string, unknown> } | null
}

export function useVaultStatus() {
  return useQuery({
    queryKey: qk.vault,
    queryFn: () => fetchJSON('/api/vault') as Promise<VaultStatusView>,
    refetchInterval: 15_000,
  })
}

export interface VaultSyncResult {
  ok: boolean
  result: {
    notes: number
    files: number
    exported: number
    imported: number
    merged: number
    conflicts: number
    durationMs: number
    error?: string
  }
}

export function useVaultSync() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () =>
      fetchJSON('/api/vault', { method: 'POST', body: JSON.stringify({ action: 'sync' }) }) as Promise<VaultSyncResult>,
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.vault }),
  })
}

export function useVaultResolve() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { noteId: string; resolution: 'ours' | 'theirs' | 'merged'; content?: string }) =>
      fetchJSON('/api/vault', {
        method: 'POST',
        body: JSON.stringify({ action: 'resolve', ...vars }),
      }) as Promise<{ ok: boolean; note?: any; vaultPath?: string; error?: string }>,
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: qk.note(vars.noteId) })
      qc.invalidateQueries({ queryKey: qk.tree })
      qc.invalidateQueries({ queryKey: qk.graph })
      qc.invalidateQueries({ queryKey: qk.vault })
    },
  })
}

// ---- Phase 3: capture + memory engine (blueprint v1.2 §9.5) -----------------

export const qk3 = {
  capture: ['capture'] as const,
  actions: (noteId: string) => ['actions', noteId] as const,
  redaction: (noteId: string) => ['redaction', noteId] as const,
}

export interface CaptureRouteView {
  folderId: string
  folderName: string
  confidence: number
  fallback: boolean
  ranked: Array<{ folderId: string; name: string; score: number; signals: string[] }>
}

export interface CaptureResult {
  ok: boolean
  error?: string
  folded: boolean
  occurrences: number
  note?: { id: string; title: string; folderId: string | null }
  route?: CaptureRouteView
  redacted: number
  foldWindowHours?: number
  action?: { id: string; status: string; summary: string; detail: string } | null
}

export interface CaptureInfoView {
  enabled: boolean
  foldWindowHours: number
  summaryBudgetTokens: number
  stats: {
    captures: number
    folds: number
    redactions: number
    actions: { byStatus: Record<string, number>; resolved: number; open: number }
    memory: { jobsPending: number; foldersSummarized: number }
  }
  recent: Array<{
    id: string
    title: string
    folderId: string | null
    folderName: string | null
    occurrences: number
    capturedAt: string
    lastOccurrenceAt: string | null
    route: string | null
    routeConfidence: string | null
    redacted: string | null
    source: string | null
  }>
  folderSummaries: Array<{
    folderId: string
    folderName: string
    summary: string
    noteCount: number
    budgetTokens: number
    updatedAt: string
  }>
}

/** The capture read model: dialog, right-sidebar memory card, status bar. */
export function useCaptureInfo(enabled = true) {
  return useQuery({
    queryKey: qk3.capture,
    queryFn: () => fetchJSON('/api/capture') as Promise<CaptureInfoView>,
    enabled,
    refetchInterval: 30_000,
  })
}

/** Zero-Save Capture: POST through the gate (redact → fold → route → create). */
export function useCapture() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { text: string; title?: string }) =>
      fetchJSON('/api/capture', {
        method: 'POST',
        body: JSON.stringify(vars),
      }) as Promise<CaptureResult>,
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: qk3.capture })
      qc.invalidateQueries({ queryKey: qk.tree })
      qc.invalidateQueries({ queryKey: qk.notesFlat })
      if (data.note) qc.invalidateQueries({ queryKey: qk.note(data.note.id) })
    },
  })
}

/** Redaction bookkeeping for the editor banner (placeholders + patterns only). */
export function useRedaction(noteId: string | null) {
  return useQuery({
    queryKey: noteId ? qk3.redaction(noteId) : ['redaction', 'none'],
    queryFn: () =>
      fetchJSON(`/api/redaction?noteId=${noteId}`) as Promise<{
        count: number
        patterns: string[]
        entries: Array<{ placeholder: string; patternName: string; entrySource: string; createdAt: string }>
      }>,
    enabled: !!noteId,
    staleTime: 10_000,
  })
}

/** The audited reveal — the ONLY surface that reads redaction originals. */
export function useRevealRedactions() {
  return useMutation({
    mutationFn: (vars: { noteId: string }) =>
      fetchJSON('/api/redaction', {
        method: 'POST',
        body: JSON.stringify({ action: 'reveal', noteId: vars.noteId }),
      }) as Promise<{
        ok: boolean
        count: number
        entries: Array<{ placeholder: string; patternName: string; original: string; entrySource: string; revealedAt: string }>
      }>,
  })
}

export interface ActionRowView {
  id: string
  noteId: string
  kind: string
  status: 'detected' | 'suggested' | 'attempted' | 'verified' | 'failed'
  summary: string
  detail: string
  result: string
  createdAt: string
  updatedAt: string
}

/** Action rows for one note (fix lifecycle: detected → … → verified). */
export function useNoteActions(noteId: string | null) {
  return useQuery({
    queryKey: noteId ? qk3.actions(noteId) : ['actions', 'none'],
    queryFn: () =>
      fetchJSON(`/api/actions?noteId=${noteId}`) as Promise<{
        actions: ActionRowView[]
        noteTitle: string | null
        stats: { byStatus: Record<string, number>; resolved: number; open: number }
      }>,
    enabled: !!noteId,
    staleTime: 15_000,
  })
}

/** Walk the fix lifecycle (PUT /api/actions/[id]); server enforces the graph. */
export function useActionStatus() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { id: string; noteId: string; status: string; result?: string }) =>
      fetchJSON(`/api/actions/${vars.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: vars.status, ...(vars.result !== undefined ? { result: vars.result } : {}) }),
      }) as Promise<{ ok: boolean; action: ActionRowView; resolved: boolean; error?: string }>,
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: qk3.actions(vars.noteId) })
      qc.invalidateQueries({ queryKey: qk3.capture })
    },
  })
}

/** Re-run fix extraction for an existing note (recovery path). */
export function useExtractFix() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: { noteId: string }) =>
      fetchJSON('/api/actions', {
        method: 'POST',
        body: JSON.stringify({ noteId: vars.noteId }),
      }) as Promise<{ ok: boolean; action: ActionRowView; error?: string }>,
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: qk3.actions(vars.noteId) })
    },
  })
}

// ---- Phase 4: NotebookLM-style generators (blueprint v1.2 §9.6, fixes F9) ---

export const qk4 = {
  generators: ['generators'] as const,
  noteAssets: (noteId: string) => ['generator-assets', noteId] as const,
}

export interface MindmapOutlineView {
  topic: string
  children: Array<{ topic: string; children: Array<{ topic: string }> }>
}

export interface GeneratorAssetView {
  id: string
  kind: string
  mimeType: string
  sourceNoteId: string
  sourceTitle: string
  sha256: string
  byteSize: number
  tokenCost: number
  generatedAt: string
}

export interface GeneratorsInfoView {
  enabled: boolean
  wordLimit: number
  hosts: string[]
  stats: {
    assets: number
    byKind: Record<string, number>
    tokensTotal: number
    cachedSaves: number
  }
  recent: Array<GeneratorAssetView>
}

/** The §9.6 output contract every generator returns (plus kind extras):
 *  { assetId, mimeType, sourceNoteId, generatedAt, tokenCost } — the UI, the
 *  audit trail and the ops metrics read the same object. */
export interface GeneratorResult {
  ok: boolean
  kind?: 'audio-overview' | 'mindmap' | 'deck'
  assetId?: string
  mimeType?: string
  sourceNoteId?: string
  generatedAt?: string
  tokenCost?: number
  sha256?: string
  cached?: boolean
  error?: string
  words?: number
  sourceTitle?: string
  // audio extras
  audioUrl?: string
  bytes?: number
  title?: string
  turns?: number
  // mindmap extras
  outline?: MindmapOutlineView
  mermaid?: string
  exportNoteId?: string
  // deck extras
  cards?: Array<{ front: string; back: string; type: string }>
  noteIds?: string[]
  rematerialized?: number
  deckFolderId?: string | null
  // guardrail extras (422)
  limit?: number
  confirmRequired?: boolean
}

/** Assets attached to the open note (the sha256 ledger view of GET
 *  /api/generators?noteId=…) — powers the editor panel's attached chips. */
export function useNoteAssets(noteId: string | null) {
  return useQuery({
    queryKey: noteId ? qk4.noteAssets(noteId) : ['generator-assets', 'none'],
    queryFn: () =>
      fetchJSON(`/api/generators?noteId=${noteId}`) as Promise<{
        enabled: boolean
        wordLimit: number
        assets: GeneratorAssetView[]
      }>,
    enabled: !!noteId,
    staleTime: 10_000,
  })
}

/** Global generators read model (ops stats). */
export function useGeneratorsInfo(enabled = true) {
  return useQuery({
    queryKey: qk4.generators,
    queryFn: () => fetchJSON('/api/generators') as Promise<GeneratorsInfoView>,
    enabled,
    refetchInterval: 30_000,
  })
}

/** One-click generation (§9.12): audio overview / mind map / deck. On a cached
 *  (kind, contentHash) pair the server returns the stored asset in ~30 ms —
 *  the caller shows the cached badge instead of paying again. */
export function useGenerate() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (vars: {
      kind: 'audio' | 'mindmap' | 'deck'
      noteId: string
      confirm?: boolean
      export?: boolean
    }) =>
      fetchJSON(`/api/generators/${vars.kind}`, {
        method: 'POST',
        body: JSON.stringify(vars),
      }) as Promise<GeneratorResult>,
    onSuccess: (data, vars) => {
      qc.invalidateQueries({ queryKey: qk4.noteAssets(vars.noteId) })
      qc.invalidateQueries({ queryKey: qk4.generators })
      qc.invalidateQueries({ queryKey: qk.tree })
      qc.invalidateQueries({ queryKey: qk.notesFlat })
    },
  })
}
