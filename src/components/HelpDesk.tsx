import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, supabase, notify } from '../lib/supabase'
import { Msg } from './ui'

export type Ticket = { id: string; ticket_number: string; account_type: 'market' | 'storefront'; market_id: string | null; storefront_id: string | null
  opened_by: string | null; category: string; subject: string; status: 'open' | 'waiting_on_owner' | 'closed'
  created_at: string; due_by: string; first_response_at: string | null; updated_at: string; closed_at: string | null }
type Message = { id: string; ticket_id: string; author_id: string | null; from_admin: boolean; body: string; created_at: string }

export const CATEGORIES: Record<string, string> = {
  billing: 'Billing and invoices', account: 'Account and sign-in', listing: 'My listing or profile', qr_games: 'QR codes and games',
  ads: 'Featured ads', messages: 'Messages to customers', booth_issue: 'A problem with a booth', other: 'Something else',
}
export const TICKET_COLS = 'id, ticket_number, account_type, market_id, storefront_id, opened_by, category, subject, status, created_at, due_by, first_response_at, updated_at, closed_at'
export const when = (s: string) => new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
export const STATUS: Record<string, string> = { open: 'Waiting on Treasure Route', waiting_on_owner: 'Answered', closed: 'Closed' }

export const HELP_DISCLOSURE = 'Treasure Route reviews every message and replies here, in your portal, within 1 business day (Monday to Friday, Central time). You also get a notice in your Treasure Route inbox when we answer. Please don\'t include card numbers or passwords.'

/** One ticket's conversation, with a reply box. Used by owners and admins. */
export function TicketThread({ ticket, admin, onChange }: { ticket: Ticket; admin?: boolean; onChange: () => void }) {
  const [msgs, setMsgs] = useState<Message[]>([])
  const [body, setBody] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    const { data } = await supabase.from('ticket_messages').select('*').eq('ticket_id', ticket.id).order('created_at')
    setMsgs((data ?? []) as Message[])
  }, [ticket.id])
  useEffect(() => { void load() }, [load])
  async function send(e: FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true)
    const { error } = await supabase.rpc('reply_ticket', { p_ticket: ticket.id, p_body: body, p_status: admin ? 'waiting_on_owner' : null })
    setBusy(false)
    if (error) { setErr(errText(error)); return }
    if (admin) void notify('ticket_reply', ticket.id)
    setBody(''); await load(); onChange()
  }
  return (
    <div className="stack">
      {msgs.map((m) => (
        <div key={m.id} className="card" style={{ background: m.from_admin ? 'var(--teal-soft, #e6f4f1)' : undefined, marginLeft: m.from_admin ? 0 : '1.5rem', marginRight: m.from_admin ? '1.5rem' : 0 }}>
          <div className="small muted">{m.from_admin ? 'Treasure Route' : admin ? 'Owner' : 'You'} · {when(m.created_at)}</div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
        </div>))}
      <form className="stack" onSubmit={send}>
        <label>{admin ? 'Reply to the owner' : 'Add a message'}<textarea required rows={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
        <button type="submit" disabled={busy || !body.trim()}>{admin ? 'Send reply' : ticket.status === 'closed' ? 'Reopen with this message' : 'Send'}</button>
        <Msg text={err} kind="error" />
      </form>
    </div>
  )
}

/** Help tab in the Market and Storefront portals. */
export function OwnerHelp({ type, id }: { type: 'market' | 'storefront'; id: string }) {
  const [list, setList] = useState<Ticket[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [f, setF] = useState({ category: 'billing', subject: '', body: '' })
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const { data } = await supabase.from('tickets').select(TICKET_COLS).eq(type === 'market' ? 'market_id' : 'storefront_id', id).order('updated_at', { ascending: false })
    setList((data ?? []) as Ticket[])
  }, [type, id])
  useEffect(() => { void load() }, [load])
  async function create(e: FormEvent) {
    e.preventDefault(); setErr(null); setMsg(null)
    const { data, error } = await supabase.rpc('open_ticket', { p_type: type, p_id: id, p_category: f.category, p_subject: f.subject, p_body: f.body })
    if (error) { setErr(errText(error)); return }
    const r = data as { id: string; ticket_number: string }
    void notify('ticket_new', r.id)
    setMsg(`Ticket ${r.ticket_number} sent. We'll reply here within 1 business day.`)
    setF({ category: 'billing', subject: '', body: '' }); await load(); setOpen(r.id)
  }
  const cur = list.find((t) => t.id === open)
  const cats = Object.entries(CATEGORIES).filter(([k]) => type === 'market' || k !== 'booth_issue')
  return (
    <div className="split">
      <div className="main-col stack">
        {cur ? (
          <div className="card stack">
            <button className="ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(null)}>← All tickets</button>
            <h3 style={{ margin: 0 }}>{cur.ticket_number}: {cur.subject}</h3>
            <div className="small muted">{CATEGORIES[cur.category]} · {STATUS[cur.status]} · submitted {when(cur.created_at)}{cur.closed_at ? ` · resolved ${when(cur.closed_at)}` : cur.status === 'open' ? ` · reply expected by ${when(cur.due_by)}` : ''}</div>
            <TicketThread ticket={cur} onChange={load} />
          </div>
        ) : (
          <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Your tickets</h3>
            {list.length === 0 ? <p className="muted">No tickets yet.</p> : <table>
              <thead><tr><th>Ticket</th><th>Subject</th><th>Status</th><th>Submitted</th><th>Resolved</th></tr></thead>
              <tbody>{list.map((t) => <tr key={t.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(t.id)}>
                <td><button className="ghost" style={{ padding: 0, minHeight: 0 }}>{t.ticket_number}</button></td><td>{t.subject}</td>
                <td className="small">{STATUS[t.status]}</td><td className="small">{when(t.created_at)}</td><td className="small">{t.closed_at ? when(t.closed_at) : '–'}</td></tr>)}</tbody>
            </table>}
          </div>)}
      </div>
      <form className="side-col card stack" onSubmit={create}>
        <h3 style={{ margin: 0 }}>Contact Treasure Route</h3>
        <label>Topic<select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{cats.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>Subject<input required minLength={3} maxLength={120} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></label>
        <label>How can we help?<textarea required minLength={5} maxLength={4000} rows={5} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
        <p className="small muted" style={{ margin: 0 }}>{HELP_DISCLOSURE}</p>
        <button type="submit">Send ticket</button>
        <Msg text={msg} /><Msg text={err} kind="error" />
      </form>
    </div>
  )
}
