import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { atLeast, type Level } from '../lib/features'
import { csv } from './OwnerTools'
import { xlsx, printReport, type Fmt } from '../lib/exportFiles'

const round2 = (n: number) => Math.round(n * 100) / 100
import { Msg } from './ui'

type Person = { id: string; name: string; title: string | null }
type Shift = { id: string; staff_id: string; starts_at: string; ends_at: string; position: string | null; note: string | null; published: boolean }
type Punch = { id: string; staff_id: string; clock_in: string; clock_out: string | null; break_minutes: number; note: string | null; edited_at: string | null; edit_reason: string | null
  original: { clock_in: string; clock_out: string | null; break_minutes: number } | null; approved_at: string | null }

// ---------- dates (the browser's local time, which for our Markets is Central) ----------
const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const mondayOf = (d: Date) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x }
const hm = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
const dayLabel = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric' })
const localInput = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const hoursOf = (p: { clock_in: string; clock_out: string | null; break_minutes: number }, now = Date.now()) =>
  Math.max(0, ((p.clock_out ? new Date(p.clock_out).getTime() : now) - new Date(p.clock_in).getTime()) / 36e5 - p.break_minutes / 60)
const h2 = (n: number) => n.toFixed(2)

/** Staff workspace: Schedule, Time clock and Timesheets. Staffing: View sees all; Edit builds the schedule; Manage fixes, approves and exports time. */
export default function Staffing({ marketId, marketName, level, tab }: { marketId: string; marketName: string; level: Level; tab: string }) {
  const [week, setWeek] = useState(() => mondayOf(new Date()))
  const [people, setPeople] = useState<Person[]>([])
  const [shifts, setShifts] = useState<Shift[]>([])
  const [punches, setPunches] = useState<Punch[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }
  const end = addDays(week, 7)

  const load = useCallback(async () => {
    const [r, s, p] = await Promise.all([
      supabase.rpc('team_roster', { p_market_id: marketId }),
      supabase.from('vm_shifts').select('*').eq('market_id', marketId).gte('starts_at', addDays(week, -7).toISOString()).lt('starts_at', end.toISOString()).order('starts_at'),
      supabase.from('vm_punches').select('*').eq('market_id', marketId).or(`clock_out.is.null,clock_in.gte.${week.toISOString()}`).lt('clock_in', end.toISOString()).order('clock_in'),
    ])
    setPeople((r.data ?? []) as Person[]); setShifts((s.data ?? []) as Shift[]); setPunches((p.data ?? []) as Punch[])
  }, [marketId, week]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load() }, [load])
  const name = (id: string) => people.find((x) => x.id === id)?.name ?? '—'
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
  const ctx = { marketId, marketName, level, week, days, people, shifts, punches, name, ok, fail, load }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <button className="ghost" onClick={() => setWeek(addDays(week, -7))} aria-label="Previous week">◀</button>
          <strong>Week of {week.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</strong>
          <button className="ghost" onClick={() => setWeek(addDays(week, 7))} aria-label="Next week">▶</button>
          <button className="ghost" onClick={() => setWeek(mondayOf(new Date()))}>This week</button>
        </div>
      </div>
      <Msg text={msg} /><Msg text={err} kind="error" />
      {people.length === 0 && <p className="muted">No team members yet. The owner adds people in Market setup → Team &amp; modules.</p>}
      {tab === 'st_schedule' && <Schedule {...ctx} />}
      {tab === 'st_time' && <TimeLog {...ctx} />}
      {tab === 'st_sheets' && <Sheets {...ctx} />}
    </div>
  )
}

type Ctx = { marketId: string; marketName: string; level: Level; week: Date; days: Date[]; people: Person[]; shifts: Shift[]; punches: Punch[]; name: (id: string) => string
  ok: (t: string) => void; fail: (e: unknown) => void; load: () => Promise<void> }

function Schedule({ marketId, level, week, days, people, shifts, ok, fail, load }: Ctx) {
  const canEdit = atLeast(level, 'edit')
  const [f, setF] = useState({ staff_id: '', day: ymd(days[0]), start: '09:00', end: '17:00', position: '' })
  const inWeek = shifts.filter((s) => new Date(s.starts_at) >= week)
  const drafts = inWeek.filter((s) => !s.published).length
  async function add(e: FormEvent) {
    e.preventDefault()
    const starts = new Date(`${f.day}T${f.start}`); let ends = new Date(`${f.day}T${f.end}`)
    if (ends <= starts) ends = addDays(ends, 1) // overnight
    const clash = inWeek.find((s) => s.staff_id === f.staff_id && new Date(s.starts_at) < ends && new Date(s.ends_at) > starts)
    if (clash && !confirm(`They already have a shift ${hm(clash.starts_at)}–${hm(clash.ends_at)} that overlaps. Add anyway?`)) return
    const { error } = await supabase.from('vm_shifts').insert({ market_id: marketId, staff_id: f.staff_id, starts_at: starts.toISOString(), ends_at: ends.toISOString(), position: f.position || null })
    if (error) fail(error); else { ok('Shift added as a draft. Publish the week when it is ready.'); await load() }
  }
  async function remove(s: Shift) {
    if (!confirm(`Delete this shift?${s.published ? ' It is already published; tell them it changed.' : ''}`)) return
    const { error } = await supabase.from('vm_shifts').delete().eq('id', s.id)
    if (error) fail(error); else await load()
  }
  async function publish() {
    const { error } = await supabase.from('vm_shifts').update({ published: true }).eq('market_id', marketId).eq('published', false)
      .gte('starts_at', week.toISOString()).lt('starts_at', addDays(week, 7).toISOString())
    if (error) fail(error); else { ok('Week published. The team sees it on their Today screen.'); await load() }
  }
  async function copyLast() {
    const last = shifts.filter((s) => new Date(s.starts_at) < week)
    if (!last.length) { fail('Last week has no shifts to copy.'); return }
    if (!confirm(`Copy ${last.length} shifts from last week into this week as drafts?`)) return
    const rows = last.map((s) => ({ market_id: marketId, staff_id: s.staff_id, position: s.position, note: s.note,
      starts_at: addDays(new Date(s.starts_at), 7).toISOString(), ends_at: addDays(new Date(s.ends_at), 7).toISOString() }))
    const { error } = await supabase.from('vm_shifts').insert(rows)
    if (error) fail(error); else { ok(`Copied ${rows.length} shifts as drafts.`); await load() }
  }
  const total = (pid: string) => inWeek.filter((s) => s.staff_id === pid).reduce((t, s) => t + (new Date(s.ends_at).getTime() - new Date(s.starts_at).getTime()) / 36e5, 0)

  return (
    <div className="stack">
      {canEdit && (
        <form className="card stack" onSubmit={add}>
          <div className="form-grid">
            <label>Person<select required value={f.staff_id} onChange={(e) => setF({ ...f, staff_id: e.target.value })}><option value="">Choose…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Day<select value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })}>{days.map((d) => <option key={ymd(d)} value={ymd(d)}>{dayLabel(d)}</option>)}</select></label>
            <label>Start<input type="time" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
            <label>End<input type="time" required value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
            <label>Job (optional)<input maxLength={40} value={f.position} onChange={(e) => setF({ ...f, position: e.target.value })} placeholder="e.g. Register, Floor, Gate" /></label>
          </div>
          <div className="row"><button type="submit">Add shift</button>
            <button type="button" className="secondary" onClick={copyLast}>Copy last week</button>
            <button type="button" onClick={publish} disabled={!drafts}>Publish week{drafts ? ` (${drafts} draft${drafts > 1 ? 's' : ''})` : ''}</button></div>
        </form>
      )}
      <div className="table-wrap"><table className="sched">
        <thead><tr><th>Person</th>{days.map((d) => <th key={ymd(d)}>{dayLabel(d)}</th>)}<th>Hours</th></tr></thead>
        <tbody>{people.map((p) => (
          <tr key={p.id}><td><strong>{p.name}</strong>{p.title && <div className="small muted">{p.title}</div>}</td>
            {days.map((d) => <td key={ymd(d)}>{inWeek.filter((s) => s.staff_id === p.id && ymd(new Date(s.starts_at)) === ymd(d)).map((s) => (
              <div key={s.id} className={`shift ${s.published ? '' : 'draft'}`}>
                <span>{hm(s.starts_at)}–{hm(s.ends_at)}{s.position ? ` · ${s.position}` : ''}{!s.published && ' · draft'}</span>
                {canEdit && <button className="linklike" aria-label="Delete shift" onClick={() => remove(s)}>×</button>}
              </div>))}</td>)}
            <td>{h2(total(p.id))}</td></tr>))}</tbody>
      </table></div>
      {!canEdit && <p className="small muted">Only published shifts are shown to the team.</p>}
    </div>
  )
}

function TimeLog({ marketId, level, people, punches, name, ok, fail, load, days }: Ctx) {
  const canManage = atLeast(level, 'manage')
  const [edit, setEdit] = useState<{ id: string | null; staff_id: string; in: string; out: string; brk: string; reason: string } | null>(null)
  const open = punches.filter((p) => !p.clock_out)
  async function save(e: FormEvent) {
    e.preventDefault(); if (!edit) return
    const { error } = await supabase.rpc('punch_save', { p_punch_id: edit.id, p_market_id: marketId, p_staff_id: edit.staff_id, p_in: new Date(edit.in).toISOString(),
      p_out: edit.out ? new Date(edit.out).toISOString() : null, p_break: Number(edit.brk || 0), p_reason: edit.reason })
    if (error) fail(error); else { ok(edit.id ? 'Punch fixed. The original times are kept on record.' : 'Missed punch added.'); setEdit(null); await load() }
  }
  async function del(p: Punch) {
    const reason = prompt(`Delete ${name(p.staff_id)}'s punch from ${new Date(p.clock_in).toLocaleString()}? Reason:`)
    if (!reason) return
    const { error } = await supabase.rpc('punch_delete', { p_punch_id: p.id, p_reason: reason })
    if (error) fail(error); else { ok('Punch deleted.'); await load() }
  }
  return (
    <div className="stack">
      <div className="card"><strong>On the clock now</strong>
        {open.length === 0 ? <p className="muted small" style={{ margin: '.3rem 0 0' }}>Nobody is clocked in.</p>
          : open.map((p) => <div key={p.id} className="small">{name(p.staff_id)} since {hm(p.clock_in)} ({h2(hoursOf(p))} h)</div>)}
      </div>
      {canManage && !edit && <div><button className="secondary" onClick={() => setEdit({ id: null, staff_id: '', in: `${ymd(days[0])}T09:00`, out: `${ymd(days[0])}T17:00`, brk: '0', reason: '' })}>Add a missed punch</button></div>}
      {edit && (
        <form className="card stack" onSubmit={save}>
          <strong>{edit.id ? `Fix ${name(edit.staff_id)}'s punch` : 'Add a missed punch'}</strong>
          <div className="form-grid">
            {!edit.id && <label>Person<select required value={edit.staff_id} onChange={(e) => setEdit({ ...edit, staff_id: e.target.value })}><option value="">Choose…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
            <label>Clock in<input type="datetime-local" required value={edit.in} onChange={(e) => setEdit({ ...edit, in: e.target.value })} /></label>
            <label>Clock out<input type="datetime-local" required={!edit.id} value={edit.out} onChange={(e) => setEdit({ ...edit, out: e.target.value })} /></label>
            <label>Break (minutes)<input type="number" min={0} max={240} value={edit.brk} onChange={(e) => setEdit({ ...edit, brk: e.target.value })} /></label>
          </div>
          <label>Reason (kept on record)<input required maxLength={300} value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} placeholder="e.g. Forgot to clock out; confirmed with Sam" /></label>
          <div className="row"><button type="submit">Save</button><button type="button" className="ghost" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      )}
      <div className="table-wrap"><table>
        <thead><tr><th>Person</th><th>In</th><th>Out</th><th>Break</th><th>Hours</th><th></th></tr></thead>
        <tbody>{punches.filter((p) => p.clock_out).map((p) => (
          <tr key={p.id}><td>{name(p.staff_id)}</td><td className="small">{new Date(p.clock_in).toLocaleString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
            <td className="small">{p.clock_out && hm(p.clock_out)}</td><td className="small">{p.break_minutes ? `${p.break_minutes} min` : '—'}</td><td>{h2(hoursOf(p))}</td>
            <td className="small">
              {p.approved_at && <span className="pill">Approved</span>}
              {p.edited_at && <span className="pill grey" title={`${p.edit_reason ?? ''}${p.original ? ` · was ${hm(p.original.clock_in)}–${p.original.clock_out ? hm(p.original.clock_out) : 'open'}` : ''}`}>Edited</span>}
              {canManage && !p.approved_at && <><button className="ghost" onClick={() => setEdit({ id: p.id, staff_id: p.staff_id, in: localInput(p.clock_in), out: localInput(p.clock_out), brk: String(p.break_minutes), reason: '' })}>Fix</button>
                <button className="ghost" onClick={() => del(p)}>Delete</button></>}
            </td></tr>))}</tbody>
      </table></div>
    </div>
  )
}

function Sheets({ marketId, marketName, level, week, days, people, punches, ok, fail, load, name }: Ctx) {
  const canManage = atLeast(level, 'manage')
  const done = punches.filter((p) => p.clock_out)
  const rows = people.map((p) => {
    const mine = done.filter((x) => x.staff_id === p.id)
    const byDay = days.map((d) => mine.filter((x) => ymd(new Date(x.clock_in)) === ymd(d)).reduce((t, x) => t + hoursOf(x), 0))
    const total = byDay.reduce((a, b) => a + b, 0)
    return { p, byDay, total, ot: Math.max(0, total - 40), unapproved: mine.filter((x) => !x.approved_at).length }
  })
  const pending = done.filter((p) => !p.approved_at).length
  async function approve(yes: boolean) {
    if (!confirm(yes ? `Approve all ${pending} finished punches for this week? Approved time is locked.` : 'Unlock this week so punches can be fixed?')) return
    const { data, error } = await supabase.rpc('punches_approve', { p_market_id: marketId, p_from: ymd(week), p_to: ymd(days[6]), p_approve: yes })
    if (error) fail(error); else { ok(`${data} punch${data === 1 ? '' : 'es'} ${yes ? 'approved' : 'unlocked'}.`); await load() }
  }
  const fileBase = `${marketName} time ${ymd(week)}`
  const detailHead = ['Person', 'Date', 'Clock in', 'Clock out', 'Break minutes', 'Hours', 'Approved', 'Edited reason']
  const sorted = [...done].sort((a, b) => name(a.staff_id).localeCompare(name(b.staff_id)) || a.clock_in.localeCompare(b.clock_in))
  const detail = (num: boolean) => sorted.map((p) => [name(p.staff_id), ymd(new Date(p.clock_in)), hm(p.clock_in), p.clock_out ? hm(p.clock_out) : '',
    num ? p.break_minutes : String(p.break_minutes), num ? round2(hoursOf(p)) : h2(hoursOf(p)), p.approved_at ? 'yes' : 'no', p.edit_reason ?? ''])
  const summary = () => {
    const list = rows.filter((r) => r.total > 0)
    const sum = (f: (r: typeof rows[number]) => number) => round2(list.reduce((t, r) => t + f(r), 0))
    return [['Person', ...days.map(dayLabel), 'Total hours', 'Regular', 'Over 40'],
      ...list.map((r) => [r.p.name, ...r.byDay.map((h) => (h ? round2(h) : null)), round2(r.total), round2(r.total - r.ot), round2(r.ot)]),
      ['Total', ...days.map((_, i) => sum((r) => r.byDay[i]) || null), sum((r) => r.total), sum((r) => r.total - r.ot), sum((r) => r.ot)]]
  }
  const sumFmt: Fmt[] = ['text', ...days.map(() => 'hours' as Fmt), 'hours', 'hours', 'hours']
  const detailFmt: Fmt[] = ['text', 'date', 'text', 'text', 'int', 'hours', 'text', 'text']
  const weekText = `Week of ${dayLabel(week)} – ${dayLabel(days[6])}, ${days[6].getFullYear()}`
  const pendingNote = pending ? `${pending} punch${pending === 1 ? ' is' : 'es are'} not approved yet.` : 'All punches approved.'
  function exportCsv() { csv(`${fileBase}.csv`, [detailHead, ...detail(false)]) }
  function exportXlsx() {
    xlsx(`${fileBase}.xlsx`, [{ name: 'Summary', rows: summary(), fmt: sumFmt, totalsRow: true }, { name: 'Punches', rows: [detailHead, ...detail(true)], fmt: detailFmt }])
  }
  function exportPdf() {
    printReport({ title: `${marketName}: timesheet`, subtitle: `${weekText}. ${pendingNote}`, landscape: true,
      tables: [{ heading: 'Hours by day', rows: summary(), fmt: sumFmt, totalsRow: true }, { heading: 'Punches', rows: [detailHead, ...detail(true)], fmt: detailFmt }],
      footer: 'Weeks run Monday to Sunday. "Over 40" flags weekly overtime hours; your payroll service applies the rules for your state.',
      signatures: ['Manager signature and date', 'Payroll entered by and date'] })
  }
  return (
    <div className="stack">
      <div className="table-wrap"><table>
        <thead><tr><th>Person</th>{days.map((d) => <th key={ymd(d)}>{dayLabel(d)}</th>)}<th>Total</th><th>Over 40</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.p.id}><td>{r.p.name}{r.unapproved > 0 && <div className="small muted">{r.unapproved} not approved</div>}</td>
            {r.byDay.map((h, i) => <td key={i}>{h ? h2(h) : ''}</td>)}<td><strong>{h2(r.total)}</strong></td>
            <td>{r.ot ? <span className="pill coral">{h2(r.ot)}</span> : ''}</td></tr>))}</tbody>
      </table></div>
      <p className="small muted" style={{ margin: 0 }}>Weeks run Monday to Sunday. Hours over 40 in a week are flagged for overtime; check federal and Missouri, Kansas, Oklahoma or Arkansas rules for your staff. Treasure Route does not run payroll; export the hours for your payroll service.</p>
      {canManage && <div className="row">
        <button onClick={() => approve(true)} disabled={!pending}>Approve week{pending ? ` (${pending})` : ''}</button>
        <button className="secondary" onClick={() => approve(false)}>Unlock week</button>
        <button className="secondary" onClick={exportXlsx} disabled={!done.length}>Excel</button>
        <button className="secondary" onClick={exportPdf} disabled={!done.length} title="Opens the print dialog: choose Save as PDF">Print / PDF</button>
        <button className="secondary" onClick={exportCsv} disabled={!done.length}>CSV</button></div>}
    </div>
  )
}

/** A team member's own clock card on their Today screen. */
export function TimeClock({ marketId }: { marketId: string }) {
  const [open, setOpen] = useState<Punch | null>(null)
  const [mine, setMine] = useState<Punch[]>([])
  const [shifts, setShifts] = useState<Shift[]>([])
  const [, tick] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    const mon = mondayOf(new Date())
    const [p, s] = await Promise.all([
      // Managers with Staffing: View get everyone's punches back, so keep only this person's.
      supabase.from('vm_punches').select('*').eq('market_id', marketId).gte('clock_in', addDays(mon, -1).toISOString()).order('clock_in', { ascending: false }),
      supabase.from('vm_shifts').select('*').eq('market_id', marketId).eq('published', true).gte('ends_at', new Date().toISOString()).lt('starts_at', addDays(new Date(), 8).toISOString()).order('starts_at'),
    ])
    const rows = (p.data ?? []) as Punch[]
    const { data: sid } = await supabase.rpc('my_staff_id_for', { p_market_id: marketId })
    const own = rows.filter((x) => x.staff_id === sid)
    setMine(own); setOpen(own.find((x) => !x.clock_out) ?? null)
    setShifts(((s.data ?? []) as Shift[]).filter((x) => x.staff_id === sid))
  }, [marketId])
  useEffect(() => { void load(); const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t) }, [load])

  async function punch() {
    setErr(null); setMsg(null); setBusy(true)
    if (open) {
      const b = prompt('Unpaid break minutes this shift (0 if none):', '0')
      if (b === null) { setBusy(false); return }
      const { data, error } = await supabase.rpc('clock_out', { p_market_id: marketId, p_break_minutes: Number(b || 0) })
      if (error) setErr(errText(error)); else setMsg(`Clocked out. ${(data as { hours: number }).hours} hours this shift.`)
    } else {
      const { error } = await supabase.rpc('clock_in', { p_market_id: marketId })
      if (error) setErr(errText(error)); else setMsg('Clocked in. Have a good shift!')
    }
    setBusy(false); await load()
  }
  const weekStart = mondayOf(new Date()).getTime()
  const weekHours = mine.filter((p) => new Date(p.clock_in).getTime() >= weekStart).reduce((t, p) => t + hoursOf(p), 0)
  return (
    <div className="card stack" style={{ gap: '.5rem' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>Time clock</strong><span className="small muted">{h2(weekHours)} hours this week</span>
      </div>
      <div className="row" style={{ alignItems: 'center' }}>
        <button onClick={punch} disabled={busy} className={open ? 'secondary' : ''} style={{ minWidth: 150 }}>{open ? 'Clock out' : 'Clock in'}</button>
        <span className="small">{open ? `On the clock since ${hm(open.clock_in)} (${h2(hoursOf(open))} h)` : 'Not clocked in'}</span>
      </div>
      <Msg text={msg} /><Msg text={err} kind="error" />
      <div className="small"><strong>Your next shifts:</strong> {shifts.length ? shifts.slice(0, 5).map((s) => `${dayLabel(new Date(s.starts_at))} ${hm(s.starts_at)}–${hm(s.ends_at)}${s.position ? ` (${s.position})` : ''}`).join(' · ') : 'None scheduled.'}</div>
    </div>
  )
}
