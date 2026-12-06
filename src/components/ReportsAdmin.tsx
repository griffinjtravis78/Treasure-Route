import { useEffect, useState } from 'react'
import { PRICES } from '../lib/config'
import { errText, supabase } from '../lib/supabase'
import { money, shortDate } from '../lib/util'
import { csv } from './OwnerTools'
import { Msg } from './ui'

type Sub = { type: string; status: string; plan: string; count: number }
type R = {
  growth: { visitors: number; page_views: number; signups_started: number; new_accounts: number; total_accounts: number
    markets_approved: number; markets_pending: number; markets_unclaimed: number; new_markets: number; active_booths: number; new_booths: number
    paying_booths: number; reported_vendors: number; booths_at_reporting_markets: number
    daily: { day: string; visitors: number; accounts: number }[]; sources: { src: string; visitors: number; accounts: number }[]
    top_pages: { path: string; views: number }[] }
  engagement: Record<string, number>
  games: Record<string, number>
  money: { subscriptions: Sub[]; invoices_paid_cents: number; invoices_open_cents: number; ads_paid_cents: number; ads_running: number }
  health: Record<string, number>
}

const iso = (d: Date) => d.toISOString().slice(0, 10)
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 864e5))
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–')

/** Monthly value of one active subscription at today's list prices (yearly plans spread over 12 months). */
function monthly(s: Sub) {
  const yearly = s.plan === 'annual'
  if (s.type === 'market') return yearly ? PRICES.marketAnnual / 12 : PRICES.marketMonthly
  if (s.type.includes('founding')) return yearly ? PRICES.storefrontAnnual / 12 : PRICES.storefrontFounding
  return yearly ? PRICES.storefrontAnnual / 12 : PRICES.storefrontMonthly
}

/** Admin reports: growth and where sign-ups come from, engagement, games and prizes, money, account health. */
export default function ReportsAdmin() {
  const [range, setRange] = useState({ from: daysAgo(29), to: iso(new Date()) })
  const [r, setR] = useState<R | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    setErr(null)
    supabase.rpc('admin_reports', { p_from: range.from, p_to: range.to }).then(({ data, error }) => { if (error) setErr(errText(error)); else setR(data as R) })
  }, [range])

  const tile = (l: string, v: string | number | null | undefined, hint?: string) => (
    <div key={l} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--teal)' }}>{v ?? '–'}</div>{hint && <div className="small muted">{hint}</div>}</div>)

  const g = r?.growth
  const active = r?.money.subscriptions.filter((s) => s.status === 'active') ?? []
  const mrr = active.reduce((t, s) => t + monthly(s) * s.count, 0)
  const max = Math.max(1, ...(g?.daily ?? []).map((d) => d.visitors))

  function exportCsv() {
    if (!r || !g) return
    csv(`treasure-route-report-${range.from}-to-${range.to}.csv`, [
      ['Measure', 'Value'], ['Visitors', g.visitors], ['New accounts', g.new_accounts], ['Approved Markets', g.markets_approved],
      ['Active Storefronts', g.active_booths], ['Paying Storefronts', g.paying_booths], ['Est. monthly revenue (list prices)', mrr.toFixed(2)],
      ...Object.entries(r.engagement), ...Object.entries(r.games), ...Object.entries(r.health), [],
      ['Source', 'Visitors', 'New accounts'], ...g.sources.map((s) => [s.src, s.visitors, s.accounts]), [],
      ['Day', 'Visitors', 'New accounts'], ...g.daily.map((d) => [d.day, d.visitors, d.accounts])])
  }

  return (
    <div className="stack">
      <div className="card row" style={{ flexWrap: 'wrap', gap: '.5rem', alignItems: 'flex-end' }}>
        {[[6, '7 days'], [29, '30 days'], [89, '90 days'], [364, '12 months']].map(([n, l]) =>
          <button key={l} className={range.from === daysAgo(n as number) && range.to === iso(new Date()) ? '' : 'secondary'} onClick={() => setRange({ from: daysAgo(n as number), to: iso(new Date()) })}>{l}</button>)}
        <label>From<input type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label>To<input type="date" value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        <button className="secondary" onClick={exportCsv} disabled={!r}>Download CSV</button>
      </div>
      <Msg text={err} kind="error" />
      {r && g && <>
        <h3 style={{ margin: 0 }}>Pilot scorecard</h3>
        <div className="grid">
          {tile('Approved Markets', g.markets_approved, `${g.markets_pending} pending · ${g.markets_unclaimed} unclaimed listings`)}
          {tile('Vendor sign-up rate', pct(g.booths_at_reporting_markets, g.reported_vendors), `Storefronts vs the ${g.reported_vendors} vendors Markets report`)}
          {tile('Paying Storefronts', g.paying_booths, `of ${g.active_booths} active`)}
          {tile('Est. monthly revenue', money(Math.round(mrr)), 'active subscriptions at list prices')}
          {tile('Repeat scanners', r.engagement.repeat_scanners, 'shoppers who scanned on 2+ days')}
        </div>

        <h3 style={{ margin: 0 }}>Growth</h3>
        <div className="grid">
          {tile('Visitors', g.visitors)}{tile('Started sign-up', g.signups_started, `${pct(g.signups_started, g.visitors)} of visitors`)}
          {tile('New accounts', g.new_accounts, `${g.total_accounts} total`)}{tile('New Markets', g.new_markets)}{tile('New Storefronts', g.new_booths)}
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Visitors by day</h3>
          {g.visitors === 0 ? <p className="small muted">No visits recorded in this range yet. Tracking started December 5, 2026.</p> : <>
            <div role="img" aria-label={`Visitors by day, highest ${max}`} style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 140, borderBottom: '1px solid var(--line)' }}>
              {g.daily.map((d) => <div key={d.day} title={`${shortDate(d.day + 'T12:00')}: ${d.visitors} visitors, ${d.accounts} new accounts`}
                style={{ flex: 1, minWidth: 2, height: `${(d.visitors / max) * 100}%`, background: 'var(--teal)', borderRadius: '3px 3px 0 0' }} />)}
            </div>
            <div className="row small muted" style={{ justifyContent: 'space-between' }}><span>{shortDate(range.from + 'T12:00')}</span><span>Busiest day: {max} visitors</span><span>{shortDate(range.to + 'T12:00')}</span></div>
          </>}
        </div>
        <div className="split">
          <div className="main-col card table-wrap"><h3 style={{ marginTop: 0 }}>Where visitors came from</h3>
            <p className="small muted">The tag on each QR code or link (?src=…). "(direct)" means no tag.</p>
            <table><thead><tr><th>Source</th><th>Visitors</th><th>New accounts</th><th>Sign-up rate</th></tr></thead>
              <tbody>{g.sources.map((s) => <tr key={s.src}><td>{s.src}</td><td>{s.visitors}</td><td>{s.accounts}</td><td>{pct(s.accounts, s.visitors)}</td></tr>)}</tbody></table></div>
          <div className="side-col card table-wrap"><h3 style={{ marginTop: 0 }}>Top pages</h3>
            <table><tbody>{g.top_pages.map((p) => <tr key={p.path}><td className="small">{p.path}</td><td>{p.views}</td></tr>)}</tbody></table></div>
        </div>

        <h3 style={{ margin: 0 }}>Engagement</h3>
        <div className="grid">
          {tile('QR scans', r.engagement.scans)}{tile('Shoppers who scanned', r.engagement.scanners)}{tile('Ratings', r.engagement.ratings)}
          {tile('New follows', r.engagement.follows)}{tile('Routes saved', r.engagement.routes_saved)}{tile('Directions opened', r.engagement.directions_opened)}
          {tile('Seller messages sent', r.engagement.seller_messages, `${r.engagement.message_recipients} deliveries`)}
        </div>

        <h3 style={{ margin: 0 }}>Games and prizes</h3>
        <div className="grid">
          {tile('Games held', r.games.games_held)}{tile('Games coming up', r.games.games_scheduled, r.games.games_needing_prize ? `${r.games.games_needing_prize} need a prize` : undefined)}
          {tile('Bingo players', r.games.bingo_players, `${r.games.bingo_finishers} finished`)}{tile('Prizes awarded', r.games.prizes_awarded, `${r.games.prizes_redeemed} redeemed`)}
          {tile('Coupons issued', r.games.coupons_issued, `${r.games.coupons_redeemed} redeemed`)}{tile('Gifts left in prize bank', r.games.prize_bank_available)}
        </div>

        <h3 style={{ margin: 0 }}>Money</h3>
        <div className="grid">
          {tile('Invoices paid', money(r.money.invoices_paid_cents / 100))}{tile('Invoices open', money(r.money.invoices_open_cents / 100))}
          {tile('Featured ads paid', money(r.money.ads_paid_cents / 100), `${r.money.ads_running} running now`)}
        </div>
        <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Subscriptions</h3>
          <table><thead><tr><th>Account</th><th>Status</th><th>Plan</th><th>Count</th></tr></thead>
            <tbody>{r.money.subscriptions.map((s) => <tr key={s.type + s.status + s.plan}><td>{s.type}</td><td>{s.status.replace(/_/g, ' ')}</td><td>{s.plan}</td><td>{s.count}</td></tr>)}</tbody></table>
          <p className="small muted" style={{ margin: 0 }}>Payments are in Stripe test mode until launch, so these are not real revenue yet.</p></div>

        <h3 style={{ margin: 0 }}>Account health</h3>
        <div className="grid">
          {tile('Past due now', r.health.past_due)}{tile('Lapsed in this range', r.health.lapsed_in_range)}
          {tile('Setup fee due', r.health.setup_fee_due)}{tile('Open help tickets', r.health.open_tickets)}
        </div>
      </>}
    </div>
  )
}
