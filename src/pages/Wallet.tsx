import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { QR } from '../components/ui'
import ShareWin from '../components/ShareWin'
import { redeemUrl } from '../lib/config'
import { useApp } from '../lib/state'
import { supabase, type Coupon } from '../lib/supabase'
import { shortDate } from '../lib/util'

const KIND: Record<string, string> = { prize: 'Prize certificate', sale: 'Certified sales flyer', review_discount: 'Review discount', signup_reward: 'Sign-up reward' }

export default function Wallet() {
  const { session, dir } = useApp()
  const [coupons, setCoupons] = useState<Coupon[]>([])
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    if (!session) return
    supabase.from('coupons').select('*').order('issued_at', { ascending: false }).then(({ data }) => setCoupons((data ?? []) as Coupon[]))
  }, [session])

  if (!session) return <p><Link to="/account">Sign in</Link> to see your wallet.</p>
  const now = Date.now()
  const status = (c: Coupon) => (c.status === 'active' && c.expires_at && new Date(c.expires_at).getTime() < now ? 'expired' : c.status)
  const active = coupons.filter((c) => status(c) === 'active')
  const past = coupons.filter((c) => status(c) !== 'active')

  const provider = (c: Coupon) => {
    const st = dir.stops.find((x) => x.id === c.stop_id)
    if (st) return { name: st.name, phone: st.phone }
    const s = dir.storefronts.find((x) => x.id === c.storefront_id)
    const m = dir.markets.find((x) => x.id === (s?.market_id ?? c.market_id))
    return { name: s ? s.name : m?.name ?? 'the business', phone: m?.phone ?? null }
  }
  const where = (c: Coupon) => {
    const st = dir.stops.find((x) => x.id === c.stop_id)
    if (st) return `${st.name}${st.street ? `, ${st.street}` : ''}${st.city ? `, ${st.city}` : ''} (Stop Along the Way)`
    const s = dir.storefronts.find((x) => x.id === c.storefront_id)
    const m = dir.markets.find((x) => x.id === c.market_id)
    return s ? `${s.name}, Booth ${s.booth_number} · ${m?.name ?? ''}` : m?.name ?? ''
  }

  return (
    <div className="stack">
      <h1>My Wallet</h1>
      <p className="muted">Show a coupon to the clerk at checkout. Each one works once. Gifts and prizes are honored by the business that provides them, so check with that business that your gift is still valid before you make a purchase.</p>
      {active.length === 0 && <p className="card">No active coupons yet. Leave reviews, join booth lists and play the weekly game to earn them.</p>}
      <div className="grid">
        {active.map((c) => (
          <div key={c.id} className="coupon stack">
            <span className="pill coral">{KIND[c.kind] ?? c.kind}</span>
            <h3 style={{ margin: 0 }}>{c.title}</h3>
            {c.percent_off && <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--coral-dark)' }}>{c.percent_off}% off</div>}
            <div className="small">Honored at: {where(c)}</div>
            <div className="small">Serial <span className="serial">{c.serial}</span></div>
            <div className="small muted">Issued {shortDate(c.issued_at)} · {c.expires_at ? `Expires ${shortDate(c.expires_at)}` : 'No expiration'}</div>
            {c.kind === 'prize' && <div className="small muted">Promotional prize · no cash value</div>}
            {(c.kind === 'prize' || c.stop_id) && <div className="notice small" style={{ margin: 0 }}><strong>Before you buy:</strong> confirm with {provider(c).name}{provider(c).phone ? ` (${provider(c).phone})` : ''} that this gift is still valid.</div>}
            {open === c.id ? (
              <div style={{ textAlign: 'center' }}><QR text={redeemUrl(c.serial)} size={200} /><div className="small muted">Clerk: scan to redeem</div></div>
            ) : <button onClick={() => setOpen(c.id)}>Show at checkout</button>}
            {c.kind === 'prize' && <ShareWin prize={c.title} game={c.serial.startsWith('BB') ? 'Booth Bingo' : 'the Treasure Hunt'} />}
          </div>
        ))}
      </div>
      {past.length > 0 && (
        <>
          <h2>Used and expired</h2>
          <div className="grid">
            {past.map((c) => (
              <div key={c.id} className="coupon used">
                <strong>{c.title}</strong>
                <div className="small">Serial <span className="serial">{c.serial}</span></div>
                <div className="small muted">{status(c) === 'redeemed' ? `Used ${shortDate(c.redeemed_at)}` : 'Expired'}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
