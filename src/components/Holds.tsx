import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { atLeast, type Level } from '../lib/features'
import { money, shortDate } from '../lib/util'
import { Msg } from './ui'

type Item = { id: string; sku: string; title: string; price_cents: number; quantity: number; taxable: boolean; status: string }
type Line = Item & { qty: number; marked?: boolean }
type Hold = {
  id: string; hold_number: string; kind: 'hold' | 'layaway'; customer_name: string; customer_phone: string | null; customer_email: string | null
  status: 'open' | 'completed' | 'canceled'; subtotal_cents: number; tax_cents: number; fee_cents: number; total_cents: number
  due_on: string; note: string | null; created_at: string; closed_at: string | null; close_reason: string | null
  vm_hold_items: { description: string; qty: number; unit_cents: number }[]
  vm_hold_payments: { amount_cents: number; method: string; paid_at: string; note: string | null }[]
}
type Settings = { sales_tax_pct: number; hold_days: number; layaway_days: number; layaway_min_deposit_pct: number; layaway_fee_cents: number; layaway_policy: string | null }
type Method = 'cash' | 'card' | 'check' | 'other'

const dollars = (c: number) => money(c / 100)
const toCents = (s: string) => Math.round(Number(s || 0) * 100)
const paidOf = (h: Hold) => h.vm_hold_payments.reduce((t, p) => t + p.amount_cents, 0)
// Due dates are calendar days in the Market's time zone; read them at noon so no time zone shifts them a day.
const day = (d: string) => shortDate(`${d}T12:00:00`)
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })
const METHODS: Method[] = ['cash', 'card', 'check', 'other']

/** Holds and layaway: set tagged items aside, take a deposit and payments, then ring it as a sale when paid off. */
export default function Holds({ marketId, marketName, level, checkoutLevel }: { marketId: string; marketName: string; level: Level; checkoutLevel?: Level }) {
  const [set, setSet] = useState<Settings | null>(null)
  const [holds, setHolds] = useState<Hold[]>([])
  const [view, setView] = useState<'open' | 'overdue' | 'completed' | 'canceled'>('open')
  const [creating, setCreating] = useState(false)
  const [slip, setSlip] = useState<Hold | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const canEdit = atLeast(level, 'edit'); const canManage = atLeast(level, 'manage')
  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }

  const load = useCallback(async () => {
    const [s, h] = await Promise.all([
      supabase.from('vm_settings').select('sales_tax_pct, hold_days, layaway_days, layaway_min_deposit_pct, layaway_fee_cents, layaway_policy').eq('market_id', marketId).maybeSingle(),
      supabase.from('vm_holds').select('*, vm_hold_items(description, qty, unit_cents), vm_hold_payments(amount_cents, method, paid_at, note)')
        .eq('market_id', marketId).order('created_at', { ascending: false }).limit(500),
    ])
    setSet((s.data ?? { sales_tax_pct: 0, hold_days: 3, layaway_days: 60, layaway_min_deposit_pct: 20, layaway_fee_cents: 0, layaway_policy: null }) as Settings)
    setHolds((h.data ?? []) as Hold[])
  }, [marketId])
  useEffect(() => { void load() }, [load])

  async function pay(h: Hold) {
    const bal = h.total_cents - paidOf(h)
    const amt = prompt(`Payment on ${h.hold_number} for ${h.customer_name}. Balance ${dollars(bal)}. Amount ($):`)
    if (!amt) return
    const method = (prompt('Paid by cash, card, check or other?', 'cash') ?? '').trim().toLowerCase()
    const { data, error } = await supabase.rpc('hold_pay', { p_hold_id: h.id, p_amount_cents: toCents(amt), p_method: method })
    if (error) fail(error); else { ok(`Payment recorded. ${data ? `Balance now ${dollars(data as number)}.` : 'Paid in full. Choose Finish to hand over the items.'}`); await load() }
  }
  async function finish(h: Hold) {
    const bal = h.total_cents - paidOf(h)
    let method: string | null = null
    if (bal > 0) {
      method = (prompt(`${h.hold_number}: collect the last ${dollars(bal)}. Paid by cash, card, check or other?`, 'cash') ?? '').trim().toLowerCase()
      if (!method) return
    } else if (!confirm(`${h.hold_number} is paid in full. Ring it as a sale and hand the items to ${h.customer_name}?`)) return
    const { data, error } = await supabase.rpc('hold_complete', { p_hold_id: h.id, p_final_cents: bal, p_method: method })
    if (error) fail(error); else { ok(`Done. ${h.hold_number} is now sale ${(data as { sale_number: string }).sale_number}. Hand over the items.`); await load() }
  }
  async function cancel(h: Hold) {
    const paid = paidOf(h)
    const reason = prompt(`Cancel ${h.hold_number} for ${h.customer_name}? The items go back on the floor. Reason:`)
    if (!reason) return
    let refund = 0
    if (paid > 0) {
      const r = prompt(`They have paid ${dollars(paid)}. How much are you refunding? Enter 0 to keep it all, as your layaway policy allows.`, '0')
      if (r === null) return
      refund = toCents(r)
    }
    const { error } = await supabase.rpc('hold_cancel', { p_hold_id: h.id, p_refund_cents: refund, p_reason: reason })
    if (error) fail(error); else { ok(`${h.hold_number} canceled.${refund ? ` Give back ${dollars(refund)}.` : ''}`); await load() }
  }

  if (slip) return <Slip h={slip} marketName={marketName} policy={set?.layaway_policy ?? null} onClose={() => setSlip(null)} />
  const shown = holds.filter((h) => view === 'overdue' ? h.status === 'open' && h.due_on < today() : h.status === view)
  const overdue = holds.filter((h) => h.status === 'open' && h.due_on < today()).length
  const open = holds.filter((h) => h.status === 'open')

  return (
    <div className="stack">
      <div className="grid">
        {[['Open holds', open.filter((h) => h.kind === 'hold').length], ['Open layaways', open.filter((h) => h.kind === 'layaway').length],
          ['Past due', overdue], ['Owed on open', dollars(open.reduce((t, h) => t + h.total_cents - paidOf(h), 0))]].map(([l, v]) =>
          <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: l === 'Past due' && v ? 'var(--coral-dark)' : 'var(--teal)' }}>{v}</div></div>)}
      </div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <select aria-label="Show" value={view} onChange={(e) => setView(e.target.value as typeof view)}>
            <option value="open">Open</option><option value="overdue">Past due ({overdue})</option><option value="completed">Finished</option><option value="canceled">Canceled</option>
          </select>
        </div>
        {canEdit && !creating && <button onClick={() => setCreating(true)}>New hold or layaway</button>}
      </div>
      <Msg text={msg} /><Msg text={err} kind="error" />
      {creating && set && <NewHold marketId={marketId} set={set} onCancel={() => setCreating(false)}
        onDone={async (id, text) => { setCreating(false); ok(text); await load(); const { data } = await supabase.from('vm_holds').select('*, vm_hold_items(description, qty, unit_cents), vm_hold_payments(amount_cents, method, paid_at, note)').eq('id', id).single(); if (data) setSlip(data as Hold) }} />}

      {shown.length === 0 ? <p className="muted">Nothing here.</p> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Number</th><th>Customer</th><th>Items</th><th>Total</th><th>Paid</th><th>Balance</th><th>{view === 'completed' || view === 'canceled' ? 'Closed' : 'Due'}</th><th></th></tr></thead>
          <tbody>{shown.map((h) => {
            const paid = paidOf(h); const late = h.status === 'open' && h.due_on < today()
            return (
              <tr key={h.id}>
                <td><strong>{h.hold_number}</strong><div className="small muted">{h.kind === 'layaway' ? 'Layaway' : 'Hold'}</div></td>
                <td>{h.customer_name}<div className="small muted">{h.customer_phone ?? h.customer_email}</div></td>
                <td className="small">{h.vm_hold_items.map((i) => <div key={i.description}>{i.qty > 1 ? `${i.qty} × ` : ''}{i.description}</div>)}</td>
                <td>{dollars(h.total_cents)}</td><td>{dollars(paid)}</td>
                <td><strong>{h.status === 'open' ? dollars(h.total_cents - paid) : '—'}</strong></td>
                <td className="small">{h.status === 'open' ? <span style={late ? { color: 'var(--coral-dark)', fontWeight: 600 } : undefined}>{late ? 'Past due ' : ''}{day(h.due_on)}</span>
                  : <>{shortDate(h.closed_at)}{h.close_reason && <div className="muted">{h.close_reason}</div>}</>}</td>
                <td><div className="row" style={{ gap: '.3rem', flexWrap: 'nowrap' }}>
                  <button className="ghost" onClick={() => setSlip(h)}>Slip</button>
                  {h.status === 'open' && canEdit && <>
                    {h.total_cents > paid && <button className="secondary" onClick={() => pay(h)}>Payment</button>}
                    {atLeast(checkoutLevel, 'edit') && <button onClick={() => finish(h)}>Finish</button>}
                    {(paid === 0 || canManage) && <button className="ghost" onClick={() => cancel(h)}>Cancel</button>}
                  </>}
                </div></td>
              </tr>)
          })}</tbody>
        </table></div>
      )}
      {canEdit && !atLeast(checkoutLevel, 'edit') && <p className="small muted">Finishing a hold rings it as a sale, so it needs Checkout: Edit. Ask the owner, or have a clerk finish it.</p>}
      {canManage && set && <HoldSettings marketId={marketId} set={set} onSaved={async () => { ok('Hold and layaway settings saved.'); await load() }} onError={fail} />}
    </div>
  )
}

function NewHold({ marketId, set, onCancel, onDone }: { marketId: string; set: Settings; onCancel: () => void; onDone: (id: string, text: string) => void }) {
  const [kind, setKind] = useState<'hold' | 'layaway'>('hold')
  const [lines, setLines] = useState<Line[]>([])
  const [scan, setScan] = useState('')
  const [c, setC] = useState({ name: '', phone: '', email: '', note: '' })
  const [deposit, setDeposit] = useState('')
  const [method, setMethod] = useState<Method>('cash')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function add(e: FormEvent) {
    e.preventDefault(); setErr(null)
    const sku = scan.trim().toUpperCase(); if (!sku) return
    const { data } = await supabase.from('vm_items').select('id, sku, title, price_cents, quantity, taxable, status').eq('market_id', marketId).eq('sku', sku).maybeSingle()
    if (!data) { setErr(`No item has tag ${sku}.`); return }
    const it = data as Item
    const already = lines.find((l) => l.id === it.id)?.qty ?? 0
    if (it.status !== 'available' || it.quantity <= already) { setErr(`${it.title} (${it.sku}) is sold, on hold or out of stock.`); return }
    // A hold locks in today's markdown, if the vendor has one.
    const { data: now } = await supabase.rpc('item_price_now', { p_item_id: it.id })
    const off = Number((now as { discount_cents?: number } | null)?.discount_cents ?? 0)
    setLines(already ? lines.map((l) => l.id === it.id ? { ...l, qty: l.qty + 1 } : l) : [...lines, { ...it, price_cents: it.price_cents - off, qty: 1, marked: off > 0 }]); setScan('')
  }
  const sub = lines.reduce((t, l) => t + l.price_cents * l.qty, 0)
  const tax = Math.round(lines.filter((l) => l.taxable).reduce((t, l) => t + l.price_cents * l.qty, 0) * Number(set.sales_tax_pct) / 100)
  const fee = kind === 'layaway' ? set.layaway_fee_cents : 0
  const total = sub + tax + fee
  const minDep = kind === 'layaway' ? Math.ceil(total * Number(set.layaway_min_deposit_pct) / 100) : 0
  const days = kind === 'hold' ? set.hold_days : set.layaway_days

  async function save(e: FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true)
    const { data, error } = await supabase.rpc('hold_create', { p_market_id: marketId, p_kind: kind, p_customer: { name: c.name, phone: c.phone, email: c.email },
      p_items: lines.map((l) => ({ item_id: l.id, qty: l.qty })), p_deposit_cents: toCents(deposit), p_method: toCents(deposit) > 0 ? method : null, p_note: c.note || null })
    setBusy(false)
    if (error) { setErr(errText(error)); return }
    const r = data as { id: string; hold_number: string; due_on: string }
    onDone(r.id, `${r.hold_number} saved. Tag the items with the number and set them aside. Due ${day(r.due_on)}.`)
  }

  return (
    <form className="card stack" onSubmit={save}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>New {kind === 'hold' ? 'hold' : 'layaway'}</strong>
        <div className="row" role="radiogroup" aria-label="Type">
          {(['hold', 'layaway'] as const).map((k) => <button key={k} type="button" className={kind === k ? '' : 'secondary'} aria-pressed={kind === k} onClick={() => setKind(k)}>{k === 'hold' ? `Hold (${set.hold_days} days)` : `Layaway (${set.layaway_days} days)`}</button>)}
        </div>
      </div>
      <div className="row">
        <input aria-label="Tag number" placeholder="Scan a tag or type its number" value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add(e) }} style={{ flex: 1 }} />
        <button type="button" className="secondary" onClick={(e) => add(e as unknown as FormEvent)}>Add item</button>
      </div>
      {lines.length > 0 && (
        <div className="table-wrap"><table><tbody>
          {lines.map((l) => <tr key={l.id}><td className="serial">{l.sku}</td><td>{l.title}{l.marked && <span className="pill" style={{ marginLeft: '.4rem' }}>Marked down</span>}</td><td>{l.qty > 1 ? `${l.qty} × ` : ''}{dollars(l.price_cents)}</td>
            <td><button type="button" className="ghost" onClick={() => setLines(lines.filter((x) => x.id !== l.id))}>Remove</button></td></tr>)}
          <tr><td colSpan={2} className="small muted">Subtotal {dollars(sub)} · Tax {dollars(tax)}{fee ? ` · Layaway fee ${dollars(fee)}` : ''}</td><td colSpan={2}><strong>Total {dollars(total)}</strong></td></tr>
        </tbody></table></div>
      )}
      <div className="form-grid">
        <label>Customer name<input required maxLength={80} value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></label>
        <label>Phone<input type="tel" maxLength={30} value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} /></label>
        <label>Email<input type="email" maxLength={120} value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} /></label>
        <label>Note (optional)<input maxLength={300} value={c.note} onChange={(e) => setC({ ...c, note: e.target.value })} placeholder="e.g. Picking up with a truck Saturday" /></label>
        <label>{kind === 'layaway' ? (lines.length ? `Deposit (at least ${dollars(minDep)})` : 'Deposit') : 'Deposit (optional)'}<input type="number" min={0} step="0.01" value={deposit} onChange={(e) => setDeposit(e.target.value)} /></label>
        {toCents(deposit) > 0 && <label>Paid by<select value={method} onChange={(e) => setMethod(e.target.value as Method)}>{METHODS.map((m) => <option key={m} value={m}>{m[0].toUpperCase() + m.slice(1)}</option>)}</select></label>}
      </div>
      <p className="small muted" style={{ margin: 0 }}>A phone number or email is required. The items leave the floor until the {kind} is finished or canceled. It is due {days} days from today.</p>
      <Msg text={err} kind="error" />
      <div className="row"><button type="submit" disabled={busy || !lines.length}>Save and print slip</button><button type="button" className="ghost" onClick={onCancel}>Cancel</button></div>
    </form>
  )
}

function HoldSettings({ marketId, set, onSaved, onError }: { marketId: string; set: Settings; onSaved: () => void; onError: (e: unknown) => void }) {
  const [f, setF] = useState({ hold: String(set.hold_days), lay: String(set.layaway_days), pct: String(set.layaway_min_deposit_pct), fee: (set.layaway_fee_cents / 100).toFixed(2), policy: set.layaway_policy ?? '' })
  async function save(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.rpc('hold_save_settings', { p_market_id: marketId, p_hold_days: Number(f.hold), p_layaway_days: Number(f.lay), p_min_deposit_pct: Number(f.pct), p_fee_cents: toCents(f.fee), p_policy: f.policy })
    if (error) onError(error); else onSaved()
  }
  return (
    <details className="card"><summary><strong>Hold and layaway rules</strong></summary>
      <form className="stack" onSubmit={save} style={{ marginTop: '.75rem' }}>
        <div className="form-grid">
          <label>Hold length (days)<input type="number" min={1} max={30} value={f.hold} onChange={(e) => setF({ ...f, hold: e.target.value })} /></label>
          <label>Layaway length (days)<input type="number" min={7} max={365} value={f.lay} onChange={(e) => setF({ ...f, lay: e.target.value })} /></label>
          <label>Minimum layaway deposit (%)<input type="number" min={0} max={100} step="1" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} /></label>
          <label>Layaway fee ($)<input type="number" min={0} max={100} step="0.01" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} /></label>
        </div>
        <label>Policy printed on every slip<textarea maxLength={600} rows={3} value={f.policy} onChange={(e) => setF({ ...f, policy: e.target.value })}
          placeholder="e.g. Layaways not paid off by the due date are canceled and the items go back on sale. Deposits are not refundable after 7 days." /></label>
        <p className="small muted" style={{ margin: 0 }}>Check your state's rules for layaway refunds and fees, and write your policy to match. The fee is not taxed and goes to the Market, not the vendor.</p>
        <button type="submit">Save rules</button>
      </form>
    </details>
  )
}

function Slip({ h, marketName, policy, onClose }: { h: Hold; marketName: string; policy: string | null; onClose: () => void }) {
  const paid = paidOf(h)
  return (
    <div className="stack">
      <div className="card stack receipt" style={{ maxWidth: 380, margin: '0 auto' }}>
        <div style={{ textAlign: 'center' }}><strong>{marketName}</strong><div className="small">{h.kind === 'layaway' ? 'Layaway' : 'Hold'} {h.hold_number}</div></div>
        <div className="small">{h.customer_name}{h.customer_phone ? ` · ${h.customer_phone}` : ''}{h.customer_email ? ` · ${h.customer_email}` : ''}</div>
        <div className="small">Started {shortDate(h.created_at)} · <strong>Due {day(h.due_on)}</strong></div>
        <table className="small"><tbody>
          {h.vm_hold_items.map((i) => <tr key={i.description}><td>{i.qty > 1 ? `${i.qty} × ` : ''}{i.description}</td><td style={{ textAlign: 'right' }}>{dollars(i.unit_cents * i.qty)}</td></tr>)}
          <tr><td>Sales tax</td><td style={{ textAlign: 'right' }}>{dollars(h.tax_cents)}</td></tr>
          {h.fee_cents > 0 && <tr><td>Layaway fee</td><td style={{ textAlign: 'right' }}>{dollars(h.fee_cents)}</td></tr>}
          <tr><td><strong>Total</strong></td><td style={{ textAlign: 'right' }}><strong>{dollars(h.total_cents)}</strong></td></tr>
          {h.vm_hold_payments.map((p, i) => <tr key={i}><td>{p.amount_cents < 0 ? 'Refund' : 'Paid'} {shortDate(p.paid_at)} ({p.method})</td><td style={{ textAlign: 'right' }}>{dollars(p.amount_cents)}</td></tr>)}
          <tr><td><strong>{h.status === 'open' ? 'Balance due' : h.status === 'completed' ? 'Picked up' : 'Canceled'}</strong></td><td style={{ textAlign: 'right' }}><strong>{h.status === 'open' ? dollars(h.total_cents - paid) : ''}</strong></td></tr>
        </tbody></table>
        {policy && <p className="small" style={{ margin: 0 }}>{policy}</p>}
        <p className="small muted" style={{ margin: 0, textAlign: 'center' }}>Bring this slip when you pay or pick up.</p>
      </div>
      <div className="row no-print" style={{ justifyContent: 'center' }}><button onClick={() => window.print()}>Print</button><button className="secondary" onClick={onClose}>Back to holds</button></div>
    </div>
  )
}
