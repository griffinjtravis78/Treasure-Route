import { useCallback, useEffect, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { money, shortDate } from '../lib/util'
import type { Pending } from './VendorManagement'
import { Msg } from './ui'

type Sold = { sold_at: string; sale_number: string; sku: string | null; description: string | null; qty: number; line_cents: number; settled: boolean }
const dollars = (c: number) => money(c / 100)

/** A vendor's own sales at their Market's counter, newest first, with what is waiting for the next settlement. */
export default function VendorSales({ marketId, marketName }: { marketId: string; marketName?: string }) {
  const [rows, setRows] = useState<Sold[] | null>(null)
  const [pend, setPend] = useState<Pending | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const [s, p] = await Promise.all([supabase.rpc('my_sales', { p_market_id: marketId }), supabase.rpc('vm_pending_sales', { p_market_id: marketId })])
    if (s.error) setErr(errText(s.error))
    setRows((s.data ?? []) as Sold[]); setPend(((p.data ?? []) as Pending[])[0] ?? null)
  }, [marketId])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') void load() }
    const t = window.setInterval(tick, 30000)
    window.addEventListener('focus', tick)
    return () => { window.clearInterval(t); window.removeEventListener('focus', tick) }
  }, [load])
  if (!rows) return null
  const today = new Date().toDateString()
  const todays = rows.filter((r) => new Date(r.sold_at).toDateString() === today)
  return (
    <div className="stack">
      <Msg text={err} kind="error" />
      <div className="grid">
        <div className="card"><div className="small muted">Sold today</div><div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--teal)' }}>{dollars(todays.reduce((t, r) => t + r.line_cents, 0))}</div><div className="small muted">{todays.length} item{todays.length === 1 ? '' : 's'}</div></div>
        <div className="card"><div className="small muted">Waiting for settlement</div><div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--teal)' }}>{dollars(pend?.net_cents ?? 0)}</div>
          <div className="small muted">{pend ? `${pend.lines} sold · ${dollars(pend.gross_cents)} less ${pend.commission_pct}% commission` : 'Nothing waiting'}</div></div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Every tagged item rung up at {marketName ?? 'your Market'}'s counter shows here as it sells. Your share is added to your account when they settle with vendors.</p>
      {rows.length === 0 ? <p className="muted">No sales yet. Tagged items you sell at the counter will show here.</p> : <div className="card table-wrap"><table>
        <thead><tr><th>Sold</th><th>Tag</th><th>Item</th><th>Qty</th><th>Price</th><th>Status</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={`${r.sale_number}-${i}`}>
          <td className="small">{shortDate(r.sold_at)} {new Date(r.sold_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</td>
          <td className="small">{r.sku ? <code>{r.sku}</code> : '—'}</td><td>{r.description}</td><td>{r.qty}</td><td>{dollars(r.line_cents)}</td>
          <td><span className={`pill ${r.settled ? 'grey' : ''}`}>{r.settled ? 'Settled' : 'Waiting'}</span></td></tr>)}</tbody></table></div>}
    </div>
  )
}
