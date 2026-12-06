import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { atLeast, type Level } from '../lib/features'
import { money } from '../lib/util'
import { csv } from './OwnerTools'
import { Msg } from './ui'

type Register = 'gate' | 'concessions'
type Item = { id: string; register: Register; kind: string; label: string; price_cents: number; taxable: boolean; counts_people: number; active: boolean; sort: number }
type Sale = { id: string; register: Register; sale_number: string; sold_at: string; lines: { label: string; kind: string; qty: number; unit_cents: number }[]; people: number
  subtotal_cents: number; tax_cents: number; total_cents: number; method: string; status: string; void_reason: string | null; clerk_id: string | null }
type Method = 'cash' | 'card' | 'check' | 'other'
const dollars = (c: number) => money(c / 100)
const KINDS: Record<Register, [string, string][]> = {
  gate: [['admission', 'Admission'], ['parking', 'Parking'], ['day_stall', 'Day vendor stall'], ['other', 'Other']],
  concessions: [['food', 'Food'], ['drink', 'Drink'], ['other', 'Other']],
}
const dayBounds = (d: string) => { const s = new Date(`${d}T00:00:00`); const e = new Date(s); e.setDate(e.getDate() + 1); return [s.toISOString(), e.toISOString()] }
const todayStr = () => new Date().toLocaleDateString('en-CA')

/** Gate & snack bar: tap-button registers, the day's totals, and the price list. These are the Market's own sales, never credited to vendors. */
export default function GateRegister({ marketId, marketName, level, tab }: { marketId: string; marketName: string; level: Level; tab: string }) {
  const [items, setItems] = useState<Item[]>([])
  const [taxIncl, setTaxIncl] = useState(true)
  const [rate, setRate] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }
  const load = useCallback(async () => {
    const [i, s] = await Promise.all([
      supabase.from('vm_quick_items').select('*').eq('market_id', marketId).order('sort').order('created_at'),
      supabase.from('vm_settings').select('sales_tax_pct, quick_prices_include_tax').eq('market_id', marketId).maybeSingle(),
    ])
    setItems((i.data ?? []) as Item[]); setRate(Number(s.data?.sales_tax_pct ?? 0)); setTaxIncl(s.data?.quick_prices_include_tax ?? true)
  }, [marketId])
  useEffect(() => { void load() }, [load])
  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      {(tab === 'gate_gate' || tab === 'gate_snack') && <Till marketId={marketId} register={tab === 'gate_gate' ? 'gate' : 'concessions'} items={items.filter((x) => x.active)} rate={rate} taxIncl={taxIncl} canManage={atLeast(level, 'manage')} />}
      {tab === 'gate_day' && <DayTotals marketId={marketId} marketName={marketName} canManage={atLeast(level, 'manage')} ok={ok} fail={fail} />}
      {tab === 'gate_prices' && <Prices marketId={marketId} items={items} taxIncl={taxIncl} rate={rate} ok={ok} fail={fail} load={load} />}
    </div>
  )
}

function Till({ marketId, register, items, rate, taxIncl, canManage }: { marketId: string; register: Register; items: Item[]; rate: number; taxIncl: boolean; canManage: boolean }) {
  const mine = items.filter((i) => i.register === register)
  const [cart, setCart] = useState<Record<string, number>>({})
  const [method, setMethod] = useState<Method>('cash')
  const [tendered, setTendered] = useState('')
  const [done, setDone] = useState<{ sale_number: string; total_cents: number; change_cents: number | null; people: number } | null>(null)
  const [today, setToday] = useState({ people: 0, cents: 0, cash: 0 })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const loadToday = useCallback(async () => {
    const [s, e] = dayBounds(todayStr())
    const { data } = await supabase.from('vm_quick_sales').select('people, total_cents, method').eq('market_id', marketId).eq('register', register).eq('status', 'completed').gte('sold_at', s).lt('sold_at', e)
    const r = (data ?? []) as { people: number; total_cents: number; method: string }[]
    setToday({ people: r.reduce((t, x) => t + x.people, 0), cents: r.reduce((t, x) => t + x.total_cents, 0), cash: r.filter((x) => x.method === 'cash').reduce((t, x) => t + x.total_cents, 0) })
  }, [marketId, register])
  useEffect(() => { void loadToday() }, [loadToday])

  const lines = mine.filter((i) => cart[i.id]).map((i) => ({ i, qty: cart[i.id] }))
  const sum = lines.reduce((t, l) => t + l.i.price_cents * l.qty, 0)
  const taxable = lines.filter((l) => l.i.taxable).reduce((t, l) => t + l.i.price_cents * l.qty, 0)
  const total = taxIncl ? sum : sum + Math.round(taxable * rate / 100)
  const people = lines.reduce((t, l) => t + l.i.counts_people * l.qty, 0)
  const tenderedCents = Math.round(Number(tendered || 0) * 100)
  const add = (id: string, d: number) => setCart((c) => { const n = Math.max(0, (c[id] ?? 0) + d); const x = { ...c }; if (n) x[id] = n; else delete x[id]; return x })

  async function complete() {
    setErr(null); setBusy(true)
    const { data, error } = await supabase.rpc('quick_sale', { p_market_id: marketId, p_register: register, p_lines: lines.map((l) => ({ item_id: l.i.id, qty: l.qty })),
      p_method: method, p_tendered_cents: method === 'cash' ? tenderedCents : null })
    setBusy(false)
    if (error) { setErr(errText(error)); return }
    setDone(data as typeof done); setCart({}); setTendered(''); await loadToday()
  }

  if (!mine.length) return <p className="muted">No buttons yet for the {register === 'gate' ? 'gate' : 'snack bar'}. {canManage ? 'Add them under Prices.' : 'Ask a manager to set up the price list.'}</p>
  if (done) return (
    <div className="card stack" style={{ maxWidth: 420, margin: '0 auto', textAlign: 'center' }}>
      <div className="small muted">{done.sale_number}{done.people ? ` · ${done.people} ${done.people === 1 ? 'person' : 'people'}` : ''}</div>
      <div style={{ fontSize: '1.4rem' }}>Total {dollars(done.total_cents)}</div>
      {done.change_cents != null && <div style={{ fontSize: '2.4rem', fontWeight: 700, color: 'var(--teal)' }}>Change {dollars(done.change_cents)}</div>}
      <button autoFocus onClick={() => setDone(null)} style={{ fontSize: '1.2rem' }}>Next customer</button>
    </div>
  )
  return (
    <div className="stack">
      <div className="small muted">{register === 'gate' ? `Today: ${today.people} through the gate · ` : 'Today: '}{dollars(today.cents)} taken · {dollars(today.cash)} cash</div>
      <div className="split">
        <div className="main-col"><div className="tap-grid">
          {mine.map((i) => <button key={i.id} type="button" className={`tap ${cart[i.id] ? 'on' : ''}`} onClick={() => add(i.id, 1)}>
            <span>{i.label}</span><strong>{i.price_cents ? dollars(i.price_cents) : 'Free'}</strong>{cart[i.id] ? <em>× {cart[i.id]}</em> : null}</button>)}
        </div></div>
        <div className="side-col card stack">
          {lines.length === 0 ? <p className="muted" style={{ margin: 0 }}>Tap a button to start.</p> : lines.map((l) => (
            <div key={l.i.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
              <span>{l.i.label}</span>
              <span className="row" style={{ gap: '.25rem', flexWrap: 'nowrap' }}><button className="ghost" aria-label={`One less ${l.i.label}`} onClick={() => add(l.i.id, -1)}>−</button>{l.qty}
                <button className="ghost" aria-label={`One more ${l.i.label}`} onClick={() => add(l.i.id, 1)}>+</button> <span style={{ minWidth: 60, textAlign: 'right' }}>{dollars(l.i.price_cents * l.qty)}</span></span>
            </div>))}
          {!taxIncl && taxable > 0 && <div className="row small" style={{ justifyContent: 'space-between' }}><span>Sales tax ({rate}%)</span><span>{dollars(total - sum)}</span></div>}
          <div className="row" style={{ justifyContent: 'space-between', fontSize: '1.5rem' }}><strong>Total</strong><strong>{dollars(total)}</strong></div>
          {people > 0 && <div className="small muted">{people} {people === 1 ? 'person' : 'people'}</div>}
          {total > 0 && <>
            <div className="row" style={{ gap: '.3rem' }}>{(['cash', 'card', 'check', 'other'] as Method[]).map((m) => <button key={m} type="button" className={method === m ? '' : 'secondary'} onClick={() => setMethod(m)}>{m[0].toUpperCase() + m.slice(1)}</button>)}</div>
            {method === 'cash' && <>
              <div className="row" style={{ gap: '.3rem' }}>{[total / 100, 5, 10, 20, 50, 100].filter((v, i) => i === 0 || v * 100 > total).slice(0, 4).map((v, i) =>
                <button key={i} type="button" className={tenderedCents === Math.round(v * 100) ? '' : 'secondary'} onClick={() => setTendered(v.toFixed(2))}>{i === 0 ? 'Exact' : `$${v}`}</button>)}</div>
              <label>Cash given ($)<input type="number" min={0} step="0.01" value={tendered} onChange={(e) => setTendered(e.target.value)} /></label>
              {tenderedCents >= total && <div className="row" style={{ justifyContent: 'space-between', fontSize: '1.2rem' }}><span>Change</span><strong>{dollars(tenderedCents - total)}</strong></div>}
            </>}
          </>}
          <Msg text={err} kind="error" />
          <button disabled={!lines.length || busy || (total > 0 && method === 'cash' && tenderedCents < total)} onClick={complete} style={{ fontSize: '1.1rem' }}>
            {busy ? 'Saving…' : total ? `Done · ${dollars(total)}` : 'Record free entry'}</button>
          {lines.length > 0 && <button className="ghost" onClick={() => setCart({})}>Clear</button>}
        </div>
      </div>
    </div>
  )
}

function DayTotals({ marketId, marketName, canManage, ok, fail }: { marketId: string; marketName: string; canManage: boolean; ok: (t: string) => void; fail: (e: unknown) => void }) {
  const [day, setDay] = useState(todayStr())
  const [sales, setSales] = useState<Sale[]>([])
  const load = useCallback(async () => {
    const [s, e] = dayBounds(day)
    const { data } = await supabase.from('vm_quick_sales').select('*').eq('market_id', marketId).gte('sold_at', s).lt('sold_at', e).order('sold_at', { ascending: false })
    setSales((data ?? []) as Sale[])
  }, [marketId, day])
  useEffect(() => { void load() }, [load])
  async function voidSale(s: Sale) {
    const reason = prompt(`Void ${s.sale_number} for ${dollars(s.total_cents)}? Give the money back first. Reason:`); if (!reason) return
    const { error } = await supabase.rpc('quick_void', { p_sale_id: s.id, p_reason: reason })
    if (error) fail(error); else { ok('Sale voided.'); await load() }
  }
  const done = sales.filter((s) => s.status === 'completed')
  const reg = (r: Register) => done.filter((s) => s.register === r)
  const byM = (list: Sale[], m: string) => list.filter((s) => s.method === m).reduce((t, s) => t + s.total_cents, 0)
  const byItem = new Map<string, { qty: number; cents: number }>()
  done.forEach((s) => s.lines.forEach((l) => { const k = `${s.register === 'gate' ? 'Gate' : 'Snack bar'}: ${l.label}`; const v = byItem.get(k) ?? { qty: 0, cents: 0 }; byItem.set(k, { qty: v.qty + l.qty, cents: v.cents + l.qty * l.unit_cents }) }))
  return (
    <div className="stack">
      <label className="inline">Day<input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
      <div className="grid">{[['Through the gate', reg('gate').reduce((t, s) => t + s.people, 0)], ['Gate', dollars(reg('gate').reduce((t, s) => t + s.total_cents, 0))],
        ['Snack bar', dollars(reg('concessions').reduce((t, s) => t + s.total_cents, 0))], ['Cash to count', dollars(byM(done, 'cash'))], ['Card', dollars(byM(done, 'card'))],
        ['Sales tax in totals', dollars(done.reduce((t, s) => t + s.tax_cents, 0))]].map(([l, v]) =>
        <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--teal)' }}>{v}</div></div>)}</div>
      <p className="small muted" style={{ margin: 0 }}>Gate and snack bar money is the Market's, not a vendor's, so it never shows up in vendor settlements. Count each cash box against its Cash total. Ask your accountant whether admissions are taxed where you are.</p>
      {byItem.size > 0 && <div className="table-wrap"><table><thead><tr><th>Item</th><th>Sold</th><th>Amount</th></tr></thead>
        <tbody>{[...byItem.entries()].map(([k, v]) => <tr key={k}><td>{k}</td><td>{v.qty}</td><td>{dollars(v.cents)}</td></tr>)}</tbody></table></div>}
      <div className="row"><button className="secondary" disabled={!sales.length} onClick={() => csv(`${marketName} gate and snack bar ${day}.csv`, [['Sale', 'Time', 'Register', 'Items', 'People', 'Tax', 'Total', 'Paid by', 'Status'],
        ...sales.map((s) => [s.sale_number, new Date(s.sold_at).toLocaleTimeString('en-US'), s.register, s.lines.map((l) => `${l.qty}× ${l.label}`).join('; '), s.people, (s.tax_cents / 100).toFixed(2), (s.total_cents / 100).toFixed(2), s.method, s.status])])}>Export day</button></div>
      <div className="table-wrap"><table>
        <thead><tr><th>Sale</th><th>Time</th><th>Items</th><th>Total</th><th>Paid</th><th></th></tr></thead>
        <tbody>{sales.map((s) => <tr key={s.id} className={s.status === 'voided' ? 'muted' : ''}><td className="small">{s.sale_number}</td><td className="small">{new Date(s.sold_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</td>
          <td className="small">{s.lines.map((l) => `${l.qty}× ${l.label}`).join(', ')}</td><td>{dollars(s.total_cents)}</td><td className="small">{s.method}</td>
          <td>{s.status === 'voided' ? <span className="pill grey" title={s.void_reason ?? ''}>Voided</span> : canManage && <button className="ghost" onClick={() => voidSale(s)}>Void</button>}</td></tr>)}</tbody>
      </table></div>
    </div>
  )
}

function Prices({ marketId, items, taxIncl, rate, ok, fail, load }: { marketId: string; items: Item[]; taxIncl: boolean; rate: number; ok: (t: string) => void; fail: (e: unknown) => void; load: () => Promise<void> }) {
  const [f, setF] = useState({ register: 'gate' as Register, kind: 'admission', label: '', price: '', taxable: true, people: '1' })
  async function add(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('vm_quick_items').insert({ market_id: marketId, register: f.register, kind: f.kind, label: f.label.trim(), price_cents: Math.round(Number(f.price || 0) * 100),
      taxable: f.taxable, counts_people: f.kind === 'admission' ? Number(f.people || 0) : 0, sort: items.filter((i) => i.register === f.register).length })
    if (error) fail(error); else { ok(`${f.label} added.`); setF({ ...f, label: '', price: '' }); await load() }
  }
  async function upd(i: Item, p: Partial<Item>) { const { error } = await supabase.from('vm_quick_items').update(p).eq('id', i.id); if (error) fail(error); else await load() }
  async function del(i: Item) { if (!confirm(`Delete the ${i.label} button? Past sales keep their records.`)) return; const { error } = await supabase.from('vm_quick_items').delete().eq('id', i.id); if (error) fail(error); else await load() }
  async function setIncl(v: boolean) { const { error } = await supabase.rpc('quick_settings', { p_market_id: marketId, p_include_tax: v }); if (error) fail(error); else { ok('Saved.'); await load() } }
  return (
    <div className="stack">
      <div className="card stack" style={{ gap: '.4rem' }}>
        <label className="inline"><input type="radio" name="ti" checked={taxIncl} onChange={() => setIncl(true)} /><span>Prices include sales tax (common at the gate: "$3 to get in")</span></label>
        <label className="inline"><input type="radio" name="ti" checked={!taxIncl} onChange={() => setIncl(false)} /><span>Add sales tax ({rate}%) on top</span></label>
      </div>
      <form className="card stack" onSubmit={add}><strong>Add a button</strong>
        <div className="form-grid">
          <label>Register<select value={f.register} onChange={(e) => { const r = e.target.value as Register; setF({ ...f, register: r, kind: KINDS[r][0][0] }) }}><option value="gate">Gate</option><option value="concessions">Snack bar</option></select></label>
          <label>Type<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{KINDS[f.register].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Button label<input required maxLength={40} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder={f.register === 'gate' ? 'e.g. Adult, Early bird, Parking' : 'e.g. Hot dog, Coffee'} /></label>
          <label>Price ($, 0 for free)<input type="number" min={0} step="0.01" required value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>
          {f.kind === 'admission' && <label>People per tap<input type="number" min={0} max={20} value={f.people} onChange={(e) => setF({ ...f, people: e.target.value })} /></label>}
        </div>
        <label className="inline"><input type="checkbox" checked={f.taxable} onChange={(e) => setF({ ...f, taxable: e.target.checked })} /><span>Taxable</span></label>
        <button type="submit">Add button</button></form>
      {(['gate', 'concessions'] as Register[]).map((r) => (
        <div key={r} className="table-wrap"><h3 style={{ margin: '0 0 .4rem' }}>{r === 'gate' ? 'Gate' : 'Snack bar'}</h3><table>
          <thead><tr><th>Button</th><th>Type</th><th>Price</th><th>Taxable</th><th>People</th><th>Showing</th><th></th></tr></thead>
          <tbody>{items.filter((i) => i.register === r).map((i, n, arr) => <tr key={i.id}>
            <td>{i.label}</td><td className="small">{KINDS[r].find(([k]) => k === i.kind)?.[1]}</td>
            <td><button className="linklike" onClick={() => { const p = prompt(`New price for ${i.label} ($):`, (i.price_cents / 100).toFixed(2)); if (p !== null) void upd(i, { price_cents: Math.round(Number(p) * 100) }) }}>{i.price_cents ? dollars(i.price_cents) : 'Free'}</button></td>
            <td><input type="checkbox" aria-label={`${i.label} taxable`} checked={i.taxable} onChange={(e) => upd(i, { taxable: e.target.checked })} /></td>
            <td className="small">{i.kind === 'admission' ? i.counts_people : '—'}</td>
            <td><input type="checkbox" aria-label={`Show ${i.label}`} checked={i.active} onChange={(e) => upd(i, { active: e.target.checked })} /></td>
            <td className="row" style={{ gap: '.2rem', flexWrap: 'nowrap' }}>
              <button className="ghost" disabled={n === 0} aria-label="Move up" onClick={async () => { await upd(arr[n - 1], { sort: n }); await upd(i, { sort: n - 1 }) }}>↑</button>
              <button className="ghost" onClick={() => del(i)}>Delete</button></td></tr>)}</tbody></table></div>))}
    </div>
  )
}
