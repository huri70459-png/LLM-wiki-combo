// Markdown / note utilities for the Obsidian clone.
// Pure functions usable on both client and server.

export interface ParsedProperties {
  [key: string]: string | string[]
}

/**
 * Parse a YAML-like frontmatter (---\n...\n---) block from a note.
 * Returns { properties, body }.
 */
export function parseNote(content: string): { properties: ParsedProperties; body: string } {
  const props: ParsedProperties = {}
  let body = content
  const fmMatch = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/)
  if (fmMatch) {
    body = content.slice(fmMatch[0].length)
    const yaml = fmMatch[1]
    for (const line of yaml.split('\n')) {
      const m = line.match(/^([\w-]+):\s*(.*)$/)
      if (!m) continue
      const key = m[1].trim()
      let val: string | string[] = m[2].trim()
      if (val.startsWith('[') && val.endsWith(']')) {
        val = val
          .slice(1, -1)
          .split(',')
          .map((s) => s.trim().replace(/^["']|["']$/g, ''))
          .filter(Boolean)
      } else {
        val = val.replace(/^["']|["']$/g, '')
      }
      props[key] = val
    }
  }
  return { properties: props, body }
}

/**
 * Serialize properties + body back into a note string.
 */
export function serializeNote(properties: ParsedProperties, body: string): string {
  const keys = Object.keys(properties)
  if (keys.length === 0) return body
  const yaml = keys
    .map((k) => {
      const v = properties[k]
      if (Array.isArray(v)) return `${k}: [${v.join(', ')}]`
      return `${k}: ${v}`
    })
    .join('\n')
  return `---\n${yaml}\n---\n${body}`
}

/**
 * Extract all [[wiki links]] from a markdown body.
 * Returns an array of link target names (as written).
 */
export function extractWikiLinks(body: string): string[] {
  const links: string[] = []
  const re = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(body)) !== null) {
    links.push(m[1].trim())
  }
  return links
}

/**
 * Extract #tags from a markdown body.
 */
export function extractTags(body: string): string[] {
  const tags = new Set<string>()
  const re = /(^|\s)#([a-zA-Z][\w/-]*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(body)) !== null) {
    tags.add('#' + m[2])
  }
  return [...tags]
}

/**
 * Render markdown to safe HTML on the client side.
 * This is a lightweight renderer that handles:
 *  - headings, paragraphs, lists, task lists
 *  - [[wiki links]] -> clickable spans
 *  - #tags -> highlighted spans
 *  - **bold**, *italic*, `code`, ==highlight==
 *  - [text](url) links
 *  - ``` code blocks ```
 *  - > blockquotes
 *  - | tables |
 *  - --- hr
 *  - ![[embed]] (best-effort)
 *
 * Note: This is intentionally simple (no dependency). For full GFM we use
 * react-markdown in the editor pane; this is used for quick rendering / preview.
 */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function inlineFormat(text: string): string {
  // escape first
  let t = escapeHtml(text)
  // inline code
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>')
  // bold
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  t = t.replace(/__([^_]+)__/g, '<strong>$1</strong>')
  // italics
  t = t.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
  t = t.replace(/(^|[^_])_([^_\s][^_]*)_/g, '$1<em>$2</em>')
  // highlight ==text==
  t = t.replace(/==([^=]+)==/g, '<mark>$1</mark>')
  // wiki links [[Target|Alias]] or [[Target]]
  t = t.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_s, target: string, alias: string | undefined) => {
    const label = alias ?? target
    return `<a class="internal-link" data-target="${target.trim().toLowerCase()}">${escapeHtml(label)}</a>`
  })
  // regular links [text](url)
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
  // tags
  t = t.replace(/(^|\s)#([a-zA-Z][\w/-]*)/g, '$1<span class="cm-tag">#$2</span>')
  // strikethrough
  t = t.replace(/~~([^~]+)~~/g, '<del>$1</del>')
  return t
}

export function renderMarkdownLite(body: string): string {
  const lines = body.replace(/\r\n/g, '\n').split('\n')
  const html: string[] = []
  let i = 0
  let inList = false
  let listType: 'ul' | 'ol' | null = null
  const closeList = () => {
    if (inList) {
      html.push(`</${listType}>`)
      inList = false
      listType = null
    }
  }
  while (i < lines.length) {
    const line = lines[i]
    // code block
    if (line.trim().startsWith('```')) {
      closeList()
      const lang = line.trim().slice(3)
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        code.push(lines[i])
        i++
      }
      i++ // skip closing
      html.push(`<pre><code class="language-${escapeHtml(lang)}">${escapeHtml(code.join('\n'))}</code></pre>`)
      continue
    }
    // frontmatter already stripped; skip stray --- hr treated below
    // heading
    const h = line.match(/^(#{1,6})\s+(.*)$/)
    if (h) {
      closeList()
      const lvl = h[1].length
      html.push(`<h${lvl}>${inlineFormat(h[2])}</h${lvl}>`)
      i++
      continue
    }
    // hr
    if (/^---+\s*$/.test(line) || /^\*\*\*+\s*$/.test(line)) {
      closeList()
      html.push('<hr />')
      i++
      continue
    }
    // blockquote
    if (/^>\s?/.test(line)) {
      closeList()
      const quote: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^>\s?/, ''))
        i++
      }
      // callout detection "> [!note]"
      const first = quote[0] ?? ''
      const cm = first.match(/^\[!(\w+)\]\s*(.*)$/i)
      if (cm) {
        html.push(`<div class="callout"><div class="callout-title">${inlineFormat(cm[1] + (cm[2] ? ' — ' + cm[2] : ''))}</div>`)
        for (let k = 1; k < quote.length; k++) html.push(`<p>${inlineFormat(quote[k])}</p>`)
        html.push('</div>')
      } else {
        html.push(`<blockquote>${quote.map((q) => `<p>${inlineFormat(q)}</p>`).join('')}</blockquote>`)
      }
      continue
    }
    // table (very simple)
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1])) {
      closeList()
      const table: string[][] = []
      while (i < lines.length && lines[i].includes('|')) {
        table.push(lines[i].replace(/^\||\|$/g, '').split('|').map((c) => c.trim()))
        i++
      }
      // drop separator row
      const rows = table.filter((r) => !/^[ \t|:-]+$/.test(r.join('')))
      const [head, ...body] = rows
      html.push('<table><thead><tr>')
      head?.forEach((c) => html.push(`<th>${inlineFormat(c)}</th>`))
      html.push('</tr></thead><tbody>')
      body.forEach((r) => {
        html.push('<tr>')
        r.forEach((c) => html.push(`<td>${inlineFormat(c)}</td>`))
        html.push('</tr>')
      })
      html.push('</tbody></table>')
      continue
    }
    // task list
    const task = line.match(/^(\s*)-\s+\[( |x|X)\]\s+(.*)$/)
    if (task) {
      if (!inList || listType !== 'ul') {
        closeList()
        inList = true
        listType = 'ul'
        html.push('<ul class="contains-task-list">')
      }
      const checked = task[2].toLowerCase() === 'x'
      html.push(
        `<li class="task-list-item"><input type="checkbox" ${checked ? 'checked' : ''} class="task-list-item-checkbox" disabled /> ${inlineFormat(task[3])}</li>`
      )
      i++
      continue
    }
    // unordered list
    const ul = line.match(/^(\s*)[-*+]\s+(.*)$/)
    if (ul && !task) {
      if (!inList || listType !== 'ul') {
        closeList()
        inList = true
        listType = 'ul'
        html.push('<ul>')
      }
      html.push(`<li>${inlineFormat(ul[2])}</li>`)
      i++
      continue
    }
    // ordered list
    const ol = line.match(/^(\s*)\d+\.\s+(.*)$/)
    if (ol) {
      if (!inList || listType !== 'ol') {
        closeList()
        inList = true
        listType = 'ol'
        html.push('<ol>')
      }
      html.push(`<li>${inlineFormat(ol[2])}</li>`)
      i++
      continue
    }
    // blank line
    if (line.trim() === '') {
      closeList()
      i++
      continue
    }
    // paragraph (collect consecutive non-blank, non-special lines)
    closeList()
    const para: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,6}\s|>\s|---|\*\*\*|```|\s*[-*+]\s|\s*\d+\.\s|\s*-\s+\[)/.test(lines[i])
    ) {
      para.push(lines[i])
      i++
    }
    html.push(`<p>${inlineFormat(para.join(' '))}</p>`)
  }
  closeList()
  return html.join('\n')
}

/**
 * Count words and characters in a note body (excluding frontmatter).
 */
export function countStats(content: string): { words: number; characters: number } {
  const { body } = parseNote(content)
  const text = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_~`>\-]/g, ' ')
    .replace(/\[\[[^\]]*\]\]/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim()
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0
  const characters = body.length
  return { words, characters }
}

/**
 * Generate a slug from a title for new file names.
 */
export function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'untitled'
  )
}
