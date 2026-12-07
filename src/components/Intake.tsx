import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { atLeast, type Level } from '../lib/features'
import { money, shortDate } from '../lib/util'
import { Msg } from './ui'
import { priceSummary, type PriceResult } from './PricingGuide'

type Lot = { id: string; market_id: string; lot_number: string; source: string; seller_name: string; seller_phone: string | null; seller_email: string | null; seller_address: string | null
  id_checked: boolean; id_type: string | null; status: string; consign_seller_pct: number; pickup_on: string | null; notes: string | null; created_at: string
  vm_intake_items: LItem[]; vm_intake_payments: { amount_cents: number; method: string; check_number: string | null; paid_at: string }[] }
type LItem = { id: string; description: string; category: string | null; qty: number; condition: string | null; est_low_cents: number | null; est_high_cents: number | null
  deal: 'buy' | 'consign' | 'decline'; offer_cents: number; price_cents: number | null; item_id: string | null }
type Result = { lot_id: string; paid_cents: number; sold_cents: number; sold_house_cents: number; on_floor_cents: number; items_left: number }
const dollars = (c: number | null | undefined) => (c == null ? '' : money(c / 100))
const cents = (s: string) => (s === '' ? null : Math.round(Number(s) * 100))
const SOURCE: Record<string, string> = { estate: 'Estate', walk_in: 'Walk-in seller', pickup: 'Pickup / cleanout', auction: 'Auction buy', other: 'Other' }
const STATUS: Record<string, string> = { open: 'Open', offered: 'Offer made', accepted: 'Accepted', declined: 'Declined', tagged: 'On the floor', closed: 'Closed' }
const DEAL: Record<string, string> = { buy: 'Buy', consign: 'Consign', decline: 'Pass' }

/** Sales & Inventory > Estate intake: lots from estates and sellers, offers, paying sellers, consignment, and tagging into inventory. */
export default function Intake({ marketId, marketName, level }: { marketId: string; marketName: string; level: Level }) {
  const [lots, setLots] = useState<Lot[]>([])
  const [results, setResults] = useState<Result[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [print, setPrint] = useState<Lot | null>(null)
  const [view, setView] = useState<'active' | 'done'>('active')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }
  const canEdit = atLeast(level, 'edit'); const canManage = atLeast(level, 'manage')
  const load = useCallback(async () => {
    const [l, r] = await Promise.all([
      supabase.from('vm_intake_lots').select('*, vm_intake_items(*), vm_intake_payments(amount_cents, method, check_number, paid_at)').eq('market_id', marketId).order('created_at', { ascending: false }).limit(300),
      supabase.rpc('intake_lot_results', { p_market_id: marketId }),
    ])
    setLots((l.data ?? []) as Lot[]); setResults((r.data ?? []) as Result[])
  }, [marketId])
  useEffect(() => { void load() }, [load])

  if (print) return <OfferSheet lot={print} marketName={marketName} onClose={() => setPrint(null)} />
  const shown = lots.filter((l) => (view === 'active' ? !['tagged', 'closed', 'declined'].includes(l.status) : ['tagged', 'closed', 'declined'].includes(l.status)))
  const res = (id: string) => results.find((r) => r.lot_id === id)
  const paidAll = results.reduce((t, r) => t + r.paid_cents, 0); const backAll = results.reduce((t, r) => t + r.sold_house_cents, 0)

  return (
    <div className="stack">
      <div className="grid">{[['Open lots', lots.filter((l) => !['tagged', 'closed', 'declined'].includes(l.status)).length], ['Paid to sellers', dollars(paidAll)],
        ['Bought items sold for', dollars(backAll)], ['Bought stock still on the floor', dollars(lots.reduce((t, l) => t + (res(l.id)?.on_floor_cents ?? 0), 0))]].map(([l, v]) =>
        <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--teal)' }}>{v}</div></div>)}</div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <select aria-label="Show" value={view} onChange={(e) => setView(e.target.value as typeof view)}><option value="active">Working on</option><option value="done">On the floor, closed or passed</option></select>
        {canEdit && !creating && <button onClick={() => setCreating(true)}>New lot</button>}
      </div>
      <Msg text={msg} /><Msg text={err} kind="error" />
      {creating && <NewLot marketId={marketId} onCancel={() => setCreating(false)} onDone={async (id) => { setCreating(false); await load(); setOpen(id); ok('Lot started. Add what they brought.') }} fail={fail} />}
      {shown.length === 0 && !creating && <p className="muted">No lots here.</p>}
      {shown.map((l) => {
        const offer = l.vm_intake_items.filter((i) => i.deal === 'buy').reduce((t, i) => t + i.offer_cents, 0)
        const paid = l.vm_intake_payments.reduce((t, p) => t + p.amount_cents, 0); const r = res(l.id)
        return (
          <div key={l.id} className="card stack" style={{ gap: '.5rem' }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div><strong>{l.lot_number}</strong> · {l.seller_name} <span className="small muted">· {SOURCE[l.source]} · {shortDate(l.created_at)}</span></div>
              <div className="row" style={{ gap: '.4rem' }}><span className={`pill ${l.status === 'declined' ? 'grey' : ''}`}>{STATUS[l.status]}</span>
                <button className="ghost" onClick={() => setOpen(open === l.id ? null : l.id)}>{open === l.id ? 'Close' : 'Open'}</button></div>
            </div>
            <div className="small">{l.vm_intake_items.length} line{l.vm_intake_items.length === 1 ? '' : 's'} · offer {dollars(offer)} · paid {dollars(paid)}
              {r && (r.sold_house_cents || r.on_floor_cents) ? ` · bought items sold for ${dollars(r.sold_house_cents)}, ${dollars(r.on_floor_cents)} still on the floor` : ''}
              {r && paid ? <strong> · {r.sold_house_cents >= paid ? `up ${dollars(r.sold_house_cents - paid)}` : `${dollars(paid - r.sold_house_cents)} to earn back`}</strong> : null}</div>
            {open === l.id && <LotDetail lot={l} canEdit={canEdit} canManage={canManage} ok={ok} fail={fail} load={load} onPrint={() => setPrint(l)} />}
          </div>)
      })}
    </div>
  )
}

function NewLot({ marketId, onCancel, onDone, fail }: { marketId: string; onCancel: () => void; onDone: (id: string) => void; fail: (e: unknown) => void }) {
  const [f, setF] = useState({ source: 'walk_in', seller_name: '', seller_phone: '', seller_email: '', seller_address: '', consign_seller_pct: '60', pickup_on: '', notes: '' })
  async function save(e: FormEvent) {
    e.preventDefault()
    const { data, error } = await supabase.from('vm_intake_lots').insert({ market_id: marketId, source: f.source, seller_name: f.seller_name.trim(), seller_phone: f.seller_phone || null,
      seller_email: f.seller_email || null, seller_address: f.seller_address || null, consign_seller_pct: Number(f.consign_seller_pct || 60), pickup_on: f.pickup_on || null, notes: f.notes || null }).select('id').single()
    if (error) fail(error); else onDone(data.id)
  }
  const fld = (k: keyof typeof f, l: string, t = 'text', req = false) => <label>{l}<input type={t} required={req} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  return (
    <form className="card stack" onSubmit={save}><strong>New lot</strong>
      <div className="form-grid">
        <label>Where from<select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>{Object.entries(SOURCE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {fld('seller_name', 'Seller or estate name', 'text', true)}{fld('seller_phone', 'Phone', 'tel')}{fld('seller_email', 'Email', 'email')}{fld('seller_address', 'Address')}
        {fld('consign_seller_pct', 'Seller keeps on consignment (%)', 'number')}{fld('pickup_on', 'Pickup date', 'date')}
      </div>
      {fld('notes', 'Notes')}
      <div className="row"><button type="submit">Start lot</button><button type="button" className="ghost" onClick={onCancel}>Cancel</button></div>
    </form>
  )
}

function LotDetail({ lot, canEdit, canManage, ok, fail, load, onPrint }: { lot: Lot; canEdit: boolean; canManage: boolean; ok: (t: string) => void; fail: (e: unknown) => void; load: () => Promise<void>; onPrint: () => void }) {
  const blank = { description: '', category: '', qty: '1', condition: '', low: '', high: '', deal: 'buy', offer: '', price: '' }
  const [f, setF] = useState(blank)
  const [pay, setPay] = useState<{ amount: string; method: string; check: string; id: boolean; idType: string } | null>(null)
  const [check, setCheck] = useState<string | null>(null)
  async function priceCheck() {
    const { data, error } = await supabase.rpc('price_search', { p_market_id: lot.market_id, p_query: f.description, p_category: null })
    setCheck(error ? 'The pricing guide is not on for you here.' : priceSummary(data as PriceResult))
  }
  const items = lot.vm_intake_items.slice().sort((a, b) => a.description.localeCompare(b.description))
  const offer = items.filter((i) => i.deal === 'buy').reduce((t, i) => t + i.offer_cents, 0)
  const paid = lot.vm_intake_payments.reduce((t, p) => t + p.amount_cents, 0)
  const estLow = items.filter((i) => i.deal !== 'decline').reduce((t, i) => t + (i.est_low_cents ?? 0) * i.qty, 0)
  const estHigh = items.filter((i) => i.deal !== 'decline').reduce((t, i) => t + (i.est_high_cents ?? 0) * i.qty, 0)
  const toTag = items.filter((i) => i.deal !== 'decline' && !i.item_id)
  const locked = ['tagged', 'closed', 'declined'].includes(lot.status) && !toTag.length

  async function addItem(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('vm_intake_items').insert({ lot_id: lot.id, market_id: lot.market_id,
      description: f.description.trim(), category: f.category || null, qty: Number(f.qty || 1), condition: f.condition || null, est_low_cents: cents(f.low), est_high_cents: cents(f.high),
      deal: f.deal, offer_cents: f.deal === 'buy' ? cents(f.offer) ?? 0 : 0, price_cents: cents(f.price) })
    if (error) fail(error); else { setF({ ...blank, deal: f.deal }); await load() }
  }
  async function upd(i: LItem, p: Partial<LItem>) { const { error } = await supabase.from('vm_intake_items').update(p).eq('id', i.id); if (error) fail(error); else await load() }
  async function del(i: LItem) { const { error } = await supabase.from('vm_intake_items').delete().eq('id', i.id); if (error) fail(error); else await load() }
  async function status(s: string) { const { error } = await supabase.from('vm_intake_lots').update({ status: s }).eq('id', lot.id); if (error) fail(error); else { ok(`${lot.lot_number}: ${STATUS[s]}.`); await load() } }
  async function doPay(e: FormEvent) {
    e.preventDefault(); if (!pay) return
    const { data, error } = await supabase.rpc('intake_pay', { p_lot_id: lot.id, p_amount_cents: cents(pay.amount), p_method: pay.method, p_check_number: pay.check || null, p_id_checked: pay.id, p_id_type: pay.idType || null })
    if (error) fail(error); else { ok(`Payment recorded.${data ? ` ${dollars(data as number)} still owed on the offer.` : ' The seller is paid in full.'}`); setPay(null); await load() }
  }
  async function tag() {
    if (!confirm(`Put ${toTag.length} line${toTag.length === 1 ? '' : 's'} on the floor? Bought items go under your Market's own stock; consigned items under a vendor record for ${lot.seller_name}.`)) return
    const { data, error } = await supabase.rpc('intake_tag', { p_lot_id: lot.id })
    if (error) fail(error); else { ok(`${(data as { tagged: number }).tagged} lines are in inventory. Print their tags from Inventory & tags.`); await load() }
  }
  const editable = (i: LItem) => canEdit && !i.item_id

  return (
    <div className="stack">
      <div className="small muted">{[lot.seller_phone, lot.seller_email, lot.seller_address].filter(Boolean).join(' · ')}{lot.pickup_on ? ` · pickup ${shortDate(lot.pickup_on)}` : ''}{lot.notes ? ` · ${lot.notes}` : ''}
        {' · '}Consignment: seller keeps {Number(lot.consign_seller_pct)}%{lot.id_checked ? ` · ID checked${lot.id_type ? ` (${lot.id_type})` : ''}` : ''}</div>
      <div className="table-wrap"><table>
        <thead><tr><th>Item</th><th>Qty</th><th>Condition</th><th>Estimate (each)</th><th>Deal</th><th>Offer (line)</th><th>Tag price (each)</th><th></th></tr></thead>
        <tbody>{items.map((i) => <tr key={i.id} className={i.deal === 'decline' ? 'muted' : ''}>
          <td>{i.description}{i.category && <div className="small muted">{i.category}</div>}{i.item_id && <div className="small"><span className="pill">Tagged</span></div>}</td>
          <td>{i.qty}</td><td className="small">{i.condition ?? ''}</td>
          <td className="small">{i.est_low_cents != null || i.est_high_cents != null ? `${dollars(i.est_low_cents)}–${dollars(i.est_high_cents)}` : ''}</td>
          <td>{editable(i) ? <select aria-label={`${i.description} deal`} value={i.deal} onChange={(e) => upd(i, { deal: e.target.value as LItem['deal'], offer_cents: e.target.value === 'buy' ? i.offer_cents : 0 })}>
            {Object.entries(DEAL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> : DEAL[i.deal]}</td>
          <td>{i.deal === 'buy' ? (editable(i) && !paid ? <input aria-label={`${i.description} offer`} type="number" min={0} step="0.01" defaultValue={i.offer_cents / 100} style={{ width: 90 }}
            onBlur={(e) => { const c = cents(e.target.value) ?? 0; if (c !== i.offer_cents) void upd(i, { offer_cents: c }) }} /> : dollars(i.offer_cents)) : '—'}</td>
          <td>{i.deal !== 'decline' ? (editable(i) ? <input aria-label={`${i.description} tag price`} type="number" min={0} step="0.01" defaultValue={i.price_cents != null ? i.price_cents / 100 : ''} style={{ width: 90 }}
            onBlur={(e) => { const c = cents(e.target.value); if (c !== i.price_cents) void upd(i, { price_cents: c }) }} /> : dollars(i.price_cents)) : '—'}</td>
          <td>{editable(i) && !(i.deal === 'buy' && paid) && <button className="ghost" onClick={() => del(i)} aria-label={`Remove ${i.description}`}>✕</button>}</td>
        </tr>)}</tbody>
      </table></div>
      {canEdit && !locked && !paid && (
        <form className="row" onSubmit={addItem} style={{ alignItems: 'flex-end' }}>
          <label style={{ flex: '2 1 180px' }}>Item<input required maxLength={120} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. Oak washstand" /></label>
          <label style={{ flex: '0 1 70px' }}>Qty<input type="number" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></label>
          <label style={{ flex: '1 1 110px' }}>Condition<select value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}><option value="">—</option>{['excellent', 'good', 'fair', 'poor'].map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
          <label style={{ flex: '0 1 90px' }}>Est. low<input type="number" min={0} step="0.01" value={f.low} onChange={(e) => setF({ ...f, low: e.target.value })} /></label>
          <label style={{ flex: '0 1 90px' }}>Est. high<input type="number" min={0} step="0.01" value={f.high} onChange={(e) => setF({ ...f, high: e.target.value })} /></label>
          <label style={{ flex: '1 1 100px' }}>Deal<select value={f.deal} onChange={(e) => setF({ ...f, deal: e.target.value })}>{Object.entries(DEAL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {f.deal === 'buy' && <label style={{ flex: '0 1 90px' }}>Offer $<input type="number" min={0} step="0.01" value={f.offer} onChange={(e) => setF({ ...f, offer: e.target.value })} /></label>}
          {f.deal !== 'decline' && <label style={{ flex: '0 1 90px' }}>Tag $<input type="number" min={0} step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>}
          <button type="submit" className="secondary">Add</button>
          <button type="button" className="ghost" disabled={f.description.trim().length < 3} onClick={priceCheck}>Price check</button>
        </form>)}
      {check && <p className="small" style={{ margin: 0 }}>💲 {check}</p>}
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="small">Estimated value {dollars(estLow)}–{dollars(estHigh)} · <strong>Offer {dollars(offer)}</strong> for bought items{offer && estLow ? ` (${Math.round(offer / estLow * 100)}% of low estimate)` : ''} · paid {dollars(paid)}</div>
      </div>
      {pay && (
        <form className="card stack" onSubmit={doPay}><strong>Pay {lot.seller_name}</strong>
          <div className="form-grid">
            <label>Amount ($)<input type="number" min={0.01} step="0.01" required value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></label>
            <label>Paid by<select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>{['check', 'cash', 'card', 'other'].map((m) => <option key={m} value={m}>{m[0].toUpperCase() + m.slice(1)}</option>)}</select></label>
            {pay.method === 'check' && <label>Check number<input maxLength={20} value={pay.check} onChange={(e) => setPay({ ...pay, check: e.target.value })} /></label>}
            <label>ID type<input maxLength={40} value={pay.idType} onChange={(e) => setPay({ ...pay, idType: e.target.value })} placeholder="e.g. Driver license" /></label>
          </div>
          <label className="inline"><input type="checkbox" checked={pay.id} onChange={(e) => setPay({ ...pay, id: e.target.checked })} /><span>I checked the seller's photo ID. (Don't write the ID number here.)</span></label>
          <p className="small muted" style={{ margin: 0 }}>Many cities and states require secondhand dealers to check ID and keep a record when buying from the public, and some require a holding period before resale. Check your local rules.</p>
          <div className="row"><button type="submit">Record payment</button><button type="button" className="ghost" onClick={() => setPay(null)}>Cancel</button></div>
        </form>)}
      <div className="row">
        <button className="secondary" onClick={onPrint}>Print offer and agreement</button>
        {canEdit && lot.status === 'open' && items.length > 0 && <button className="secondary" onClick={() => status('offered')}>Mark offer made</button>}
        {canEdit && ['open', 'offered'].includes(lot.status) && <button className="secondary" onClick={() => status('accepted')}>Seller accepted</button>}
        {canManage && offer > paid && lot.status !== 'declined' && !pay && <button onClick={() => setPay({ amount: ((offer - paid) / 100).toFixed(2), method: 'check', check: '', id: lot.id_checked, idType: lot.id_type ?? '' })}>Pay seller</button>}
        {canEdit && toTag.length > 0 && lot.status !== 'declined' && <button onClick={tag} disabled={offer > paid && toTag.some((i) => i.deal === 'buy')}>Put on the floor ({toTag.length})</button>}
        {canEdit && ['open', 'offered'].includes(lot.status) && <button className="ghost" onClick={() => status('declined')}>Seller passed</button>}
        {canEdit && lot.status === 'tagged' && <button className="ghost" onClick={() => status('closed')}>Close lot</button>}
      </div>
      {canEdit && offer > paid && toTag.some((i) => i.deal === 'buy') && <p className="small muted" style={{ margin: 0 }}>Bought items go on the floor after the seller is paid{canManage ? '' : ' (someone with Estate intake: Manage pays sellers)'}.</p>}
    </div>
  )
}

function OfferSheet({ lot, marketName, onClose }: { lot: Lot; marketName: string; onClose: () => void }) {
  const buy = lot.vm_intake_items.filter((i) => i.deal === 'buy'); const cons = lot.vm_intake_items.filter((i) => i.deal === 'consign')
  const offer = buy.reduce((t, i) => t + i.offer_cents, 0)
  return (
    <div className="stack">
      <div className="card stack" style={{ maxWidth: 720, margin: '0 auto' }}>
        <div style={{ textAlign: 'center' }}><strong>{marketName}</strong><div className="small">Lot {lot.lot_number} · {new Date().toLocaleDateString('en-US', { dateStyle: 'long' })}</div></div>
        <div className="small">Seller: <strong>{lot.seller_name}</strong>{lot.seller_phone ? ` · ${lot.seller_phone}` : ''}{lot.seller_address ? ` · ${lot.seller_address}` : ''}</div>
        {buy.length > 0 && <><strong>Items {marketName} is buying</strong>
          <table className="small"><tbody>{buy.map((i) => <tr key={i.id}><td>{i.qty > 1 ? `${i.qty} × ` : ''}{i.description}</td><td style={{ textAlign: 'right' }}>{dollars(i.offer_cents)}</td></tr>)}
            <tr><td><strong>Total purchase price</strong></td><td style={{ textAlign: 'right' }}><strong>{dollars(offer)}</strong></td></tr></tbody></table>
          <p className="small" style={{ margin: 0 }}>The seller confirms they own these items and have the right to sell them, and that ownership passes to {marketName} on payment.</p></>}
        {cons.length > 0 && <><strong>Items taken on consignment</strong>
          <table className="small"><tbody>{cons.map((i) => <tr key={i.id}><td>{i.qty > 1 ? `${i.qty} × ` : ''}{i.description}</td><td style={{ textAlign: 'right' }}>{i.price_cents != null ? `tag ${dollars(i.price_cents)}` : ''}</td></tr>)}</tbody></table>
          <p className="small" style={{ margin: 0 }}>The seller keeps ownership until each item sells and receives {Number(lot.consign_seller_pct)}% of its sale price (before sales tax), paid with {marketName}'s regular vendor settlements. Unsold items may be picked up or will be handled as agreed with {marketName}.</p></>}
        <p className="small muted" style={{ margin: 0 }}>This sheet is a starting template. Have your attorney review your buying and consignment terms.</p>
        <div className="row" style={{ justifyContent: 'space-between', marginTop: '1.5rem' }}><div className="small">Seller signature ____________________ Date ______</div><div className="small">For {marketName} ____________________</div></div>
      </div>
      <div className="row no-print" style={{ justifyContent: 'center' }}><button onClick={() => window.print()}>Print</button><button className="secondary" onClick={onClose}>Back</button></div>
    </div>
  )
}
