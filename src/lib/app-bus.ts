'use client'

// App-to-app message bus. A module-level registry of open app iframes so apps
// can send messages to each other through the shell.

interface OpenApp {
  tabId: string
  appId: string
  appName: string
  contentWindow: Window
}

const openApps = new Map<string, OpenApp>()

export function registerApp(tabId: string, appId: string, appName: string, contentWindow: Window) {
  openApps.set(tabId, { tabId, appId, appName, contentWindow })
}

export function unregisterApp(tabId: string) {
  openApps.delete(tabId)
}

/** Send a message to an open instance of targetAppId (app id or name).
 *  Prefers an instance other than the sender's own tab. Returns true if delivered. */
export function sendToApp(targetAppId: string, data: any, fromAppId?: string, fromTabId?: string): boolean {
  const matches = [...openApps.values()].filter(
    (a) => a.appId === targetAppId || a.appName.toLowerCase() === String(targetAppId).toLowerCase()
  )
  const target = matches.find((a) => a.tabId !== fromTabId) ?? matches[0]
  if (!target) return false
  try {
    target.contentWindow.postMessage(
      { source: 'obsidian-shell', type: 'event', event: 'app-message', data: { from: fromAppId, to: target.appId, data } },
      '*'
    )
    return true
  } catch {
    return false
  }
}

/** Broadcast a message to all open app instances except the sender's own tab. */
export function broadcast(data: any, fromAppId: string, fromTabId?: string) {
  for (const app of openApps.values()) {
    if (app.tabId === fromTabId) continue
    try {
      app.contentWindow.postMessage(
        { source: 'obsidian-shell', type: 'event', event: 'app-message', data: { from: fromAppId, to: 'broadcast', data } },
        '*'
      )
    } catch {}
  }
}

/** List currently open apps (for the command bar / app manager). */
export function listOpenApps(): { tabId: string; appId: string; appName: string }[] {
  return [...openApps.values()].map((a) => ({ tabId: a.tabId, appId: a.appId, appName: a.appName }))
}
