'use client'

import { useMemo } from 'react'
import {
  FileText,
  Search,
  Star,
  GitBranch,
  Calendar,
  Sparkles,
  Settings,
  HelpCircle,
  Pin,
  BookOpen,
  LayoutGrid,
  LayoutPanelLeft,
  Zap,
} from 'lucide-react'
import { useObsidianStore, type LeftPanel } from '@/lib/store'
import { useApps, useSettings } from '@/lib/queries'

interface RibbonItem {
  id: LeftPanel | 'graph' | 'wiki' | 'settings' | 'capture'
  icon: any
  label: string
  action: () => void
}

/** Parse the pinnedApps setting (comma-separated app ids). */
export function usePinnedAppIds(): string[] {
  const settings = useSettings()
  return useMemo(
    () => String(settings.data?.pinnedApps || '').split(',').map((x) => x.trim()).filter(Boolean),
    [settings.data]
  )
}

export function Ribbon() {
  const s = useObsidianStore()
  const apps = useApps()
  const pinnedIds = usePinnedAppIds()

  const pinnedApps = useMemo(
    () => (apps.data ?? []).filter((a: any) => pinnedIds.includes(a.id)),
    [apps.data, pinnedIds]
  )

  const top: RibbonItem[] = [
    {
      id: 'explorer',
      icon: FileText,
      label: 'File explorer',
      action: () => {
        s.setActiveLeftPanel('explorer')
        if (!s.leftSidebarOpen) s.setLeftSidebar(true)
      },
    },
    {
      id: 'search',
      icon: Search,
      label: 'Search',
      action: () => {
        s.setActiveLeftPanel('search')
        s.setLeftSidebar(true)
      },
    },
    {
      id: 'bookmarks',
      icon: Star,
      label: 'Bookmarks',
      action: () => {
        s.setActiveLeftPanel('bookmarks')
        s.setLeftSidebar(true)
      },
    },
    {
      id: 'graph',
      icon: GitBranch,
      label: 'Graph view',
      action: () => s.openModal('graph'),
    },
    {
      id: 'calendar',
      icon: Calendar,
      label: 'Daily notes',
      action: () => {
        s.setActiveLeftPanel('calendar')
        s.setLeftSidebar(true)
      },
    },
    {
      id: 'apps',
      icon: LayoutPanelLeft,
      label: 'Apps (mounted)',
      action: () => {
        s.setActiveLeftPanel('apps')
        s.setLeftSidebar(true)
      },
    },
    {
      id: 'capture',
      icon: Zap,
      label: 'Quick capture (Alt+S)',
      action: () => s.openModal('capture'),
    },
  ]
  return (
    <nav className="flex w-12 shrink-0 flex-col items-center border-r border-[#2a2a2a] bg-[#181818] py-2">
      <div className="flex flex-col items-center gap-1">
        {top.map((item) => {
          const isActive = s.activeLeftPanel === item.id
          return (
            <button
              key={item.id}
              className={`ribbon-btn ${isActive && s.leftSidebarOpen ? 'active' : ''}`}
              title={item.label}
              onClick={item.action}
            >
              <item.icon className="h-[18px] w-[18px]" strokeWidth={1.6} />
            </button>
          )
        })}
      </div>

      {/* pinned favourite apps (like Obsidian plugin icons in the ribbon) */}
      {pinnedApps.length > 0 && (
        <div className="mt-1 flex flex-col items-center gap-1 border-t border-[#2a2a2a] pt-1">
          {pinnedApps.map((a: any) => {
            const activeTab = s.openTabs.find((t) => t.id === s.activeTabId)
            const isActiveApp = activeTab?.kind === 'app' && activeTab?.ref === a.id
            return (
              <button
                key={a.id}
                className={`ribbon-btn ${isActiveApp ? 'active' : ''}`}
                title={`${a.name} — pin via the Apps panel`}
                onClick={() => s.openApp({ id: a.id, name: a.name, url: a.url, icon: a.icon })}
              >
                <span className="text-[15px] leading-none">{a.icon || '📦'}</span>
              </button>
            )
          })}
        </div>
      )}

      <div className="mt-auto flex flex-col items-center gap-1">
        <button
          className={`ribbon-btn ${s.modal === 'wiki' ? 'active' : ''}`}
          title="LLM Wiki"
          onClick={() => s.openModal('wiki')}
        >
          <Sparkles className="h-[18px] w-[18px]" strokeWidth={1.6} />
        </button>
        <button
          className={`ribbon-btn ${s.modal === 'settings' ? 'active' : ''}`}
          title="Settings (Ctrl+,)"
          onClick={() => s.openModal('settings')}
        >
          <Settings className="h-[18px] w-[18px]" strokeWidth={1.6} />
        </button>
        <button className="ribbon-btn" title="Help">
          <HelpCircle className="h-[18px] w-[18px]" strokeWidth={1.6} />
        </button>
        <div className="mt-2 flex flex-col items-center gap-1">
          <button className="ribbon-btn" title="Toggle left sidebar" onClick={s.toggleLeftSidebar}>
            <PanelLeft className="h-[18px] w-[18px]" strokeWidth={1.6} />
          </button>
        </div>
      </div>
      <div className="pointer-events-none absolute bottom-12 left-3 text-[10px] text-[#4a4a4a]">v1.13.7</div>
    </nav>
  )
}

function PanelLeft(props: any) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="9" y1="3" x2="9" y2="21" />
    </svg>
  )
}
