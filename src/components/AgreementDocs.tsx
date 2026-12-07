import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { money, shortDate } from '../lib/util'
import { DOC_STATUS, FIELDS, STANDARD_TEMPLATE, STANDARD_TITLE, device, fill, renderAgreement, unfilled, type AgreementDoc, type FillData } from '../lib/agreementText'
import type { Agreement, VmVendor } from './VendorManagement'

type Template = { id: string; market_id: string; name: string; body: string; is_default: boolean; updated_at: string }
const dollars = (c: number) => money(c / 100)
const longDate = (d: string) => new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`

/** Document builder and e-signing for rental agreements (owner side). */
export default function AgreementDocs({ marketId, marketName, ags, vendors, sLabel, ok, fail }: {
  marketId: string; marketName: string; ags: Agreement[]; vendors: VmVendor[]; sLabel: Map<string, string>; ok: (t: string) => void; fail: (e: unknown) => void }) {
  const [templates, setTemplates] = useState<Template[]>([])
  const [docs, setDocs] = useState<AgreementDoc[]>([])
  const [address, setAddress] = useState('')
  const [prep, setPrep] = useState<Agreement | null>(null)
  const [signing, setSigning] = useState<AgreementDoc | null>(null)
  const [editing, setEditing] = useState<Template | 'new' | null>(null)
  const load = useCallback(async () => {
    const [t, d, m] = await Promise.all([
      supabase.from('vm_agreement_templates').select('*').eq('market_id', marketId).order('name'),
      supabase.from('vm_agreement_docs').select('*').eq('market_id', marketId).order('version', { ascending: false }),
      supabase.from('markets').select('street, city, state, zip').eq('id', marketId).maybeSingle(),
    ])
    setTemplates((t.data ?? []) as Template[]); setDocs((d.data ?? []) as AgreementDoc[])
    const a = m.data as { street?: string; city?: string; state?: string; zip?: string } | null
    setAddress([a?.street, a?.city, [a?.state, a?.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '))
  }, [marketId])
  useEffect(() => { void load() }, [load])
  const vend = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors])
  const latest = (agId: string) => docs.find((d) => d.agreement_id === agId && d.status !== 'void')
  const active = ags.filter((a) => a.status === 'active')
  const toCountersign = docs.filter((d) => d.status === 'vendor_signed')

  function dataFor(a: Agreement): FillData {
    const v = vend.get(a.vendor_id)
    return { market_name: marketName, market_address: address || '', vendor_name: v?.name ?? '', vendor_business: v?.business_name || v?.name || '',
      space: a.space_id ? sLabel.get(a.space_id) ?? '' : 'the space the Market assigns', start_date: longDate(a.start_on),
      end_date: a.end_on ? `through ${longDate(a.end_on)}` : 'month to month', rent: dollars(a.rent_cents), due_day: ordinal(a.billing_day),
      deposit: a.deposit_cents ? dollars(a.deposit_cents) : 'none', commission: `${Number(a.commission_pct)}%`,
      late_fee: a.late_fee_cents ? dollars(a.late_fee_cents) : 'none', terms: a.terms || 'None.', today: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) }
  }
  async function voidDoc(d: AgreementDoc) {
    const reason = prompt(`Withdraw version ${d.version} sent to ${vend.get(d.vendor_id)?.name}? They will no longer be able to sign it. Reason (optional):`, '')
    if (reason === null) return
    const { error } = await supabase.rpc('agreement_void', { p_doc_id: d.id, p_reason: reason })
    if (error) fail(error); else { ok('Version withdrawn.'); await load() }
  }

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0 }}>Signatures</h3>
          {toCountersign.length > 0 && <span className="pill coral">{toCountersign.length} waiting for your countersignature</span>}
        </div>
        <p className="small muted" style={{ margin: 0 }}>Prepare each vendor's agreement from a template, send it, and both of you sign online. Signed versions are locked and filed under Documents; a change means sending a new version.</p>
        {active.length === 0 ? <p className="muted" style={{ margin: 0 }}>Add a rental agreement below first.</p> : <div className="table-wrap"><table>
          <thead><tr><th>Vendor</th><th>Space</th><th>Document</th><th>Status</th><th></th></tr></thead>
          <tbody>{active.map((a) => {
            const d = latest(a.id); const st = d ? DOC_STATUS[d.status] : null
            return <tr key={a.id}>
              <td>{vend.get(a.vendor_id)?.name}</td><td className="small">{a.space_id ? sLabel.get(a.space_id) : '—'}</td>
              <td className="small">{d ? <>{d.title} · v{d.version}<div className="muted">sent {shortDate(d.sent_at)}{d.vendor_signed_at ? ` · vendor signed ${shortDate(d.vendor_signed_at)}` : ''}{d.owner_signed_at ? ` · countersigned ${shortDate(d.owner_signed_at)}` : ''}</div></> : 'Not sent yet'}</td>
              <td>{st ? <span className={`pill ${st.cls}`}>{st.label}</span> : <span className="pill grey">Not sent</span>}</td>
              <td><div className="row" style={{ gap: '.3rem' }}>
                {d?.status === 'vendor_signed' && <button onClick={() => { setSigning(d); setPrep(null) }}>Countersign</button>}
                {d && <Link className="btn ghost" to={`/agreement/${d.id}`}>View</Link>}
                <button className={d ? 'ghost' : 'secondary'} onClick={() => { setPrep(a); setSigning(null) }}>{d ? 'New version' : 'Prepare & send'}</button>
                {d && d.status !== 'signed' && <button className="ghost" onClick={() => voidDoc(d)}>Withdraw</button>}
              </div></td></tr>
          })}</tbody></table></div>}
      </div>
      {prep && <Builder key={prep.id} a={prep} vendorName={vend.get(prep.vendor_id)?.name ?? ''} data={dataFor(prep)} templates={templates}
        onDone={async (m) => { setPrep(null); ok(m); await load() }} onCancel={() => setPrep(null)} fail={fail} />}
      {signing && <Countersign key={signing.id} d={signing} vendorName={vend.get(signing.vendor_id)?.name ?? ''}
        onDone={async () => { setSigning(null); ok('Countersigned. The agreement is fully signed and filed under Documents.'); await load() }} onCancel={() => setSigning(null)} fail={fail} />}
      <Templates marketId={marketId} templates={templates} editing={editing} setEditing={setEditing} ok={ok} fail={fail} load={load} />
    </div>
  )
}

function Builder({ a, vendorName, data, templates, onDone, onCancel, fail }: { a: Agreement; vendorName: string; data: FillData; templates: Template[]
  onDone: (m: string) => Promise<void>; onCancel: () => void; fail: (e: unknown) => void }) {
  const first = templates.find((t) => t.is_default) ?? templates[0]
  const [tpl, setTpl] = useState(first?.id ?? 'standard')
  const source = (id: string) => (id === 'standard' ? { name: STANDARD_TITLE, body: STANDARD_TEMPLATE } : templates.find((t) => t.id === id) ?? { name: STANDARD_TITLE, body: STANDARD_TEMPLATE })
  const [title, setTitle] = useState(source(tpl).name)
  const [body, setBody] = useState(fill(source(tpl).body, data))
  const [view, setView] = useState<'edit' | 'preview'>('preview')
  const [busy, setBusy] = useState(false)
  const missing = unfilled(body)
  function pick(id: string) { setTpl(id); setTitle(source(id).name); setBody(fill(source(id).body, data)) }
  async function send() {
    if (!confirm(`Send "${title}" to ${vendorName} for signature? This exact text is locked once sent.`)) return
    setBusy(true)
    const { data: r, error } = await supabase.rpc('agreement_send', { p_agreement_id: a.id, p_title: title, p_body: body })
    setBusy(false)
    if (error) return fail(error)
    const res = r as { version: number; vendor_notified: boolean }
    await onDone(`Version ${res.version} sent to ${vendorName}.${res.vendor_notified ? ' They have a notice in their Treasure Route inbox.' : ' Their vendor record is not linked to a Storefront, so they cannot sign online yet: link it under Vendors.'}`)
  }
  return (
    <div className="card stack">
      <div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Prepare the agreement for {vendorName}</h3><button className="ghost" onClick={onCancel}>Close</button></div>
      <div className="form-grid">
        <label>Template<select value={tpl} onChange={(e) => pick(e.target.value)}>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.is_default ? ' (default)' : ''}</option>)}
          <option value="standard">Treasure Route standard agreement</option></select></label>
        <label>Document title<input maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Rent, dates, deposit, commission and the rest are filled in from this vendor's agreement. You can change this vendor's copy before sending; your template stays as it is.</p>
      <div className="tabs" style={{ margin: 0 }}>{(['preview', 'edit'] as const).map((k) => <button key={k} type="button" className={view === k ? 'on' : ''} onClick={() => setView(k)}>{k === 'preview' ? 'Preview' : 'Edit text'}</button>)}</div>
      {view === 'edit' ? <label>Agreement text<textarea rows={18} value={body} onChange={(e) => setBody(e.target.value)} style={{ fontFamily: 'ui-monospace, monospace', fontSize: '.85rem' }} />
        <span className="small muted"># title, ## heading, - bullet, **bold**. Leave a blank line between paragraphs.</span></label>
        : <div className="agreement-doc" dangerouslySetInnerHTML={{ __html: renderAgreement(body) }} />}
      {missing.length > 0 && <p className="small" style={{ margin: 0, color: 'var(--coral-dark)' }}>Fill in before sending: {missing.map((m) => FIELDS.find(([k]) => k === m)?.[1] ?? m).join(', ')}.</p>}
      <div className="row"><button disabled={busy || missing.length > 0 || !body.trim()} onClick={send}>{busy ? 'Sending…' : 'Send for signature'}</button></div>
    </div>
  )
}

function Countersign({ d, vendorName, onDone, onCancel, fail }: { d: AgreementDoc; vendorName: string; onDone: () => Promise<void>; onCancel: () => void; fail: (e: unknown) => void }) {
  const [name, setName] = useState('')
  const [agree, setAgree] = useState(false)
  async function sign(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.rpc('agreement_countersign', { p_doc_id: d.id, p_name: name, p_device: device() })
    if (error) fail(error); else await onDone()
  }
  return (
    <form className="card stack" onSubmit={sign}>
      <div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Countersign {d.title} v{d.version}</h3><button type="button" className="ghost" onClick={onCancel}>Close</button></div>
      <p className="small" style={{ margin: 0 }}>{vendorName} signed as <strong>{d.vendor_signer_name}</strong> on {d.vendor_signed_at && new Date(d.vendor_signed_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}.</p>
      <div className="agreement-doc" style={{ maxHeight: 320, overflow: 'auto' }} dangerouslySetInnerHTML={{ __html: renderAgreement(d.body) }} />
      <label className="inline"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I agree to sign this agreement electronically for the Market.</label>
      <label>Your full legal name<input required minLength={3} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
      <div className="row"><button type="submit" disabled={!agree || name.trim().length < 3}>Countersign</button></div>
    </form>
  )
}

function Templates({ marketId, templates, editing, setEditing, ok, fail, load }: { marketId: string; templates: Template[]; editing: Template | 'new' | null
  setEditing: (t: Template | 'new' | null) => void; ok: (t: string) => void; fail: (e: unknown) => void; load: () => Promise<void> }) {
  const cur = editing === 'new' ? null : editing
  const [f, setF] = useState({ name: '', body: '', is_default: false })
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (editing) setF(cur ? { name: cur.name, body: cur.body, is_default: cur.is_default } : { name: STANDARD_TITLE, body: STANDARD_TEMPLATE, is_default: templates.length === 0 }) }, [editing]) // eslint-disable-line react-hooks/exhaustive-deps
  function insert(k: string) {
    const el = ref.current; const tok = `{{${k}}}`
    if (!el) return setF({ ...f, body: f.body + tok })
    const s = el.selectionStart, e = el.selectionEnd
    setF({ ...f, body: f.body.slice(0, s) + tok + f.body.slice(e) })
    setTimeout(() => { el.focus(); el.setSelectionRange(s + tok.length, s + tok.length) }, 0)
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    if (f.is_default) await supabase.from('vm_agreement_templates').update({ is_default: false }).eq('market_id', marketId).neq('id', cur?.id ?? '00000000-0000-0000-0000-000000000000')
    const row = { market_id: marketId, name: f.name.trim(), body: f.body, is_default: f.is_default, updated_at: new Date().toISOString() }
    const { error } = cur ? await supabase.from('vm_agreement_templates').update(row).eq('id', cur.id) : await supabase.from('vm_agreement_templates').insert(row)
    if (error) return fail(error)
    ok('Template saved.'); setEditing(null); await load()
  }
  async function remove(t: Template) {
    if (!confirm(`Delete the template "${t.name}"? Agreements already sent are not affected.`)) return
    const { error } = await supabase.from('vm_agreement_templates').delete().eq('id', t.id)
    if (error) fail(error); else { ok('Template deleted.'); await load() }
  }
  return (
    <div className="card stack">
      <div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Agreement templates</h3>
        {!editing && <button className="secondary" onClick={() => setEditing('new')}>{templates.length ? 'New template' : 'Start from the standard template'}</button>}</div>
      {templates.length === 0 && !editing && <p className="small muted" style={{ margin: 0 }}>No templates yet. You can still send the Treasure Route standard agreement, or start a template from it and make it yours.</p>}
      {templates.length > 0 && !editing && <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>{templates.map((t) => <li key={t.id} className="row" style={{ gap: '.4rem' }}>
        <strong>{t.name}</strong>{t.is_default && <span className="pill grey">Default</span>}<span className="small muted">updated {shortDate(t.updated_at)}</span>
        <button className="ghost" onClick={() => setEditing(t)}>Edit</button><button className="ghost" onClick={() => remove(t)}>Delete</button></li>)}</ul>}
      {editing && <form className="stack" onSubmit={save}>
        <div className="form-grid"><label>Template name<input required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="inline" style={{ alignSelf: 'end' }}><input type="checkbox" checked={f.is_default} onChange={(e) => setF({ ...f, is_default: e.target.checked })} /> Use by default</label></div>
        <div className="small">Insert a fill-in field: <span className="row" style={{ display: 'inline-flex', gap: '.25rem', flexWrap: 'wrap' }}>{FIELDS.map(([k, l]) =>
          <button key={k} type="button" className="ghost" style={{ padding: '.15rem .45rem', fontSize: '.8rem' }} onClick={() => insert(k)}>{l}</button>)}</span></div>
        <label>Template text<textarea ref={ref} rows={20} required maxLength={60000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} style={{ fontFamily: 'ui-monospace, monospace', fontSize: '.85rem' }} /></label>
        <details><summary className="small">Preview</summary><div className="agreement-doc" dangerouslySetInnerHTML={{ __html: renderAgreement(f.body) }} /></details>
        <p className="small muted" style={{ margin: 0 }}>Fields in double braces, like {'{{rent}}'}, fill in from each vendor's agreement when you prepare it.</p>
        <div className="row"><button type="submit">Save template</button><button type="button" className="ghost" onClick={() => setEditing(null)}>Cancel</button></div>
      </form>}
    </div>
  )
}
