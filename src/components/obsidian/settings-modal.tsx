'use client'

import { useState } from 'react'
import { X, User, Palette, Monitor, Pencil, FolderTree, Keyboard, Key, Grid3x3, Puzzle, Search, ChevronRight, Check, Zap, Wand2 } from 'lucide-react'
import { useObsidianStore } from '@/lib/store'
import { useSettings, useUpdateSetting } from '@/lib/queries'
import { toast } from 'sonner'

const ACCENTS = [
  { name: 'Obsidian purple', value: '#7c3aed' },
  { name: 'Indigo', value: '#4f46e5' },
  { name: 'Teal', value: '#14b8a6' },
  { name: 'Rose', value: '#e11d48' },
  { name: 'Amber', value: '#d97706' },
  { name: 'Emerald', value: '#059669' },
]

const SECTIONS = [
  { id: 'general', label: 'General', icon: User },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'interface', label: 'Interface', icon: Monitor },
  { id: 'editor', label: 'Editor', icon: Pencil },
  { id: 'files', label: 'Files and links', icon: FolderTree },
  { id: 'capture', label: 'Capture', icon: Zap },
  { id: 'generators', label: 'Generators', icon: Wand2 },
  { id: 'hotkeys', label: 'Hotkeys', icon: Keyboard },
  { id: 'keychain', label: 'Keychain', icon: Key },
  { id: 'core-plugins', label: 'Core plugins', icon: Grid3x3 },
  { id: 'community-plugins', label: 'Community plugins', icon: Puzzle },
]

// Phase 3 (§9.5): default redaction patterns, mirrored from
// src/lib/privacy-redactor.ts DEFAULT_REDACTION_PATTERNS for the editable
// "Name: regex" textarea (client bundle cannot import the server module).
const DEFAULT_PATTERNS = [
  'OpenAI-style key: sk-[A-Za-z0-9_-]{20,}',
  'GitHub token: ghp_[A-Za-z0-9]{20,}',
  'AWS access key: AKIA[0-9A-Z]{16}',
  'Bearer token: Bearer\\s+[A-Za-z0-9._~+/-]{20,}=*',
  'PEM private key: -----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----[\\s\\S]*?-----END (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----',
].join('\n')

export function SettingsModal() {
  const s = useObsidianStore()
  const [sec, setSec] = useState('appearance')
  const settings = useSettings()
  const updateSetting = useUpdateSetting()

  const setAccent = (val: string) => {
    updateSetting.mutate({ key: 'accent', value: val })
    document.documentElement.style.setProperty('--obsidian-accent', val)
    document.documentElement.style.setProperty('--obsidian-accent-soft', lighten(val))
    toast.success('Accent colour updated')
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50" onClick={s.closeModal}>
      <div
        className="flex h-[82vh] w-[860px] max-w-[96vw] flex-col overflow-hidden rounded-lg border border-[#3a3a3a] bg-[#1e1e1e] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#2a2a2a] px-4">
          <span className="text-[14px] font-semibold text-[#dcddde]">Settings</span>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[#6a6a6a]" />
              <input className="obs-input !py-1 pl-6 text-[12px]" placeholder="Search settings..." />
            </div>
            <button className="ribbon-btn !h-7 !w-7" onClick={s.closeModal} title="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* sidebar */}
          <nav className="w-[220px] shrink-0 overflow-y-auto border-r border-[#2a2a2a] bg-[#181818] p-2 obs-scroll">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#6a6a6a]">Options</div>
            {SECTIONS.map((secItem) => (
              <button
                key={secItem.id}
                className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] ${sec === secItem.id ? 'bg-[#2a2a2a] text-[#dcddde]' : 'text-[#8e8e8e] hover:bg-[#252525]'}`}
                onClick={() => setSec(secItem.id)}
              >
                <secItem.icon className="h-3.5 w-3.5" />
                {secItem.label}
              </button>
            ))}
            <div className="mt-3 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#6a6a6a]">Core plugins</div>
            {['Backlinks', 'Canvas', 'Command palette', 'Daily notes', 'File recovery', 'Note composer', 'Page preview', 'Quick switcher', 'Sync', 'Templates'].map((p) => (
              <div key={p} className="flex items-center justify-between rounded px-2 py-1.5 text-[12px] text-[#8e8e8e]">
                <span>{p}</span>
                <Toggle defaultOn={['Command palette', 'Quick switcher', 'Page preview', 'Backlinks', 'Canvas', 'Daily notes', 'Templates'].includes(p)} />
              </div>
            ))}
          </nav>

          {/* content */}
          <div className="flex-1 overflow-y-auto p-6 obs-scroll">
            {sec === 'appearance' && (
              <div className="max-w-[520px] space-y-6">
                <Group title="Base colour scheme" desc="Choose Obsidian's default colour scheme.">
                  <Select options={['Adapt to system', 'Dark', 'Light']} value="Dark" />
                </Group>
                <Group title="Accent colour" desc="Choose the accent colour used throughout the app.">
                  <div className="flex flex-wrap gap-2">
                    {ACCENTS.map((a) => {
                      const cur = (settings.data?.accent as string) || '#7c3aed'
                      const selected = cur.toLowerCase() === a.value.toLowerCase()
                      return (
                        <button
                          key={a.value}
                          className="group relative h-8 w-8 rounded-full border-2 transition"
                          style={{ borderColor: selected ? a.value : 'transparent', background: a.value }}
                          title={a.name}
                          onClick={() => setAccent(a.value)}
                        >
                          {selected && <Check className="absolute inset-0 m-auto h-3 w-3 text-white" />}
                        </button>
                      )
                    })}
                  </div>
                </Group>
                <Group title="Themes" desc="Manage installed themes and browse community themes.">
                  <div className="flex items-center gap-2">
                    <Select options={['Default', 'Minimal', 'Things']} value="Default" />
                    <button className="obs-btn">Manage</button>
                  </div>
                </Group>
                <Group title="Current community themes" desc="">
                  <div className="text-[12px] text-[#6a6a6a]">You currently have <b className="text-[#dcddde]">0 themes</b> installed.</div>
                </Group>
                <Group title="CSS snippets" desc="Manage your collection of CSS files for tweaking the app's appearance.">
                  <div className="text-[12px] text-[#6a6a6a]">0 enabled <ChevronRight className="inline h-3 w-3" /></div>
                </Group>
                <div className="border-t border-[#2a2a2a] pt-4 text-[13px] font-semibold text-[#dcddde]">Font</div>
                <Group title="Interface font" desc="Set base font for all of Obsidian.">
                  <Select options={['Inter', 'System', 'Sans'] } value="Inter" />
                </Group>
                <Group title="Text font" desc="Set font for editing and reading views.">
                  <Select options={['Geist Mono', 'Inter', 'System']} value="Geist Mono" />
                </Group>
              </div>
            )}
            {sec === 'editor' && (
              <div className="max-w-[520px] space-y-3">
                {[
                  ['Spellcheck', 'Turn on the spellchecker.', true],
                  ['Show inline title', 'Display the filename as an editable title inline with the file contents.', true],
                  ['Readable line length', 'Limit maximum line length. Less content fits onscreen, but long blocks of text are more readable.', true],
                  ['Strict line breaks', 'Markdown specs ignore single line breaks in reading view. Turn this off to make single line breaks visible.', false],
                  ['Auto-pair brackets', 'Automatically close brackets and quotes.', true],
                  ['Auto-pair Markdown syntax', 'Automatically close **bold**, _italic_, etc.', true],
                ].map(([t, d, on]) => (
                  <ToggleRow key={t as string} title={t as string} desc={d as string} defaultOn={on as boolean} />
                ))}
              </div>
            )}
            {sec === 'core-plugins' && (
              <div className="max-w-[520px] space-y-3">
                <p className="text-[12px] text-[#8e8e8e]">Core plugins are built-in features you can toggle. They do not require installation.</p>
                {['Backlinks', 'Canvas', 'Command palette', 'Daily notes', 'File recovery', 'Graph view', 'Note composer', 'Page preview', 'Quick switcher', 'Templates', 'LLM Wiki'].map((p) => (
                  <ToggleRow key={p} title={p} desc="" defaultOn={['Command palette', 'Quick switcher', 'Page preview', 'Backlinks', 'Canvas', 'Daily notes', 'Graph view', 'LLM Wiki', 'Templates'].includes(p)} />
                ))}
              </div>
            )}
            {sec === 'hotkeys' && (
              <div className="max-w-[520px] space-y-2">
                {[
                  ['Command palette', 'Ctrl + P'],
                  ['Quick switcher', 'Ctrl + O'],
                  ['Toggle edit/reading', 'Ctrl + E'],
                  ['Open settings', 'Ctrl + ,'],
                  ['New note', 'Ctrl + N'],
                  ['Search', 'Ctrl + Shift + F'],
                  ['Close tab', 'Ctrl + W'],
                ].map(([t, k]) => (
                  <div key={t} className="flex items-center justify-between border-b border-[#2a2a2a] py-2 text-[13px]">
                    <span className="text-[#dcddde]">{t}</span>
                    <kbd className="rounded bg-[#2a2a2a] px-2 py-0.5 text-[11px] text-[#8e8e8e]">{k}</kbd>
                  </div>
                ))}
              </div>
            )}
            {sec === 'general' && (
              <div className="max-w-[520px] space-y-3">
                <Group title="Vault" desc="A vault is just a local folder of Markdown files.">
                  <div className="rounded border border-[#2a2a2a] bg-[#181818] px-3 py-2 text-[12px] text-[#8e8e8e]">Obsidian Sandbox</div>
                </Group>
                <Group title="Language" desc="Set the display language for the interface.">
                  <Select options={['English (US)', 'Español', 'Français', '中文']} value="English (US)" />
                </Group>
              </div>
            )}
            {sec === 'capture' && (
              <div className="max-w-[520px] space-y-3">
                <CaptureSettings />
              </div>
            )}
            {sec === 'generators' && (
              <div className="max-w-[520px] space-y-3">
                <GeneratorSettings />
              </div>
            )}
            {(sec === 'interface' || sec === 'files' || sec === 'keychain' || sec === 'community-plugins') && (
              <div className="max-w-[520px] text-[13px] text-[#8e8e8e]">
                {sec === 'community-plugins' ? (
                  <div>
                    <p className="mb-3">Community plugins extend Obsidian with features built by the community.</p>
                    <button className="obs-btn primary">Browse community plugins</button>
                    <div className="mt-3 text-[12px] text-[#6a6a6a]">Restricted mode is on. Toggle to enable third-party plugins.</div>
                  </div>
                ) : (
                  <p className="text-[#6a6a6a]">This section is part of the demo build. Configuration for {SECTIONS.find((x) => x.id === sec)?.label}.</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Group({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-[#2a2a2a] pb-4">
      <div className="text-[13px] font-semibold text-[#dcddde]">{title}</div>
      {desc && <div className="mt-0.5 text-[11px] text-[#8e8e8e]">{desc}</div>}
      <div className="mt-2">{children}</div>
    </div>
  )
}

function Select({ options, value }: { options: string[]; value: string }) {
  return (
    <select className="obs-input" defaultValue={value}>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  )
}

function Toggle({ defaultOn }: { defaultOn?: boolean }) {
  const [on, setOn] = useState(!!defaultOn)
  return (
    <button
      className={`relative h-4 w-7 rounded-full transition ${on ? 'bg-[#7c3aed]' : 'bg-[#3a3a3a]'}`}
      onClick={(e) => { e.stopPropagation(); setOn(!on) }}
    >
      <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition ${on ? 'left-3.5' : 'left-0.5'}`} />
    </button>
  )
}

function ToggleRow({ title, desc, defaultOn }: { title: string; desc: string; defaultOn?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-[#2a2a2a] py-2.5">
      <div>
        <div className="text-[13px] text-[#dcddde]">{title}</div>
        {desc && <div className="mt-0.5 text-[11px] text-[#8e8e8e]">{desc}</div>}
      </div>
      <Toggle defaultOn={defaultOn} />
    </div>
  )
}

// Phase 3 (§9.5): Settings → Capture. Everything here writes real Setting rows
// the pipeline reads on every request (§9.14 rollback stack:
// Setting > env > default). capture.enabled=false rolls the whole phase off.
function CaptureSettings() {
  const settings = useSettings()
  const updateSetting = useUpdateSetting()
  const [foldDraft, setFoldDraft] = useState<string | null>(null)
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null)
  const [patternsDraft, setPatternsDraft] = useState<string | null>(null)

  const get = (k: string) => (settings.data as Record<string, string> | undefined)?.[k]
  const enabled = (get('capture.enabled') ?? 'true') !== 'false'
  const foldWindow = foldDraft ?? get('capture.foldWindowHours') ?? '36'
  const budget = budgetDraft ?? get('capture.summaryBudgetTokens') ?? '2500'
  const patterns = patternsDraft ?? get('redaction.patterns') ?? DEFAULT_PATTERNS

  const save = (key: string, value: string, label: string) => {
    updateSetting.mutate(
      { key, value },
      { onSuccess: () => toast.success(`${label} saved`) }
    )
  }

  const savePatterns = (value: string) => {
    setPatternsDraft(value)
    save('redaction.patterns', value, 'Redaction patterns')
  }

  const validLines = patterns
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#')).length

  return (
    <div className="space-y-3">
      <Group title="Capture pipeline" desc="The gate every capture flows through: redact secrets first, fold exact duplicates, route to the best folder. Turning this off disables the dialog (Alt+S), the app bridge method and the memory jobs — without touching existing notes.">
        <div className="flex items-center justify-between">
          <span className="text-[12px] text-[#dcddde]">{enabled ? 'Enabled' : 'Disabled (rollback mode)'}</span>
          <button
            className={`relative h-4 w-7 rounded-full transition ${enabled ? 'bg-[#7c3aed]' : 'bg-[#3a3a3a]'}`}
            onClick={(e) => {
              e.stopPropagation()
              save('capture.enabled', enabled ? 'false' : 'true', 'Capture pipeline')
            }}
          >
            <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition ${enabled ? 'left-3.5' : 'left-0.5'}`} />
          </button>
        </div>
      </Group>

      <Group title="Fold window (hours)" desc="Exact duplicates captured inside this window fold into the existing note (occurrence count grows, one note). 0 disables folding.">
        <div className="flex items-center gap-2">
          <input
            className="obs-input w-24"
            value={foldWindow}
            onChange={(e) => setFoldDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && foldDraft !== null) save('capture.foldWindowHours', foldDraft, 'Fold window')
            }}
          />
          <button
            className="obs-btn"
            disabled={foldDraft === null || foldDraft === get('capture.foldWindowHours')}
            onClick={() => save('capture.foldWindowHours', foldDraft ?? '36', 'Fold window')}
          >
            Save
          </button>
        </div>
      </Group>

      <Group title="Memory budget (tokens)" desc="Each folder keeps a rolling summary recompressed on the job queue after every capture, budgeted to this many tokens.">
        <div className="flex items-center gap-2">
          <input
            className="obs-input w-24"
            value={budget}
            onChange={(e) => setBudgetDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && budgetDraft !== null) save('capture.summaryBudgetTokens', budgetDraft, 'Memory budget')
            }}
          />
          <button
            className="obs-btn"
            disabled={budgetDraft === null || budgetDraft === get('capture.summaryBudgetTokens')}
            onClick={() => save('capture.summaryBudgetTokens', budgetDraft ?? '2500', 'Memory budget')}
          >
            Save
          </button>
        </div>
      </Group>

      <Group title="Redaction patterns" desc="One pattern per line, written as  Name: regex. Secrets matching a pattern are replaced with [REDACTED:Name-N] before anything persists; the original lives only in the access-controlled table (reveal is audited). Invalid lines are skipped — a typo here never breaks a save.">
        <textarea
          className="obs-scroll min-h-[140px] w-full rounded border border-[#2a2a2a] bg-[#181818] p-2 font-mono text-[11px] text-[#dcddde] outline-none focus:border-[#7c3aed]"
          value={patterns}
          onChange={(e) => setPatternsDraft(e.target.value)}
          spellCheck={false}
        />
        <div className="mt-1 flex items-center gap-2">
          <span className="text-[11px] text-[#6a6a6a]">{validLines} pattern{validLines === 1 ? '' : 's'} active</span>
          <button
            className="obs-btn ml-auto"
            disabled={patternsDraft === null || patternsDraft === get('redaction.patterns')}
            onClick={() => savePatterns(patterns)}
          >
            Save patterns
          </button>
          <button
            className="obs-btn"
            onClick={() => savePatterns(DEFAULT_PATTERNS)}
            title="Write the built-in defaults into the Setting row"
          >
            Restore defaults
          </button>
        </div>
      </Group>
    </div>
  )
}

// Phase 4 (§9.6): Settings → Generators. Same stack as Capture — every
// value is a real Setting row the routes read on each request (Setting > env >
// default). generators.enabled=false rolls the whole phase off with 503s.
function GeneratorSettings() {
  const settings = useSettings()
  const updateSetting = useUpdateSetting()
  const [limitDraft, setLimitDraft] = useState<string | null>(null)

  const get = (k: string) => (settings.data as Record<string, string> | undefined)?.[k]
  const enabled = (get('generators.enabled') ?? 'true') !== 'false'
  const wordLimit = limitDraft ?? get('generators.wordLimit') ?? '20000'

  const save = (key: string, value: string, label: string) => {
    updateSetting.mutate(
      { key, value },
      { onSuccess: () => toast.success(`${label} saved`) }
    )
  }

  return (
    <div className="space-y-3">
      <Group title="Generator pipeline" desc="One-click transformations of a note: a two-host audio overview (podcast), a 3-level mind map with Mermaid export, and a flashcard deck for the Flashcards app. Turning this off disables all three generator routes with 503s — attached artifacts stay playable.">
        <div className="flex items-center justify-between">
          <span className="text-[12px] text-[#dcddde]">{enabled ? 'Enabled' : 'Disabled (rollback mode)'}</span>
          <button
            className={`relative h-4 w-7 rounded-full transition ${enabled ? 'bg-[#7c3aed]' : 'bg-[#3a3a3a]'}`}
            onClick={(e) => {
              e.stopPropagation()
              save('generators.enabled', enabled ? 'false' : 'true', 'Generator pipeline')
            }}
          >
            <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition ${enabled ? 'left-3.5' : 'left-0.5'}`} />
          </button>
        </div>
      </Group>

      <Group title="Word guardrail" desc="Generators refuse sources above this many words without an explicit confirm (the panel then shows a Generate-anyway button). The default is the blueprint's 20,000-word bar.">
        <div className="flex items-center gap-2">
          <input
            className="obs-input w-28"
            value={wordLimit}
            onChange={(e) => setLimitDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && limitDraft !== null) save('generators.wordLimit', limitDraft, 'Word guardrail')
            }}
          />
          <button
            className="obs-btn"
            disabled={limitDraft === null || limitDraft === get('generators.wordLimit')}
            onClick={() => save('generators.wordLimit', limitDraft ?? '20000', 'Word guardrail')}
          >
            Save
          </button>
        </div>
      </Group>

      <Group title="Caching and cost" desc="Every artifact lands in a sha256 ledger keyed by the source content: re-generating an unchanged note returns the cached asset (~30 ms) instead of paying the LLM/TTS cost again. The ops metrics read the same output contract ({ assetId, mimeType, sourceNoteId, generatedAt, tokenCost }) the panel shows.">
        <div className="text-[11px] text-[#8e8e8e]">Audio hosts: tongtong + male (alternating) · on-demand only, never background.</div>
      </Group>
    </div>
  )
}

function lighten(hex: string): string {
  // naive lighten: parse hex, increase lightness
  try {
    const c = hex.replace('#', '')
    const r = parseInt(c.slice(0, 2), 16)
    const g = parseInt(c.slice(2, 4), 16)
    const b = parseInt(c.slice(4, 6), 16)
    const mix = (v: number) => Math.round(v + (255 - v) * 0.45)
    return `#${mix(r).toString(16).padStart(2, '0')}${mix(g).toString(16).padStart(2, '0')}${mix(b).toString(16).padStart(2, '0')}`
  } catch {
    return hex
  }
}
