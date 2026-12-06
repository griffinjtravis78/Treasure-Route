import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { errText, supabase, notify } from '../lib/supabase'
import { day, invoiceState, usd, type Account, type Invoice } from './Invoices'
import { Msg } from './ui'

type Line = { description: string; quantity: number; dollars: string }
const blank = (): Line => ({ description: '', quantity: 1, dollars: '' })

/** Admin: customer numbers, all invoices, manual invoices, mark paid or void. */
export default function InvoicesAdmin() {
  const [accts, setAccts] = useState<Account[]>([])
  const [invs, setInvs] = useState<Invoice[]>([])
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'all' | 'open' | 'overdue' | 'paid' | 'void'>('all')
  const [f, setF] = useState({ account: '', due: '', notes: '' })
  const [lines, setLines] = useState<Line[]>([blank()])
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const [a, i] = await Promise.all([
      supabase.from('billing_accounts').select('*').order('customer_number'),
      supabase.from('invoices').select('*').order('invoice_number', { ascending: false })])
    setAccts((a.data ?? []) as Account[]); setInvs((i.data ?? []) as Invoice[])
  }, [])
  useEffect(() => { void load() }, [load])

  const byId = useMemo(() => new Map(accts.map((a) => [a.id, a])), [accts])
  const match = (a?: Account) => !q || (a && `${a.customer_number} ${a.name} ${a.email ?? ''}`.toLowerCase().includes(q.toLowerCase()))
  const shown = invs.filter((i) => match(byId.get(i.account_id)) && (filter === 'all' || (filter === 'overdue' ? invoiceState(i).label === 'Overdue' : i.status === filter)))
  const open = invs.filter((i) => i.status === 'open'), overdue = open.filter((i) => invoiceState(i).label === 'Overdue')
  const paid30 = invs.filter((i) => i.status === 'paid' && i.paid_at && Date.now() - new Date(i.paid_at).getTime() < 30 * 864e5)
  const total = lines.reduce((s, l) => s + Math.round(Number(l.dollars || 0) * 100) * (l.quantity || 1), 0)

  async function create(e: FormEvent) {
    e.preventDefault(); setErr(null); setMsg(null)
    const { data, error } = await supabase.rpc('admin_create_invoice', { p_account_id: f.account, p_due_on: f.due || null, p_notes: f.notes || null,
      p_lines: lines.filter((l) => l.description.trim()).map((l) => ({ description: l.description, quantity: l.quantity, unit_cents: Math.round(Number(l.dollars || 0) * 100) })) })
    if (error) { setErr(errText(error)); return }
    const emailed = await notify('invoice', data as string)
    setMsg(`Created ${data}.${emailed ? ' Emailed to the account.' : ' Not emailed: email sending is not set up yet, so share the invoice link.'}`); setF({ account: '', due: '', notes: '' }); setLines([blank()]); await load()
  }
  async function setStatus(i: Invoice, status: 'paid' | 'void' | 'open') {
    const reason = status === 'paid' ? prompt('How was it paid? (card, check number, cash)') : status === 'void' ? prompt('Why void this invoice?') : ''
    if (reason === null) return
    const { error } = await supabase.rpc('admin_set_invoice_status', { p_invoice_id: i.id, p_status: status, p_reason: reason || null })
    if (error) setErr(errText(error)); else { setMsg(`${i.invoice_number} marked ${status}.`); await load() }
  }
  function exportCsv() {
    const rows = [['Invoice', 'Customer number', 'Customer', 'Email', 'Date', 'Due', 'Amount', 'Status', 'Paid on'],
      ...shown.map((i) => { const a = byId.get(i.account_id); return [i.invoice_number, a?.customer_number, a?.name, a?.email, i.issued_on, i.due_on, (i.total_cents / 100).toFixed(2), invoiceState(i).label, i.paid_at?.slice(0, 10) ?? ''] })]
    const text = rows.map((r) => r.map((v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }).join(',')).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = 'treasure-route-invoices.csv'; a.click()
  }

  return (
    <div className="stack">
      <div className="grid">
        {[['Open', `${open.length} · ${usd(open.reduce((s, i) => s + i.total_cents, 0))}`], ['Overdue', `${overdue.length} · ${usd(overdue.reduce((s, i) => s + i.total_cents, 0))}`],
          ['Paid, last 30 days', usd(paid30.reduce((s, i) => s + i.total_cents, 0))], ['Customers', accts.length]].map(([l, v]) =>
          <div key={l} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--teal)' }}>{v}</div></div>)}
      </div>
      <Msg text={msg} /><Msg text={err} kind="error" />
      <div className="split">
        <div className="main-col stack">
          <div className="card row" style={{ gap: '.5rem', flexWrap: 'wrap' }}>
            <input placeholder="Search customer number, name or email" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
            <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
              {['all', 'open', 'overdue', 'paid', 'void'].map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}</select>
            <button className="secondary" onClick={exportCsv}>Download CSV</button>
          </div>
          <div className="card table-wrap"><table>
            <thead><tr><th>Invoice</th><th>Customer</th><th>Due</th><th>Amount</th><th>Status</th><th></th></tr></thead>
            <tbody>{shown.map((i) => { const a = byId.get(i.account_id); const s = invoiceState(i); return (
              <tr key={i.id}><td><Link to={`/invoice/${i.id}`}>{i.invoice_number}</Link><div className="small muted">{day(i.issued_on)}{i.ad_id ? ' · ad' : ''}</div></td>
                <td>{a?.name}<div className="small muted">{a?.customer_number} · {a?.email ?? 'no email'}</div></td>
                <td className="small">{day(i.due_on)}</td><td>{usd(i.total_cents)}</td><td><span className={`pill ${s.cls}`}>{s.label}</span></td>
                <td><div className="row" style={{ gap: '.25rem' }}>
                  {i.status === 'open' && <button className="ghost" onClick={() => setStatus(i, 'paid')}>Mark paid</button>}
                  {i.status === 'open' && <button className="ghost" onClick={() => setStatus(i, 'void')}>Void</button>}
                  {i.status === 'void' && <button className="ghost" onClick={() => setStatus(i, 'open')}>Reopen</button>}
                </div></td></tr>) })}
              {shown.length === 0 && <tr><td colSpan={6} className="muted">No invoices match.</td></tr>}</tbody>
          </table></div>
          <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Customer numbers</h3><table>
            <thead><tr><th>Number</th><th>Name</th><th>Type</th><th>Email</th><th>Since</th></tr></thead>
            <tbody>{accts.filter((a) => match(a)).map((a) => <tr key={a.id}><td><strong>{a.customer_number}</strong></td><td>{a.name}</td><td className="small">{a.account_type === 'market' ? 'Market' : 'Storefront'}</td>
              <td className="small">{a.email ?? <span className="muted">none yet</span>}</td><td className="small">{day(a.created_at.slice(0, 10))}</td></tr>)}</tbody>
          </table></div>
        </div>
        <form className="side-col card stack" onSubmit={create}>
          <h3 style={{ margin: 0 }}>New invoice</h3>
          <p className="small muted" style={{ margin: 0 }}>For subscriptions, sign printing or anything else. Ad invoices are made automatically when you approve an ad.</p>
          <label>Customer<select required value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })}>
            <option value="">Choose…</option>{accts.map((a) => <option key={a.id} value={a.id}>{a.customer_number} · {a.name}</option>)}</select></label>
          {lines.map((l, n) => (
            <div key={n} className="stack" style={{ gap: '.25rem', borderTop: n ? '1px dashed var(--line, #ddd)' : undefined, paddingTop: n ? '.5rem' : 0 }}>
              <label>Line {n + 1}<input maxLength={200} value={l.description} placeholder="Market subscription, January 2027" onChange={(e) => setLines(lines.map((x, k) => k === n ? { ...x, description: e.target.value } : x))} /></label>
              <div className="row" style={{ gap: '.5rem' }}>
                <label style={{ width: 80 }}>Qty<input type="number" min={1} value={l.quantity} onChange={(e) => setLines(lines.map((x, k) => k === n ? { ...x, quantity: Math.max(1, Number(e.target.value)) } : x))} /></label>
                <label style={{ flex: 1 }}>Price ($)<input inputMode="decimal" value={l.dollars} placeholder="28.00" onChange={(e) => setLines(lines.map((x, k) => k === n ? { ...x, dollars: e.target.value.replace(/[^\d.]/g, '') } : x))} /></label>
                {lines.length > 1 && <button type="button" className="ghost" aria-label={`Remove line ${n + 1}`} onClick={() => setLines(lines.filter((_, k) => k !== n))}>✕</button>}
              </div>
            </div>))}
          <button type="button" className="secondary" onClick={() => setLines([...lines, blank()])}>Add a line</button>
          <label>Due date (default 14 days)<input type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
          <label>Note on invoice<input maxLength={300} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Thank you for your business." /></label>
          <button type="submit">Create invoice ({usd(total)})</button>
        </form>
      </div>
    </div>
  )
}
