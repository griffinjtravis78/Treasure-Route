import { useCallback, useEffect, useRef, useState, type PointerEvent as RPE } from 'react'
import { errText, supabase } from '../lib/supabase'
import { money } from '../lib/util'
import { Msg } from './ui'

type Floor = { id: string; name: string; width_ft: number; depth_ft: number; sort: number; public: boolean }
type Box = { x: number; y: number; w: number; h: number }
type Space = Box & { id: string; label: string; kind: string; size: string | null; monthly_rate_cents: number; status: 'available' | 'held' | 'inactive'; floor_id: string | null }
type Fixture = Box & { id: string; floor_id: string; kind: string; label: string | null }
type Occ = { space_id: string; vendor: string; vendor_code: string; rent_cents: number; end_on: string | null }
type Sel = { type: 'space' | 'fixture'; id: string } | null

export const FIXTURE_LOOK: Record<string, { fill: string; label: string }> = {
  wall: { fill: '#56636C', label: 'Wall' }, aisle: { fill: '#EEF2F1', label: 'Aisle' }, counter: { fill: '#C8A26B', label: 'Counter' },
  entrance: { fill: '#F2C14E', label: 'Entrance' }, restroom: { fill: '#CFE7E4', label: 'Restroom' }, stairs: { fill: '#DCE3E2', label: 'Stairs' },
  office: { fill: '#E3F1EF', label: 'Office' }, other: { fill: '#F4F6F6', label: 'Other' },
}
export const SPACE_LOOK = { rented: '#0F5E5A', open: '#7BC4B8', held: '#F2C14E', inactive: '#C9D1D3' }
const snap = (v: number) => Math.round(v * 2) / 2
const num = (v: unknown) => Number(v ?? 0)
/** Shorten text to fit a box: about half the font size per character, with a little padding. */
export const fit = (t: string, width: number, size: number) => { const n = Math.max(3, Math.floor((width - .4) / (size * .52))); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t }

/** Owner's floor planner: floors drawn to scale in feet, with spaces (from vendor management) and fixtures. */
export default function FloorPlanner({ marketId }: { marketId: string }) {
  const [floors, setFloors] = useState<Floor[]>([])
  const [floorId, setFloorId] = useState('')
  const [spaces, setSpaces] = useState<Space[]>([])
  const [fixtures, setFixtures] = useState<Fixture[]>([])
  const [occ, setOcc] = useState<Map<string, Occ>>(new Map())
  const [sel, setSel] = useState<Sel>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<{ type: 'space' | 'fixture'; id: string; mode: 'move' | 'resize'; start: Box; px: number; py: number } | null>(null)

  const load = useCallback(async () => {
    const [f, s, x, o] = await Promise.all([
      supabase.from('vm_floors').select('*').eq('market_id', marketId).order('sort').order('name'),
      supabase.from('vm_spaces').select('*').eq('market_id', marketId).order('label'),
      supabase.from('vm_floor_features').select('*').eq('market_id', marketId),
      supabase.rpc('floor_occupancy', { p_market_id: marketId }),
    ])
    const e = f.error ?? s.error ?? x.error ?? o.error
    if (e) setErr(errText(e))
    const fl = (f.data ?? []) as Floor[]
    setFloors(fl); setFloorId((cur) => (fl.some((z) => z.id === cur) ? cur : fl[0]?.id ?? ''))
    setSpaces(((s.data ?? []) as Space[]).map((z) => ({ ...z, x: num(z.x), y: num(z.y), w: num(z.w), h: num(z.h) })))
    setFixtures(((x.data ?? []) as Fixture[]).map((z) => ({ ...z, x: num(z.x), y: num(z.y), w: num(z.w), h: num(z.h) })))
    setOcc(new Map(((o.data ?? []) as Occ[]).map((r) => [r.space_id, r])))
  }, [marketId])
  useEffect(() => { void load() }, [load])

  const floor = floors.find((f) => f.id === floorId)
  const placed = spaces.filter((s) => s.floor_id === floorId && s.w > 0)
  const unplaced = spaces.filter((s) => !s.floor_id || !(s.w > 0))
  const here = fixtures.filter((f) => f.floor_id === floorId)
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }

  async function addFloor() {
    const name = prompt('Floor name (e.g. Main floor, Upstairs, Outdoor lot)', floors.length ? `Floor ${floors.length + 1}` : 'Main floor')
    if (!name) return
    const w = Number(prompt('Width in feet (left to right)', '100')), d = Number(prompt('Depth in feet (front to back)', '60'))
    if (!(w >= 10 && d >= 10)) return setErr('Width and depth must be at least 10 feet.')
    const { data, error } = await supabase.from('vm_floors').insert({ market_id: marketId, name, width_ft: Math.round(w), depth_ft: Math.round(d), sort: floors.length }).select('id').single()
    if (error) return fail(error)
    await load(); setFloorId((data as { id: string }).id)
  }
  async function editFloor(p: Partial<Floor>) {
    if (!floor) return
    const { error } = await supabase.from('vm_floors').update(p).eq('id', floor.id)
    if (error) fail(error); else { if ('public' in p) setMsg(p.public ? 'Shoppers can now see this floor as a booth map on your Market page.' : 'This floor is hidden from shoppers.'); await load() }
  }
  async function deleteFloor() {
    if (!floor || !confirm(`Delete "${floor.name}"? Its fixtures are deleted and its spaces become unplaced (the spaces themselves are kept).`)) return
    await supabase.from('vm_spaces').update({ floor_id: null, x: null, y: null, w: null, h: null }).eq('floor_id', floor.id)
    const { error } = await supabase.from('vm_floors').delete().eq('id', floor.id)
    if (error) fail(error); else { setSel(null); await load() }
  }
  function freeSpot(w: number, h: number): Box {
    const busy = [...placed, ...here]
    for (let y = 2; floor && y + h <= floor.depth_ft; y += 2) for (let x = 2; x + w <= floor.width_ft; x += 2)
      if (!busy.some((b) => x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y)) return { x, y, w, h }
    return { x: 1, y: 1, w, h }
  }
  async function place(s: Space) {
    if (!floor) return setErr('Add a floor first.')
    const m = /(\d+)\s*[x×]\s*(\d+)/i.exec(s.size ?? '')
    const box = freeSpot(m ? Number(m[1]) : 10, m ? Number(m[2]) : 10)
    const { error } = await supabase.from('vm_spaces').update({ floor_id: floor.id, ...box }).eq('id', s.id)
    if (error) fail(error); else { await load(); setSel({ type: 'space', id: s.id }) }
  }
  async function addSpace() {
    if (!floor) return setErr('Add a floor first.')
    const label = prompt('Space number or name (e.g. B-12)'); if (!label) return
    const box = freeSpot(10, 10)
    const { data, error } = await supabase.from('vm_spaces').insert({ market_id: marketId, label, floor_id: floor.id, size: '10x10', ...box }).select('id').single()
    if (error) return fail(error)
    await load(); setSel({ type: 'space', id: (data as { id: string }).id })
  }
  async function addFixture(kind: string) {
    if (!floor) return setErr('Add a floor first.')
    const box = kind === 'wall' ? freeSpot(20, 1) : kind === 'aisle' ? freeSpot(4, 30) : freeSpot(8, 6)
    const { data, error } = await supabase.from('vm_floor_features').insert({ market_id: marketId, floor_id: floor.id, kind, label: FIXTURE_LOOK[kind].label, ...box }).select('id').single()
    if (error) return fail(error)
    await load(); setSel({ type: 'fixture', id: (data as { id: string }).id })
  }
  async function copyRight() {
    if (sel?.type !== 'space') return
    const s = spaces.find((z) => z.id === sel.id); if (!s) return
    const next = s.label.replace(/(\d+)(?!.*\d)/, (d) => String(Number(d) + 1).padStart(d.length, '0'))
    const { data, error } = await supabase.from('vm_spaces').insert({ market_id: marketId, label: next === s.label ? `${s.label}b` : next, kind: s.kind, size: s.size,
      monthly_rate_cents: s.monthly_rate_cents, floor_id: s.floor_id, x: Math.min(s.x + s.w, (floor?.width_ft ?? 100) - s.w), y: s.y, w: s.w, h: s.h }).select('id').single()
    if (error) return fail(error)
    await load(); setSel({ type: 'space', id: (data as { id: string }).id })
  }

  // Drag to move, drag the corner handle to resize. Saved when the pointer is released.
  function ftFromEvent(e: { clientX: number; clientY: number }) {
    const r = svgRef.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * (floor?.width_ft ?? 1), y: ((e.clientY - r.top) / r.height) * (floor?.depth_ft ?? 1) }
  }
  function startDrag(e: RPE, type: 'space' | 'fixture', b: Box & { id: string }, mode: 'move' | 'resize') {
    e.stopPropagation(); (e.target as Element).setPointerCapture?.(e.pointerId)
    const p = ftFromEvent(e)
    drag.current = { type, id: b.id, mode, start: { x: b.x, y: b.y, w: b.w, h: b.h }, px: p.x, py: p.y }
    setSel({ type, id: b.id })
  }
  function onMove(e: RPE) {
    const d = drag.current; if (!d || !floor) return
    const p = ftFromEvent(e), dx = p.x - d.px, dy = p.y - d.py
    const nb = d.mode === 'move'
      ? { ...d.start, x: Math.max(0, Math.min(snap(d.start.x + dx), floor.width_ft - d.start.w)), y: Math.max(0, Math.min(snap(d.start.y + dy), floor.depth_ft - d.start.h)) }
      : { ...d.start, w: Math.max(1, Math.min(snap(d.start.w + dx), floor.width_ft - d.start.x)), h: Math.max(1, Math.min(snap(d.start.h + dy), floor.depth_ft - d.start.y)) }
    if (d.type === 'space') setSpaces((l) => l.map((z) => (z.id === d.id ? { ...z, ...nb } : z)))
    else setFixtures((l) => l.map((z) => (z.id === d.id ? { ...z, ...nb } : z)))
  }
  async function endDrag() {
    const d = drag.current; drag.current = null; if (!d) return
    const b = d.type === 'space' ? spaces.find((z) => z.id === d.id) : fixtures.find((z) => z.id === d.id)
    if (!b || (b.x === d.start.x && b.y === d.start.y && b.w === d.start.w && b.h === d.start.h)) return
    const patch = { x: b.x, y: b.y, w: b.w, h: b.h, ...(d.type === 'space' && d.mode === 'resize' ? { size: `${b.w}x${b.h}` } : {}) }
    const { error } = await supabase.from(d.type === 'space' ? 'vm_spaces' : 'vm_floor_features').update(patch).eq('id', d.id)
    if (error) { fail(error); await load() }
  }
  async function nudge(dx: number, dy: number) {
    if (!sel || !floor) return
    const list = sel.type === 'space' ? spaces : fixtures, b = list.find((z) => z.id === sel.id); if (!b) return
    const nb = { x: Math.max(0, Math.min(b.x + dx, floor.width_ft - b.w)), y: Math.max(0, Math.min(b.y + dy, floor.depth_ft - b.h)) }
    if (sel.type === 'space') setSpaces((l) => l.map((z) => (z.id === b.id ? { ...z, ...nb } : z)))
    else setFixtures((l) => l.map((z) => (z.id === b.id ? { ...z, ...nb } : z)))
    await supabase.from(sel.type === 'space' ? 'vm_spaces' : 'vm_floor_features').update(nb).eq('id', b.id)
  }

  const look = (s: Space) => occ.has(s.id) ? SPACE_LOOK.rented : s.status === 'held' ? SPACE_LOOK.held : s.status === 'inactive' ? SPACE_LOOK.inactive : SPACE_LOOK.open
  const selSpace = sel?.type === 'space' ? spaces.find((s) => s.id === sel.id) : undefined
  const selFix = sel?.type === 'fixture' ? fixtures.find((f) => f.id === sel.id) : undefined
  const count = { rented: placed.filter((s) => occ.has(s.id)).length, open: placed.filter((s) => !occ.has(s.id) && s.status === 'available').length }
  const sqft = placed.reduce((t, s) => t + s.w * s.h, 0)

  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="tabs" style={{ margin: 0, border: 0 }}>{floors.map((f) => <button key={f.id} className={f.id === floorId ? 'on' : ''} onClick={() => { setFloorId(f.id); setSel(null) }}>{f.name}{f.public ? ' 👁' : ''}</button>)}</div>
        <button className="secondary" onClick={addFloor}>Add a floor</button>
      </div>
      {!floor ? <div className="card"><p style={{ marginTop: 0 }}>Start by adding a floor with its width and depth in feet. Then place your spaces from Vendor management and draw walls, aisles and the counter.</p><button onClick={addFloor}>Add your first floor</button></div> : <>
        <div className="row" style={{ alignItems: 'center' }}>
          <button onClick={addSpace}>+ Space</button>
          <select aria-label="Add a fixture" value="" onChange={(e) => e.target.value && addFixture(e.target.value)}>
            <option value="">+ Fixture…</option>{Object.entries(FIXTURE_LOOK).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
          <span className="small muted">{floor.width_ft} × {floor.depth_ft} ft · {count.rented} rented · {count.open} open · {Math.round(sqft).toLocaleString()} sq ft of space</span>
          <label className="inline" style={{ marginLeft: 'auto' }}><input type="checkbox" checked={floor.public} onChange={(e) => editFloor({ public: e.target.checked })} /> Show shoppers a booth map</label>
        </div>
        <div className="split">
          <div className="main-col">
            <svg ref={svgRef} className="floor-svg" viewBox={`0 0 ${floor.width_ft} ${floor.depth_ft}`} role="img" aria-label={`${floor.name} floor plan`}
              onPointerMove={onMove} onPointerUp={endDrag} onPointerLeave={endDrag} onPointerDown={() => setSel(null)} style={{ aspectRatio: `${floor.width_ft} / ${floor.depth_ft}` }}>
              <defs><pattern id="ft10" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#DCE3E2" strokeWidth=".15" /></pattern></defs>
              <rect width={floor.width_ft} height={floor.depth_ft} fill="url(#ft10)" stroke="#56636C" strokeWidth=".4" />
              {here.map((f) => { const lk = FIXTURE_LOOK[f.kind] ?? FIXTURE_LOOK.other, on = selFix?.id === f.id
                return <g key={f.id} onPointerDown={(e) => startDrag(e, 'fixture', f, 'move')} style={{ cursor: 'move' }}>
                  <rect x={f.x} y={f.y} width={f.w} height={f.h} fill={lk.fill} stroke={on ? '#E8573F' : '#8A969C'} strokeWidth={on ? .5 : .15} />
                  {f.w * f.h > 12 && f.kind !== 'wall' && <text x={f.x + f.w / 2} y={f.y + f.h / 2} fontSize={Math.min(2.2, f.w / 5, f.h / 1.5)} textAnchor="middle" dominantBaseline="middle" fill="#1F2A30" pointerEvents="none">{f.label}</text>}
                  {on && <rect x={f.x + f.w - 1.2} y={f.y + f.h - 1.2} width={1.6} height={1.6} fill="#E8573F" style={{ cursor: 'nwse-resize' }} onPointerDown={(e) => startDrag(e, 'fixture', f, 'resize')} />}
                </g> })}
              {placed.map((s) => { const o = occ.get(s.id), on = selSpace?.id === s.id, fs = Math.min(2.4, s.w / 4, s.h / 2.2)
                return <g key={s.id} onPointerDown={(e) => startDrag(e, 'space', s, 'move')} style={{ cursor: 'move' }}>
                  <rect x={s.x} y={s.y} width={s.w} height={s.h} rx=".4" fill={look(s)} fillOpacity={o ? .9 : .55} stroke={on ? '#E8573F' : '#0F5E5A'} strokeWidth={on ? .6 : .2} />
                  <text x={s.x + s.w / 2} y={s.y + s.h / 2 - (o ? fs * .55 : 0)} fontSize={fs} fontWeight="700" textAnchor="middle" dominantBaseline="middle" fill={o ? '#fff' : '#0F3F3C'} pointerEvents="none">{s.label}</text>
                  {o && s.h > 4 && <text x={s.x + s.w / 2} y={s.y + s.h / 2 + fs * .75} fontSize={fs * .7} textAnchor="middle" dominantBaseline="middle" fill="#fff" pointerEvents="none">{fit(o.vendor, s.w, fs * .7)}</text>}
                  {on && <rect x={s.x + s.w - 1.2} y={s.y + s.h - 1.2} width={1.6} height={1.6} fill="#E8573F" style={{ cursor: 'nwse-resize' }} onPointerDown={(e) => startDrag(e, 'space', s, 'resize')} />}
                </g> })}
            </svg>
            <div className="row small muted" style={{ gap: '1rem', marginTop: '.4rem' }}>
              {[['Rented', SPACE_LOOK.rented], ['Open', SPACE_LOOK.open], ['Held', SPACE_LOOK.held], ['Inactive', SPACE_LOOK.inactive]].map(([l, c]) =>
                <span key={l}><span style={{ display: 'inline-block', width: 12, height: 12, background: c, borderRadius: 3, verticalAlign: 'middle', marginRight: 4 }} />{l}</span>)}
              <span>Grid squares are 10 ft. Drag to move; drag the orange corner to resize.</span>
            </div>
          </div>
          <div className="side-col stack">
            {selSpace && <SpacePanel key={selSpace.id} s={selSpace} o={occ.get(selSpace.id)} onSaved={load} fail={fail} nudge={nudge} copyRight={copyRight} />}
            {selFix && <FixturePanel key={selFix.id} f={selFix} onSaved={load} fail={fail} nudge={nudge} />}
            {!sel && <div className="card stack"><strong>{floor.name}</strong>
              <label>Name<input defaultValue={floor.name} maxLength={40} onBlur={(e) => e.target.value !== floor.name && editFloor({ name: e.target.value })} /></label>
              <div className="row"><label>Width (ft)<input type="number" min={10} defaultValue={floor.width_ft} onBlur={(e) => Number(e.target.value) !== floor.width_ft && editFloor({ width_ft: Number(e.target.value) })} /></label>
                <label>Depth (ft)<input type="number" min={10} defaultValue={floor.depth_ft} onBlur={(e) => Number(e.target.value) !== floor.depth_ft && editFloor({ depth_ft: Number(e.target.value) })} /></label></div>
              <button className="ghost" onClick={deleteFloor}>Delete this floor</button>
              <p className="small muted" style={{ margin: 0 }}>Click a space or fixture to edit it. Arrow buttons move it one foot at a time.</p></div>}
            {unplaced.length > 0 && <div className="card stack"><strong>Not on a floor yet ({unplaced.length})</strong>
              {unplaced.map((s) => <div key={s.id} className="row" style={{ justifyContent: 'space-between' }}><span>{s.label} <span className="small muted">{s.size}</span></span><button className="ghost" onClick={() => place(s)}>Place</button></div>)}</div>}
          </div>
        </div>
      </>}
    </div>
  )
}

function Nudge({ nudge }: { nudge: (dx: number, dy: number) => void }) {
  return <div className="row" style={{ gap: '.25rem' }} aria-label="Move one foot">
    <button className="ghost" onClick={() => nudge(-1, 0)} aria-label="Move left">←</button><button className="ghost" onClick={() => nudge(0, -1)} aria-label="Move up">↑</button>
    <button className="ghost" onClick={() => nudge(0, 1)} aria-label="Move down">↓</button><button className="ghost" onClick={() => nudge(1, 0)} aria-label="Move right">→</button></div>
}

function SpacePanel({ s, o, onSaved, fail, nudge, copyRight }: { s: Space; o?: Occ; onSaved: () => Promise<void>; fail: (e: unknown) => void; nudge: (dx: number, dy: number) => void; copyRight: () => void }) {
  const [f, setF] = useState({ label: s.label, w: s.w, h: s.h, rate: String(s.monthly_rate_cents / 100), status: s.status })
  async function save() {
    const { error } = await supabase.from('vm_spaces').update({ label: f.label, w: f.w, h: f.h, size: `${f.w}x${f.h}`, monthly_rate_cents: Math.round(Number(f.rate || 0) * 100), status: f.status }).eq('id', s.id)
    if (error) fail(error); else await onSaved()
  }
  async function unplace() {
    const { error } = await supabase.from('vm_spaces').update({ floor_id: null, x: null, y: null, w: null, h: null }).eq('id', s.id)
    if (error) fail(error); else await onSaved()
  }
  return <div className="card stack">
    <strong>Space {s.label}</strong>
    {o ? <p className="small" style={{ margin: 0 }}>Rented to <strong>{o.vendor}</strong> ({o.vendor_code}) at {money(o.rent_cents / 100)}/mo{o.end_on ? `, ends ${o.end_on}` : ', month to month'}.</p>
      : <p className="small muted" style={{ margin: 0 }}>Not rented. Create an agreement in Vendor management to rent it.</p>}
    <label>Label<input value={f.label} maxLength={40} onChange={(e) => setF({ ...f, label: e.target.value })} /></label>
    <div className="row"><label>Width (ft)<input type="number" min={1} step=".5" value={f.w} onChange={(e) => setF({ ...f, w: Number(e.target.value) })} /></label>
      <label>Depth (ft)<input type="number" min={1} step=".5" value={f.h} onChange={(e) => setF({ ...f, h: Number(e.target.value) })} /></label></div>
    <div className="row"><label>Rate ($/mo)<input type="number" min={0} step="0.01" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></label>
      <label>Status<select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Space['status'] })}><option value="available">Open</option><option value="held">Held</option><option value="inactive">Inactive</option></select></label></div>
    <p className="small muted" style={{ margin: 0 }}>{f.w * f.h} sq ft{Number(f.rate) ? ` · ${money(Number(f.rate) / (f.w * f.h))} per sq ft` : ''}</p>
    <Nudge nudge={nudge} />
    <div className="row"><button onClick={save}>Save</button><button className="secondary" onClick={copyRight}>Copy to the right</button><button className="ghost" onClick={unplace}>Take off floor</button></div>
  </div>
}

function FixturePanel({ f: x, onSaved, fail, nudge }: { f: Fixture; onSaved: () => Promise<void>; fail: (e: unknown) => void; nudge: (dx: number, dy: number) => void }) {
  const [f, setF] = useState({ kind: x.kind, label: x.label ?? '', w: x.w, h: x.h })
  async function save() {
    const { error } = await supabase.from('vm_floor_features').update(f).eq('id', x.id)
    if (error) fail(error); else await onSaved()
  }
  async function remove() {
    const { error } = await supabase.from('vm_floor_features').delete().eq('id', x.id)
    if (error) fail(error); else await onSaved()
  }
  return <div className="card stack">
    <strong>{FIXTURE_LOOK[x.kind]?.label ?? 'Fixture'}</strong>
    <div className="row"><label>Type<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(FIXTURE_LOOK).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
      <label>Label<input value={f.label} maxLength={40} onChange={(e) => setF({ ...f, label: e.target.value })} /></label></div>
    <div className="row"><label>Width (ft)<input type="number" min={.5} step=".5" value={f.w} onChange={(e) => setF({ ...f, w: Number(e.target.value) })} /></label>
      <label>Depth (ft)<input type="number" min={.5} step=".5" value={f.h} onChange={(e) => setF({ ...f, h: Number(e.target.value) })} /></label></div>
    <Nudge nudge={nudge} />
    <div className="row"><button onClick={save}>Save</button><button className="ghost" onClick={remove}>Delete</button></div>
  </div>
}
