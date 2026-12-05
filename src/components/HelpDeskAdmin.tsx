import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { CATEGORIES, STATUS, TICKET_COLS, TicketThread, when, type Ticket } from './HelpDesk'
import { Msg } from './ui'

type Meta = { id: string; priority: string; disposition: string | null; assigned_to: string | null; minutes: number }
type Work = { id: string; admin_id: string | null; kind: 'work' | 'note'; minutes: number; note: string | null; created_at: string }
type Report = { opened: number; closed: number; open_now: number; overdue_now: number; avg_first_response_hours: number | null; avg_hours_to_close: number | null
  on_time_pct: number | null; minutes_logged: number; by_disposition: Record<string, number>; by_category: Record<string, number>; by_type: Record<string, number>
  by_priority: Record<string, number>; by_admin: { name: string; minutes: number; entries: number; closed: number }[] }

export const DISPOSITIONS: Record<string, string> = {
  resolved: 'Resolved', question_answered: 'Question answered', account_fixed: 'Account or listing fixed', billing_adjusted: 'Billing adjusted',
  refund_issued: 'Refund issued', bug_reported: 'Bug sent for a fix', feature_request: 'Feature request logged', referred: 'Referred elsewhere',
  duplicate: 'Duplicate ticket', no_response: 'No response from owner', declined: 'Request declined',
}
const PRIORITY: Record<string, string> = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' }
const PRANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 }
const hm = (m: number) => m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
const iso = (d: Date) => d.toISOString().slice(0, 10)

/** Admin help desk: queue, ticket detail with disposition and work log, and a report. */
export default function HelpDeskAdmin() {
  const [view, setView] = useState<'queue' | 'report'>('queue')
  const [list, setList] = useState<Ticket[]>([])
  const [meta, setMeta] = useState<Record<string, Meta>>({})
  const [names, setNames] = useState<Record<string, string>>({})
  const [admins, setAdmins] = useState<{ id: string; first_name: string | null; email: string | null }[]>([])
  const [show, setShow] = useState<'active' | 'all' | 'closed'>('active')
  const [open, setOpen] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const [t, mt, m, s, a] = await Promise.all([
      supabase.from('tickets').select(TICKET_COLS).order('due_by'), supabase.rpc('admin_ticket_list'),
      supabase.from('markets').select('id, name'), supabase.from('storefronts').select('id, name'),
      supabase.from('profiles').select('id, first_name, email').eq('is_admin', true)])
    if (t.error) setErr(errText(t.error))
    setList((t.data ?? []) as Ticket[])
    const mm: Record<string, Meta> = {}; ((mt.data ?? []) as Meta[]).forEach((x) => { mm[x.id] = x }); setMeta(mm)
    const n: Record<string, string> = {}; [...(m.data ?? []), ...(s.data ?? [])].forEach((x: { id: string; name: string }) => { n[x.id] = x.name }); setNames(n)
    setAdmins(a.data ?? [])
  }, [])
  useEffect(() => { void load() }, [load])

  const now = Date.now()
  const late = (t: Ticket) => t.status === 'open' && new Date(t.due_by).getTime() < now
  const shown = useMemo(() => list.filter((t) => show === 'all' || (show === 'closed' ? t.status === 'closed' : t.status !== 'closed'))
    .sort((a, b) => Number(late(b)) - Number(late(a)) || (PRANK[meta[a.id]?.priority ?? 'normal'] - PRANK[meta[b.id]?.priority ?? 'normal'])
      || (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || a.due_by.localeCompare(b.due_by)), [list, show, meta]) // eslint-disable-line react-hooks/exhaustive-deps
  const who = (id: string | null | undefined) => { const a = admins.find((x) => x.id === id); return a ? (a.first_name ?? a.email ?? 'Admin') : 'Unassigned' }
  const cur = list.find((t) => t.id === open)

  return (
    <div className="stack">
      <div className="row" style={{ gap: '.5rem' }}>
        <button className={view === 'queue' ? '' : 'secondary'} onClick={() => setView('queue')}>Tickets</button>
        <button className={view === 'report' ? '' : 'secondary'} onClick={() => setView('report')}>Report</button>
      </div>
      <Msg text={err} kind="error" />
      {view === 'report' ? <HelpReport /> : cur ? (
        <TicketDetail t={cur} meta={meta[cur.id]} name={names[cur.market_id ?? cur.storefront_id ?? ''] ?? 'Unknown'} admins={admins} who={who}
          onBack={() => setOpen(null)} onChange={load} />
      ) : (
        <div className="card table-wrap">
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><h3 style={{ margin: 0 }}>Help desk queue</h3>
            <select value={show} onChange={(e) => setShow(e.target.value as typeof show)}>
              <option value="active">Open and answered</option><option value="closed">Closed</option><option value="all">All</option></select></div>
          <table>
            <thead><tr><th>Ticket</th><th>From</th><th>Priority</th><th>Status</th><th>Submitted</th><th>Reply due / resolved</th><th>Assigned</th><th>Effort</th></tr></thead>
            <tbody>{shown.map((t) => { const m = meta[t.id]; return (
              <tr key={t.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(t.id)}>
                <td><strong>{t.ticket_number}</strong><div className="small">{t.subject}</div><div className="small muted">{CATEGORIES[t.category]}</div></td>
                <td className="small">{names[t.market_id ?? t.storefront_id ?? ''] ?? '–'}<div className="muted">{t.account_type === 'market' ? 'Market' : 'Storefront'}</div></td>
                <td className="small">{PRIORITY[m?.priority ?? 'normal']}</td>
                <td><span className={`pill ${late(t) ? 'coral' : t.status === 'open' ? '' : 'grey'}`}>{late(t) ? 'Overdue' : STATUS[t.status]}</span>
                  {m?.disposition && <div className="small">{DISPOSITIONS[m.disposition]}</div>}</td>
                <td className="small">{when(t.created_at)}</td>
                <td className="small">{t.closed_at ? `Resolved ${when(t.closed_at)}` : t.status === 'open' ? `Due ${when(t.due_by)}` : '–'}</td>
                <td className="small">{who(m?.assigned_to)}</td><td className="small">{m?.minutes ? hm(m.minutes) : '–'}</td></tr>) })}
              {shown.length === 0 && <tr><td colSpan={8} className="muted">No tickets.</td></tr>}</tbody>
          </table>
        </div>)}
    </div>
  )
}

function TicketDetail({ t, meta, name, admins, who, onBack, onChange }: { t: Ticket; meta?: Meta; name: string; admins: { id: string; first_name: string | null; email: string | null }[]
  who: (id: string | null | undefined) => string; onBack: () => void; onChange: () => Promise<void> }) {
  const [work, setWork] = useState<Work[]>([])
  const [w, setW] = useState({ minutes: '', note: '', kind: 'work' as 'work' | 'note' })
  const [close, setClose] = useState({ disposition: '', note: '' })
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const loadWork = useCallback(async () => {
    const { data } = await supabase.from('ticket_work').select('*').eq('ticket_id', t.id).order('created_at', { ascending: false })
    setWork((data ?? []) as Work[])
  }, [t.id])
  useEffect(() => { void loadWork() }, [loadWork])
  async function set(p: Record<string, string | null>) {
    setErr(null)
    const { error } = await supabase.rpc('admin_set_ticket', { p_ticket: t.id, ...p })
    if (error) setErr(errText(error)); else await onChange()
  }
  async function logWork(e: FormEvent) {
    e.preventDefault(); setErr(null)
    const { error } = await supabase.rpc('admin_log_work', { p_ticket: t.id, p_minutes: Number(w.minutes || 0), p_note: w.note || null, p_kind: w.kind })
    if (error) { setErr(errText(error)); return }
    setW({ minutes: '', note: '', kind: 'work' }); await loadWork(); await onChange()
  }
  async function resolve(e: FormEvent) {
    e.preventDefault()
    await set({ p_status: 'closed', p_disposition: close.disposition, p_note: close.note || null })
    setMsg('Ticket closed.'); setClose({ disposition: '', note: '' })
  }
  const total = work.reduce((s, x) => s + x.minutes, 0)
  return (
    <div className="split">
      <div className="main-col card stack">
        <button className="ghost" style={{ alignSelf: 'flex-start' }} onClick={onBack}>← All tickets</button>
        <h3 style={{ margin: 0 }}>{t.ticket_number}: {t.subject}</h3>
        <div className="small muted">{name} ({t.account_type === 'market' ? 'Market' : 'Storefront'}) · {CATEGORIES[t.category]}</div>
        <table className="small"><tbody>
          <tr><td>Submitted</td><td>{when(t.created_at)}</td></tr>
          <tr><td>First reply</td><td>{t.first_response_at ? `${when(t.first_response_at)}${new Date(t.first_response_at) > new Date(t.due_by) ? ' (late)' : ' (on time)'}` : `Due ${when(t.due_by)}`}</td></tr>
          <tr><td>Resolved</td><td>{t.closed_at ? `${when(t.closed_at)} · ${DISPOSITIONS[meta?.disposition ?? ''] ?? ''}` : 'Not yet'}</td></tr>
          <tr><td>Effort</td><td>{hm(total)}</td></tr>
        </tbody></table>
        <TicketThread ticket={t} admin onChange={onChange} />
      </div>
      <div className="side-col stack">
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Handling</h3>
          <label>Priority<select value={meta?.priority ?? 'normal'} onChange={(e) => set({ p_priority: e.target.value })}>
            {Object.entries(PRIORITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Assigned to<select value={meta?.assigned_to ?? ''} onChange={(e) => e.target.value && set({ p_assign: e.target.value })}>
            <option value="">Unassigned</option>{admins.map((a) => <option key={a.id} value={a.id}>{a.first_name ?? a.email}</option>)}</select></label>
          {t.status === 'closed'
            ? <button className="secondary" onClick={() => set({ p_status: 'open' })}>Reopen ticket</button>
            : t.status === 'waiting_on_owner' && <button className="secondary" onClick={() => set({ p_status: 'open' })}>Move back to "waiting on us"</button>}
        </div>
        {t.status !== 'closed' && (
          <form className="card stack" onSubmit={resolve}>
            <h3 style={{ margin: 0 }}>Close with a disposition</h3>
            <label>Disposition<select required value={close.disposition} onChange={(e) => setClose({ ...close, disposition: e.target.value })}>
              <option value="">Choose…</option>{Object.entries(DISPOSITIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>Resolution note (staff only)<input maxLength={1000} value={close.note} onChange={(e) => setClose({ ...close, note: e.target.value })} /></label>
            <button type="submit" disabled={!close.disposition}>Close ticket</button>
            <p className="small muted" style={{ margin: 0 }}>Send your final reply in the conversation first; the owner sees the ticket as Closed.</p>
          </form>)}
        <form className="card stack" onSubmit={logWork}>
          <h3 style={{ margin: 0 }}>Log effort (staff only)</h3>
          <div className="row" style={{ gap: '.5rem' }}>
            <label style={{ flex: 1 }}>Type<select value={w.kind} onChange={(e) => setW({ ...w, kind: e.target.value as 'work' | 'note' })}><option value="work">Work time</option><option value="note">Internal note</option></select></label>
            {w.kind === 'work' && <label style={{ width: 100 }}>Minutes<input type="number" min={1} max={1440} value={w.minutes} onChange={(e) => setW({ ...w, minutes: e.target.value })} /></label>}
          </div>
          <label>What was done<textarea rows={2} maxLength={2000} value={w.note} onChange={(e) => setW({ ...w, note: e.target.value })} placeholder="Checked Stripe payments, refunded duplicate" /></label>
          <button type="submit" className="secondary">Save</button>
          {work.length > 0 && <div className="stack" style={{ gap: '.35rem' }}>{work.map((x) => (
            <div key={x.id} className="small" style={{ borderTop: '1px solid var(--line, #ddd)', paddingTop: '.35rem' }}>
              <strong>{who(x.admin_id)}</strong> · {when(x.created_at)}{x.kind === 'work' && x.minutes ? ` · ${hm(x.minutes)}` : ' · note'}
              {x.note && <div>{x.note}</div>}</div>))}</div>}
        </form>
        <Msg text={msg} /><Msg text={err} kind="error" />
      </div>
    </div>
  )
}

function HelpReport() {
  const [range, setRange] = useState({ from: iso(new Date(Date.now() - 29 * 864e5)), to: iso(new Date()) })
  const [r, setR] = useState<Report | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    supabase.rpc('admin_helpdesk_report', { p_from: range.from, p_to: range.to }).then(({ data, error }) => { if (error) setErr(errText(error)); else setR(data as Report) })
  }, [range])
  const tile = (l: string, v: string | number | null) => <div key={l} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--teal)' }}>{v ?? '–'}</div></div>
  const table = (title: string, data: Record<string, number>, labels: Record<string, string>) => (
    <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>{title}</h3>
      {Object.keys(data).length === 0 ? <p className="small muted">None in this range.</p> : <table><tbody>
        {Object.entries(data).sort((a, b) => b[1] - a[1]).map(([k, n]) => <tr key={k}><td>{labels[k] ?? k}</td><td style={{ textAlign: 'right' }}>{n}</td></tr>)}</tbody></table>}</div>)
  return (
    <div className="stack">
      <div className="card row" style={{ gap: '.5rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label>From<input type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label>To<input type="date" value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        <button className="secondary" onClick={() => window.print()}>Print</button>
      </div>
      <Msg text={err} kind="error" />
      {r && <>
        <div className="grid">
          {tile('Submitted', r.opened)}{tile('Resolved', r.closed)}{tile('Open now', r.open_now)}{tile('Overdue now', r.overdue_now)}
          {tile('Avg first reply', r.avg_first_response_hours != null ? `${r.avg_first_response_hours} h` : null)}
          {tile('Avg time to resolve', r.avg_hours_to_close != null ? `${r.avg_hours_to_close} h` : null)}
          {tile('Replied within 1 business day', r.on_time_pct != null ? `${r.on_time_pct}%` : null)}{tile('Effort logged', hm(r.minutes_logged))}
        </div>
        <div className="grid">
          {table('How tickets were resolved', r.by_disposition, DISPOSITIONS)}
          {table('Topics', r.by_category, CATEGORIES)}
          {table('Who submitted', r.by_type, { market: 'Markets (M-)', storefront: 'Storefronts (S-)' })}
          {table('Priority', r.by_priority, PRIORITY)}
        </div>
        <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Effort by team member</h3>
          {r.by_admin.length === 0 ? <p className="small muted">No effort logged in this range.</p> : <table>
            <thead><tr><th>Name</th><th>Time logged</th><th>Entries</th><th>Tickets resolved</th></tr></thead>
            <tbody>{r.by_admin.map((a) => <tr key={a.name}><td>{a.name}</td><td>{hm(a.minutes)}</td><td>{a.entries}</td><td>{a.closed}</td></tr>)}</tbody></table>}
        </div>
      </>}
    </div>
  )
}
