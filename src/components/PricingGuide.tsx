import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { money, shortDate } from '../lib/util'
import { Msg } from './ui'

export type PriceResult = { count: number; median_cents: number | null; p25_cents: number | null; p75_cents: number | null; median_days: number | null; avg_off_pct: number | null
  examples: { title: string; category: string; tag_cents: number; sold_cents: number; sold_at: string; days: number }[] }
type Cat = { category: string; sold: number; median_cents: number | null; median_days: number | null; total_cents: number; avg_off_pct: number | null; on_floor: number; floor_value_cents: number; floor_median_age: number | null; sell_through_pct: number | null }
type Bench = { category: string; markets: number; sales: number; median_cents: number; p25_cents: number; p75_cents: number; median_days: number; my_sales: number; my_median_cents: number | null; my_median_days: number | null }
const dollars = (c: number | null | undefined) => (c == null ? '—' : money(c / 100))

/** One line people can act on: what similar items sold for here. */
export function priceSummary(r: PriceResult) {
  if (!r.count) return 'No sales of anything like that here yet.'
  return `${r.count} sold here: usually ${dollars(r.p25_cents)}–${dollars(r.p75_cents)} (middle ${dollars(r.median_cents)}), in about ${r.median_days ?? 0} days${r.avg_off_pct ? `, ${r.avg_off_pct}% under the tag on average` : ''}.`
}

/** Pricing guide: what similar items sold for at this Market, category trends, and network benchmarks. Vendor names are never shown. */
export default function PricingGuide({ marketId, canManage, vendorView }: { marketId: string; canManage?: boolean; vendorView?: boolean }) {
  const [view, setView] = useState<'search' | 'cats' | 'net'>('search')
  const [q, setQ] = useState('')
  const [res, setRes] = useState<PriceResult | null>(null)
  const [cats, setCats] = useState<Cat[] | null>(null)
  const [bench, setBench] = useState<Bench[] | null>(null)
  const [vendorAccess, setVendorAccess] = useState<boolean | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const loadTab = useCallback(async () => {
    setErr(null)
    if (view === 'cats' && cats === null) { const { data, error } = await supabase.rpc('price_categories', { p_market_id: marketId }); if (error) setErr(errText(error)); else setCats((data ?? []) as Cat[]) }
    if (view === 'net' && bench === null) { const { data, error } = await supabase.rpc('price_benchmarks', { p_market_id: marketId }); if (error) setErr(errText(error)); else setBench((data ?? []) as Bench[]) }
  }, [view, marketId, cats, bench])
  useEffect(() => { void loadTab() }, [loadTab])
  useEffect(() => {
    if (!canManage) return
    supabase.from('vm_settings').select('pricing_vendor_access').eq('market_id', marketId).maybeSingle().then(({ data }) => setVendorAccess(!!data?.pricing_vendor_access))
  }, [marketId, canManage])

  async function search(e: FormEvent) {
    e.preventDefault(); setErr(null)
    const { data, error } = await supabase.rpc('price_search', { p_market_id: marketId, p_query: q, p_category: null })
    if (error) setErr(errText(error)); else setRes(data as PriceResult)
  }
  async function toggleVendors(v: boolean) {
    const { error } = await supabase.rpc('pricing_settings', { p_market_id: marketId, p_vendor_access: v })
    if (error) setErr(errText(error)); else { setVendorAccess(v); setMsg(v ? 'Vendors can now use the pricing guide from their Storefront dashboard.' : 'Vendors can no longer use the pricing guide.') }
  }

  return (
    <div className="stack">
      <div className="tabs" role="tablist" aria-label="Pricing guide">
        {([['search', 'Look up a price'], ['cats', 'Categories'], ['net', 'Network benchmarks']] as const).map(([k, l]) =>
          <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>)}
      </div>
      <Msg text={msg} /><Msg text={err} kind="error" />
      {view === 'search' && <div className="stack">
        <form className="row" onSubmit={search}>
          <input aria-label="What are you pricing?" placeholder="What are you pricing? e.g. pyrex bowl, oak dresser, fiesta pitcher" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
          <button type="submit" disabled={q.trim().length < 3}>Look up</button>
        </form>
        <p className="small muted" style={{ margin: 0 }}>Searches item names sold through checkout here in the last two years. Every word must appear, so start broad (“pyrex”) and add words to narrow it.</p>
        {res && <>
          {res.count > 0 && <div className="grid">{[['Typical range', `${dollars(res.p25_cents)}–${dollars(res.p75_cents)}`], ['Middle price', dollars(res.median_cents)], ['Days to sell', res.median_days ?? '—'],
            ['Below tag on average', res.avg_off_pct != null ? `${res.avg_off_pct}%` : '—']].map(([l, v]) =>
            <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--teal)' }}>{v}</div></div>)}</div>}
          <p style={{ margin: 0 }}>{priceSummary(res)}</p>
          {res.examples.length > 0 && <div className="table-wrap"><table>
            <thead><tr><th>Item</th><th>Category</th><th>Tag</th><th>Sold for</th><th>Days</th><th>When</th></tr></thead>
            <tbody>{res.examples.map((x, i) => <tr key={i}><td>{x.title}</td><td className="small">{x.category}</td><td>{dollars(x.tag_cents)}</td><td><strong>{dollars(x.sold_cents)}</strong></td><td>{x.days}</td><td className="small">{shortDate(x.sold_at)}</td></tr>)}</tbody>
          </table></div>}
        </>}
      </div>}
      {view === 'cats' && cats && (cats.length === 0 ? <p className="muted">No sales or inventory with categories yet. Give items a category when tagging them.</p> : <>
        <p className="small muted" style={{ margin: 0 }}>Last 180 days of sales next to what's on the floor now. Sell-through is the share of items in a category that sold rather than sat. Low sell-through with old stock is a sign prices are high.</p>
        <div className="table-wrap"><table>
          <thead><tr><th>Category</th><th>Sold</th><th>Sales</th><th>Middle price</th><th>Days to sell</th><th>Below tag</th><th>On floor</th><th>Floor value</th><th>Sell-through</th></tr></thead>
          <tbody>{cats.map((c) => <tr key={c.category}><td>{c.category}</td><td>{c.sold}</td><td>{dollars(c.total_cents)}</td><td>{dollars(c.median_cents)}</td><td>{c.median_days ?? '—'}</td>
            <td>{c.avg_off_pct != null ? `${c.avg_off_pct}%` : '—'}</td><td>{c.on_floor}{c.floor_median_age != null && c.on_floor ? <span className="small muted"> · {c.floor_median_age}d old</span> : null}</td><td>{dollars(c.floor_value_cents)}</td>
            <td>{c.sell_through_pct != null ? <span className={`pill ${c.sell_through_pct < 30 ? 'coral' : ''}`}>{c.sell_through_pct}%</span> : '—'}</td></tr>)}</tbody>
        </table></div></>)}
      {view === 'net' && bench && <>
        <p className="small muted" style={{ margin: 0 }}>Across Treasure Route Markets in the last 12 months. A category appears only when at least 3 Markets and 20 sales stand behind it, so no one Market's numbers can be picked out. Category names have to match, so tag items with common categories (Kitchen, Furniture, Glassware…).</p>
        {bench.length === 0 ? <p className="muted">Not enough network sales yet. Benchmarks fill in as more Markets use checkout.</p> : <div className="table-wrap"><table>
          <thead><tr><th>Category</th><th>Markets</th><th>Network range</th><th>Network middle</th><th>Network days</th><th>Your middle</th><th>Your days</th></tr></thead>
          <tbody>{bench.map((b) => <tr key={b.category}><td>{b.category}</td><td>{b.markets}</td><td>{dollars(b.p25_cents)}–{dollars(b.p75_cents)}</td><td>{dollars(b.median_cents)}</td><td>{b.median_days}</td>
            <td>{b.my_sales ? dollars(b.my_median_cents) : '—'}</td><td>{b.my_sales ? b.my_median_days : '—'}</td></tr>)}</tbody>
        </table></div>}</>}
      {canManage && !vendorView && vendorAccess !== null && <label className="inline card"><input type="checkbox" checked={vendorAccess} onChange={(e) => toggleVendors(e.target.checked)} />
        <span><strong>Let vendors use the pricing guide.</strong> They see the same prices and trends from their Storefront dashboard, never who sold what.</span></label>}
    </div>
  )
}
