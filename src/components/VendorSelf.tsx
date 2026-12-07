import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { DOC_STATUS, device, renderAgreement, type AgreementDoc } from '../lib/agreementText'
import { errText, supabase } from '../lib/supabase'
import { money, shortDate } from '../lib/util'
import { DOC_LABEL, KIND_LABEL, REDUCES, docState, type Agreement, type Doc, type Entry, type Pending } from './VendorManagement'

const dollars = (c: number) => money(c / 100)

/** A vendor's own records at their Market (the sub-tenant view). The database returns only rows linked to this person. */
export default function VendorSelf({ marketId, marketName }: { marketId: string; marketName?: string }) {
  const [ags, setAgs] = useState<Agreement[]>([])
  const [ledger, setLedger] = useState<Entry[]>([])
  const [docs, setDocs] = useState<Doc[]>([])
  const [pend, setPend] = useState<Pending | null>(null)
  const [signDocs, setSignDocs] = useState<AgreementDoc[]>([])
  const loadDocs = useCallback(async () => {
    const { data } = await supabase.from('vm_agreement_docs').select('*').eq('market_id', marketId).order('version', { ascending: false })
    setSignDocs((data ?? []) as AgreementDoc[])
  }, [marketId])
  useEffect(() => { void loadDocs() }, [loadDocs])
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
  if (!ags.length && !ledger.length && !docs.length && !pend && !signDocs.length)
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
      {signDocs.filter((d) => d.status === 'sent').map((d) => <SignCard key={d.id} d={d} marketName={marketName} onSigned={loadDocs} />)}
      {signDocs.some((d) => d.status !== 'sent') && <div className="card stack" style={{ gap: '.3rem' }}><h3 style={{ margin: 0 }}>Signed agreements</h3>
        {signDocs.filter((d) => d.status !== 'sent').map((d) => <div key={d.id} className="row" style={{ justifyContent: 'space-between' }}>
          <span>{d.title} · version {d.version} <span className={`pill ${DOC_STATUS[d.status].cls}`}>{d.status === 'vendor_signed' ? `Waiting for ${marketName ?? 'the Market'} to countersign` : DOC_STATUS[d.status].label}</span></span>
          <Link className="btn ghost" to={`/agreement/${d.id}`}>View or print</Link></div>)}</div>}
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

function SignCard({ d, marketName, onSigned }: { d: AgreementDoc; marketName?: string; onSigned: () => Promise<void> }) {
  const [agree, setAgree] = useState(false)
  const [name, setName] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function sign(e: FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true)
    const { error } = await supabase.rpc('agreement_sign_vendor', { p_doc_id: d.id, p_name: name, p_consent: agree, p_device: device() })
    setBusy(false)
    if (error) setErr(errText(error)); else await onSigned()
  }
  return (
    <form className="card stack" onSubmit={sign} style={{ borderLeft: '4px solid var(--coral)' }}>
      <h3 style={{ margin: 0 }}>Ready to sign: {d.title}</h3>
      <p className="small" style={{ margin: 0 }}>{marketName ?? 'Your Market'} sent version {d.version} on {new Date(d.sent_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}. Read it all the way through. If anything is wrong, ask them to send a corrected version before you sign.</p>
      <div className="agreement-doc" style={{ maxHeight: 420, overflow: 'auto' }} dangerouslySetInnerHTML={{ __html: renderAgreement(d.body) }} />
      <label className="inline"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I have read this agreement and agree to sign it electronically. My typed name is my signature.</label>
      <label>Your full legal name<input required minLength={3} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
      {err && <p className="small" style={{ color: 'var(--coral-dark)', margin: 0 }}>{err}</p>}
      <div className="row"><button type="submit" disabled={busy || !agree || name.trim().length < 3}>{busy ? 'Signing…' : 'Sign agreement'}</button>
        <Link className="btn ghost" to={`/agreement/${d.id}`}>Open printable copy</Link></div>
    </form>
  )
}
