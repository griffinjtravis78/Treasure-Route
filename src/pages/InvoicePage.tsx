import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { day, invoiceState, usd, type Account, type Invoice } from '../components/Invoices'
import { LogoMark, Msg } from '../components/ui'
import { AD_PAY_LINKS, BILLING_FROM } from '../lib/config'
import { useApp } from '../lib/state'
import { errText, supabase } from '../lib/supabase'

type Line = { id: string; position: number; description: string; quantity: number; unit_cents: number; amount_cents: number }

/** One invoice, laid out to print or save as PDF. */
export default function InvoicePage() {
  const { id } = useParams()
  const { session } = useApp()
  const [inv, setInv] = useState<Invoice | null>(null)
  const [acct, setAcct] = useState<Account | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [where, setWhere] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!session || !id) return
    void (async () => {
      const { data, error } = await supabase.from('invoices').select('*').eq('id', id).maybeSingle()
      if (error || !data) { setErr(error ? errText(error) : 'Invoice not found, or it belongs to another account.'); return }
      setInv(data as Invoice)
      const [a, l] = await Promise.all([
        supabase.from('billing_accounts').select('*').eq('id', data.account_id).single(),
        supabase.from('invoice_lines').select('*').eq('invoice_id', id).order('position')])
      setAcct(a.data as Account); setLines((l.data ?? []) as Line[])
      const ac = a.data as Account
      if (ac?.storefront_id) {
        const { data: s } = await supabase.from('storefronts').select('booth_number, markets(name, city, state)').eq('id', ac.storefront_id).maybeSingle()
        const m = (s as { booth_number: string | null; markets: { name: string; city: string; state: string } | null } | null)
        if (m?.markets) setWhere(`Booth ${m.booth_number ?? ''} at ${m.markets.name}, ${m.markets.city}, ${m.markets.state}`)
      } else if (ac?.market_id) {
        const { data: m } = await supabase.from('markets').select('street, city, state, zip').eq('id', ac.market_id).maybeSingle()
        if (m) setWhere([m.street, `${m.city}, ${m.state} ${m.zip ?? ''}`].filter(Boolean).join(', '))
      }
    })()
  }, [session, id])

  if (!session) return <p>Please <Link to="/account">sign in</Link> to see this invoice.</p>
  if (err) return <Msg kind="error" text={err} />
  if (!inv || !acct) return <p className="muted">Loading…</p>
  const st = invoiceState(inv)
  const pay = inv.status === 'open' && inv.ad_id && inv.total_cents > 0 ? AD_PAY_LINKS[inv.total_cents] : undefined
  const payUrl = pay ? `${pay}?${new URLSearchParams({ client_reference_id: inv.ad_id!, ...(acct.email ? { prefilled_email: acct.email } : {}) })}` : null

  return (
    <div className="stack">
      <div className="row no-print" style={{ gap: '.5rem', flexWrap: 'wrap' }}>
        <button onClick={() => window.print()}>Print or save as PDF</button>
        {payUrl && <a className="btn coral" href={payUrl} target="_blank" rel="noopener">Pay {usd(inv.total_cents)} by card</a>}
        <Link className="btn secondary" to={acct.account_type === 'market' ? '/owner/market' : '/owner/storefront'}>Back to portal</Link>
      </div>
      <div className="card invoice" style={{ maxWidth: 800, padding: '2rem' }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
          <div className="row" style={{ gap: '.75rem', alignItems: 'center' }}><LogoMark size={48} />
            <div><div style={{ fontWeight: 800, fontSize: '1.3rem' }}>{BILLING_FROM.name}</div><div className="small muted">{BILLING_FROM.company}</div>{BILLING_FROM.address && <div className="small muted">{BILLING_FROM.address}</div>}</div></div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, letterSpacing: '.05em' }}>INVOICE</div>
            <div><strong>{inv.invoice_number}</strong></div>
            <span className={`pill ${st.cls}`}>{st.label}{inv.status === 'paid' && inv.paid_at ? ` ${day(inv.paid_at.slice(0, 10))}` : ''}</span>
          </div>
        </div>
        <hr />
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
          <div><div className="small muted">Bill to</div><strong>{acct.name}</strong>{where && <div className="small">{where}</div>}<div className="small">{acct.email}</div>
            <div className="small">Customer number <strong>{acct.customer_number}</strong></div></div>
          <div style={{ textAlign: 'right' }}><div className="small muted">Invoice date</div><div>{day(inv.issued_on)}</div><div className="small muted" style={{ marginTop: 6 }}>Due</div><div>{day(inv.due_on)}</div></div>
        </div>
        <table style={{ marginTop: '1.5rem', width: '100%' }}>
          <thead><tr><th style={{ textAlign: 'left' }}>Description</th><th>Qty</th><th style={{ textAlign: 'right' }}>Price</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
          <tbody>{lines.map((l) => <tr key={l.id}><td>{l.description}</td><td style={{ textAlign: 'center' }}>{l.quantity}</td><td style={{ textAlign: 'right' }}>{usd(l.unit_cents)}</td><td style={{ textAlign: 'right' }}>{usd(l.amount_cents)}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={3} style={{ textAlign: 'right', fontWeight: 700 }}>Total</td><td style={{ textAlign: 'right', fontWeight: 800, fontSize: '1.2rem' }}>{usd(inv.total_cents)}</td></tr>
            {inv.status === 'paid' && <tr><td colSpan={3} style={{ textAlign: 'right' }}>Amount due</td><td style={{ textAlign: 'right' }}>{usd(0)}</td></tr>}</tfoot>
        </table>
        {inv.notes && <p className="small" style={{ marginTop: '1rem' }}>{inv.notes}</p>}
        <p className="small muted" style={{ marginTop: '1.5rem' }}>
          {inv.status === 'open' ? (payUrl ? 'Pay online by card with the Pay button, or contact Treasure Route to pay another way.' : 'Contact Treasure Route to pay.') : inv.status === 'paid' ? 'Paid in full. Thank you.' : 'This invoice was voided. Nothing is owed on it.'}
          {' '}Please include your customer number with any question about this invoice.
        </p>
      </div>
    </div>
  )
}
