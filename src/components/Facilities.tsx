import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { atLeast, type Level } from '../lib/features'
import { money, shortDate } from '../lib/util'
import { Msg } from './ui'

type WO = { id: string; wo_number: string; title: string; details: string | null; location: string | null; space_id: string | null; category: string; priority: 'low' | 'normal' | 'urgent'
  status: 'open' | 'in_progress' | 'waiting' | 'done' | 'canceled'; vendor_id: string | null; assigned_to: string | null; due_on: string | null; cost_cents: number | null; resolution: string | null; created_at: string; done_at: string | null }
type Person = { id: string; name: string }
type Vendor = { id: string; name: string; vendor_code: string | null }
type Addon = { id: string; vendor_id: string; label: string; monthly_cents: number; active: boolean }
type Meter = { id: string; vendor_id: string; label: string; active: boolean }
type Reading = { id: string; meter_id: string; read_on: string; reading: number; ledger_id: string | null; billed_kwh: number | null; billed_cents: number | null }
type Comp = { id: string; title: string; kind: string; authority: string | null; due_on: string; repeat_months: number | null; last_done_on: string | null; remind_days: number; doc_url: string | null; notes: string | null }

const dollars = (c: number | null | undefined) => (c == null ? '' : money(c / 100))
const todayStr = () => new Date().toLocaleDateString('en-CA')
const addMonths = (d: string, n: number) => { const x = new Date(`${d}T12:00:00`); x.setMonth(x.getMonth() + n); return x.toLocaleDateString('en-CA') }
const daysUntil = (d: string) => Math.round((new Date(`${d}T12:00:00`).getTime() - new Date(`${todayStr()}T12:00:00`).getTime()) / 864e5)
export const WO_CAT: Record<string, string> = { repair: 'Repair', electric: 'Electric', plumbing: 'Plumbing', hvac: 'Heating & cooling', cleaning: 'Cleaning', safety: 'Safety', pest: 'Pests', grounds: 'Grounds & parking', other: 'Other' }
const WO_STATUS: Record<string, string> = { open: 'Open', in_progress: 'Working on it', waiting: 'Waiting on parts or someone', done: 'Done', canceled: 'Canceled' }
const COMP_KIND: Record<string, string> = { inspection: 'Inspection', license: 'License', permit: 'Permit', insurance: 'Insurance', certificate: 'Certificate', other: 'Other' }

/** Facilities: work orders, booth add-ons and metered electric billed to vendors, and inspections, licenses and permits. */
export default function Facilities({ marketId, level, tab }: { marketId: string; level: Level; tab: string }) {
  const [vendors, setVendors] = useState<Vendor[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }
  useEffect(() => {
    supabase.from('vm_vendors').select('id, name, vendor_code').eq('market_id', marketId).eq('status', 'active').eq('is_house', false).order('vendor_code')
      .then(({ data }) => setVendors((data ?? []) as Vendor[]))
  }, [marketId])
  const vName = (id: string | null) => { const v = vendors.find((x) => x.id === id); return v ? `${v.vendor_code ?? ''} ${v.name}`.trim() : '' }
  const ctx = { marketId, level, vendors, vName, ok, fail }
  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      {tab === 'fac_wo' && <WorkOrders {...ctx} />}
      {tab === 'fac_util' && <Utilities {...ctx} />}
      {tab === 'fac_comp' && <Compliance {...ctx} />}
    </div>
  )
}
type Ctx = { marketId: string; level: Level; vendors: Vendor[]; vName: (id: string | null) => string; ok: (t: string) => void; fail: (e: unknown) => void }

function WorkOrders({ marketId, level, vName, ok, fail }: Ctx) {
  const canEdit = atLeast(level, 'edit'); const canManage = atLeast(level, 'manage')
  const [rows, setRows] = useState<WO[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [show, setShow] = useState<'active' | 'done'>('active')
  const [adding, setAdding] = useState(false)
  const blank = { title: '', details: '', location: '', category: 'repair', priority: 'normal', assigned_to: '', due_on: '' }
  const [f, setF] = useState(blank)
  const load = useCallback(async () => {
    const { data } = await supabase.from('vm_work_orders').select('*').eq('market_id', marketId).order('created_at', { ascending: false }).limit(500)
    setRows((data ?? []) as WO[])
  }, [marketId])
  useEffect(() => {
    void load()
    // Team names for assigning: the staff roster when the schedule module is on, otherwise the owner's team list.
    void (async () => {
      const { data } = await supabase.rpc('team_roster', { p_market_id: marketId })
      if ((data as Person[] | null)?.length) { setPeople(data as Person[]); return }
      const { data: t } = await supabase.from('market_staff').select('id, name, email').eq('market_id', marketId)
      setPeople(((t ?? []) as { id: string; name: string | null; email: string }[]).map((x) => ({ id: x.id, name: x.name ?? x.email })))
    })()
  }, [load, marketId])
  const who = (id: string | null) => people.find((p) => p.id === id)?.name ?? ''

  async function add(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('vm_work_orders').insert({ market_id: marketId, title: f.title.trim(), details: f.details || null, location: f.location || null,
      category: f.category, priority: f.priority, assigned_to: f.assigned_to || null, due_on: f.due_on || null })
    if (error) fail(error); else { ok('Work order added.'); setF(blank); setAdding(false); await load() }
  }
  async function upd(w: WO, p: Partial<WO>) { const { error } = await supabase.from('vm_work_orders').update(p).eq('id', w.id); if (error) fail(error); else await load() }
  async function finish(w: WO) {
    const res = prompt(`${w.wo_number} done. What was done?`, w.resolution ?? ''); if (res === null) return
    const cost = prompt('Cost, if any ($). Leave blank if none:', w.cost_cents ? (w.cost_cents / 100).toFixed(2) : '')
    await upd(w, { status: 'done', resolution: res.slice(0, 500) || null, cost_cents: cost ? Math.round(Number(cost) * 100) : null })
    ok(`${w.wo_number} closed.${w.vendor_id ? ' The vendor sees it as done.' : ''}`)
  }
  async function del(w: WO) { if (!confirm(`Delete ${w.wo_number}? Usually it's better to mark it canceled.`)) return; const { error } = await supabase.from('vm_work_orders').delete().eq('id', w.id); if (error) fail(error); else await load() }

  const active = rows.filter((w) => !['done', 'canceled'].includes(w.status))
  const shown = show === 'active' ? active.slice().sort((a, b) => (a.priority === 'urgent' ? -1 : 0) - (b.priority === 'urgent' ? -1 : 0)) : rows.filter((w) => ['done', 'canceled'].includes(w.status))
  const month = todayStr().slice(0, 7)
  return (
    <div className="stack">
      <div className="grid">{[['Open', active.length], ['Urgent', active.filter((w) => w.priority === 'urgent').length], ['From vendors', active.filter((w) => w.vendor_id).length],
        ['Past due', active.filter((w) => w.due_on && w.due_on < todayStr()).length], ['Spent this month', dollars(rows.filter((w) => w.done_at?.slice(0, 7) === month).reduce((t, w) => t + (w.cost_cents ?? 0), 0)) || '$0']].map(([l, v]) =>
        <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: l === 'Urgent' && v ? 'var(--coral-dark)' : 'var(--teal)' }}>{v}</div></div>)}</div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value as typeof show)}><option value="active">Open and in progress</option><option value="done">Done and canceled</option></select>
        {canEdit && !adding && <button onClick={() => setAdding(true)}>New work order</button>}
      </div>
      {adding && <form className="card stack" onSubmit={add}><strong>New work order</strong>
        <div className="form-grid">
          <label>What needs doing<input required maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Ceiling tile stained above aisle 3" /></label>
          <label>Where<input maxLength={80} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="e.g. Aisle 3, booth B-12" /></label>
          <label>Type<select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(WO_CAT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Priority<select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="low">Low</option><option value="normal">Normal</option><option value="urgent">Urgent</option></select></label>
          <label>Assign to<select value={f.assigned_to} onChange={(e) => setF({ ...f, assigned_to: e.target.value })}><option value="">Nobody yet</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Fix by<input type="date" value={f.due_on} onChange={(e) => setF({ ...f, due_on: e.target.value })} /></label>
        </div>
        <label>Details<textarea rows={2} maxLength={1000} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} /></label>
        <div className="row"><button type="submit">Add</button><button type="button" className="ghost" onClick={() => setAdding(false)}>Cancel</button></div>
      </form>}
      {shown.length === 0 ? <p className="muted">Nothing here.</p> : shown.map((w) => (
        <div key={w.id} className="card stack" style={{ gap: '.35rem' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div><strong>{w.wo_number}</strong> · {w.title} {w.priority === 'urgent' && <span className="pill coral">Urgent</span>} {w.vendor_id && <span className="pill">From {vName(w.vendor_id) || 'a vendor'}</span>}</div>
            <span className="small muted">{WO_CAT[w.category]} · {shortDate(w.created_at)}</span>
          </div>
          {(w.location || w.details) && <div className="small">{w.location}{w.location && w.details ? ' · ' : ''}{w.details}</div>}
          {['done', 'canceled'].includes(w.status) ? <div className="small muted">{WO_STATUS[w.status]} {w.done_at ? shortDate(w.done_at) : ''}{w.resolution ? `: ${w.resolution}` : ''}{w.cost_cents ? ` · cost ${dollars(w.cost_cents)}` : ''}</div>
            : <div className="row" style={{ gap: '.4rem' }}>
              {canEdit ? <>
                <select aria-label={`${w.wo_number} status`} value={w.status} onChange={(e) => upd(w, { status: e.target.value as WO['status'] })}>{Object.entries(WO_STATUS).filter(([k]) => k !== 'done').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <select aria-label={`${w.wo_number} assigned to`} value={w.assigned_to ?? ''} onChange={(e) => upd(w, { assigned_to: e.target.value || null })}><option value="">Unassigned</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                <input aria-label={`${w.wo_number} fix by`} type="date" value={w.due_on ?? ''} onChange={(e) => upd(w, { due_on: e.target.value || null })} />
                <button onClick={() => finish(w)}>Done</button>
              </> : <span className="small">{WO_STATUS[w.status]}{w.assigned_to ? ` · ${who(w.assigned_to)}` : ''}{w.due_on ? ` · fix by ${shortDate(w.due_on)}` : ''}</span>}
              {w.due_on && w.due_on < todayStr() && <span className="pill coral">Past due</span>}
              {canManage && <button className="ghost" onClick={() => del(w)}>Delete</button>}
            </div>}
        </div>))}
    </div>
  )
}

function Utilities({ marketId, level, vendors, vName, ok, fail }: Ctx) {
  const canEdit = atLeast(level, 'edit'); const canManage = atLeast(level, 'manage')
  const [addons, setAddons] = useState<Addon[]>([])
  const [meters, setMeters] = useState<Meter[]>([])
  const [readings, setReadings] = useState<Reading[]>([])
  const [rate, setRate] = useState('')
  const [a, setA] = useState({ vendor_id: '', label: 'Electric outlet', amount: '' })
  const [mv, setMv] = useState('')
  const [rd, setRd] = useState<Record<string, string>>({})
  const [readOn, setReadOn] = useState(todayStr())
  const [period, setPeriod] = useState(todayStr().slice(0, 7))
  const load = useCallback(async () => {
    const [x, y, z, s] = await Promise.all([
      supabase.from('vm_addons').select('*').eq('market_id', marketId).order('created_at'),
      supabase.from('vm_meters').select('*').eq('market_id', marketId).order('created_at'),
      supabase.from('vm_meter_readings').select('*').eq('market_id', marketId).order('read_on', { ascending: false }).limit(1000),
      supabase.from('vm_settings').select('electric_rate_cents').eq('market_id', marketId).maybeSingle(),
    ])
    setAddons((x.data ?? []) as Addon[]); setMeters((y.data ?? []) as Meter[]); setReadings((z.data ?? []) as Reading[]); setRate(String(s.data?.electric_rate_cents ?? 0))
  }, [marketId])
  useEffect(() => { void load() }, [load])
  const last = (mid: string) => readings.find((r) => r.meter_id === mid)

  async function saveRate() { const { error } = await supabase.rpc('facilities_settings', { p_market_id: marketId, p_rate: Number(rate || 0) }); if (error) fail(error); else ok('Electric rate saved.') }
  async function addAddon(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('vm_addons').insert({ market_id: marketId, vendor_id: a.vendor_id, label: a.label.trim(), monthly_cents: Math.round(Number(a.amount) * 100) })
    if (error) fail(error); else { ok('Add-on saved. It bills each month you run billing.'); setA({ ...a, amount: '' }); await load() }
  }
  async function toggleAddon(x: Addon) { const { error } = await supabase.from('vm_addons').update({ active: !x.active }).eq('id', x.id); if (error) fail(error); else await load() }
  async function addMeter() { if (!mv) return; const { error } = await supabase.from('vm_meters').insert({ market_id: marketId, vendor_id: mv, label: 'Electric' }); if (error) fail(error); else { setMv(''); ok('Meter added. Record a starting reading.'); await load() } }
  async function saveReadings(e: FormEvent) {
    e.preventDefault()
    const rows = Object.entries(rd).filter(([, v]) => v !== '').map(([meter_id, v]) => ({ meter_id, market_id: marketId, read_on: readOn, reading: Number(v) }))
    if (!rows.length) return
    const bad = rows.find((r) => { const l = last(r.meter_id); return l && r.reading < Number(l.reading) })
    if (bad && !confirm('A reading is lower than the last one. Save anyway? (Use only if the meter was replaced.)')) return
    const { error } = await supabase.from('vm_meter_readings').insert(rows)
    if (error) fail(error.code === '23505' ? 'One of these meters already has a reading for that date.' : error); else { ok(`${rows.length} reading${rows.length === 1 ? '' : 's'} saved.`); setRd({}); await load() }
  }
  async function bill() {
    if (!confirm(`Bill ${period}? This adds this month's add-ons and any unbilled electric use to vendor accounts. Running it again won't bill twice.`)) return
    const { data, error } = await supabase.rpc('post_utilities', { p_market_id: marketId, p_period: period })
    if (error) { fail(error); return }
    const r = data as { addons: number; electric: number; total_cents: number }
    ok(r.addons + r.electric ? `Billed ${dollars(r.total_cents)}: ${r.addons} add-on charge${r.addons === 1 ? '' : 's'} and ${r.electric} electric charge${r.electric === 1 ? '' : 's'}. Vendors see them on their accounts.` : 'Nothing new to bill for that month.'); await load()
  }
  const vendorOpts = vendors.map((v) => <option key={v.id} value={v.id}>{vName(v.id)}</option>)
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>Charges go onto each vendor's account with their rent, as "Utilities". Flat add-ons (an outlet, a display case, extra tables) bill monthly. Metered booths bill the kilowatt-hours used between readings at your rate.</p>
      {canManage && <div className="card stack"><strong>Billing</strong>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label>Electric rate (cents per kWh)<input type="number" min={0} step="0.001" value={rate} onChange={(e) => setRate(e.target.value)} style={{ width: 120 }} /></label>
          <button className="secondary" onClick={saveRate}>Save rate</button>
          <label>Month<input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} /></label>
          <button onClick={bill}>Bill vendors for this month</button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>Charge vendors only what your lease and local rules allow for resold electricity; check with your utility.</p>
      </div>}
      <div className="card stack"><strong>Monthly add-ons</strong>
        {addons.length === 0 ? <p className="small muted" style={{ margin: 0 }}>None yet.</p> : <table className="small"><tbody>{addons.map((x) => <tr key={x.id} className={x.active ? '' : 'muted'}>
          <td>{vName(x.vendor_id)}</td><td>{x.label}</td><td>{dollars(x.monthly_cents)}/month</td>
          <td>{canManage ? <button className="ghost" onClick={() => toggleAddon(x)}>{x.active ? 'Stop' : 'Restart'}</button> : x.active ? '' : 'Stopped'}</td></tr>)}</tbody></table>}
        {canManage && <form className="row" onSubmit={addAddon} style={{ alignItems: 'flex-end' }}>
          <label>Vendor<select required value={a.vendor_id} onChange={(e) => setA({ ...a, vendor_id: e.target.value })}><option value="">Choose…</option>{vendorOpts}</select></label>
          <label>For<input required maxLength={60} value={a.label} onChange={(e) => setA({ ...a, label: e.target.value })} /></label>
          <label>$/month<input type="number" min={0.01} step="0.01" required value={a.amount} onChange={(e) => setA({ ...a, amount: e.target.value })} style={{ width: 100 }} /></label>
          <button type="submit" className="secondary">Add</button></form>}
      </div>
      <div className="card stack"><strong>Electric meters</strong>
        {meters.length === 0 ? <p className="small muted" style={{ margin: 0 }}>No metered booths.</p> : <form className="stack" onSubmit={saveReadings}>
          <table className="small"><thead><tr><th>Vendor</th><th>Last reading</th><th>Last billed</th>{canEdit && <th>New reading</th>}</tr></thead><tbody>{meters.filter((x) => x.active).map((x) => { const l = last(x.id); const billed = readings.find((r) => r.meter_id === x.id && r.billed_kwh != null); return (
            <tr key={x.id}><td>{vName(x.vendor_id)}</td><td>{l ? `${Number(l.reading).toLocaleString()} on ${shortDate(l.read_on)}` : <span className="muted">No reading yet</span>}</td>
              <td>{billed ? `${Number(billed.billed_kwh)} kWh, ${dollars(billed.billed_cents)}` : '—'}</td>
              {canEdit && <td><input aria-label={`New reading for ${vName(x.vendor_id)}`} type="number" min={0} step="0.01" value={rd[x.id] ?? ''} onChange={(e) => setRd({ ...rd, [x.id]: e.target.value })} style={{ width: 120 }} /></td>}</tr>) })}</tbody></table>
          {canEdit && <div className="row" style={{ alignItems: 'flex-end' }}><label>Read on<input type="date" value={readOn} onChange={(e) => setReadOn(e.target.value)} /></label><button type="submit" className="secondary">Save readings</button></div>}
        </form>}
        {canManage && <div className="row" style={{ alignItems: 'flex-end' }}><label>Add a meter for<select value={mv} onChange={(e) => setMv(e.target.value)}><option value="">Choose a vendor…</option>{vendorOpts}</select></label><button className="secondary" onClick={addMeter} disabled={!mv}>Add meter</button></div>}
      </div>
    </div>
  )
}

function Compliance({ marketId, level, ok, fail }: Ctx) {
  const canEdit = atLeast(level, 'edit')
  const [rows, setRows] = useState<Comp[]>([])
  const [adding, setAdding] = useState(false)
  const blank = { title: '', kind: 'inspection', authority: '', due_on: '', repeat_months: '12', remind_days: '30', doc_url: '', notes: '' }
  const [f, setF] = useState(blank)
  const load = useCallback(async () => { const { data } = await supabase.from('vm_compliance').select('*').eq('market_id', marketId).order('due_on'); setRows((data ?? []) as Comp[]) }, [marketId])
  useEffect(() => { void load() }, [load])
  async function add(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('vm_compliance').insert({ market_id: marketId, title: f.title.trim(), kind: f.kind, authority: f.authority || null, due_on: f.due_on,
      repeat_months: f.repeat_months ? Number(f.repeat_months) : null, remind_days: Number(f.remind_days || 30), doc_url: f.doc_url || null, notes: f.notes || null })
    if (error) fail(error); else { ok('Added.'); setF(blank); setAdding(false); await load() }
  }
  async function done(c: Comp) {
    const next = c.repeat_months ? addMonths(c.due_on < todayStr() ? todayStr() : c.due_on, c.repeat_months) : c.due_on
    if (!confirm(c.repeat_months ? `Mark ${c.title} done today? The next one will be due ${shortDate(next)}.` : `Mark ${c.title} done today?`)) return
    const { error } = await supabase.from('vm_compliance').update({ last_done_on: todayStr(), due_on: next }).eq('id', c.id)
    if (error) fail(error); else { ok('Updated.'); await load() }
  }
  async function del(c: Comp) { if (!confirm(`Remove ${c.title}?`)) return; const { error } = await supabase.from('vm_compliance').delete().eq('id', c.id); if (error) fail(error); else await load() }
  const state = (c: Comp) => {
    if (!c.repeat_months && c.last_done_on) return ['Done', '']
    const d = daysUntil(c.due_on)
    if (d < 0) return [`${-d} day${d === -1 ? '' : 's'} overdue`, 'coral']
    if (d <= c.remind_days) return [`Due in ${d} day${d === 1 ? '' : 's'}`, 'amber']
    return [`Due ${shortDate(c.due_on)}`, '']
  }
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>Fire and health inspections, business license, sales tax permit, insurance, elevator or boiler certificates: anything with a due date. Items due soon also show on the Today screen.</p>
      {canEdit && !adding && <div><button onClick={() => setAdding(true)}>Add a date to track</button></div>}
      {adding && <form className="card stack" onSubmit={add}>
        <div className="form-grid">
          <label>What<input required maxLength={100} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Fire marshal inspection" /></label>
          <label>Kind<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(COMP_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Who issues it<input maxLength={100} value={f.authority} onChange={(e) => setF({ ...f, authority: e.target.value })} placeholder="e.g. City of Joplin" /></label>
          <label>Due or expires<input type="date" required value={f.due_on} onChange={(e) => setF({ ...f, due_on: e.target.value })} /></label>
          <label>Repeats every (months)<input type="number" min={1} max={120} value={f.repeat_months} onChange={(e) => setF({ ...f, repeat_months: e.target.value })} placeholder="blank = one time" /></label>
          <label>Remind me (days before)<input type="number" min={0} max={365} value={f.remind_days} onChange={(e) => setF({ ...f, remind_days: e.target.value })} /></label>
          <label>Link to document<input type="url" maxLength={500} value={f.doc_url} onChange={(e) => setF({ ...f, doc_url: e.target.value })} /></label>
        </div>
        <label>Notes<input maxLength={500} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
        <div className="row"><button type="submit">Add</button><button type="button" className="ghost" onClick={() => setAdding(false)}>Cancel</button></div>
      </form>}
      {rows.length === 0 ? <p className="muted">Nothing tracked yet.</p> : <div className="table-wrap"><table>
        <thead><tr><th>What</th><th>Kind</th><th>Issued by</th><th>Status</th><th>Last done</th><th></th></tr></thead>
        <tbody>{rows.map((c) => { const [label, cls] = state(c); return (
          <tr key={c.id}><td>{c.doc_url ? <a href={c.doc_url} target="_blank" rel="noreferrer">{c.title}</a> : c.title}{c.notes && <div className="small muted">{c.notes}</div>}</td>
            <td className="small">{COMP_KIND[c.kind]}{c.repeat_months ? ` · every ${c.repeat_months} mo` : ''}</td><td className="small">{c.authority}</td>
            <td><span className={`pill ${cls}`}>{label}</span></td><td className="small">{c.last_done_on ? shortDate(c.last_done_on) : '—'}</td>
            <td className="row" style={{ gap: '.3rem', flexWrap: 'nowrap' }}>{canEdit && !(c.last_done_on && !c.repeat_months) && <button className="secondary" onClick={() => done(c)}>Mark done</button>}
              {canEdit && <button className="ghost" onClick={() => del(c)}>Remove</button>}</td></tr>) })}</tbody>
      </table></div>}
    </div>
  )
}

/** Vendor side: report a problem at your booth and follow it. */
export function VendorRepairs({ vendorId }: { vendorId: string }) {
  const [rows, setRows] = useState<WO[]>([])
  const [f, setF] = useState({ title: '', details: '', category: 'repair', urgent: false })
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => { const { data } = await supabase.from('vm_work_orders').select('*').eq('vendor_id', vendorId).order('created_at', { ascending: false }).limit(50); setRows((data ?? []) as WO[]) }, [vendorId])
  useEffect(() => { void load() }, [load])
  async function send(e: FormEvent) {
    e.preventDefault(); setErr(null)
    const { data, error } = await supabase.rpc('vendor_report_problem', { p_vendor_id: vendorId, p_title: f.title, p_details: f.details || null, p_category: f.category, p_priority: f.urgent ? 'urgent' : 'normal' })
    if (error) setErr(errText(error)); else { setMsg(`Sent as ${data}. The Market will update it here.`); setF({ title: '', details: '', category: 'repair', urgent: false }); await load() }
  }
  return (
    <div className="stack">
      <form className="card stack" onSubmit={send}><strong>Report a problem at your booth</strong>
        <div className="form-grid">
          <label>What's wrong<input required maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Light over my booth is out" /></label>
          <label>Type<select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(WO_CAT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <label>Details<textarea rows={2} maxLength={1000} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} /></label>
        <label className="inline"><input type="checkbox" checked={f.urgent} onChange={(e) => setF({ ...f, urgent: e.target.checked })} /><span>Urgent: a safety problem or something stopping sales. For emergencies call 911, then the Market.</span></label>
        <button type="submit">Send</button>
      </form>
      <Msg text={msg} /><Msg text={err} kind="error" />
      {rows.map((w) => <div key={w.id} className="card small"><strong>{w.wo_number}</strong> · {w.title} · <span className="pill">{WO_STATUS[w.status]}</span> <span className="muted">{shortDate(w.created_at)}</span>
        {w.resolution && <div>{w.resolution}</div>}</div>)}
    </div>
  )
}
