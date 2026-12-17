'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { X, MoreHorizontal, Settings, Filter, GitBranch, Maximize2 } from 'lucide-react'
import { useObsidianStore } from '@/lib/store'
import { useGraph } from '@/lib/queries'

interface Node { id: string; title: string; x: number; y: number; vx: number; vy: number; degree: number }
interface Edge { source: string; target: string }

export function GraphView() {
  const s = useObsidianStore()
  const graph = useGraph()
  const [nodes, setNodes] = useState<Node[]>([])
  const [edges, setEdges] = useState<Edge[]>([])
  const [hover, setHover] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 })
  const [dragging, setDragging] = useState<null | { type: 'pan' | 'node'; id?: string; sx: number; sy: number; ox: number; oy: number }>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const sizeRef = useRef({ w: 800, h: 600 })
  const rafRef = useRef<number>(0)

  // params
  const [repel, setRepel] = useState(10)
  const [linkDistance, setLinkDistance] = useState(120)
  const [centre, setCentre] = useState(0.06)
  const [nodeSize, setNodeSize] = useState(6)

  // init when data arrives
  useEffect(() => {
    if (!graph.data) return
    const w = sizeRef.current.w, h = sizeRef.current.h
    const cx = w / 2, cy = h / 2
    const ns = graph.data.nodes.map((n: any, i: number) => {
      const angle = (i / Math.max(1, graph.data.nodes.length)) * Math.PI * 2
      const r = 150 + Math.random() * 80
      return { id: n.id, title: n.title, x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, vx: 0, vy: 0, degree: n.degree ?? 1 }
    })
    setNodes(ns)
    setEdges(graph.data.edges)
  }, [graph.data])

  // physics tick
  useEffect(() => {
    if (nodes.length === 0) return
    let running = true
    let frame = 0
    const tick = () => {
      if (!running) return
      frame++
      setNodes((prev) => {
        const w = sizeRef.current.w, h = sizeRef.current.h
        const cx = w / 2, cy = h / 2
        const next = prev.map((n) => ({ ...n, vx: n.vx * 0.85, vy: n.vy * 0.85 }))
        // repulsion
        for (let i = 0; i < next.length; i++) {
          for (let j = i + 1; j < next.length; j++) {
            const a = next[i], b = next[j]
            let dx = b.x - a.x, dy = b.y - a.y
            let d2 = dx * dx + dy * dy
            if (d2 < 1) d2 = 1
            const d = Math.sqrt(d2)
            const f = (repel * 50) / d2
            const fx = (dx / d) * f, fy = (dy / d) * f
            a.vx -= fx; a.vy -= fy
            b.vx += fx; b.vy += fy
          }
        }
        // spring attraction
        const map = new Map(next.map((n) => [n.id, n]))
        for (const e of edges) {
          const a = map.get(e.source), b = map.get(e.target)
          if (!a || !b) continue
          const dx = b.x - a.x, dy = b.y - a.y
          const d = Math.sqrt(dx * dx + dy * dy) || 1
          const f = (d - linkDistance) * 0.04
          const fx = (dx / d) * f, fy = (dy / d) * f
          a.vx += fx; a.vy += fy
          b.vx -= fx; b.vy -= fy
        }
        // centre force + integrate + bounds
        for (const n of next) {
          n.vx += (cx - n.x) * centre
          n.vy += (cy - n.y) * centre
          n.x += n.vx; n.y += n.vy
          const m = 60
          if (n.x < m) n.x = m
          if (n.x > w - m) n.x = w - m
          if (n.y < m) n.y = m
          if (n.y > h - m) n.y = h - m
        }
        return next
      })
      if (frame < 600) rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => { running = false; cancelAnimationFrame(rafRef.current) }
  }, [nodes.length, edges, repel, linkDistance, centre])

  // measure container
  useEffect(() => {
    const el = svgRef.current?.parentElement
    if (!el) return
    const ro = new ResizeObserver(() => {
      sizeRef.current = { w: el.clientWidth, h: el.clientHeight }
    })
    ro.observe(el)
    sizeRef.current = { w: el.clientWidth, h: el.clientHeight }
    return () => ro.disconnect()
  }, [])

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const maxDegree = Math.max(1, ...nodes.map((n) => n.degree))

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault()
    setTransform((t) => {
      const scale = Math.max(0.3, Math.min(3, t.scale * (e.deltaY < 0 ? 1.1 : 0.9)))
      return { ...t, scale }
    })
  }

  const onMouseDown = (e: React.MouseEvent) => {
    const target = (e.target as Element)
    const nodeEl = target.closest('[data-node]') as HTMLElement | null
    if (nodeEl) {
      const id = nodeEl.dataset.node!
      setSelected(id)
      const n = nodeById.get(id)
      if (n) setDragging({ type: 'node', id, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y })
    } else {
      setDragging({ type: 'pan', sx: e.clientX, sy: e.clientY, ox: transform.x, oy: transform.y })
    }
  }
  const onMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return
    const dx = e.clientX - dragging.sx
    const dy = e.clientY - dragging.sy
    if (dragging.type === 'pan') {
      setTransform((t) => ({ ...t, x: dragging.ox + dx, y: dragging.oy + dy }))
    } else if (dragging.type === 'node' && dragging.id) {
      setNodes((prev) => prev.map((n) => n.id === dragging.id ? { ...n, x: dragging.ox + dx / transform.scale, y: dragging.oy + dy / transform.scale, vx: 0, vy: 0 } : n))
    }
  }
  const onMouseUp = () => setDragging(null)

  const nodeColor = (n: Node) => {
    if (selected === n.id) return '#a78bfa'
    if (hover === n.id) return '#c4b5fd'
    if (n.degree > maxDegree * 0.6) return '#7c3aed'
    return '#6a6a8e'
  }

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#1e1e1e]" onClick={(e) => { if (e.target === e.currentTarget) s.closeModal() }}>
      {/* pseudo title bar so it feels full-screen */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#2a2a2a] bg-[#0d0d0d] px-3 text-[12px] text-[#9a9a9a]">
        <div className="flex items-center gap-2">
          <GitBranch className="h-3.5 w-3.5" />
          <span>Graph view — Obsidian Sandbox</span>
        </div>
        <div className="flex items-center gap-1">
          <button className="ribbon-btn !h-6 !w-6" title="Maximise"><Maximize2 className="h-3 w-3" /></button>
          <button className="ribbon-btn !h-6 !w-6" onClick={s.closeModal} title="Close"><X className="h-3.5 w-3.5" /></button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* graph */}
        <div className="relative flex-1 obs-graph-bg" onWheel={onWheel} onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseUp}>
          <svg ref={svgRef} className="h-full w-full" style={{ cursor: dragging?.type === 'pan' ? 'grabbing' : 'default' }}>
            <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.scale})`}>
              {/* edges */}
              {edges.map((e, i) => {
                const a = nodeById.get(e.source), b = nodeById.get(e.target)
                if (!a || !b) return null
                const highlight = selected && (selected === e.source || selected === e.target)
                return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={highlight ? '#a78bfa' : '#3a3a3a'} strokeWidth={highlight ? 1.5 : 1} opacity={highlight ? 0.9 : 0.5} />
              })}
              {/* nodes */}
              {nodes.map((n) => {
                const r = nodeSize + (n.degree / maxDegree) * 8
                const isHover = hover === n.id || selected === n.id
                return (
                  <g key={n.id} data-node={n.id} style={{ cursor: 'pointer' }} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)} onClick={(e) => { e.stopPropagation(); s.openNote(n.id); s.closeModal() }}>
                    <circle cx={n.x} cy={n.y} r={r} fill={nodeColor(n)} stroke="#1a1a1a" strokeWidth={1.5} />
                    {isHover && <circle cx={n.x} cy={n.y} r={r + 4} fill="none" stroke="#a78bfa" strokeWidth={1} opacity={0.5} />}
                    {isHover && (
                      <text x={n.x} y={n.y - r - 6} textAnchor="middle" fill="#dcddde" fontSize={11} pointerEvents="none">{n.title}</text>
                    )}
                  </g>
                )
              })}
            </g>
          </svg>
          {graph.isLoading && <div className="absolute left-3 top-3 text-[11px] text-[#6a6a6a]">Building graph…</div>}
          {nodes.length === 0 && !graph.isLoading && <div className="absolute inset-0 flex items-center justify-center text-[12px] text-[#6a6a6a]">No notes to graph. Create some [[wiki links]] first.</div>}

          {/* hover tooltip */}
          {hover && nodeById.get(hover) && (
            <div className="pointer-events-none absolute bottom-3 left-3 max-w-[300px] rounded border border-[#3a3a3a] bg-[#252525] px-3 py-2 text-[11px] text-[#dcddde]">
              <div className="font-semibold">{nodeById.get(hover)!.title}</div>
              <div className="text-[#6a6a6a]">{nodeById.get(hover)!.degree} connection{nodeById.get(hover)!.degree !== 1 ? 's' : ''} · click to open</div>
            </div>
          )}
        </div>

        {/* controls */}
        <div className="w-[240px] shrink-0 border-l border-[#2a2a2a] bg-[#1e1e1e] p-3 text-[12px]">
          <div className="mb-3 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-[#8e8e8e]">
            <Filter className="h-3 w-3" /> Graph controls
          </div>
          <Slider label="Node size" value={nodeSize} min={2} max={14} step={0.5} onChange={setNodeSize} />
          <Slider label="Link thickness" value={1} min={0.5} max={4} step={0.1} onChange={() => {}} />
          <div className="my-2 border-t border-[#2a2a2a]" />
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[#8e8e8e]">Forces</div>
          <Slider label="Centre force" value={centre} min={0} max={0.3} step={0.01} onChange={setCentre} />
          <Slider label="Repel force" value={repel} min={1} max={20} step={0.5} onChange={setRepel} />
          <Slider label="Link distance" value={linkDistance} min={30} max={300} step={10} onChange={setLinkDistance} />
          <div className="my-3 border-t border-[#2a2a2a]" />
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#8e8e8e]">Stats</div>
          <div className="space-y-1 text-[#8e8e8e]">
            <div className="flex justify-between"><span>Nodes</span><span>{nodes.length}</span></div>
            <div className="flex justify-between"><span>Edges</span><span>{edges.length}</span></div>
            <div className="flex justify-between"><span>Selected</span><span>{selected ? nodeById.get(selected)?.title : '—'}</span></div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Slider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <div className="mb-2">
      <div className="mb-1 flex justify-between text-[11px] text-[#8e8e8e]">
        <span>{label}</span>
        <span className="text-[#dcddde]">{value.toFixed(2)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} className="w-full accent-[#7c3aed]" />
    </div>
  )
}
