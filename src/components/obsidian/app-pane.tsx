'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { RefreshCw, ExternalLink, Square, Maximize2, Minimize2, Loader2 } from 'lucide-react'
import { useObsidianStore, type Tab } from '@/lib/store'
import { useIngestWiki, useQueryWiki, useAuditWiki, useApps } from '@/lib/queries'
import { registerApp, unregisterApp, sendToApp, broadcast, listOpenApps } from '@/lib/app-bus'
import { toast } from 'sonner'

interface Props {
  tab: Tab
}

/**
 * AppPane — renders a mounted app in a sandboxed iframe and bridges
 * postMessage RPCs between the app and the Obsidian shell.
 *
 * Protocol (see /public/apps/bridge.js):
 *   App → Shell: { source:'app', type:'rpc-request', id, method, args }
 *   Shell → App: { source:'obsidian-shell', type:'rpc-response', id, result|error }
 *   Shell → App: { source:'obsidian-shell', type:'event', event, data }
 */
export function AppPane({ tab }: Props) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [loading, setLoading] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [appReady, setAppReady] = useState(false)
  const store = useObsidianStore()
  const ingest = useIngestWiki()
  const query = useQueryWiki()
  const audit = useAuditWiki()
  const apps = useApps()

  // Resolve the app definition (for permissions etc.)
  const appDef = apps.data?.find((a: any) => a.id === tab.ref)

  // The shell-side RPC handler
  const handleRpc = useCallback(async (method: string, args: any): Promise<{ result?: any; error?: string; guardrail?: { words: number; limit: number } }> => {
    try {
      switch (method) {
        case 'openNote': {
          const title = String(args.title || '').trim()
          if (!title) return { error: 'title required' }
          // resolve title → note
          const r = await fetch(`/api/notes?flat=1`)
          const d = await r.json()
          const match = (d.notes as any[]).find((n) => n.title.toLowerCase() === title.toLowerCase())
          if (!match) return { error: `no note named "${title}"` }
          store.openNote(match.id, match.title)
          return { result: { id: match.id, title: match.title } }
        }
        case 'searchNotes': {
          const r = await fetch(`/api/search?q=${encodeURIComponent(String(args.query || ''))}`)
          const env = await r.json()
          // Phase 2: /api/search answers with an envelope { mode, results, … };
          // the bridge keeps the historical bare-array contract for apps.
          return { result: env.results ?? env }
        }
        case 'listNotes': {
          const r = await fetch('/api/notes?flat=1')
          const d = await r.json()
          return { result: d.notes ?? [] }
        }
        case 'getNote': {
          const ref = String(args.ref || '')
          const r = await fetch(`/api/notes?flat=1`)
          const d = await r.json()
          const match = (d.notes as any[]).find((n) => n.id === ref || n.title.toLowerCase() === ref.toLowerCase())
          if (!match) return { error: 'not found' }
          const nr = await fetch(`/api/notes/${match.id}`)
          const note = await nr.json()
          return { result: note }
        }
        case 'saveNote': {
          const id = String(args.id || '')
          const content = String(args.content ?? '')
          const r = await fetch(`/api/notes/${id}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content }),
          })
          const note = await r.json()
          return { result: note }
        }
        case 'createNote': {
          const title = String(args.title || 'Untitled')
          const r = await fetch('/api/notes', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title }),
          })
          const note = await r.json()
          return { result: note }
        }
        case 'queryWiki': {
          const res = await query.mutateAsync({ question: String(args.question || '') })
          return { result: res }
        }
        case 'ingestWiki': {
          const res = await ingest.mutateAsync(args)
          return { result: res }
        }
        case 'auditWiki': {
          const res = await audit.mutateAsync()
          return { result: res }
        }
        case 'describeImage': {
          const r = await fetch('/api/vision/describe', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ image: args.image, mime: args.mime, prompt: args.prompt }),
          })
          const data = await r.json()
          if (!data.ok) return { error: data.error || 'vision failed' }
          return { result: { description: data.description } }
        }
        case 'transcribeAudio': {
          const r = await fetch('/api/asr/transcribe', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audio: args.audio }),
          })
          const data = await r.json()
          if (!data.ok) return { error: data.error || 'asr failed' }
          return { result: { text: data.text } }
        }
        case 'generateImage': {
          const r = await fetch('/api/image/generate', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: args.prompt, size: args.size }),
          })
          const data = await r.json()
          if (!data.ok) return { error: data.error || 'image generation failed' }
          return { result: { base64: data.base64 } }
        }
        case 'searchImages': {
          const r = await fetch('/api/image/search', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: args.query, count: args.count }),
          })
          const data = await r.json()
          if (!data.ok) return { error: data.error || 'image search failed' }
          return { result: { results: data.results } }
        }
        case 'editImage': {
          const r = await fetch('/api/image/edit', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ image: args.image, prompt: args.prompt, size: args.size }),
          })
          const data = await r.json()
          if (!data.ok) return { error: data.error || 'image edit failed' }
          return { result: { base64: data.base64 } }
        }
        case 'speak': {
          const r = await fetch('/api/tts/speak', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: args.text, voice: args.voice, speed: args.speed, format: args.format }),
          })
          const data = await r.json()
          if (!data.ok) return { error: data.error || 'tts failed' }
          return { result: { base64: data.base64, format: data.format || 'wav' } }
        }
        case 'understandVideo': {
          const r = await fetch('/api/video/understand', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ videoUrl: args.videoUrl, prompt: args.prompt }),
          })
          const data = await r.json()
          if (!data.ok) return { error: data.error || 'video understanding failed' }
          return { result: { description: data.description } }
        }
        case 'getVaultStats': {
          const [n, g] = await Promise.all([
            fetch('/api/notes?flat=1').then((r) => r.json()),
            fetch('/api/graph').then((r) => r.json()),
          ])
          return {
            result: {
              noteCount: n.notes?.length ?? 0,
              folderCount: n.folders?.length ?? 0,
              edgeCount: g.edges?.length ?? 0,
            },
          }
        }
        case 'getGraph': {
          const r = await fetch('/api/graph')
          const data = await r.json()
          return { result: data }
        }
        case 'capture': {
          // Phase 3 (§9.5): the same gate as the shell dialog — redact → fold
          // → route → create, actor stamped app:<appId> so the audit trail can
          // tell app captures from shell captures.
          const r = await fetch('/api/capture', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: String(args.text ?? ''),
              ...(typeof args.title === 'string' && args.title ? { title: args.title } : {}),
              actor: `app:${appDef?.id ?? tab.ref}`,
            }),
          })
          const data = await r.json()
          if (!data.ok) return { error: data.error || 'capture failed' }
          return { result: data }
        }
        case 'getCaptureInfo': {
          // read-only capture read model (config, stats, recent, folder
          // summaries) — powers the Quick Capture app's gate badge
          const r = await fetch('/api/capture')
          const data = await r.json()
          return { result: data }
        }
        case 'generateDeck': {
          // Phase 4 (§9.6): the Flashcards app's auto-deck mode — one bridge
          // call onto /api/generators/deck. Actor is stamped app:<appId> so
          // the audit trail can tell app decks from shell decks.
          const ref = String(args.ref ?? '')
          if (!ref) return { error: 'note ref required' }
          const r = await fetch('/api/generators/deck', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ noteId: ref, actor: `app:${appDef?.id ?? tab.ref}` }),
          })
          const data = await r.json()
          if (!data.ok) {
            // pass the guardrail payload through so the app can show the
            // honest words/limit instead of a generic failure
            return { error: data.error ?? 'deck generation failed', guardrail: data.limit ? { words: data.words, limit: data.limit } : undefined }
          }
          return { result: data }
        }
        case 'getApps': {
          return { result: apps.data ?? [] }
        }
        case 'openApp': {
          const name = String(args.name || '').trim()
          const match = (apps.data as any[])?.find((a) => a.name.toLowerCase() === name.toLowerCase())
          if (!match) return { error: `no app named "${name}"` }
          store.openApp({ id: match.id, name: match.name, url: match.url, icon: match.icon })
          return { result: { id: match.id, name: match.name } }
        }
        case 'sendToApp': {
          const targetId = String(args.appId || '')
          const delivered = sendToApp(targetId, args.data, tab.ref, tab.id)
          return delivered ? { result: { delivered: true } } : { error: 'target app not open' }
        }
        case 'broadcast': {
          broadcast(args.data, tab.ref, tab.id)
          return { result: { delivered: true } }
        }
        case 'listOpenApps': {
          return { result: { apps: listOpenApps() } }
        }
        default:
          return { error: `unknown method: ${method}` }
      }
    } catch (e: any) {
      return { error: e?.message ?? 'rpc error' }
    }
  }, [store, apps.data, ingest, query, audit])

  // Listen for messages from this iframe
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data
      if (!d || d.source !== 'app') return
      // only handle messages meant for this app (appId matches tab.ref or path)
      const iframe = iframeRef.current
      if (!iframe || iframe.contentWindow !== e.source) return

      if (d.type === 'ready') {
        setAppReady(true)
        // register this app's iframe in the message bus (for app-to-app messaging)
        // and send hello so the app knows the shell is listening
        if (iframe.contentWindow) {
          registerApp(tab.id, tab.ref, tab.title, iframe.contentWindow)
          iframe.contentWindow.postMessage(
            { source: 'obsidian-shell', type: 'hello', appId: tab.ref },
            '*'
          )
        }
        return
      }
      if (d.type === 'rpc-request') {
        handleRpc(d.method, d.args).then((res) => {
          iframe.contentWindow?.postMessage(
            { source: 'obsidian-shell', type: 'rpc-response', id: d.id, ...res },
            '*'
          )
        })
        return
      }
      if (d.type === 'event' && d.event === 'requestClose') {
        store.closeTab(tab.id)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [tab.id, tab.ref, handleRpc, store])

  // Bus cleanup: remove this pane from the app-to-app bus when it unmounts.
  // Kept in its own effect (stable deps) so it does NOT run on every store update.
  useEffect(() => {
    return () => unregisterApp(tab.id)
  }, [tab.id])

  // If the app finished loading before this pane mounted (e.g. a hot reload
  // remounts the pane without reloading the iframe), it never re-announces
  // 'ready'. Probe same-origin apps and register them retroactively so the
  // app-to-app bus always knows about them.
  useEffect(() => {
    const probe = setTimeout(() => {
      const iframe = iframeRef.current
      if (!iframe?.contentWindow) return
      try {
        if ((iframe.contentWindow as any).ObsidianShell) {
          setAppReady(true)
          registerApp(tab.id, tab.ref, tab.title, iframe.contentWindow)
          iframe.contentWindow.postMessage(
            { source: 'obsidian-shell', type: 'hello', appId: tab.ref },
            '*'
          )
        }
      } catch {
        /* cross-origin app — wait for its 'ready' message */
      }
    }, 400)
    return () => clearTimeout(probe)
  }, [tab.id, tab.ref])

  // Push events to the app (e.g. when the active note changes)
  useEffect(() => {
    if (!appReady || !iframeRef.current?.contentWindow) return
    iframeRef.current.contentWindow.postMessage(
      { source: 'obsidian-shell', type: 'event', event: 'state', data: { activeNoteId: store.activeNoteId } },
      '*'
    )
  }, [appReady, store.activeNoteId])

  const sandbox = appDef?.permissions || 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox'
  const src = tab.url || 'about:blank'

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${fullscreen ? 'fixed inset-0 z-50 bg-[#1e1e1e]' : ''}`}>
      {/* app toolbar */}
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#2a2a2a] bg-[#1a1a1a] px-3 text-[11px] text-[#8e8e8e]">
        <div className="flex items-center gap-2">
          <span className="text-base leading-none">{tab.icon || '📦'}</span>
          <span className="font-medium text-[#c8c8c8]">{tab.title}</span>
          <span className="rounded bg-[#2a2a2a] px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-[#6a6a6a]">app</span>
          {appReady && <span className="flex items-center gap-1 text-[#4caf50]"><span className="h-1.5 w-1.5 rounded-full bg-[#4caf50]" />bridge</span>}
        </div>
        <div className="flex items-center gap-1">
          <button className="ribbon-btn !h-6 !w-6" title="Reload" onClick={() => { setLoading(true); setAppReady(false); setReloadKey((k) => k + 1) }}>
            <RefreshCw className="h-3 w-3" />
          </button>
          <button className="ribbon-btn !h-6 !w-6" title="Open in new tab" onClick={() => tab.url && window.open(tab.url, '_blank')}>
            <ExternalLink className="h-3 w-3" />
          </button>
          <button className="ribbon-btn !h-6 !w-6" title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} onClick={() => setFullscreen((f) => !f)}>
            {fullscreen ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>
          <button className="ribbon-btn !h-6 !w-6" title="Close" onClick={() => store.closeTab(tab.id)}>
            <Square className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* iframe host */}
      <div className="relative min-h-0 flex-1 bg-[#0d0d0d]">
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#1e1e1e]">
            <div className="flex flex-col items-center gap-2 text-[#6a6a6a]">
              <Loader2 className="h-5 w-5 obs-spin" />
              <span className="text-[11px]">Loading {tab.title}…</span>
            </div>
          </div>
        )}
        <iframe
          key={reloadKey}
          ref={iframeRef}
          src={src}
          title={tab.title}
          sandbox={sandbox}
          allow="clipboard-read; clipboard-write; fullscreen"
          className="h-full w-full border-0 bg-white"
          onLoad={() => setLoading(false)}
        />
      </div>

      {/* status footer */}
      <div className="flex h-6 shrink-0 items-center justify-between border-t border-[#2a2a2a] bg-[#181818] px-3 text-[10px] text-[#6a6a6a]">
        <span className="truncate">{src}</span>
        <span>{appReady ? 'app connected' : 'awaiting app handshake'}</span>
      </div>
    </div>
  )
}
