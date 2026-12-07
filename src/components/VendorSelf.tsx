import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { money, shortDate } from '../lib/util'
import { DOC_LABEL, KIND_LABEL, REDUCES, docState, type Agreement, type Doc, type Entry, type Pending } from './VendorManagement'

const dollars = (c: number) => money(c / 100)

/** A vendor's own records at their Market (the sub-tenant view). The database returns only rows linked to this person. */
export default function VendorSelf({ marketId, marketName }: { marketId: string; marketName?: string }) {
  const [ags, setAgs] = useState<Agreement[]>([])
  const [ledger, setLedger] = useState<Entry[]>([])
  const [docs, setDocs] = useState<Doc[]>([])
  const [pend, setPend] = useState<Pending | null>(null)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    Promise.all([
      supabase.from('vm_agreements').select('*').eq('market_id', marketId).order('start_on', { ascending: false }),
      supabase.from('vm_ledger').select('*').eq('market_id', marketId).order('entry_on', { ascending: false }).limit(200),
      supabase.from('vm_documents').select('*').eq('market_id', marketId).order('expires_on'),
      supabase.rpc('vm_pending_sales', { p_market_id: marketId }),
    ]).then(([a, l, d, p]) => { setPend(((p.data ?? []) as Pending[])[0] ?? null); setAgs((a.data ?? []) as Agreement[]); setLedger((l.data ?? []) as Entry[]); setDocs((d.data ?? []) as Doc[]); setLoaded(true) })
  }, [marketId])
  if (!loaded) return null
  if (!ags.length && !ledger.length && !docs.length && !pend)
    return <p className="muted">{marketName ?? 'Your Market'} has not set up your rental records on Treasure Route yet. Ask them to link your Storefront in their vendor list.</p>
  const bal = ledger.reduce((t, e) => t + (REDUCES.includes(e.kind) ? -e.amount_cents : e.amount_cents), 0)
  const cur = ags.find((a) => a.status === 'active')
  return (
    <div className="stack">
      <div className="grid">
        <div className="card"><div className="small muted">{bal >= 0 ? 'You owe' : 'Owed to you'}</div><div style={{ fontSize: '1.6rem', fontWeight: 700, color: bal > 0 ? 'var(--coral-dark)' : 'var(--teal)' }}>{dollars(Math.abs(bal))}</div></div>
        {pend && <div className="card"><div className="small muted">Sales since last settlement</div><div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--teal)' }}>{dollars(pend.net_cents)}</div>
          <div className="small muted">{pend.lines} sold · {dollars(pend.gross_cents)} less {pend.commission_pct}% commission</div>
          <div className="small" style={{ marginTop: '.2rem', color: bal - pend.net_cents > 0 ? 'var(--coral-dark)' : 'var(--teal)' }}>After settling: {bal - pend.net_cents > 0 ? `you owe ${dollars(bal - pend.net_cents)}` : bal - pend.net_cents < 0 ? `owed to you ${dollars(pend.net_cents - bal)}` : 'even'}</div></div>}
        {cur && <div className="card"><div className="small muted">Monthly rent</div><div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--teal)' }}>{dollars(cur.rent_cents)}</div><div className="small muted">due on day {cur.billing_day}</div></div>}
      </div>
      <p className="small muted" style={{ margin: 0 }}>Pay rent the way {marketName ?? 'your Market'} asks; they record payments here. Online rent payment is coming in a later version.{pend ? ` Your sales are added to your account when ${marketName ?? 'your Market'} settles with vendors; see each sale under Items & Deals → My sales.` : ''}</p>
      {ags.map((a) => <div key={a.id} className="card stack" style={{ gap: '.3rem' }}>
        <h3 style={{ margin: 0 }}>Rental agreement {a.status === 'ended' && <span className="pill grey">Ended</span>}</h3>
        <div className="small">{shortDate(a.start_on + 'T12:00')} to {a.end_on ? shortDate(a.end_on + 'T12:00') : 'month to month'} · {dollars(a.rent_cents)} a month, due day {a.billing_day}
          {a.deposit_cents ? ` · deposit ${dollars(a.deposit_cents)}` : ''}{a.commission_pct ? ` · ${a.commission_pct}% commission` : ''}{a.late_fee_cents ? ` · late fee ${dollars(a.late_fee_cents)}` : ''}</div>
        {a.terms && <div className="small" style={{ whiteSpace: 'pre-wrap' }}>{a.terms}</div>}
      </div>)}
      {ledger.length > 0 && <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Account history</h3><table>
        <thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>Memo</th></tr></thead>
        <tbody>{ledger.map((e) => <tr key={e.id}><td className="small">{shortDate(e.entry_on + 'T12:00')}</td><td className="small">{KIND_LABEL[e.kind]}</td>
          <td>{REDUCES.includes(e.kind) ? '−' : ''}{dollars(e.amount_cents)}</td><td className="small">{e.memo}</td></tr>)}</tbody></table></div>}
      {docs.length > 0 && <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Documents on file</h3><table>
        <tbody>{docs.map((d) => { const st = docState(d); return <tr key={d.id}><td>{DOC_LABEL[d.kind]}</td><td className="small">{d.expires_on ? `expires ${shortDate(d.expires_on + 'T12:00')}` : ''}</td><td><span className={`pill ${st.cls}`}>{st.label}</span></td></tr> })}</tbody></table></div>}
    </div>
  )
}
