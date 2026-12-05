import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { errText, supabase } from '../lib/supabase'
import { shortDate } from '../lib/util'
import { Msg } from './ui'

export type Account = { id: string; customer_number: string; account_type: 'market' | 'storefront'; market_id: string | null; storefront_id: string | null; name: string; email: string | null; created_at: string }
export type Invoice = { id: string; invoice_number: string; account_id: string; issued_on: string; due_on: string; status: 'open' | 'paid' | 'void'; total_cents: number; notes: string | null; ad_id: string | null; paid_at: string | null }

export const usd = (c: number) => (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
export const day = (d: string) => shortDate(d + 'T12:00')
export function invoiceState(i: Invoice) {
  if (i.status === 'open' && i.due_on < new Date().toISOString().slice(0, 10)) return { label: 'Overdue', cls: 'coral' }
  return { label: i.status === 'open' ? 'Due' : i.status === 'paid' ? 'Paid' : 'Void', cls: i.status === 'paid' ? '' : 'grey' }
}

/** Customer number and invoices, for a Market or Storefront owner's portal. */
export function OwnerInvoices({ type, id }: { type: 'market' | 'storefront'; id: string }) {
  const [acct, setAcct] = useState<Account | null>(null)
  const [invs, setInvs] = useState<Invoice[]>([])
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase.from('billing_accounts').select('*').eq(type === 'market' ? 'market_id' : 'storefront_id', id).maybeSingle()
      if (error) { setErr(errText(error)); return }
      setAcct(data as Account | null)
      if (data) {
        const r = await supabase.from('invoices').select('*').eq('account_id', data.id).order('issued_on', { ascending: false }).order('invoice_number', { ascending: false })
        setInvs((r.data ?? []) as Invoice[])
      }
    })()
  }, [type, id])
  const owed = invs.filter((i) => i.status === 'open').reduce((s, i) => s + i.total_cents, 0)
  return (
    <div className="stack">
      <Msg text={err} kind="error" />
      {acct ? (
        <div className="grid">
          <div className="card"><div className="small muted">Customer number</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--teal)' }}>{acct.customer_number}</div><div className="small muted">Use it when you call or write about billing.</div></div>
          <div className="card"><div className="small muted">Billing email</div><div style={{ fontWeight: 600, wordBreak: 'break-all' }}>{acct.email ?? 'None on file'}</div><div className="small muted">Your sign-in email. Change it in Account.</div></div>
          <div className="card"><div className="small muted">Balance due</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: owed ? 'var(--coral-dark)' : 'var(--teal)' }}>{usd(owed)}</div></div>
        </div>
      ) : !err && <p className="muted">Your customer number is created automatically and shows here.</p>}
      {acct && (invs.length === 0 ? <p className="muted">No invoices yet. Approved featured ads and other charges show up here.</p> : (
        <div className="card table-wrap"><table>
          <thead><tr><th>Invoice</th><th>Date</th><th>Due</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>{invs.map((i) => { const s = invoiceState(i); return (
            <tr key={i.id}><td><Link to={`/invoice/${i.id}`}>{i.invoice_number}</Link></td><td className="small">{day(i.issued_on)}</td><td className="small">{day(i.due_on)}</td>
              <td>{usd(i.total_cents)}</td><td><span className={`pill ${s.cls}`}>{s.label}</span></td></tr>) })}</tbody>
        </table></div>))}
    </div>
  )
}
