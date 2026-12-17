'use client'

import { useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useObsidianStore } from '@/lib/store'
import { useTree } from '@/lib/queries'
import { TitleBar } from './title-bar'
import { Ribbon } from './ribbon'
import { LeftSidebar } from './left-sidebar'
import { MainContent } from './main-content'
import { RightSidebar } from './right-sidebar'
import { StatusBar } from './status-bar'
import { CommandPalette } from './command-palette'
import { GraphView } from './graph-view'
import { SettingsModal } from './settings-modal'
import { QuickSwitcher } from './quick-switcher'
import { WikiModal } from './wiki-modal'
import { AppManagerModal } from './app-manager-modal'
import { CaptureModal } from './capture-modal'
import { Toaster } from '@/components/ui/sonner'

// Static imports (not lazy): all modal chunks compile together with the page
// at initial load, which fits in memory. On-demand lazy chunks caused OOM kills
// when opened during interaction on this 4GB machine.

function Shell() {
  const { leftSidebarOpen, rightSidebarOpen, modal, activeTabId } = useObsidianStore()
  const tree = useTree()

  // Auto-open the first note if no tab is active at all
  useEffect(() => {
    if (tree.data && !activeTabId) {
      const first = tree.data.notes.find((n: any) => n.pinned) ?? tree.data.notes[0]
      if (first) useObsidianStore.getState().openNote(first.id, first.title)
    }
  }, [tree.data, activeTabId])

  // Deep-link: ?app=<name|id> opens that app as a tab on load.
  // e.g. /?app=Vault%20Dashboard  or  /?app=LLM-Wiki
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const appRef = params.get('app')
    if (!appRef) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/apps')
        const apps = await res.json()
        const match = (apps as any[]).find(
          (a) => a.name.toLowerCase() === appRef.toLowerCase() || a.id === appRef
        )
        if (!cancelled && match) {
          useObsidianStore.getState().openApp({ id: match.id, name: match.name, url: match.url, icon: match.icon })
          // clean the param so it doesn't re-launch on every refresh
          const u = new URL(window.location.href)
          u.searchParams.delete('app')
          window.history.replaceState({}, '', u.toString())
        }
      } catch {
        /* ignore — the Apps panel is still available manually */
      }
    })()
    return () => { cancelled = true }
  }, [])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#1e1e1e] text-[#dcddde]">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Ribbon />
        {leftSidebarOpen && <LeftSidebar />}
        <main className="flex min-w-0 flex-1 flex-col bg-[#1e1e1e]">
          <MainContent />
        </main>
        {rightSidebarOpen && <RightSidebar />}
      </div>
      <StatusBar />
      {/* Modals */}
      {modal === 'command' && <CommandPalette />}
      {modal === 'graph' && <GraphView />}
      {modal === 'settings' && <SettingsModal />}
      {modal === 'quickswitcher' && <QuickSwitcher />}
      {modal === 'wiki' && <WikiModal />}
      {modal === 'appmanager' && <AppManagerModal />}
      {modal === 'capture' && <CaptureModal />}
      <Toaster richColors theme="dark" position="bottom-right" />
    </div>
  )
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, retry: 1 },
  },
})

export default function ObsidianApp() {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  // Global keyboard shortcuts (must run unconditionally to respect rules of hooks)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const meta = e.ctrlKey || e.metaKey
      const s = useObsidianStore.getState()
      // Cmd/Ctrl+P -> command palette
      if (meta && e.key.toLowerCase() === 'p') {
        e.preventDefault()
        s.openModal(s.modal === 'command' ? 'none' : 'command')
      }
      // Cmd/Ctrl+O -> quick switcher
      else if (meta && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        s.openModal('quickswitcher')
      }
      // Cmd/Ctrl+E -> toggle view mode (only when note active)
      else if (meta && e.key.toLowerCase() === 'e') {
        e.preventDefault()
        s.toggleViewMode()
      }
      // Cmd/Ctrl+, -> settings
      else if (meta && e.key === ',') {
        e.preventDefault()
        s.openModal('settings')
      }
      // Alt+S -> Zero-Save Capture (blueprint v1.2 §9.5 hotkey)
      else if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        s.openModal(s.modal === 'capture' ? 'none' : 'capture')
      }
      // Esc -> close modal
      else if (e.key === 'Escape' && s.modal !== 'none') {
        s.closeModal()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  if (!mounted) return null

  return (
    <QueryClientProvider client={queryClient}>
      <div className="dark h-screen w-screen">
        <Shell />
      </div>
    </QueryClientProvider>
  )
}
