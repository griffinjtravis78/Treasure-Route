import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApp } from '../lib/state'
import { supabase } from '../lib/supabase'
import { DOC_STATUS, renderAgreement, type AgreementDoc } from '../lib/agreementText'

const when = (t: string | null) => (t ? new Date(t).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' }) : '')

/** A signed (or sent) agreement version with its signature record, ready to print or save as PDF. Readable only by the Market team and that vendor. */
export default function AgreementPrint() {
  const { id } = useParams()
  const { session } = useApp()
  const [d, setD] = useState<AgreementDoc | null | 'none'>(null)
  const [market, setMarket] = useState('')
  useEffect(() => {
    if (!session || !id) return
    supabase.from('vm_agreement_docs').select('*').eq('id', id).maybeSingle().then(async ({ data }) => {
      setD((data as AgreementDoc | null) ?? 'none')
      if (data) { const { data: m } = await supabase.from('markets').select('name').eq('id', (data as AgreementDoc).market_id).maybeSingle(); setMarket(m?.name ?? '') }
    })
  }, [id, session])
  if (!session) return <p><Link to="/account">Sign in</Link> to see this agreement.</p>
  if (d === null) return <p className="muted">Loading…</p>
  if (d === 'none') return <p>This agreement isn't available to your account.</p>
  const st = DOC_STATUS[d.status]
  return (
    <article className="card stack agreement-print" style={{ maxWidth: 800, margin: '0 auto' }}>
      <div className="row no-print" style={{ justifyContent: 'space-between' }}>
        <span className={`pill ${st.cls}`}>{st.label} · version {d.version}</span>
        <button onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <div className="agreement-doc" dangerouslySetInnerHTML={{ __html: renderAgreement(d.body) }} />
      <h3>Signatures</h3>
      <div className="grid">
        <div className="card"><div className="small muted">Vendor</div>
          {d.vendor_signed_at ? <><div className="signature">{d.vendor_signer_name}</div><div className="small">Signed electronically {when(d.vendor_signed_at)}</div></> : <div className="small muted">Not signed yet</div>}</div>
        <div className="card"><div className="small muted">For {market || 'the Market'}</div>
          {d.owner_signed_at ? <><div className="signature">{d.owner_signer_name}</div><div className="small">Signed electronically {when(d.owner_signed_at)}</div></> : <div className="small muted">Not signed yet</div>}</div>
      </div>
      <div className="small muted stack" style={{ gap: '.2rem' }}>
        <strong>Signature record</strong>
        <span>Sent {when(d.sent_at)} as version {d.version}. Document fingerprint (SHA-256): <code style={{ wordBreak: 'break-all' }}>{d.body_sha256}</code></span>
        {d.vendor_signed_at && <span>Vendor: {d.vendor_signer_name}, {when(d.vendor_signed_at)}{d.vendor_ip ? `, from ${d.vendor_ip}` : ''}{d.vendor_device ? `, ${d.vendor_device}` : ''}. Agreed to sign electronically.</span>}
        {d.owner_signed_at && <span>Market: {d.owner_signer_name}, {when(d.owner_signed_at)}{d.owner_ip ? `, from ${d.owner_ip}` : ''}{d.owner_device ? `, ${d.owner_device}` : ''}. Agreed to sign electronically.</span>}
        {d.status === 'void' && <span>Withdrawn {when(d.voided_at)}{d.void_reason ? `: ${d.void_reason}` : ''}.</span>}
      </div>
    </article>
  )
}
