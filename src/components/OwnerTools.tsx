import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { shortDate } from '../lib/util'
import { Msg } from './ui'

type Kind = 'market' | 'storefront'
type Daily = { day: string; scans: number; customers: number }
type Booth = { name: string; booth: string | null; scans: number; customers: number; followers: number; redeemed: number }
type AdRow = { headline: string; plan: string; price_cents: number; paid: boolean; status: string; starts_on: string; ends_on: string; views: number; clicks: number; route_adds: number }
type MsgRow = { title: string; sent_at: string; recipients: number; skipped: number }
type Report = {
  from: string; to: string; scans: number; customers: number; new_customers: number; repeat_customers: number; reachable: number
  new_signups: number; optouts: number; followers: number; coupons_issued: number; coupons_redeemed: number; reviews: number; avg_stars: number | null
  daily: Daily[]; by_booth: Booth[] | null; ads: AdRow[]; ad_spend_cents: number; subscription: { plan: string | null; status: string } | null; messages: MsgRow[]
}
type Customer = { name: string; town: string | null; scans: number; first_visit: string | null; last_visit: string | null; booths: number | null; reachable: boolean }

const iso = (d: Date) => d.toISOString().slice(0, 10)
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d) }
const usd = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`
const PLAN = { week: '7 days', month: '30 days', season: '90 days', comp: 'Free week', house: 'House' } as Record<string, string>

export function csv(name: string, rows: (string | number | null | boolean)[][]) {
  const text = rows.map((r) => r.map((v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }).join(',')).join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** Reports: customer activity and spending for a date range. */
export function OwnerReports({ type, id, name }: { type: Kind; id: string; name: string }) {
  const [range, setRange] = useState({ from: daysAgo(29), to: iso(new Date()) })
  const [r, setR] = useState<Report | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    setErr(null)
    supabase.rpc('owner_report', { p_type: type, p_id: id, p_from: range.from, p_to: range.to })
      .then(({ data, error }) => { if (error) setErr(errText(error)); else setR(data as Report) })
  }, [type, id, range])

  const days = useMemo(() => {
    if (!r) return [] as Daily[]
    const map = new Map(r.daily.map((d) => [d.day, d]))
    const out: Daily[] = []
    for (let d = new Date(range.from + 'T12:00'); iso(d) <= range.to; d.setDate(d.getDate() + 1)) out.push(map.get(iso(d)) ?? { day: iso(d), scans: 0, customers: 0 })
    return out
  }, [r, range])
  const max = Math.max(1, ...days.map((d) => d.scans))

  function exportCsv() {
    if (!r) return
    const rows: (string | number | null | boolean)[][] = [[`${name} report`, `${r.from} to ${r.to}`], [],
      ['Measure', 'Value'], ['QR scans', r.scans], ['Customers who scanned', r.customers], ['New customers', r.new_customers], ['Repeat customers', r.repeat_customers],
      ['Customers you can message', r.reachable], ['New sign-ups', r.new_signups], ['Turned off your messages', r.optouts], ['Followers', r.followers],
      ['Coupons issued', r.coupons_issued], ['Coupons redeemed', r.coupons_redeemed], ['Reviews', r.reviews], ['Average stars', r.avg_stars], ['Ad spend', usd(r.ad_spend_cents)], [],
      ['Day', 'Scans', 'Customers'], ...r.daily.map((d) => [d.day, d.scans, d.customers])]
    if (r.by_booth?.length) rows.push([], ['Booth', 'Number', 'Scans', 'Customers', 'Followers', 'Coupons redeemed'], ...r.by_booth.map((b) => [b.name, b.booth, b.scans, b.customers, b.followers, b.redeemed]))
    if (r.ads.length) rows.push([], ['Ad', 'Length', 'Price', 'Paid', 'Status', 'Start', 'End', 'Views', 'Clicks', 'Route adds'], ...r.ads.map((a) => [a.headline, PLAN[a.plan] ?? a.plan, usd(a.price_cents), a.paid, a.status, a.starts_on, a.ends_on, a.views, a.clicks, a.route_adds]))
    if (r.messages.length) rows.push([], ['Message', 'Sent', 'Delivered', 'Held back (weekly limit)'], ...r.messages.map((m) => [m.title, m.sent_at, m.recipients, m.skipped]))
    csv(`${name.replace(/[^\w]+/g, '-')}-${r.from}-to-${r.to}.csv`, rows)
  }

  const tile = (l: string, v: string | number | null, hint?: string) => (
    <div key={l} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--teal)' }}>{v ?? '–'}</div>{hint && <div className="small muted">{hint}</div>}</div>)

  return (
    <div className="stack">
      <div className="card row" style={{ flexWrap: 'wrap', gap: '.5rem', alignItems: 'flex-end' }}>
        {[[6, '7 days'], [29, '30 days'], [89, '90 days'], [364, '12 months']].map(([n, l]) =>
          <button key={l} className={range.from === daysAgo(n as number) && range.to === iso(new Date()) ? '' : 'secondary'} onClick={() => setRange({ from: daysAgo(n as number), to: iso(new Date()) })}>{l}</button>)}
        <label>From<input type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label>To<input type="date" value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        <button className="secondary" onClick={exportCsv} disabled={!r}>Download CSV</button>
        <button className="secondary" onClick={() => window.print()}>Print</button>
      </div>
      <Msg text={err} kind="error" />
      {r && <>
        <h3 style={{ margin: 0 }}>Customer activity</h3>
        <div className="grid">
          {tile('QR scans', r.scans)}{tile('Customers who scanned', r.customers)}{tile('New customers', r.new_customers, 'first scan in this range')}
          {tile('Repeat customers', r.repeat_customers, 'came back on another day')}{tile('Customers you can message', r.reachable, 'right now')}
          {tile('New sign-ups', r.new_signups)}{tile('Turned off your messages', r.optouts)}{tile('Followers', r.followers)}
          {tile('Coupons issued', r.coupons_issued)}{tile('Coupons redeemed', r.coupons_redeemed)}{tile('Average stars', r.avg_stars)}
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Scans by day</h3>
          {r.scans === 0 ? <p className="small muted">No scans in this range yet.</p> : (
            <div role="img" aria-label={`Scans by day, highest ${max}`} style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 140, borderBottom: '1px solid var(--line, #ddd)' }}>
              {days.map((d) => <div key={d.day} title={`${shortDate(d.day + 'T12:00')}: ${d.scans} scans, ${d.customers} customers`}
                style={{ flex: 1, minWidth: 2, height: `${(d.scans / max) * 100}%`, background: 'var(--teal)', borderRadius: '3px 3px 0 0' }} />)}
            </div>)}
          {r.scans > 0 && <div className="row small muted" style={{ justifyContent: 'space-between' }}><span>{shortDate(range.from + 'T12:00')}</span><span>Busiest day: {max} scans</span><span>{shortDate(range.to + 'T12:00')}</span></div>}
        </div>
        {r.by_booth && (
          <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>By booth</h3><table>
            <thead><tr><th>Booth</th><th>Scans</th><th>Customers</th><th>Followers</th><th>Coupons redeemed</th></tr></thead>
            <tbody>{r.by_booth.map((b) => <tr key={b.name + b.booth}><td>{b.name}{b.booth && <span className="muted"> · {b.booth}</span>}</td><td>{b.scans}</td><td>{b.customers}</td><td>{b.followers}</td><td>{b.redeemed}</td></tr>)}</tbody>
          </table></div>)}
        <h3 style={{ margin: 0 }}>Spending</h3>
        <div className="grid">
          {tile('Featured ad spend', usd(r.ad_spend_cents), 'paid ads running in this range')}
          {tile('Subscription', r.subscription?.plan ? (r.subscription.plan === 'annual' ? 'Yearly' : 'Monthly') : 'None', r.subscription?.status?.replace(/_/g, ' '))}
        </div>
        {r.ads.length > 0 && (
          <div className="card table-wrap"><table>
            <thead><tr><th>Ad</th><th>Length</th><th>Cost</th><th>Dates</th><th>Results</th></tr></thead>
            <tbody>{r.ads.map((a, i) => <tr key={i}><td>{a.headline}<div className="small muted">{a.status}{!a.paid && a.price_cents > 0 ? ', not paid' : ''}</div></td>
              <td className="small">{PLAN[a.plan] ?? a.plan}</td><td>{a.price_cents ? usd(a.price_cents) : 'Free'}</td>
              <td className="small">{shortDate(a.starts_on + 'T12:00')} – {shortDate(a.ends_on + 'T12:00')}</td>
              <td className="small">{a.views} views · {a.clicks} clicks · {a.route_adds} route adds{a.views > 0 && ` · ${((a.clicks / a.views) * 100).toFixed(1)}% clicked`}</td></tr>)}</tbody>
          </table></div>)}
        <p className="small muted" style={{ margin: 0 }}>Subscription receipts come by email from Stripe. Customer numbers count signed-in shoppers who scanned your QR codes.</p>
      </>}
    </div>
  )
}

/** Customer list: names shortened, no email or phone. */
export function OwnerCustomers({ type, id, name }: { type: Kind; id: string; name: string }) {
  const [rows, setRows] = useState<Customer[] | null>(null)
  const [q, setQ] = useState('')
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    supabase.rpc('owner_customers', { p_type: type, p_id: id }).then(({ data, error }) => { if (error) setErr(errText(error)); else setRows((data ?? []) as Customer[]) })
  }, [type, id])
  const shown = (rows ?? []).filter((c) => !q || `${c.name} ${c.town ?? ''}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="stack">
      <div className="card stack">
        <p className="small muted" style={{ margin: 0 }}>
          {type === 'market' ? 'Shoppers who scanned any booth in your Market or signed up for your news.' : 'Shoppers who scanned your QR code, follow you, or signed up for your news.'}{' '}
          For their privacy you see first names and towns only. Reach them with the Messages tab; Treasure Route delivers it.
        </p>
        <div className="row" style={{ gap: '.5rem', flexWrap: 'wrap' }}>
          <input placeholder="Search name or town" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
          <button className="secondary" disabled={!rows?.length} onClick={() => csv(`${name.replace(/[^\w]+/g, '-')}-customers.csv`,
            [['Name', 'Town', 'Scans', ...(type === 'market' ? ['Booths visited'] : []), 'First visit', 'Last visit', 'Gets your messages'],
              ...(rows ?? []).map((c) => [c.name, c.town, c.scans, ...(type === 'market' ? [c.booths] : []), c.first_visit?.slice(0, 10) ?? '', c.last_visit?.slice(0, 10) ?? '', c.reachable ? 'Yes' : 'No'])])}>Download CSV</button>
        </div>
      </div>
      <Msg text={err} kind="error" />
      {rows && (rows.length === 0 ? <p className="muted">No customers yet. They show up here after they scan your QR code.</p> : (
        <div className="card table-wrap"><p className="small muted" style={{ marginTop: 0 }}>{rows.length} customers · {rows.filter((c) => c.reachable).length} get your messages</p><table>
          <thead><tr><th>Name</th><th>Town</th><th>Scans</th>{type === 'market' && <th>Booths</th>}<th>Last visit</th><th>Messages</th></tr></thead>
          <tbody>{shown.map((c, i) => <tr key={i}><td>{c.name}</td><td className="small">{c.town ?? ''}</td><td>{c.scans}</td>{type === 'market' && <td>{c.booths}</td>}
            <td className="small">{c.last_visit ? shortDate(c.last_visit) : 'Signed up'}</td><td className="small">{c.reachable ? 'Yes' : 'Off'}</td></tr>)}</tbody>
        </table></div>))}
    </div>
  )
}

type Status = { reachable: number; last_sent_at: string | null; next_allowed_at: string | null }
/** Weekly message to customers, delivered by Treasure Route. */
export function OwnerMessages({ type, id, name }: { type: Kind; id: string; name: string }) {
  const [st, setSt] = useState<Status | null>(null)
  const [past, setPast] = useState<{ id: string; title: string; body: string; sent_at: string; recipient_count: number; skipped_count: number }[]>([])
  const [f, setF] = useState({ title: '', body: '' })
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    const [s, p] = await Promise.all([
      supabase.rpc('message_status', { p_type: type, p_id: id }),
      supabase.from('seller_messages').select('id, title, body, sent_at, recipient_count, skipped_count').eq(type === 'market' ? 'market_id' : 'storefront_id', id).order('sent_at', { ascending: false }).limit(20)])
    if (s.error) setErr(errText(s.error)); else setSt(s.data as Status)
    setPast(p.data ?? [])
  }, [type, id])
  useEffect(() => { void load() }, [load])

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!confirm(`Send "${f.title}" to ${st?.reachable ?? 0} customers now? You can send one message a week.`)) return
    setBusy(true); setErr(null); setMsg(null)
    const { data, error } = await supabase.rpc('send_seller_message', { p_type: type, p_id: id, p_title: f.title, p_body: f.body })
    setBusy(false)
    if (error) { setErr(errText(error)); return }
    const r = data as { sent: number; skipped: number }
    setMsg(`Sent to ${r.sent} customers.${r.skipped ? ` ${r.skipped} already got 3 messages from sellers this week, so it was held back for them.` : ''}`)
    setF({ title: '', body: '' }); await load()
  }
  const locked = !!st?.next_allowed_at
  return (
    <div className="stack">
      <form className="card stack" onSubmit={send}>
        <h3 style={{ margin: 0 }}>Message your customers</h3>
        <p className="small muted" style={{ margin: 0 }}>
          Goes to the {st?.reachable ?? '…'} customers who {type === 'market' ? 'scanned a booth in your Market' : 'scanned your QR code or follow you'} and have not turned you off.
          It arrives in their Treasure Route inbox from "{name}". Their email address stays private.
        </p>
        {locked && <Msg kind="warn" text={`You sent your message for this week. Your next one can go out ${new Date(st!.next_allowed_at!).toLocaleString('en-US', { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`} />}
        <label>Title (60 characters)<input required minLength={3} maxLength={60} value={f.title} disabled={locked} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Half off all glassware Saturday" /></label>
        <label>Message (500 characters)<textarea required minLength={3} maxLength={500} rows={4} value={f.body} disabled={locked} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="New load of Fiesta ware just came in. Show this message at booth 14 for 10% off." /></label>
        <div className="small muted">{f.body.length}/500</div>
        <button type="submit" disabled={busy || locked || !st?.reachable}>{st?.reachable ? `Send to ${st.reachable} customers` : 'No customers to message yet'}</button>
        <p className="small muted" style={{ margin: 0 }}>One message a week. Keep it to sales, new arrivals and events. Every message tells shoppers how to turn you off.</p>
      </form>
      <Msg text={msg} /><Msg text={err} kind="error" />
      {past.length > 0 && (
        <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Sent</h3><table>
          <thead><tr><th>Message</th><th>Sent</th><th>Delivered</th></tr></thead>
          <tbody>{past.map((p) => <tr key={p.id}><td><strong>{p.title}</strong><div className="small muted">{p.body}</div></td><td className="small">{shortDate(p.sent_at)}</td>
            <td className="small">{p.recipient_count}{p.skipped_count ? ` (${p.skipped_count} held back)` : ''}</td></tr>)}</tbody>
        </table></div>)}
    </div>
  )
}
