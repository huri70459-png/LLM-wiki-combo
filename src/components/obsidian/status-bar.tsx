'use client'

import { useObsidianStore } from '@/lib/store'
import { useNote, useVaultStatus, useCaptureInfo } from '@/lib/queries'
import { Edit3, Link2, FileText, GitBranch, HardDrive, Zap } from 'lucide-react'
import { toast } from 'sonner'

export function StatusBar() {
  const { activeNoteId, viewMode, setViewMode, openModal } = useObsidianStore()
  const note = useNote(activeNoteId)
  const vault = useVaultStatus()
  const capture = useCaptureInfo()
  const words = note.data?.stats?.words ?? 0
  const chars = note.data?.stats?.characters ?? 0
  const backlinks = note.data?.backlinks?.length ?? 0

  const conflictCount = vault.data?.counts?.conflict ?? 0
  const pending = vault.data?.counts?.pending ?? 0
  const vaultLabel = conflictCount > 0
    ? `${conflictCount} conflict${conflictCount > 1 ? 's' : ''}`
    : pending > 0
      ? `${pending} pending`
      : 'synced'

  const syncVault = async () => {
    try {
      const r = await fetch('/api/vault', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'sync' }),
      })
      const d = await r.json()
      if (d?.result?.ok) {
        toast.success(`Vault reconciled — ${d.result.notes} notes in ${d.result.durationMs} ms`, {
          description: `exported ${d.result.exported}, imported ${d.result.imported}, merged ${d.result.merged}, conflicts ${d.result.conflicts}`,
        })
      } else {
        toast.error('Vault sync failed', { description: d?.result?.error })
      }
      vault.refetch()
    } catch {
      toast.error('Vault sync failed')
    }
  }

  return (
    <footer className="flex h-6 shrink-0 items-center justify-between border-t border-[#2a2a2a] bg-[#181818] px-2 text-[11px] text-[#8e8e8e]">
      <div className="flex items-center gap-3">
        <button className="flex items-center gap-1 hover:text-[#dcddde]" title="Backlinks">
          <Link2 className="h-3 w-3" /> {backlinks} backlinks
        </button>
        <button className="flex items-center gap-1 hover:text-[#dcddde]" onClick={() => openModal('graph')} title="Graph">
          <GitBranch className="h-3 w-3" /> graph
        </button>
      </div>
      <div className="flex items-center gap-3">
        {capture.data && (
          <button
            className={`flex items-center gap-1 hover:text-[#dcddde] ${capture.data.enabled ? '' : 'text-[#e57373]'}`}
            onClick={() => openModal('capture')}
            title={capture.data.enabled
              ? `Capture pipeline (Alt+S): ${capture.data.stats.captures} captures · ${capture.data.stats.folds} folded · ${capture.data.stats.redactions} redacted · ${capture.data.stats.memory.foldersSummarized} folder memories${capture.data.stats.memory.jobsPending > 0 ? ` · ${capture.data.stats.memory.jobsPending} memory job(s) pending` : ''}`
              : 'Capture pipeline disabled — enable it in Settings → Capture'}
          >
            <Zap className="h-3 w-3" />
            {capture.data.enabled ? `capture: ${capture.data.stats.captures}` : 'capture: off'}
          </button>
        )}
        {vault.data?.enabled && (
          <button
            className={`flex items-center gap-1 hover:text-[#dcddde] ${conflictCount > 0 ? 'text-[#e2c577]' : ''}`}
            onClick={syncVault}
            title={`Local vault: ${vault.data?.root ?? ''}\n${vault.data?.counts?.notes ?? 0} notes mirrored as .md files${vault.data?.watcherRunning ? ' · watcher on (500 ms debounce)' : ''}\nClick to reconcile now`}
          >
            <HardDrive className="h-3 w-3" />
            vault: {vaultLabel}
          </button>
        )}
        <span className="flex items-center gap-1">
          <FileText className="h-3 w-3" /> {words} words
        </span>
        <span>{chars} characters</span>
        <button
          className="flex items-center gap-1 hover:text-[#dcddde]"
          onClick={() => setViewMode(viewMode === 'edit' ? 'reading' : 'edit')}
          title="Toggle edit / reading view (Ctrl+E)"
        >
          <Edit3 className="h-3 w-3" />
          {viewMode === 'edit' ? 'Editing' : 'Reading'}
        </button>
      </div>
    </footer>
  )
}
