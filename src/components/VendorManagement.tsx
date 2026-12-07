import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { errText, supabase, type Storefront } from '../lib/supabase'
import { money, shortDate } from '../lib/util'
import { csv } from './OwnerTools'
import { Msg } from './ui'
import AgreementDocs from './AgreementDocs'

// Vendor management v1 for a Market (the tenant). Every query is limited by the database to this Market,
// and only works when the Market is provisioned for vendor management.

export type VmVendor = { id: string; market_id: string; name: string; business_name: string | null; email: string | null; phone: string | null
  storefront_id: string | null; status: 'applicant' | 'waitlist' | 'active' | 'former'; vendor_code?: string | null; categories: string | null; waitlist_since: string | null; notes: string | null }
type Space = { id: string; label: string; kind: string; size: string | null; monthly_rate_cents: number; status: 'available' | 'held' | 'inactive'; notes: string | null }
export type Agreement = { id: string; vendor_id: string; space_id: string | null; start_on: string; end_on: string | null; rent_cents: number; billing_day: number
  deposit_cents: number; commission_pct: number; late_fee_cents: number; status: 'active' | 'ended'; terms: string | null }
export type Entry = { id: string; vendor_id: string; agreement_id: string | null; entry_on: string; kind: string; amount_cents: number; method: string | null; period: string | null; memo: string | null }
/** Sales rung up at the counter that have not been settled with the vendor yet. */
export type Pending = { vendor_id: string; lines: number; gross_cents: number; commission_pct: number; commission_cents: number; net_cents: number; last_sale: string | null }
export async function loadPending(marketId: string) {
  const { data } = await supabase.rpc('vm_pending_sales', { p_market_id: marketId })
  return new Map(((data ?? []) as Pending[]).map((p) => [p.vendor_id, p]))
}
export type Doc = { id: string; vendor_id: string; kind: string; reference: string | null; expires_on: string | null; notes: string | null }

const dollars = (c: number) => money(c / 100)
const cents = (s: string) => Math.round(Number(s || 0) * 100)
const today = () => new Date().toISOString().slice(0, 10)
const thisMonth = () => new Date().toISOString().slice(0, 7)
export const KIND_LABEL: Record<string, string> = { rent: 'Rent', late_fee: 'Late fee', other_charge: 'Charge', utility: 'Utilities', payment: 'Payment', credit: 'Credit', sales_credit: 'Sales (your share)', payout: 'Payout to vendor' }
/** Money the vendor owes goes up with charges and payouts, down with payments, credits and their share of sales. */
export const REDUCES = ['payment', 'credit', 'sales_credit']
export const DOC_LABEL: Record<string, string> = { sales_tax_permit: 'Sales tax permit', insurance: 'Insurance certificate', business_license: 'Business license', id: 'Photo ID', agreement: 'Signed agreement', other: 'Other' }
const STATUS_LABEL: Record<string, string> = { applicant: 'Applicant', waitlist: 'Waitlist', active: 'Active', former: 'Former' }
export function docState(d: Doc) {
  if (!d.expires_on) return { label: 'No expiry', cls: 'grey' }
  const days = (Date.parse(d.expires_on) - Date.now()) / 864e5
  if (days < 0) return { label: 'Expired', cls: 'coral' }
  if (days <= 30) return { label: 'Expires soon', cls: 'coral' }
  return { label: 'Current', cls: 'grey' }
}

export default function VendorManagement({ marketId, marketName, tab, booths }: { marketId: string; marketName: string; tab: string; booths: Storefront[] }) {
  const [vendors, setVendors] = useState<VmVendor[]>([])
  const [spaces, setSpaces] = useState<Space[]>([])
  const [ags, setAgs] = useState<Agreement[]>([])
  const [ledger, setLedger] = useState<Entry[]>([])
  const [docs, setDocs] = useState<Doc[]>([])
  const [pending, setPending] = useState<Map<string, Pending>>(new Map())
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }

  const load = useCallback(async () => {
    const [v, s, a, l, d, p] = await Promise.all([
      supabase.from('vm_vendors').select('*').eq('market_id', marketId).order('name'),
      supabase.from('vm_spaces').select('*').eq('market_id', marketId).order('label'),
      supabase.from('vm_agreements').select('*').eq('market_id', marketId).order('start_on', { ascending: false }),
      supabase.from('vm_ledger').select('*').eq('market_id', marketId).order('entry_on', { ascending: false }).order('created_at', { ascending: false }).limit(1000),
      supabase.from('vm_documents').select('*').eq('market_id', marketId).order('expires_on', { nullsFirst: false }),
      loadPending(marketId),
    ])
    const e = v.error ?? s.error ?? a.error ?? l.error ?? d.error
    if (e) fail(e)
    setVendors((v.data ?? []) as VmVendor[]); setSpaces((s.data ?? []) as Space[]); setAgs((a.data ?? []) as Agreement[])
    setLedger((l.data ?? []) as Entry[]); setDocs((d.data ?? []) as Doc[]); setPending(p)
  }, [marketId])
  useEffect(() => { void load() }, [load])
  useEffect(() => { setMsg(null); setErr(null) }, [tab])

  const vName = useMemo(() => new Map(vendors.map((v) => [v.id, v.business_name ? `${v.name} (${v.business_name})` : v.name])), [vendors])
  const sLabel = useMemo(() => new Map(spaces.map((s) => [s.id, s.label])), [spaces])
  const activeAg = ags.filter((a) => a.status === 'active')
  const occupied = new Set(activeAg.map((a) => a.space_id).filter(Boolean))
  const balance = useMemo(() => {
    const b = new Map<string, number>()
    for (const e of ledger) b.set(e.vendor_id, (b.get(e.vendor_id) ?? 0) + (REDUCES.includes(e.kind) ? -e.amount_cents : e.amount_cents))
    return b
  }, [ledger])
  const docAlerts = docs.filter((d) => ['Expired', 'Expires soon'].includes(docState(d).label))

  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}><span className="pill grey">Pilot</span> Vendor management for {marketName}: vendors and waitlist, spaces, rental agreements, rent and documents. Only you and Treasure Route admins can see this; each vendor sees only their own agreement, rent and documents.</p>
      <Msg text={msg} /><Msg text={err} kind="error" />
      {tab === 'vm_vendors' && <Vendors {...{ marketId, vendors, booths, balance, pending, docs, ok, fail, load, vName }} />}
      {tab === 'vm_spaces' && <Spaces {...{ marketId, spaces, occupied, activeAg, vName, ok, fail, load }} />}
      {tab === 'vm_agreements' && <><AgreementDocs {...{ marketId, marketName, ags, vendors, sLabel, ok, fail }} /><Agreements {...{ marketId, vendors, spaces, ags, occupied, vName, sLabel, ok, fail, load }} /></>}
      {tab === 'vm_rent' && <Rent {...{ marketId, marketName, vendors, activeAg, ledger, balance, pending, vName, ok, fail, load }} />}
      {tab === 'vm_docs' && <Documents {...{ marketId, vendors, docs, docAlerts, vName, ok, fail, load }} />}
    </div>
  )
}

type Common = { marketId: string; ok: (t: string) => void; fail: (e: unknown) => void; load: () => Promise<void>; vName: Map<string, string> }

function Vendors({ marketId, vendors, booths, balance, pending, docs, ok, fail, load }: Common & { vendors: VmVendor[]; booths: Storefront[]; balance: Map<string, number>; pending: Map<string, Pending>; docs: Doc[] }) {
  const blank = { name: '', business_name: '', email: '', phone: '', status: 'active', categories: '', storefront_id: '', notes: '' }
  const [f, setF] = useState(blank)
  const [editing, setEditing] = useState<string | null>(null)
  const [show, setShow] = useState<'current' | 'waitlist' | 'former' | 'all'>('current')
  const linked = new Set(vendors.map((v) => v.storefront_id).filter(Boolean))
  const list = vendors.filter((v) => show === 'all' || (show === 'current' ? ['active', 'applicant'].includes(v.status) : v.status === show))
    .sort((a, b) => show === 'waitlist' ? (a.waitlist_since ?? '').localeCompare(b.waitlist_since ?? '') : a.name.localeCompare(b.name))

  async function save(e: FormEvent) {
    e.preventDefault()
    const old = vendors.find((v) => v.id === editing)
    const row = { market_id: marketId, name: f.name.trim(), business_name: f.business_name || null, email: f.email || null, phone: f.phone || null,
      status: f.status, categories: f.categories || null, storefront_id: f.storefront_id || null, notes: f.notes || null, updated_at: new Date().toISOString(),
      waitlist_since: f.status === 'waitlist' ? (old?.status === 'waitlist' ? old.waitlist_since : today()) : null }
    const { error } = editing ? await supabase.from('vm_vendors').update(row).eq('id', editing) : await supabase.from('vm_vendors').insert(row)
    if (error) return fail(error)
    ok(editing ? 'Vendor updated.' : 'Vendor added.'); setF(blank); setEditing(null); await load()
  }
  function edit(v: VmVendor) {
    setEditing(v.id)
    setF({ name: v.name, business_name: v.business_name ?? '', email: v.email ?? '', phone: v.phone ?? '', status: v.status, categories: v.categories ?? '', storefront_id: v.storefront_id ?? '', notes: v.notes ?? '' })
  }
  async function boothCode(v: VmVendor) {
    const booth = prompt(`Booth number for ${v.name}? Their tag code becomes the booth number plus -1 (or -2 for a second vendor sharing the booth), e.g. 12-1.`, '')
    if (!booth) return
    const { data, error } = await supabase.rpc('vm_assign_booth_code', { p_vendor_id: v.id, p_booth: booth })
    if (error) return fail(error)
    ok(`${v.name}'s tag code is now ${data}. New tags print as ${data}-0001 and up; tags already printed keep their numbers and still credit ${v.name}.`); await load()
  }
  async function importBooths() {
    const add = booths.filter((b) => b.status === 'active' && !linked.has(b.id)).map((b) => ({ market_id: marketId, name: b.name, storefront_id: b.id, status: 'active' }))
    if (!add.length) return ok('Every Treasure Route Storefront at your Market is already in your vendor list.')
    const { error } = await supabase.from('vm_vendors').insert(add)
    if (error) fail(error); else { ok(`Added ${add.length} vendor${add.length > 1 ? 's' : ''} from your Treasure Route Storefronts.`); await load() }
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="tabs" style={{ margin: 0, border: 0 }}>
          {(['current', 'waitlist', 'former', 'all'] as const).map((k) => <button key={k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>
            {k === 'current' ? 'Current' : k === 'waitlist' ? `Waitlist (${vendors.filter((v) => v.status === 'waitlist').length})` : k === 'former' ? 'Former' : 'All'}</button>)}
        </div>
        <button className="secondary" onClick={importBooths}>Add my Treasure Route Storefronts</button>
      </div>
      {list.length === 0 ? <p className="muted">No vendors here yet.</p> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Vendor</th><th>Tag code</th><th>Status</th><th>Contact</th><th>On Treasure Route</th><th>Balance</th><th>Sales to settle</th><th>Documents</th><th></th></tr></thead>
          <tbody>{list.map((v) => {
            const bal = balance.get(v.id) ?? 0, pend = pending.get(v.id), vd = docs.filter((d) => d.vendor_id === v.id)
            return <tr key={v.id}>
              <td><strong>{v.name}</strong>{v.business_name && <div className="small muted">{v.business_name}</div>}{v.categories && <div className="small muted">{v.categories}</div>}</td>
              <td className="small">{v.vendor_code ? <code>{v.vendor_code}</code> : '—'}{v.status !== 'former' && <div><button className="linklike small" onClick={() => boothCode(v)}>Use booth number</button></div>}</td>
              <td><span className="pill grey">{STATUS_LABEL[v.status]}</span>{v.status === 'waitlist' && v.waitlist_since && <div className="small muted">since {shortDate(v.waitlist_since + 'T12:00')}</div>}</td>
              <td className="small">{v.email}{v.phone && <div>{v.phone}</div>}</td>
              <td className="small">{v.storefront_id ? `✓ ${booths.find((b) => b.id === v.storefront_id)?.name ?? 'Linked'}` : '—'}</td>
              <td style={{ color: bal > 0 ? 'var(--coral-dark)' : undefined }}>{bal ? dollars(bal) : '$0'}</td>
              <td className="small">{pend ? <><strong>{dollars(pend.net_cents)}</strong> net<div className="muted">{pend.lines} sold · {dollars(pend.gross_cents)} less {pend.commission_pct}%</div></> : '—'}</td>
              <td className="small">{vd.length ? `${vd.length} on file` : '—'}</td>
              <td><button className="ghost" onClick={() => edit(v)}>Edit</button></td>
            </tr>
          })}</tbody>
        </table></div>
      )}
      <form className="card stack" onSubmit={save}>
        <h3 style={{ margin: 0 }}>{editing ? 'Edit vendor' : 'Add a vendor or applicant'}</h3>
        <div className="form-grid">
          <label>Name<input required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label>Business name<input maxLength={120} value={f.business_name} onChange={(e) => setF({ ...f, business_name: e.target.value })} /></label>
          <label>Email<input type="email" maxLength={160} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
          <label>Phone<input maxLength={40} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
          <label>Status<select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{Object.entries(STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>What they sell<input maxLength={200} value={f.categories} onChange={(e) => setF({ ...f, categories: e.target.value })} placeholder="e.g. vintage toys, records" /></label>
          <label>Their Treasure Route Storefront<select value={f.storefront_id} onChange={(e) => setF({ ...f, storefront_id: e.target.value })}>
            <option value="">None</option>
            {booths.filter((b) => b.id === f.storefront_id || !linked.has(b.id)).map((b) => <option key={b.id} value={b.id}>{b.name} (Booth {b.booth_number})</option>)}
          </select></label>
        </div>
        <label>Private notes (only you see these)<textarea maxLength={2000} rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
        <p className="small muted" style={{ margin: 0 }}>Linking their Storefront lets the vendor see their own agreement, rent and documents in their Treasure Route dashboard.</p>
        <div className="row"><button type="submit">{editing ? 'Save vendor' : 'Add vendor'}</button>{editing && <button type="button" className="ghost" onClick={() => { setEditing(null); setF(blank) }}>Cancel</button>}</div>
      </form>
    </div>
  )
}

function Spaces({ marketId, spaces, occupied, activeAg, vName, ok, fail, load }: Common & { spaces: Space[]; occupied: Set<string | null>; activeAg: Agreement[] }) {
  const blank = { label: '', kind: 'booth', size: '', rate: '', status: 'available', notes: '' }
  const [f, setF] = useState(blank)
  const [editing, setEditing] = useState<string | null>(null)
  async function save(e: FormEvent) {
    e.preventDefault()
    const row = { market_id: marketId, label: f.label.trim(), kind: f.kind, size: f.size || null, monthly_rate_cents: cents(f.rate), status: f.status, notes: f.notes || null }
    const { error } = editing ? await supabase.from('vm_spaces').update(row).eq('id', editing) : await supabase.from('vm_spaces').insert(row)
    if (error) return fail(error)
    ok(editing ? 'Space updated.' : 'Space added.'); setF(blank); setEditing(null); await load()
  }
  const open = spaces.filter((s) => s.status === 'available' && !occupied.has(s.id))
  const rented = spaces.filter((s) => occupied.has(s.id))
  const rentRoll = activeAg.reduce((t, a) => t + a.rent_cents, 0)
  return (
    <div className="stack">
      <div className="grid">
        {[['Spaces', spaces.filter((s) => s.status !== 'inactive').length], ['Rented', rented.length], ['Open', open.length], ['Monthly rent roll', dollars(rentRoll)]].map(([l, v]) =>
          <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--teal)' }}>{v}</div></div>)}
      </div>
      {spaces.length > 0 && <div className="table-wrap"><table>
        <thead><tr><th>Space</th><th>Type</th><th>Size</th><th>List rate</th><th>Status</th><th></th></tr></thead>
        <tbody>{spaces.map((s) => {
          const a = activeAg.find((x) => x.space_id === s.id)
          return <tr key={s.id}><td><strong>{s.label}</strong>{s.notes && <div className="small muted">{s.notes}</div>}</td><td className="small">{s.kind}</td><td className="small">{s.size ?? '—'}</td>
            <td>{dollars(s.monthly_rate_cents)}/mo</td>
            <td>{a ? <span className="pill coral">Rented: {vName.get(a.vendor_id)}</span> : <span className="pill grey">{s.status === 'available' ? 'Open' : s.status === 'held' ? 'Held' : 'Inactive'}</span>}</td>
            <td><button className="ghost" onClick={() => { setEditing(s.id); setF({ label: s.label, kind: s.kind, size: s.size ?? '', rate: String(s.monthly_rate_cents / 100), status: s.status, notes: s.notes ?? '' }) }}>Edit</button></td></tr>
        })}</tbody></table></div>}
      <form className="card stack" onSubmit={save}>
        <h3 style={{ margin: 0 }}>{editing ? 'Edit space' : 'Add a space'}</h3>
        <div className="form-grid">
          <label>Space number or name<input required maxLength={40} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="e.g. B-12" /></label>
          <label>Type<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{['booth', 'case', 'shelf', 'wall', 'outdoor', 'other'].map((k) => <option key={k}>{k}</option>)}</select></label>
          <label>Size<input maxLength={40} value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} placeholder="e.g. 10x10" /></label>
          <label>Monthly rate ($)<input type="number" min={0} step="0.01" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></label>
          <label>Status<select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="available">Open</option><option value="held">Held</option><option value="inactive">Inactive</option></select></label>
        </div>
        <label>Notes<input maxLength={500} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. corner, near entrance, has outlet" /></label>
        <div className="row"><button type="submit">{editing ? 'Save space' : 'Add space'}</button>{editing && <button type="button" className="ghost" onClick={() => { setEditing(null); setF(blank) }}>Cancel</button>}</div>
      </form>
    </div>
  )
}

function Agreements({ marketId, vendors, spaces, ags, occupied, vName, sLabel, ok, fail, load }: Common & { vendors: VmVendor[]; spaces: Space[]; ags: Agreement[]; occupied: Set<string | null>; sLabel: Map<string, string> }) {
  const [defPct, setDefPct] = useState<number | null>(null)
  useEffect(() => { supabase.from('vm_settings').select('default_commission_pct').eq('market_id', marketId).maybeSingle().then(({ data }) => setDefPct(Number(data?.default_commission_pct ?? 0))) }, [marketId])
  const blank = { vendor: '', space: '', start: today(), end: '', rent: '', day: 1, deposit: '', commission: defPct != null ? String(defPct) : '', late: '', terms: '' }
  const [f, setF] = useState(blank)
  useEffect(() => { if (defPct != null) setF((x) => (x.commission === '' ? { ...x, commission: String(defPct) } : x)) }, [defPct])
  const [showEnded, setShowEnded] = useState(false)
  const [useBooth, setUseBooth] = useState(true)
  const free = spaces.filter((s) => s.status !== 'inactive' && !occupied.has(s.id))
  async function save(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('vm_agreements').insert({ market_id: marketId, vendor_id: f.vendor, space_id: f.space || null, start_on: f.start, end_on: f.end || null,
      rent_cents: cents(f.rent), billing_day: f.day, deposit_cents: cents(f.deposit), commission_pct: Number(f.commission || 0), late_fee_cents: cents(f.late), terms: f.terms || null })
    if (error) return fail(error)
    await supabase.from('vm_vendors').update({ status: 'active', waitlist_since: null }).eq('id', f.vendor).in('status', ['applicant', 'waitlist'])
    let codeNote = ''
    const sp = spaces.find((x) => x.id === f.space)
    if (useBooth && sp) {
      const { data: code, error: ce } = await supabase.rpc('vm_assign_booth_code', { p_vendor_id: f.vendor, p_booth: sp.label })
      codeNote = ce ? ` Tag code not changed: ${errText(ce)}` : ` Their tag code is ${code}.`
    }
    ok(`Agreement added.${codeNote} Prepare & send it for signature above, and post its rent from Rent & ledger.`); setF(blank); await load()
  }
  async function end(a: Agreement) {
    const on = prompt('End date (YYYY-MM-DD). The space opens up for a new vendor.', today())
    if (!on) return
    const { error } = await supabase.from('vm_agreements').update({ status: 'ended', end_on: on }).eq('id', a.id)
    if (error) fail(error); else { ok('Agreement ended.'); await load() }
  }
  const shown = ags.filter((a) => showEnded || a.status === 'active')
  return (
    <div className="stack">
      <label className="inline"><input type="checkbox" checked={showEnded} onChange={(e) => setShowEnded(e.target.checked)} /> Show ended agreements</label>
      {shown.length === 0 ? <p className="muted">No agreements yet.</p> : <div className="table-wrap"><table>
        <thead><tr><th>Vendor</th><th>Space</th><th>Term</th><th>Rent</th><th>Deposit</th><th>Commission</th><th></th></tr></thead>
        <tbody>{shown.map((a) => <tr key={a.id}>
          <td>{vName.get(a.vendor_id)}</td><td>{a.space_id ? sLabel.get(a.space_id) : '—'}</td>
          <td className="small">{shortDate(a.start_on + 'T12:00')} to {a.end_on ? shortDate(a.end_on + 'T12:00') : 'month to month'}{a.status === 'ended' && <div><span className="pill grey">Ended</span></div>}</td>
          <td>{dollars(a.rent_cents)}/mo<div className="small muted">due day {a.billing_day}{a.late_fee_cents ? ` · late fee ${dollars(a.late_fee_cents)}` : ''}</div></td>
          <td>{a.deposit_cents ? dollars(a.deposit_cents) : '—'}</td><td>{a.commission_pct ? `${a.commission_pct}%` : '—'}</td>
          <td>{a.status === 'active' && <button className="ghost" onClick={() => end(a)}>End</button>}</td></tr>)}</tbody></table></div>}
      <form className="card stack" onSubmit={save}>
        <h3 style={{ margin: 0 }}>New rental agreement</h3>
        <div className="form-grid">
          <label>Vendor<select required value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })}><option value="">Choose…</option>
            {vendors.filter((v) => v.status !== 'former').map((v) => <option key={v.id} value={v.id}>{v.name}{v.status !== 'active' ? ` (${STATUS_LABEL[v.status]})` : ''}</option>)}</select></label>
          <label>Space<select value={f.space} onChange={(e) => { const s = spaces.find((x) => x.id === e.target.value); setF({ ...f, space: e.target.value, rent: s && !f.rent ? String(s.monthly_rate_cents / 100) : f.rent }) }}>
            <option value="">No specific space</option>{free.map((s) => <option key={s.id} value={s.id}>{s.label} ({dollars(s.monthly_rate_cents)}/mo)</option>)}</select></label>
          <label>Starts<input type="date" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
          <label>Ends (blank = month to month)<input type="date" value={f.end} min={f.start} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
          <label>Monthly rent ($)<input type="number" required min={0} step="0.01" value={f.rent} onChange={(e) => setF({ ...f, rent: e.target.value })} /></label>
          <label>Rent due day of month<input type="number" min={1} max={28} value={f.day} onChange={(e) => setF({ ...f, day: Number(e.target.value) })} /></label>
          <label>Deposit ($)<input type="number" min={0} step="0.01" value={f.deposit} onChange={(e) => setF({ ...f, deposit: e.target.value })} /></label>
          <label>Commission on sales (%)<input type="number" min={0} max={100} step="0.5" required value={f.commission} onChange={(e) => setF({ ...f, commission: e.target.value })} />
            <span className="small muted">This vendor's rate. Starts at your default{defPct != null ? ` (${defPct}%)` : ''}; change it for this vendor if you agreed on a different rate.</span></label>
          <label>Late fee ($)<input type="number" min={0} step="0.01" value={f.late} onChange={(e) => setF({ ...f, late: e.target.value })} /></label>
        </div>
        {f.space && <label className="inline"><input type="checkbox" checked={useBooth} onChange={(e) => setUseBooth(e.target.checked)} /> Use the booth number as this vendor's tag code (for example {spaces.find((x) => x.id === f.space)?.label.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}-1; a second vendor sharing the booth gets -2)</label>}
        <label>Terms (shown to the vendor)<textarea rows={3} maxLength={4000} value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} placeholder="e.g. 30 days' notice to leave; booth must be staffed or stocked; no food sales" /></label>
        <button type="submit">Add agreement</button>
      </form>
    </div>
  )
}

function Rent({ marketId, marketName, vendors, activeAg, ledger, balance, pending, vName, ok, fail, load }: Common & { marketName: string; vendors: VmVendor[]; activeAg: Agreement[]; ledger: Entry[]; balance: Map<string, number>; pending: Map<string, Pending> }) {
  const [period, setPeriod] = useState(thisMonth())
  const [f, setF] = useState({ vendor: '', kind: 'payment', amount: '', method: 'cash', on: today(), memo: '' })
  const [only, setOnly] = useState('')
  async function post() {
    const { data, error } = await supabase.rpc('vm_post_rent', { p_market_id: marketId, p_period: period })
    if (error) return fail(error)
    ok(data ? `Posted ${data} rent charge${data === 1 ? '' : 's'} for ${period}.` : `Rent for ${period} was already posted for every active agreement.`); await load()
  }
  async function add(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('vm_ledger').insert({ market_id: marketId, vendor_id: f.vendor, kind: f.kind, amount_cents: cents(f.amount),
      method: f.kind === 'payment' ? f.method : null, entry_on: f.on, memo: f.memo || null })
    if (error) return fail(error)
    ok(`${KIND_LABEL[f.kind]} recorded.`); setF({ ...f, amount: '', memo: '' }); await load()
  }
  const owing = vendors.map((v) => ({ v, b: balance.get(v.id) ?? 0, p: pending.get(v.id) })).filter((x) => x.b !== 0 || x.p).sort((a, b) => b.b - a.b)
  const unsettled = [...pending.values()].reduce((t, p) => t + p.net_cents, 0)
  const shown = ledger.filter((e) => !only || e.vendor_id === only)
  const outstanding = owing.reduce((t, x) => t + Math.max(0, x.b), 0)
  const collected = ledger.filter((e) => e.kind === 'payment' && e.entry_on.startsWith(thisMonth())).reduce((t, e) => t + e.amount_cents, 0)
  return (
    <div className="stack">
      <div className="grid">
        {[['Owed to you now', dollars(outstanding)], ['Collected this month', dollars(collected)], ['Vendor sales to settle', dollars(unsettled)], ['Active agreements', activeAg.length]].map(([l, v]) =>
          <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--teal)' }}>{v}</div></div>)}
      </div>
      <div className="card row" style={{ alignItems: 'flex-end' }}>
        <label>Month<input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} /></label>
        <button onClick={post}>Post rent for this month</button>
        <span className="small muted" style={{ flex: '1 1 240px' }}>Adds one rent charge per active agreement, dated on its due day. Safe to press twice: a month is never charged twice.</span>
      </div>
      {owing.length > 0 && <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Balances</h3><table>
        <thead><tr><th>Vendor</th><th>Balance</th><th>Sales since last settlement</th><th>After settling</th><th></th></tr></thead>
        <tbody>{owing.map(({ v, b, p }) => { const after = b - (p?.net_cents ?? 0); return <tr key={v.id}><td>{vName.get(v.id)}</td>
          <td style={{ color: b > 0 ? 'var(--coral-dark)' : b < 0 ? 'var(--teal)' : undefined }}>{b > 0 ? dollars(b) : b < 0 ? `You owe them ${dollars(-b)}` : '$0'}</td>
          <td className="small">{p ? <><strong>{dollars(p.net_cents)}</strong> to them<div className="muted">{p.lines} sold · {dollars(p.gross_cents)} less {dollars(p.commission_cents)} commission ({p.commission_pct}%)</div></> : '—'}</td>
          <td className="small" style={{ color: after > 0 ? 'var(--coral-dark)' : 'var(--teal)' }}>{p ? (after > 0 ? `They owe ${dollars(after)}` : after < 0 ? `You owe them ${dollars(-after)}` : 'Even') : ''}</td>
          <td>{b !== 0 && <button className="ghost" onClick={() => setF({ ...f, vendor: v.id, kind: b > 0 ? 'payment' : 'payout', amount: String(Math.abs(b) / 100) })}>{b > 0 ? 'Record payment' : 'Record payout'}</button>}</td></tr> })}</tbody></table>
        {pending.size > 0 && <p className="small muted" style={{ margin: '.5rem 0 0' }}>Sales move into the balance when you run a settlement in Sales &amp; Inventory → Vendor settlements. Until then they show here so you can see what each vendor has coming.</p>}</div>}
      <form className="card stack" onSubmit={add}>
        <h3 style={{ margin: 0 }}>Record a payment or charge</h3>
        <div className="form-grid">
          <label>Vendor<select required value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })}><option value="">Choose…</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
          <label>Type<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{['payment', 'payout', 'late_fee', 'other_charge', 'credit'].map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></label>
          <label>Amount ($)<input type="number" required min={0.01} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
          {f.kind === 'payment' && <label>Paid by<select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{['cash', 'check', 'card', 'transfer', 'other'].map((k) => <option key={k}>{k}</option>)}</select></label>}
          <label>Date<input type="date" required value={f.on} onChange={(e) => setF({ ...f, on: e.target.value })} /></label>
          <label>Memo<input maxLength={300} value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} placeholder="e.g. check #1042" /></label>
        </div>
        <button type="submit">Save</button>
      </form>
      <div className="card table-wrap">
        <div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Ledger</h3>
          <div className="row"><select aria-label="Filter by vendor" value={only} onChange={(e) => setOnly(e.target.value)}><option value="">All vendors</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
            <button className="secondary" onClick={() => csv(`${marketName} vendor ledger.csv`, [['Date', 'Vendor', 'Type', 'Amount', 'Method', 'Memo'], ...shown.map((e) => [e.entry_on, vName.get(e.vendor_id) ?? '', KIND_LABEL[e.kind], ((REDUCES.includes(e.kind) ? -1 : 1) * e.amount_cents / 100).toFixed(2), e.method ?? '', e.memo ?? ''])])}>Download CSV</button></div></div>
        {shown.length === 0 ? <p className="muted">No entries yet.</p> : <table>
          <thead><tr><th>Date</th><th>Vendor</th><th>Type</th><th>Amount</th><th>Memo</th></tr></thead>
          <tbody>{shown.slice(0, 200).map((e) => <tr key={e.id}><td className="small">{shortDate(e.entry_on + 'T12:00')}</td><td>{vName.get(e.vendor_id)}</td><td className="small">{KIND_LABEL[e.kind]}{e.method ? ` · ${e.method}` : ''}</td>
            <td style={{ color: REDUCES.includes(e.kind) ? 'var(--teal)' : undefined }}>{REDUCES.includes(e.kind) ? '−' : ''}{dollars(e.amount_cents)}</td><td className="small">{e.memo}</td></tr>)}</tbody></table>}
      </div>
    </div>
  )
}

function Documents({ marketId, vendors, docs, docAlerts, vName, ok, fail, load }: Common & { vendors: VmVendor[]; docs: Doc[]; docAlerts: Doc[] }) {
  const [f, setF] = useState({ vendor: '', kind: 'sales_tax_permit', reference: '', expires: '', notes: '' })
  async function add(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('vm_documents').insert({ market_id: marketId, vendor_id: f.vendor, kind: f.kind, reference: f.reference || null, expires_on: f.expires || null, notes: f.notes || null })
    if (error) return fail(error)
    ok('Document recorded.'); setF({ ...f, reference: '', expires: '', notes: '' }); await load()
  }
  async function remove(d: Doc) {
    if (!confirm(`Remove this ${DOC_LABEL[d.kind].toLowerCase()} record for ${vName.get(d.vendor_id)}?`)) return
    const { error } = await supabase.from('vm_documents').delete().eq('id', d.id)
    if (error) fail(error); else await load()
  }
  const active = vendors.filter((v) => v.status === 'active')
  const missingPermit = active.filter((v) => !docs.some((d) => d.vendor_id === v.id && d.kind === 'sales_tax_permit'))
  return (
    <div className="stack">
      {docAlerts.length > 0 && <Msg kind="warn" text={`${docAlerts.length} document${docAlerts.length > 1 ? 's are' : ' is'} expired or expiring within 30 days.`} />}
      {missingPermit.length > 0 && <p className="small muted" style={{ margin: 0 }}>No sales tax permit on file for: {missingPermit.map((v) => v.name).join(', ')}.</p>}
      {docs.length === 0 ? <p className="muted">No documents recorded yet.</p> : <div className="table-wrap"><table>
        <thead><tr><th>Vendor</th><th>Document</th><th>Number</th><th>Expires</th><th>Status</th><th></th></tr></thead>
        <tbody>{docs.map((d) => { const st = docState(d); return <tr key={d.id}><td>{vName.get(d.vendor_id)}</td><td>{DOC_LABEL[d.kind]}{d.notes && <div className="small muted">{d.notes}</div>}</td>
          <td className="small">{d.reference ?? '—'}</td><td className="small">{d.expires_on ? shortDate(d.expires_on + 'T12:00') : '—'}</td><td><span className={`pill ${st.cls}`}>{st.label}</span></td>
          <td><button className="ghost" onClick={() => remove(d)}>Remove</button></td></tr> })}</tbody></table></div>}
      <form className="card stack" onSubmit={add}>
        <h3 style={{ margin: 0 }}>Record a document</h3>
        <div className="form-grid">
          <label>Vendor<select required value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })}><option value="">Choose…</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
          <label>Document<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(DOC_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Number or policy<input maxLength={120} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></label>
          <label>Expires<input type="date" value={f.expires} onChange={(e) => setF({ ...f, expires: e.target.value })} /></label>
        </div>
        <label>Notes<input maxLength={500} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. copy in the office binder" /></label>
        <p className="small muted" style={{ margin: 0 }}>Record the details here and keep the paper or scan in your files. File uploads come in a later version.</p>
        <button type="submit">Save document</button>
      </form>
    </div>
  )
}
