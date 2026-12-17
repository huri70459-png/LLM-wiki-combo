'use client'

import { create } from 'zustand'

export type LeftPanel = 'explorer' | 'search' | 'bookmarks' | 'graph' | 'calendar' | 'apps'
export type ViewMode = 'edit' | 'reading'
export type ModalType = 'none' | 'command' | 'settings' | 'graph' | 'wiki' | 'quickswitcher' | 'appmanager' | 'capture'
export type SearchMode = 'keyword' | 'semantic' | 'hybrid'
// Phase 4 (§9.6): which one-click generator the palette (or any shell surface)
// just requested for the active note — the editor panel consumes and clears it,
// mirroring the Phase 2 wikiPrefill pattern.
export type GeneratorKind = 'audio' | 'mindmap' | 'deck'

export interface Tab {
  id: string          // unique tab id
  kind: 'note' | 'app'
  ref: string          // noteId (note tab) or appId (app tab)
  title: string         // display title
  icon?: string         // emoji for app tabs
  url?: string          // iframe src for app tabs
}

interface AppRef {
  id: string
  name: string
  url: string
  icon?: string
}

interface ObsidianState {
  // layout
  leftSidebarOpen: boolean
  rightSidebarOpen: boolean
  activeLeftPanel: LeftPanel
  // tabs (now mixed note/app)
  openTabs: Tab[]
  activeTabId: string | null
  activeNoteId: string | null   // derived: ref of the active note tab, or null
  // editor (only relevant for note tabs)
  viewMode: ViewMode
  // modals
  modal: ModalType
  settingsSection: string
  // selection
  selectedFolderId: string | null
  searchQuery: string
  wikiProcessing: boolean
  // Phase 2 (§9.4): which retrieval mode the search panel answers with
  searchMode: SearchMode
  // a question typed into the LLM Wiki panel from elsewhere (suggested-question chips)
  wikiPrefill: string | null
  // Phase 4 (§9.6): a one-click generator requested from the command palette
  generatorRequest: GeneratorKind | null

  // actions
  setLeftSidebar: (open: boolean) => void
  setRightSidebar: (open: boolean) => void
  toggleLeftSidebar: () => void
  toggleRightSidebar: () => void
  setActiveLeftPanel: (p: LeftPanel) => void
  openNote: (noteId: string, title?: string) => void
  openApp: (app: AppRef) => void
  closeTab: (tabId: string) => void
  setActiveTab: (tabId: string) => void
  setViewMode: (m: ViewMode) => void
  toggleViewMode: () => void
  openModal: (m: ModalType) => void
  closeModal: () => void
  setSettingsSection: (s: string) => void
  setSelectedFolder: (id: string | null) => void
  setSearchQuery: (q: string) => void
  setWikiProcessing: (b: boolean) => void
  setSearchMode: (m: SearchMode) => void
  setWikiPrefill: (q: string | null) => void
  setGeneratorRequest: (k: GeneratorKind | null) => void
}

let tabSeq = 0
function newTabId() {
  tabSeq += 1
  return `tab-${Date.now().toString(36)}-${tabSeq}`
}

export const useObsidianStore = create<ObsidianState>((set, get) => ({
  leftSidebarOpen: true,
  rightSidebarOpen: false,
  activeLeftPanel: 'explorer',
  openTabs: [],
  activeTabId: null,
  activeNoteId: null,
  viewMode: 'reading',
  modal: 'none',
  settingsSection: 'appearance',
  selectedFolderId: null,
  searchQuery: '',
  wikiProcessing: false,
  searchMode: 'hybrid',
  wikiPrefill: null,
  generatorRequest: null,

  setLeftSidebar: (open) => set({ leftSidebarOpen: open }),
  setRightSidebar: (open) => set({ rightSidebarOpen: open }),
  toggleLeftSidebar: () => set((s) => ({ leftSidebarOpen: !s.leftSidebarOpen })),
  toggleRightSidebar: () => set((s) => ({ rightSidebarOpen: !s.rightSidebarOpen })),
  setActiveLeftPanel: (p) => set({ activeLeftPanel: p, leftSidebarOpen: true }),

  openNote: (noteId, title) =>
    set((s) => {
      // reuse an existing note tab if one exists for this note
      const existing = s.openTabs.find((t) => t.kind === 'note' && t.ref === noteId)
      const tabId = existing?.id ?? newTabId()
      const tabs = existing ? s.openTabs : [...s.openTabs, { id: tabId, kind: 'note' as const, ref: noteId, title: title ?? 'Untitled' }]
      return { openTabs: tabs, activeTabId: tabId, activeNoteId: noteId, modal: 'none' }
    }),

  openApp: (app) =>
    set((s) => {
      // each app open creates a fresh tab (so you can have the same app open twice)
      const tabId = newTabId()
      const tab: Tab = { id: tabId, kind: 'app', ref: app.id, title: app.name, icon: app.icon ?? '📦', url: app.url }
      return { openTabs: [...s.openTabs, tab], activeTabId: tabId, activeNoteId: null, modal: 'none', rightSidebarOpen: false }
    }),

  closeTab: (tabId) =>
    set((s) => {
      const idx = s.openTabs.findIndex((t) => t.id === tabId)
      const tabs = s.openTabs.filter((t) => t.id !== tabId)
      let activeTabId = s.activeTabId
      let activeNoteId = s.activeNoteId
      if (s.activeTabId === tabId) {
        const next = tabs[Math.max(0, idx - 1)] ?? tabs[0] ?? null
        activeTabId = next?.id ?? null
        activeNoteId = next && next.kind === 'note' ? next.ref : null
      }
      return { openTabs: tabs, activeTabId, activeNoteId }
    }),

  setActiveTab: (tabId) =>
    set((s) => {
      const tab = s.openTabs.find((t) => t.id === tabId)
      return {
        activeTabId: tabId,
        activeNoteId: tab && tab.kind === 'note' ? tab.ref : null,
      }
    }),

  setViewMode: (m) => set({ viewMode: m }),
  toggleViewMode: () => set((s) => ({ viewMode: s.viewMode === 'edit' ? 'reading' : 'edit' })),
  openModal: (m) => set({ modal: m }),
  closeModal: () => set({ modal: 'none' }),
  setSettingsSection: (sec) => set({ settingsSection: sec }),
  setSelectedFolder: (id) => set({ selectedFolderId: id }),
  setSearchQuery: (q) => set({ searchQuery: q }),
  setWikiProcessing: (b) => set({ wikiProcessing: b }),
  setSearchMode: (m) => set({ searchMode: m }),
  setWikiPrefill: (q) => set({ wikiPrefill: q }),
  setGeneratorRequest: (k) => set({ generatorRequest: k }),
}))
