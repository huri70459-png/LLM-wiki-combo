'use client'

import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, X, Search, LayoutGrid, BookOpen, Sparkles, Share2, Star, MoreHorizontal, FileText, GitBranch, Command as CommandIcon } from 'lucide-react'
import { useObsidianStore } from '@/lib/store'
import { useTree } from '@/lib/queries'
import { toast } from 'sonner'

export function TitleBar() {
  const { openTabs, activeTabId, openNote, setActiveTab, closeTab, viewMode, toggleViewMode, openModal, toggleLeftSidebar, toggleRightSidebar, leftSidebarOpen, rightSidebarOpen } = useObsidianStore()
  const tree = useTree()
  const [now, setNow] = useState('')

  useEffect(() => {
    const fmt = () =>
      new Date().toLocaleDateString('en-US', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })
    setNow(fmt())
    const t = setInterval(() => setNow(fmt()), 60_000)
    return () => clearInterval(t)
  }, [])

  // Build tab metadata from openTabs + tree
  const flatTitles = new Map<string, { title: string; type: string }>()
  const walk = (nodes: any[]) => {
    nodes.forEach((n: any) => flatTitles.set(n.id, { title: n.title, type: n.type }))
    ;(nodes as any[]).forEach((n: any) => {
      if (n.children) walk(n.children)
      if (n.notes) walk(n.notes)
    })
  }
  if (tree.data) {
    walk(tree.data.notes)
    walk(tree.data.folders)
  }
  const activeTab = openTabs.find((t) => t.id === activeTabId) ?? null
  const activeTitle = activeTab ? activeTab.title : 'New tab'

  return (
    <header className="flex h-9 shrink-0 items-stretch border-b border-[#2a2a2a] bg-[#0d0d0d] text-[#9a9a9a] select-none">
      {/* window controls / app icon */}
      <div className="flex items-center gap-1 pl-3 pr-2">
        <div className="mr-2 grid h-4 w-4 place-items-center">
          <div className="h-3 w-3 rotate-45 bg-gradient-to-br from-[#7c3aed] to-[#a78bfa]" />
        </div>
        <button className="ribbon-btn !h-6 !w-6" title="Open file" onClick={() => openModal('quickswitcher')}>
          <FileText className="h-3.5 w-3.5" />
        </button>
        <button className="ribbon-btn !h-6 !w-6" title="Search" onClick={() => { useObsidianStore.getState().setActiveLeftPanel('search'); useObsidianStore.getState().setLeftSidebar(true) }}>
          <Search className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* date + breadcrumb */}
      <div className="flex items-center gap-3 border-l border-[#2a2a2a] px-3">
        <span className="text-xs text-[#6a6a6a]">{now}</span>
      </div>
      <div className="flex items-center gap-1 border-l border-[#2a2a2a] px-2">
        <button className="ribbon-btn !h-6 !w-6" title="Back" disabled>
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <button className="ribbon-btn !h-6 !w-6" title="Forward" disabled>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
        <span className="ml-1 text-xs text-[#8e8e8e] truncate max-w-[200px]">{activeTitle}</span>
      </div>

      {/* tabs */}
      <div className="flex min-w-0 flex-1 items-stretch overflow-x-auto obs-scroll border-l border-[#2a2a2a]">
        {openTabs.length === 0 ? (
          <div className="obs-tab !border-t-0 !m-0 !h-9 flex items-center text-[#6a6a6a]">
            <span className="px-2 text-xs">New tab</span>
          </div>
        ) : (
          openTabs.map((tab) => {
            const isActive = tab.id === activeTabId
            const isApp = tab.kind === 'app'
            return (
              <div
                key={tab.id}
                className={`obs-tab ${isActive ? 'active' : ''}`}
                onClick={() => (isApp ? setActiveTab(tab.id) : openNote(tab.ref))}
                title={tab.title}
              >
                {isApp ? (
                  <span className="text-[12px] leading-none">{tab.icon || '📦'}</span>
                ) : (
                  <FileText className="h-3 w-3 shrink-0 opacity-70" />
                )}
                <span className="truncate">{tab.title}</span>
                <button
                  className="ml-1 rounded p-0.5 hover:bg-[#3a3a3a]"
                  onClick={(e) => {
                    e.stopPropagation()
                    closeTab(tab.id)
                  }}
                  title="Close tab"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )
          })
        )}
        <button
          className="ribbon-btn !h-9 !w-8 border-l border-[#2a2a2a]"
          title="New tab"
          onClick={() => {
            useObsidianStore.getState().openModal('command')
          }}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* right cluster */}
      <div className="flex items-center gap-1 border-l border-[#2a2a2a] px-2">
        <button
          className={`ribbon-btn !h-6 !w-6 ${!leftSidebarOpen ? 'text-[#a78bfa]' : ''}`}
          title="Toggle left sidebar"
          onClick={toggleLeftSidebar}
        >
          <LayoutGrid className="h-3.5 w-3.5" />
        </button>
        <button className="ribbon-btn !h-6 !w-6" title="Reading view" onClick={toggleViewMode}>
          <BookOpen className="h-3.5 w-3.5" />
        </button>
        <button
          className="ribbon-btn !h-6 !w-6 text-[#a78bfa]"
          title="LLM Wiki"
          onClick={() => openModal('wiki')}
        >
          <Sparkles className="h-3.5 w-3.5" />
        </button>
        <button className="ribbon-btn !h-6 !w-6" title="Graph view" onClick={() => openModal('graph')}>
          <GitBranch className="h-3.5 w-3.5" />
        </button>
        <button className="ribbon-btn !h-6 !w-6" title="Share">
          <Share2 className="h-3.5 w-3.5" />
        </button>
        <button className="ribbon-btn !h-6 !w-6" title="Bookmark current note" onClick={() => activeNoteId && toast.success('Bookmarked')}>
          <Star className="h-3.5 w-3.5" />
        </button>
        <button className="ribbon-btn !h-6 !w-6" title="Command palette (Ctrl+P)" onClick={() => openModal('command')}>
          <CommandIcon className="h-3.5 w-3.5" />
        </button>
        <button className="ribbon-btn !h-6 !w-6" title="More options" onClick={() => openModal('settings')}>
          <MoreHorizontal className="h-3.5 w-3.5" />
        </button>
        <button
          className={`ribbon-btn !h-6 !w-6 ${!rightSidebarOpen ? 'text-[#a78bfa]' : ''}`}
          title="Toggle right sidebar"
          onClick={toggleRightSidebar}
        >
          <PanelRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  )
}

function PanelRight(props: any) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="15" y1="3" x2="15" y2="21" />
    </svg>
  )
}
