'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { Search, FileText, Folder } from 'lucide-react'
import { useObsidianStore } from '@/lib/store'
import { useTree, useCreateNote } from '@/lib/queries'

export function QuickSwitcher() {
  const s = useObsidianStore()
  const tree = useTree()
  const create = useCreateNote()
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { inputRef.current?.focus() }, [])

  const flat = useMemo(() => {
    const out: { id: string; title: string; type: string; path: string }[] = []
    if (!tree.data) return out
    const walk = (notes: any[], folders: any[], path: string) => {
      notes.forEach((n) => out.push({ id: n.id, title: n.title, type: n.type, path }))
      folders.forEach((f) => walk(f.notes || [], f.children || [], path + (path ? '/' : '') + f.name))
    }
    walk(tree.data.notes, tree.data.folders, '')
    return out
  }, [tree.data])

  const filtered = useMemo(() => {
    const ql = q.toLowerCase().trim()
    if (!ql) return flat.slice(0, 50)
    return flat
      .filter((n) => n.title.toLowerCase().includes(ql) || n.path.toLowerCase().includes(ql))
      .sort((a, b) => {
        const aStarts = a.title.toLowerCase().startsWith(ql) ? 0 : 1
        const bStarts = b.title.toLowerCase().startsWith(ql) ? 0 : 1
        return aStarts - bStarts
      })
      .slice(0, 50)
  }, [q, flat])

  useEffect(() => { setIdx(0) }, [q])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(filtered.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') {
      e.preventDefault()
      if (filtered[idx]) { s.openNote(filtered[idx].id); s.closeModal() }
      else if (q.trim()) {
        create.mutateAsync({ title: q.trim(), folderId: null }).then((n) => { s.openNote(n.id); s.closeModal() })
      }
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/40 pt-[14vh]" onClick={() => s.closeModal()}>
      <div
        className="w-[520px] max-w-[92vw] overflow-hidden rounded-lg border border-[#3a3a3a] bg-[#1e1e1e] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKey}
      >
        <div className="flex items-center gap-2 border-b border-[#2a2a2a] px-3 py-2">
          <Search className="h-4 w-4 text-[#6a6a6a]" />
          <input
            ref={inputRef}
            className="flex-1 bg-transparent text-[14px] text-[#dcddde] outline-none placeholder:text-[#4a4a4a]"
            placeholder="Type the name of a note to switch to…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="obs-scroll max-h-[400px] overflow-y-auto py-1 text-[13px]">
          {filtered.length === 0 && q.trim() && (
            <button
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[#252525]"
              onClick={() => { create.mutateAsync({ title: q.trim(), folderId: null }).then((n) => { s.openNote(n.id); s.closeModal() }) }}
            >
              <FileText className="h-3.5 w-3.5 text-[#a78bfa]" />
              <span>Create note: <b>{q.trim()}</b></span>
            </button>
          )}
          {filtered.map((n, i) => (
            <button
              key={n.id}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left ${i === idx ? 'bg-[#2a2a2a]' : 'hover:bg-[#252525]'}`}
              onMouseEnter={() => setIdx(i)}
              onClick={() => { s.openNote(n.id); s.closeModal() }}
            >
              <FileText className={`h-3.5 w-3.5 ${n.type === 'canvas' ? 'text-[#a78bfa]' : n.type === 'base' ? 'text-[#4caf50]' : 'text-[#8e8e8e]'}`} />
              <span className="flex-1 truncate">{n.title}</span>
              {n.path && <span className="text-[10px] text-[#6a6a6a]">{n.path}</span>}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between border-t border-[#2a2a2a] px-3 py-1.5 text-[10px] text-[#6a6a6a]">
          <span>↑↓ navigate · ↵ open · create if empty</span>
          <span>{filtered.length} notes</span>
        </div>
      </div>
    </div>
  )
}
