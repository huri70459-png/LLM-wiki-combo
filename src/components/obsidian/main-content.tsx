'use client'

import { useObsidianStore, type Tab } from '@/lib/store'
import { EditorPane } from './editor-pane'
import { AppPane } from './app-pane'

/**
 * MainContent — routes the main panel based on the active tab's kind.
 * - note tab  → markdown editor / reading view
 * - app tab  → sandboxed iframe + postMessage bridge (AppPane)
 *
 * App panes stay MOUNTED (hidden) when their tab is inactive. This keeps open
 * apps alive in the background so they can exchange messages through the
 * app-to-app bus (src/lib/app-bus.ts) while you work in another tab.
 */
export function MainContent() {
  const { activeTabId, openTabs } = useObsidianStore()
  const activeTab = openTabs.find((t) => t.id === activeTabId) ?? null
  const appTabs = openTabs.filter((t) => t.kind === 'app')

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {appTabs.map((tab: Tab) => (
        <div
          key={tab.id}
          className={tab.id === activeTabId ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}
        >
          <AppPane tab={tab} />
        </div>
      ))}
      {(!activeTab || activeTab.kind === 'note') && <EditorPane />}
    </div>
  )
}
