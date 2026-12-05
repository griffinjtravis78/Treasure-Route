import { useCallback, useEffect, useMemo, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { CATEGORIES, STATUS, TicketThread, type Ticket } from './HelpDesk'
import { Msg } from './ui'

type Named = { id: string; name: string }
const when = (s: string) => new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Admin: every ticket, overdue first, with the thread and a reply box. */
export default function HelpDeskAdmin() {
  const [list, setList] = useState<Ticket[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [admins, setAdmins] = useState<{ id: string; first_name: string | null; email: string | null }[]>([])
  const [show, setShow] = useState<'active' | 'all'>('active')
  const [open, setOpen] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const [t, m, s, a] = await Promise.all([
      supabase.from('tickets').select('*').order('due_by'),
      supabase.from('markets').select('id, name'), supabase.from('storefronts').select('id, name'),
      supabase.from('profiles').select('id, first_name, email').eq('is_admin', true)])
    setList((t.data ?? []) as Ticket[])
    const n: Record<string, string> = {}; [...(m.data ?? []), ...(s.data ?? [])].forEach((x: Named) => { n[x.id] = x.name }); setNames(n)
    setAdmins(a.data ?? [])
  }, [])
  useEffect(() => { void load() }, [load])
  const now = Date.now()
  const late = (t: Ticket) => t.status === 'open' && new Date(t.due_by).getTime() < now
  const shown = useMemo(() => list.filter((t) => show === 'all' || t.status !== 'closed')
    .sort((a, b) => Number(late(b)) - Number(late(a)) || (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || a.due_by.localeCompare(b.due_by)), [list, show]) // eslint-disable-line react-hooks/exhaustive-deps
  const cur = list.find((t) => t.id === open)
  async function set(t: Ticket, status: string | null, assign: string | null) {
    const { error } = await supabase.rpc('admin_set_ticket', { p_ticket: t.id, p_status: status, p_assign: assign })
    if (error) setErr(errText(error)); else await load()
  }
  const who = (id: string | null) => admins.find((a) => a.id === id)?.first_name ?? admins.find((a) => a.id === id)?.email ?? 'Unassigned'
  const answered = list.filter((t) => t.first_response_at)
  const onTime = answered.filter((t) => new Date(t.first_response_at!) <= new Date(t.due_by)).length

  return (
    <div className="stack">
      <div className="grid">
        {[['Waiting on us', list.filter((t) => t.status === 'open').length], ['Past 1 business day', list.filter(late).length],
          ['Answered on time', answered.length ? `${Math.round((onTime / answered.length) * 100)}%` : '–'], ['All tickets', list.length]].map(([l, v]) =>
          <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: l === 'Past 1 business day' && v ? 'var(--coral-dark)' : 'var(--teal)' }}>{v}</div></div>)}
      </div>
      <Msg text={err} kind="error" />
      {cur ? (
        <div className="card stack">
          <button className="ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(null)}>← All tickets</button>
          <h3 style={{ margin: 0 }}>{cur.ticket_number}: {cur.subject}</h3>
          <div className="small muted">{names[cur.market_id ?? cur.storefront_id ?? ''] ?? 'Unknown'} ({cur.account_type === 'market' ? 'Market' : 'Storefront'}) · {CATEGORIES[cur.category]} · opened {when(cur.created_at)} · due {when(cur.due_by)}</div>
          <div className="row" style={{ gap: '.5rem', flexWrap: 'wrap' }}>
            <label>Status<select value={cur.status} onChange={(e) => set(cur, e.target.value, null)}>{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>Assigned to<select value={cur.assigned_to ?? ''} onChange={(e) => e.target.value && set(cur, null, e.target.value)}>
              <option value="">Unassigned</option>{admins.map((a) => <option key={a.id} value={a.id}>{a.first_name ?? a.email}</option>)}</select></label>
          </div>
          <TicketThread ticket={cur} admin onChange={load} />
        </div>
      ) : (
        <div className="card table-wrap">
          <div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Help desk</h3>
            <select value={show} onChange={(e) => setShow(e.target.value as typeof show)}><option value="active">Open and answered</option><option value="all">Include closed</option></select></div>
          <table>
            <thead><tr><th>Ticket</th><th>From</th><th>Topic</th><th>Status</th><th>Reply due</th><th>Assigned</th></tr></thead>
            <tbody>{shown.map((t) => <tr key={t.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(t.id)}>
              <td><strong>{t.ticket_number}</strong><div className="small">{t.subject}</div></td>
              <td className="small">{names[t.market_id ?? t.storefront_id ?? ''] ?? '–'}<div className="muted">{t.account_type === 'market' ? 'Market' : 'Storefront'}</div></td>
              <td className="small">{CATEGORIES[t.category]}</td>
              <td><span className={`pill ${late(t) ? 'coral' : t.status === 'open' ? '' : 'grey'}`}>{late(t) ? 'Overdue' : STATUS[t.status]}</span></td>
              <td className="small">{t.status === 'open' ? when(t.due_by) : '–'}</td><td className="small">{who(t.assigned_to)}</td></tr>)}
              {shown.length === 0 && <tr><td colSpan={6} className="muted">No tickets.</td></tr>}</tbody>
          </table>
        </div>)}
    </div>
  )
}
