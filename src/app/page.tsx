'use client'

import dynamic from 'next/dynamic'

// Load the Obsidian app shell only on the client to avoid SSR mismatches
// (it uses window/document for keyboard shortcuts and layout measurement).
const ObsidianApp = dynamic(() => import('@/components/obsidian/obsidian-app'), {
  ssr: false,
  loading: () => (
    <div className="flex h-screen w-screen items-center justify-center bg-[#1e1e1e] text-[#8e8e8e]">
      <div className="flex flex-col items-center gap-3">
        <div className="obs-spin h-6 w-6 rounded-full border-2 border-[#3a3a3a] border-t-[#7c3aed]" />
        <div className="text-xs">Loading Obsidian Sandbox…</div>
      </div>
    </div>
  ),
})

export default function Home() {
  return <ObsidianApp />
}
