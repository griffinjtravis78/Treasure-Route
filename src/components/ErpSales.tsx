import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { errText, supabase } from '../lib/supabase'
import { money, shortDate } from '../lib/util'
import { csv } from './OwnerTools'
import { Msg } from './ui'

type Sale = { id: string; sale_number: string; sold_at: string; subtotal_cents: number; tax_cents: number; total_cents: number; method: string; status: string; void_reason: string | null; clerk_id: string | null; tenders?: { kind: string; cents: number }[] | null }
type PreviewRow = { vendor_id: string; name: string; vendor_code: string; lines: number; gross_cents: number; commission_pct: number; commission_cents: number; net_cents: number }
type Settlement = { id: string; period_from: string; period_to: string; vendor_count: number; gross_cents: number; commission_cents: number; net_cents: number; created_at: string }
const dollars = (c: number) => money(c / 100)
const iso = (d: Date) => d.toISOString().slice(0, 10)
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 864e5))

/** Owner's Sales & Inventory pages: sales and daily totals, vendor settlements, and checkout settings. */
export default function ErpSales({ marketId, marketName, tab }: { marketId: string; marketName: string; tab: string }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { setMsg(null); setErr(null) }, [tab])
  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      {tab === 'erp_sales' && <Sales {...{ marketId, marketName, setMsg, setErr }} />}
      {tab === 'erp_settle' && <Settle {...{ marketId, setMsg, setErr }} />}
      {tab === 'erp_settings' && <Settings {...{ marketId, setMsg, setErr }} />}
    </div>
  )
}
type P = { marketId: string; setMsg: (s: string | null) => void; setErr: (s: string | null) => void }

function Sales({ marketId, marketName, setMsg, setErr }: P & { marketName: string }) {
  const [day, setDay] = useState(iso(new Date()))
  const [sales, setSales] = useState<Sale[]>([])
  const load = useCallback(async () => {
    const start = new Date(`${day}T00:00`), end = new Date(start.getTime() + 864e5)
    const { data, error } = await supabase.from('vm_sales').select('*').eq('market_id', marketId).gte('sold_at', start.toISOString()).lt('sold_at', end.toISOString()).order('sold_at', { ascending: false })
    if (error) setErr(errText(error)); setSales((data ?? []) as Sale[])
  }, [marketId, day, setErr])
  useEffect(() => { void load() }, [load])
  async function voidSale(s: Sale) {
    const reason = prompt(`Void sale ${s.sale_number} for ${dollars(s.total_cents)}? Items go back on the floor. Reason:`)
    if (!reason) return
    const { error } = await supabase.rpc('pos_void_sale', { p_sale_id: s.id, p_reason: reason })
    if (error) setErr(errText(error)); else { setMsg(`Voided ${s.sale_number}.`); await load() }
  }
  const done = sales.filter((s) => s.status === 'completed')
  // A split sale (gift card, reward and cash, say) counts each part under its own way of paying.
  const by = (m: string) => done.reduce((t, s) => t + (s.tenders?.length ? s.tenders.filter((x) => x.kind === m).reduce((a, x) => a + x.cents, 0) : s.method === m ? s.total_cents : 0), 0)
  return (
    <div className="stack">
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label>Day<input type="date" value={day} max={iso(new Date())} onChange={(e) => setDay(e.target.value)} /></label>
        <Link className="btn" to="/checkout">Open checkout</Link>
        <button className="secondary" disabled={!sales.length} onClick={() => csv(`${marketName} sales ${day}.csv`, [['Sale', 'Time', 'Subtotal', 'Tax', 'Total', 'Paid by', 'Status'],
          ...sales.map((s) => [s.sale_number, new Date(s.sold_at).toLocaleTimeString('en-US'), (s.subtotal_cents / 100).toFixed(2), (s.tax_cents / 100).toFixed(2), (s.total_cents / 100).toFixed(2), s.method, s.status])])}>Download CSV</button>
      </div>
      <div className="grid">
        {[['Sales', done.length], ['Total taken', dollars(done.reduce((t, s) => t + s.total_cents, 0))], ['Sales tax', dollars(done.reduce((t, s) => t + s.tax_cents, 0))],
          ['Cash', dollars(by('cash'))], ['Card', dollars(by('card'))], ['Check and other', dollars(by('check') + by('other'))],
          ...(by('gift_card') || by('reward') ? [['Gift cards', dollars(by('gift_card'))], ['Rewards (Market-paid)', dollars(by('reward'))]] : [])].map(([l, v]) =>
          <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--teal)' }}>{v}</div></div>)}
      </div>
      <p className="small muted" style={{ margin: 0 }}>End of day: count the cash drawer and compare it with the Cash total above (plus your starting cash).</p>
      {sales.length === 0 ? <p className="muted">No sales on this day.</p> : <div className="table-wrap"><table>
        <thead><tr><th>Sale</th><th>Time</th><th>Total</th><th>Tax</th><th>Paid by</th><th>Status</th><th></th></tr></thead>
        <tbody>{sales.map((s) => <tr key={s.id}><td><code>{s.sale_number}</code></td><td className="small">{new Date(s.sold_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</td>
          <td>{dollars(s.total_cents)}</td><td className="small">{dollars(s.tax_cents)}</td><td className="small">{s.method}</td>
          <td>{s.status === 'voided' ? <span className="pill coral" title={s.void_reason ?? ''}>Voided</span> : <span className="pill grey">Completed</span>}</td>
          <td>{s.status === 'completed' && <button className="ghost" onClick={() => voidSale(s)}>Void</button>}</td></tr>)}</tbody></table></div>}
    </div>
  )
}

function Settle({ marketId, setMsg, setErr }: P) {
  const [range, setRange] = useState({ from: daysAgo(7), to: daysAgo(1) })
  const [rows, setRows] = useState<PreviewRow[]>([])
  const [history, setHistory] = useState<Settlement[]>([])
  const load = useCallback(async () => {
    const [p, h] = await Promise.all([supabase.rpc('vm_settlement_preview', { p_market_id: marketId, p_from: range.from, p_to: range.to }),
      supabase.from('vm_settlements').select('*').eq('market_id', marketId).order('created_at', { ascending: false }).limit(24)])
    if (p.error) setErr(errText(p.error))
    setRows((p.data ?? []) as PreviewRow[]); setHistory((h.data ?? []) as Settlement[])
  }, [marketId, range, setErr])
  useEffect(() => { void load() }, [load])
  async function settle(e: FormEvent) {
    e.preventDefault()
    if (!confirm(`Settle ${rows.length} vendor${rows.length === 1 ? '' : 's'} for ${range.from} to ${range.to}? Their share is credited to their accounts and these sales can no longer be voided.`)) return
    const { data, error } = await supabase.rpc('vm_settle', { p_market_id: marketId, p_from: range.from, p_to: range.to })
    if (error) return setErr(errText(error))
    const r = data as { vendors: number; net_cents: number }
    setMsg(`Settled ${r.vendors} vendor${r.vendors === 1 ? '' : 's'}: ${dollars(r.net_cents)} credited to their accounts. Pay them from Vendor management > Rent & ledger (record a payout).`)
    await load()
  }
  const t = rows.reduce((a, r) => ({ g: a.g + r.gross_cents, c: a.c + r.commission_cents, n: a.n + r.net_cents }), { g: 0, c: 0, n: 0 })
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>Settling credits each vendor's sales, less their commission, to their account, where it nets against rent. A vendor whose sales exceed what they owe shows as owed money: record a payout when you pay them.</p>
      <form className="card row" onSubmit={settle} style={{ alignItems: 'flex-end' }}>
        <label>From<input type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label>Through<input type="date" value={range.to} max={daysAgo(1)} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        <button type="submit" disabled={!rows.length}>Settle {rows.length ? `${rows.length} vendor${rows.length === 1 ? '' : 's'}` : ''}</button>
      </form>
      {rows.length === 0 ? <p className="muted">No unsettled vendor sales in this period.</p> : <div className="table-wrap"><table>
        <thead><tr><th>Vendor</th><th>Items</th><th>Sales</th><th>Commission</th><th>Vendor's share</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.vendor_id}><td>{r.vendor_code} · {r.name}</td><td>{r.lines}</td><td>{dollars(r.gross_cents)}</td><td className="small">{dollars(r.commission_cents)} ({r.commission_pct}%)</td><td><strong>{dollars(r.net_cents)}</strong></td></tr>)}
          <tr><td><strong>Total</strong></td><td></td><td><strong>{dollars(t.g)}</strong></td><td><strong>{dollars(t.c)}</strong></td><td><strong>{dollars(t.n)}</strong></td></tr></tbody></table></div>}
      {history.length > 0 && <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Past settlements</h3><table>
        <thead><tr><th>Period</th><th>Vendors</th><th>Sales</th><th>Commission kept</th><th>Credited to vendors</th></tr></thead>
        <tbody>{history.map((h) => <tr key={h.id}><td className="small">{shortDate(h.period_from + 'T12:00')} – {shortDate(h.period_to + 'T12:00')}</td><td>{h.vendor_count}</td><td>{dollars(h.gross_cents)}</td><td>{dollars(h.commission_cents)}</td><td>{dollars(h.net_cents)}</td></tr>)}</tbody></table></div>}
    </div>
  )
}

function Settings({ marketId, setMsg, setErr }: P) {
  const [f, setF] = useState({ tax: '', commission: '', note: '' })
  const [rates, setRates] = useState<{ name: string; pct: number; from: string }[]>([])
  useEffect(() => {
    Promise.all([supabase.from('vm_vendors').select('id, name, vendor_code, commission_pct, is_house, status').eq('market_id', marketId).eq('status', 'active'),
      supabase.from('vm_agreements').select('vendor_id, commission_pct, start_on').eq('market_id', marketId).eq('status', 'active')]).then(([v, a]) => {
      const ag = new Map(((a.data ?? []) as { vendor_id: string; commission_pct: number }[]).map((x) => [x.vendor_id, Number(x.commission_pct)]))
      setRates(((v.data ?? []) as { id: string; name: string; vendor_code: string | null; commission_pct: number | null; is_house: boolean }[]).filter((x) => !x.is_house)
        .map((x) => ag.has(x.id) ? { name: x.name, pct: ag.get(x.id)!, from: 'from their agreement' }
          : x.commission_pct != null ? { name: x.name, pct: Number(x.commission_pct), from: 'set on the vendor' } : { name: x.name, pct: Number(f.commission || 0), from: 'Market default (no agreement)' })
        .sort((p, q) => p.name.localeCompare(q.name)))
    })
  }, [marketId, f.commission])
  useEffect(() => {
    supabase.from('vm_settings').select('*').eq('market_id', marketId).maybeSingle().then(({ data }) =>
      setF({ tax: String(data?.sales_tax_pct ?? 0), commission: String(data?.default_commission_pct ?? 0), note: data?.receipt_note ?? '' }))
  }, [marketId])
  async function save(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('vm_settings').upsert({ market_id: marketId, sales_tax_pct: Number(f.tax || 0), default_commission_pct: Number(f.commission || 0), receipt_note: f.note || null })
    if (error) setErr(errText(error)); else setMsg('Checkout settings saved.')
  }
  return (
    <form className="card stack" onSubmit={save}>
      <div className="form-grid">
        <label>Sales tax rate (%)<input type="number" min={0} max={20} step="0.001" value={f.tax} onChange={(e) => setF({ ...f, tax: e.target.value })} /></label>
        <label>Default commission for new agreements (%)<input type="number" min={0} max={100} step="0.5" value={f.commission} onChange={(e) => setF({ ...f, commission: e.target.value })} /></label>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Use the combined state and local rate for your address. Each vendor's commission is set on their own rental agreement (Vendor management → Agreements). The default fills in new agreements and covers sales for vendors who have no agreement.</p>
      {rates.length > 0 && <details><summary className="small">Each vendor's commission today ({rates.length})</summary><table className="small"><tbody>
        {rates.map((r) => <tr key={r.name}><td>{r.name}</td><td>{r.pct}%</td><td className="muted">{r.from}</td></tr>)}</tbody></table></details>}
      <label>Receipt message<input maxLength={300} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Thanks for shopping local! All sales final." /></label>
      <button type="submit">Save settings</button>
    </form>
  )
}
