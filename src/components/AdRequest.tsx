import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useApp } from '../lib/state'
import { errText, supabase } from '../lib/supabase'
import { uploadAdImage } from '../lib/upload'
import { shortDate } from '../lib/util'
import { Msg } from './ui'

type MyAd = { id: string; headline: string; image_url: string | null; plan: string; price_cents: number; paid: boolean; status: string; review_note: string | null; starts_on: string; ends_on: string; views: number; clicks: number; route_adds: number }
const PRICES = { storefront: { week: 10, month: 32, season: 75 }, market: { week: 25, month: 80, season: 190 } } as const
/** Stripe payment links by price in cents (test mode for now). */
const PAY_LINKS: Record<number, string> = {
  1000: 'https://buy.stripe.com/test_6oUaEY8ANdKX9phgDv6g805',
  3200: 'https://buy.stripe.com/test_fZu4gA8ANfT5eJB4UN6g806',
  7500: 'https://buy.stripe.com/test_4gM4gAeZb36jdFxdrj6g807',
  2500: 'https://buy.stripe.com/test_6oU9AU6sF0Yb8ld9b36g808',
  8000: 'https://buy.stripe.com/test_5kQ4gA18lgX9dFx72V6g809',
  19000: 'https://buy.stripe.com/test_aFa00k3gtayL6d51IB6g80a',
}
const PLAN_LABEL = { week: '7 days', month: '30 days (25% off)', season: '90 days (40% off)' } as const

/** Featured ad request with thumbnail upload, for a Market or a Storefront owner. */
export default function AdRequest({ type, ownerId, ownerName, freeWeek, onUsedFree }: { type: 'market' | 'storefront'; ownerId: string; ownerName: string; freeWeek?: boolean; onUsedFree?: () => void }) {
  const { session } = useApp()
  const today = new Date().toISOString().slice(0, 10)
  const [mine, setMine] = useState<MyAd[]>([])
  const [f, setF] = useState({ headline: '', body: '', plan: 'week' as keyof typeof PLAN_LABEL, radius: 50, start: today })
  const [img, setImg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => { const { data } = await supabase.rpc('my_ads'); setMine((data ?? []) as MyAd[]) }, [])
  useEffect(() => { void load() }, [load])

  async function pick(file: File | undefined) {
    if (!file || !session) return
    setErr(null); setBusy(true)
    try { setImg(await uploadAdImage(file, session.user.id)) } catch (e) { setErr(errText(e)) } finally { setBusy(false) }
  }
  async function send(e: FormEvent) {
    e.preventDefault(); setErr(null); setMsg(null)
    const { error } = await supabase.rpc('request_ad', { p_type: type, p_owner_id: ownerId, p_headline: f.headline, p_body: f.body || null,
      p_image_url: img, p_plan: f.plan, p_radius: f.radius, p_start: f.start })
    if (error) setErr(errText(error)); else { if (f.plan === 'week' && freeWeek) onUsedFree?.(); setMsg(f.plan === 'week' && freeWeek ? 'Free ad request sent. Treasure Route will review it before it runs.' : 'Ad request sent. Once Treasure Route approves it, a Pay now button appears below.'); setF({ ...f, headline: '', body: '' }); setImg(null); await load() }
  }
  function payUrl(a: MyAd) {
    const base = PAY_LINKS[a.price_cents]; if (!base) return null
    const q = new URLSearchParams({ client_reference_id: a.id })
    if (session?.user.email) q.set('prefilled_email', session.user.email)
    return `${base}?${q}`
  }
  const status = (a: MyAd) => a.status === 'approved' && a.paid && today >= a.starts_on && today <= a.ends_on ? 'Running' : a.status === 'approved' && !a.paid ? 'Approved, waiting for payment' : a.status[0].toUpperCase() + a.status.slice(1)

  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      <form className="card stack" onSubmit={send}>
        <h3 style={{ margin: 0 }}>Request a featured ad for {ownerName}</h3>
        <p className="small muted" style={{ margin: 0 }}>Your ad rotates in the Featured carousel under the map for shoppers near you, labeled Sponsored, with an Add to route button.</p>
        <div className="row" style={{ gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div className="ad-img" style={{ width: 160, height: 130 }}>{img ? <img src={img} alt="Ad thumbnail preview" /> : <span className="small muted" style={{ textAlign: 'center', padding: '.5rem' }}>No photo yet</span>}</div>
          <div className="stack" style={{ flex: 1, minWidth: 220 }}>
            <label>Thumbnail photo (JPG, PNG or WebP)<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => pick(e.target.files?.[0])} /></label>
            <p className="small muted" style={{ margin: 0 }}>{busy ? 'Uploading…' : 'We shrink it to fit. Use a photo you took or own the rights to: your booth, a best find, your storefront.'}</p>
          </div>
        </div>
        <label>Headline (60 characters)<input required maxLength={60} value={f.headline} onChange={(e) => setF({ ...f, headline: e.target.value })} placeholder="20% off enamelware this weekend" /></label>
        <label>Text (140 characters)<input maxLength={140} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="Farmhouse finds, old signs and tractor seats." /></label>
        <div className="form-grid">
          <label>Length<select value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value as keyof typeof PLAN_LABEL })}>
            {(Object.keys(PLAN_LABEL) as (keyof typeof PLAN_LABEL)[]).map((k) => <option key={k} value={k}>{PLAN_LABEL[k]}: {k === 'week' && freeWeek ? 'FREE (new Market)' : `$${PRICES[type][k]}`}</option>)}</select></label>
          <label>Show to shoppers within<select value={f.radius} onChange={(e) => setF({ ...f, radius: Number(e.target.value) })}>{[25, 50, 100, 200].map((r) => <option key={r} value={r}>{r} miles</option>)}</select></label>
          <label>Start date<input type="date" min={today} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
        </div>
        {freeWeek && <Msg kind="info" text="Welcome offer: your first 7-day featured ad is free." />}
        <button type="submit" disabled={busy}>Send ad request ({f.plan === 'week' && freeWeek ? 'free' : `$${PRICES[type][f.plan]}`})</button>
        <p className="small muted" style={{ margin: 0 }}>No charge until Treasure Route approves your ad. Then pay online by card with the Pay now button. No false claims, alcohol, tobacco, weapons or adult content.</p>
      </form>
      {mine.length > 0 && (
        <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Your ads</h3><table>
          <thead><tr><th>Ad</th><th>Dates</th><th>Status</th><th>Results</th></tr></thead>
          <tbody>{mine.map((a) => <tr key={a.id}><td>{a.image_url && <img src={a.image_url} alt="" style={{ width: 48, height: 40, objectFit: 'cover', borderRadius: 6, verticalAlign: 'middle', marginRight: 8 }} />}{a.headline}</td>
            <td className="small">{shortDate(a.starts_on + 'T12:00')} – {shortDate(a.ends_on + 'T12:00')}</td>
            <td className="small">{status(a)}{a.review_note && <div className="muted">{a.review_note}</div>}
              {a.status === 'approved' && !a.paid && a.price_cents > 0 && payUrl(a) && <div style={{ marginTop: 4 }}><a className="btn coral" href={payUrl(a)!} target="_blank" rel="noopener">Pay now (${(a.price_cents / 100).toFixed(0)})</a></div>}</td>
            <td className="small">{a.views} views · {a.clicks} clicks · {a.route_adds} route adds</td></tr>)}</tbody>
        </table></div>
      )}
    </div>
  )
}
