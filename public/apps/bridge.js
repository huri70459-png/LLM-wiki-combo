/**
 * Obsidian Shell — App Bridge (app-side helper)
 * ----------------------------------------------
 * Include this in any mounted app:
 *   <script src="/apps/bridge.js"></script>
 *
 * It exposes a global `ObsidianShell` object with promise-based methods that
 * talk to the parent Obsidian shell via postMessage (RFC: JSON-RPC-ish).
 *
 * Example:
 *   const res = await ObsidianShell.queryWiki('What is the LLM Wiki?')
 *   await ObsidianShell.openNote('Start here')
 *
 * Apps can also emit events:
 *   ObsidianShell.emit('noteCompiled', { title: 'Foo' })
 *
 * And subscribe to shell events:
 *   ObsidianShell.on('noteOpened', (data) => { ... })
 *
 * App-to-app messaging (via the shell bus):
 *   ObsidianShell.sendToApp('Kanban', { ping: 1 })   // direct to first open instance
 *   ObsidianShell.broadcast({ news: 'hello' })         // to all open apps (except self)
 *   ObsidianShell.listOpenApps()                       // who's currently open?
 *   ObsidianShell.on('app-message', (d) => { ... })     // d = { from, to, data }
 */
(function () {
  if (window.ObsidianShell) return

  const pending = new Map()       // id -> {resolve, reject}
  const listeners = new Map()      // event -> Set<handler>
  let seq = 0
  const APP_ID = new URLSearchParams(location.search).get('appId') || location.pathname

  function nextId() {
    seq += 1
    return `rpc-${Date.now().toString(36)}-${seq}`
  }

  function send(method, args, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      const id = nextId()
      pending.set(id, { resolve, reject })
      const msg = { source: 'app', appId: APP_ID, type: 'rpc-request', id, method, args: args || {} }
      window.parent.postMessage(msg, '*')
      setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id)
          reject(new Error(`rpc timeout: ${method}`))
        }
      }, timeoutMs)
    })
  }

  function emit(event, data) {
    window.parent.postMessage({ source: 'app', appId: APP_ID, type: 'event', event, data: data || {} }, '*')
  }

  function on(event, handler) {
    if (!listeners.has(event)) listeners.set(event, new Set())
    listeners.get(event).add(handler)
    return () => listeners.get(event)?.delete(handler)
  }

  window.addEventListener('message', (e) => {
    const d = e.data
    if (!d || d.source !== 'obsidian-shell') return
    if (d.type === 'rpc-response' && pending.has(d.id)) {
      const p = pending.get(d.id)
      pending.delete(d.id)
      d.error ? p.reject(new Error(d.error)) : p.resolve(d.result)
    } else if (d.type === 'event') {
      const hs = listeners.get(d.event)
      if (hs) hs.forEach((h) => { try { h(d.data || {}) } catch (_) {} })
    }
  })

  // Announce ourselves once the script loads
  window.parent.postMessage({ source: 'app', appId: APP_ID, type: 'ready' }, '*')

  window.ObsidianShell = {
    appId: APP_ID,
    send,
    emit,
    on,
    // convenience wrappers
    openNote: (title) => send('openNote', { title }),
    searchNotes: (query) => send('searchNotes', { query }),
    listNotes: () => send('listNotes', {}),
    getNote: (ref) => send('getNote', { ref }),
    saveNote: (id, content) => send('saveNote', { id, content }),
    createNote: (title) => send('createNote', { title }),
    queryWiki: (question) => send('queryWiki', { question }),
    ingestWiki: (args) => send('ingestWiki', args || {}),
    auditWiki: () => send('auditWiki', {}),
    describeImage: (image, mime, prompt) => send('describeImage', { image, mime, prompt }),
    transcribeAudio: (audio) => send('transcribeAudio', { audio }),
    generateImage: (prompt, size) => send('generateImage', { prompt, size }),
    searchImages: (query, count) => send('searchImages', { query, count }),
    editImage: (image, prompt, size) => send('editImage', { image, prompt, size }),
    speak: (text, voice, speed, format) => send('speak', { text, voice, speed, format }),
    understandVideo: (videoUrl, prompt) => send('understandVideo', { videoUrl, prompt }),
    getVaultStats: () => send('getVaultStats', {}),
    getGraph: () => send('getGraph', {}),
    // Phase 3 (§9.5): zero-save capture — routed, dedup-folded, redacted
    // through the same gate as the shell dialog. Returns
    // { ok, folded, occurrences, note, route, redacted, action }.
    capture: (text, title) => send('capture', { text, title }),
    getCaptureInfo: () => send('getCaptureInfo', {}),
    // Phase 4 (§9.6): one-click flashcard deck from any note — the generator
    // composes the LLM pass + the flashcard-note contract; returns
    // { ok, assetId, cached, cards, noteIds, sourceNoteId, tokenCost }.
    generateDeck: (ref) => send('generateDeck', { ref }),
    getApps: () => send('getApps', {}),
    openApp: (name) => send('openApp', { name }),
    sendToApp: (appId, data) => send('sendToApp', { appId, data }),
    broadcast: (data) => send('broadcast', { data }),
    listOpenApps: () => send('listOpenApps', {}),
    close: () => emit('requestClose', {}),
  }
})()
