import { useEffect, useState } from 'react'
import { ADDONS, MARKET_TIERS, PRICES, SETUP_FEE, SUB_LINKS } from '../lib/config'
import { errText, supabase } from '../lib/supabase'
import { Msg } from './ui'

type Acct = { id: string; subscription_status: string; plan: string | null; plan_tier?: string | null; past_due_since: string | null; setup_fee_due: boolean; bonus_month_pending: boolean; founding?: boolean }

export const isPaused = (status: string) => status === 'past_due' || status === 'lapsed' || status === 'canceled'
const fmt = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })

/** Subscription panel for a Market or Storefront owner: status, plans, the 7-day window and the day-6 offer. */
export default function Subscribe({ kind, email, acct, onChange }: { kind: 'market' | 'storefront'; email?: string; acct: Acct; onChange?: () => void }) {
  const [code, setCode] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const q = `?client_reference_id=${encodeURIComponent(acct.id)}${email ? `&prefilled_email=${encodeURIComponent(email)}` : ''}`
  const st = acct.subscription_status
  const needsFee = acct.setup_fee_due || st === 'lapsed' || st === 'canceled'
  const L = needsFee ? SUB_LINKS.setup : SUB_LINKS.renew
  const fee = SETUP_FEE[kind].toFixed(2)
  const plans = kind === 'market'
    ? [{ label: `$${PRICES.marketMonthly}/month`, url: L.marketMonthly }, { label: `$${PRICES.marketAnnual}/year (2 months free)`, url: L.marketAnnual }]
    : acct.founding
      ? [{ label: `Founding rate $${PRICES.storefrontFounding}/month, locked for life`, url: L.storefrontFounding }, { label: `$${PRICES.storefrontAnnual}/year`, url: L.storefrontAnnual }]
      : [{ label: `$${PRICES.storefrontMonthly}/month`, url: L.storefrontMonthly }, { label: `$${PRICES.storefrontAnnual}/year (2 months free)`, url: L.storefrontAnnual }]

  const since = acct.past_due_since ? new Date(acct.past_due_since) : null
  const deadline = since ? new Date(since.getTime() + 7 * 864e5) : null
  const day = since ? Math.floor((Date.now() - since.getTime()) / 864e5) + 1 : 0
  const daysLeft = deadline ? Math.max(0, Math.ceil((deadline.getTime() - Date.now()) / 864e5)) : 0
  const offerOpen = st === 'past_due' && day >= 6

  async function redeem() {
    setErr(null); setBusy(true)
    const { error } = await supabase.rpc('redeem_bonus_month', { p_type: kind, p_id: acct.id, p_code: code })
    setBusy(false)
    if (error) setErr(errText(error)); else { setCode(''); onChange?.() }
  }

  return (
    <div className="stack">
      {new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('paid') === '1' && <Msg text="Thanks! Your payment went through. Your status updates here within a minute." />}
      {st === 'past_due' && deadline && (
        <div className="card stack" style={{ borderLeft: '4px solid var(--coral)' }}>
          <h3 style={{ margin: 0 }}>Payment past due: your listing is paused</h3>
          <p style={{ margin: 0 }}>{kind === 'market' ? 'Shoppers can’t see your Market right now. Your booths stay listed.' : 'Shoppers can’t see your Storefront right now.'}{' '}
            Pay by <strong>{fmt(deadline)}</strong> ({daysLeft} {daysLeft === 1 ? 'day' : 'days'} left) to turn it back on with no setup fee. After that, the ${fee} setup fee applies to come back.</p>
        </div>)}
      {(st === 'lapsed' || st === 'canceled') && (
        <div className="card stack" style={{ borderLeft: '4px solid var(--coral)' }}>
          <h3 style={{ margin: 0 }}>Your service has ended</h3>
          <p style={{ margin: 0 }}>Your information is saved. Choose a plan to come back. The one-time ${fee} setup fee applies; if Treasure Route gave you a code, enter it at checkout.</p>
        </div>)}
      {offerOpen && (
        <div className="card stack" style={{ background: 'var(--teal-soft, #e6f4f1)' }}>
          <h3 style={{ margin: 0 }}>Offer: yearly plan with month 13 free</h3>
          {acct.bonus_month_pending ? <>
            <p style={{ margin: 0 }}>Code accepted. Buy the yearly plan here and your first renewal moves out one month, so you get 13 months for the price of 12.</p>
            <a className="btn coral" href={SUB_LINKS.bonus13[kind] + q} target="_blank" rel="noreferrer">Get the yearly plan + month 13 free (${kind === 'market' ? PRICES.marketAnnual : PRICES.storefrontAnnual})</a>
          </> : <>
            <p style={{ margin: 0 }}>Enter the code from your reminder (it's in your inbox) to unlock the offer.</p>
            <div className="row" style={{ gap: '.5rem' }}>
              <input aria-label="Offer code" placeholder="Code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} style={{ maxWidth: 200 }} />
              <button disabled={busy || code.length < 3} onClick={redeem}>Apply code</button>
            </div>
          </>}
          <Msg text={err} kind="error" />
        </div>)}
      <div className="card stack">
        <h3 style={{ margin: 0 }}>{kind === 'market' ? 'Market listing' : st === 'active' || st === 'trialing' ? 'Your plan' : 'Choose a plan'}</h3>
        {kind === 'market' && <p className="small muted" style={{ margin: 0 }}>Discovery only: your Market page, floor map, vendor directory, events and shopper analytics.</p>}
        {(st === 'active' || st === 'trialing') && <p className="small" style={{ margin: 0 }}>Active on the {acct.plan === 'annual' ? 'yearly' : 'monthly'} plan. Thank you!</p>}
        {plans.map((p) => <a key={p.label} className={`btn ${st === 'past_due' ? 'coral' : 'secondary'}`} href={p.url + q} target="_blank" rel="noreferrer">
          {st === 'past_due' ? 'Pay now: ' : ''}{p.label}{needsFee ? ` + $${fee} one-time setup fee` : ''}</a>)}
      </div>
      {kind === 'market' && <Tiers current={(st === 'active' || st === 'trialing') ? acct.plan_tier ?? 'listing' : null} q={q} />}
      <Addons kind={kind} acctId={acct.id} q={q} tier={acct.plan_tier ?? null} />
      <p className="small muted" style={{ margin: 0 }}>Have a promo code? Enter it on the checkout page under "Add promotion code". Annual billing gives two months free.</p>
      <p className="small muted" style={{ margin: 0 }}>Test mode: use card 4242 4242 4242 4242, any future date and any CVC. No real money moves.</p>
    </div>
  )
}

function Tiers({ current, q }: { current: string | null; q: string }) {
  return (
    <div className="stack">
      <h3 style={{ margin: '.5rem 0 0' }}>Run your whole Market on Treasure Route</h3>
      <p className="small muted" style={{ margin: 0 }}>Every plan includes setup, the Market listing and the training library. Switching plans replaces your current one.</p>
      <div className="grid">{MARKET_TIERS.map((t) => {
        const on = current === t.key
        return <div key={t.key} className="card stack" style={{ gap: '.4rem', ...(on ? { borderColor: 'var(--teal)', boxShadow: '0 0 0 2px var(--teal) inset' } : {}) }}>
          <div className="row" style={{ justifyContent: 'space-between' }}><strong>{t.name}</strong>{on && <span className="pill">Your plan</span>}</div>
          <div><span style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--teal)' }}>${t.monthly}</span><span className="small muted"> a month</span></div>
          <div className="small muted">{t.for}</div>
          <div className="small">{t.includes}</div>
          {!on && <div className="stack" style={{ gap: '.3rem', marginTop: 'auto' }}>
            <a className="btn" href={t.links.monthly + q} target="_blank" rel="noreferrer">${t.monthly}/month</a>
            <a className="btn secondary" href={t.links.annual + q} target="_blank" rel="noreferrer">${t.annual.toLocaleString()}/year (2 months free)</a></div>}
        </div>
      })}</div>
    </div>
  )
}

type Owned = { addon: string; quantity: number; status: string; created_at: string }
function Addons({ kind, acctId, q, tier }: { kind: 'market' | 'storefront'; acctId: string; q: string; tier: string | null }) {
  const [owned, setOwned] = useState<Owned[]>([])
  useEffect(() => {
    supabase.from('billing_addons').select('addon, quantity, status, created_at').eq('account_type', kind).eq('account_id', acctId).in('status', ['active', 'past_due', 'paid'])
      .then(({ data }) => setOwned((data ?? []) as Owned[]))
  }, [kind, acctId])
  const has = (k: string) => owned.find((o) => o.addon === k && o.status !== 'paid')
  const included = (k: string) => (k === 'social_pro' || k === 'extra_register') && tier === 'mall'
  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}>Add-ons</h3>
      <div className="table-wrap"><table><tbody>{ADDONS[kind].map((a) => {
        const own = has(a.key)
        return <tr key={a.name}><td><strong>{a.name}</strong><div className="small muted">{a.note}</div></td><td className="small" style={{ whiteSpace: 'nowrap' }}>{a.price}</td>
          <td style={{ textAlign: 'right' }}>{included(a.key) ? <span className="pill grey">Included in Mall</span>
            : own ? <span className="pill">Active{own.quantity > 1 ? ` × ${own.quantity}` : ''}</span>
            : a.link ? <a className="btn secondary" href={a.link + q} target="_blank" rel="noreferrer">Add</a>
            : a.key === 'hardware' ? <a className="btn ghost" href="mailto:help@mytreasureroute.com?subject=Hardware%20quote">Ask for a quote</a> : <span className="small muted">Per sale</span>}</td></tr>
      })}</tbody></table></div>
      {owned.some((o) => o.status === 'paid') && <p className="small" style={{ margin: 0 }}>Setup and data migration paid. Treasure Route will contact you to schedule it.</p>}
    </div>
  )
}
