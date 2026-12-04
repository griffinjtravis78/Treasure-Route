import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Msg, StarPicker, Stars } from '../components/ui'
import { useApp } from '../lib/state'
import { useRatings } from '../lib/ratings'
import { errText, supabase, type Offer, type Product } from '../lib/supabase'
import { money, shortDate } from '../lib/util'

export default function StorefrontPage() {
  const { id } = useParams()
  const { dir, session } = useApp()
  const [refresh, setRefresh] = useState(0)
  const ratings = useRatings(refresh)
  const [products, setProducts] = useState<Product[]>([])
  const [offers, setOffers] = useState<Offer[]>([])
  const [following, setFollowing] = useState(false)
  const [stars, setStars] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    supabase.from('products').select('*').eq('storefront_id', id).order('created_at', { ascending: false }).then(({ data }) => setProducts((data ?? []) as Product[]))
    supabase.from('offers').select('*').eq('storefront_id', id).eq('active', true).then(({ data }) => setOffers((data ?? []) as Offer[]))
    if (session) supabase.from('follows').select('storefront_id').eq('storefront_id', id).then(({ data }) => setFollowing((data ?? []).length > 0))
  }, [id, session])

  const s = dir.storefronts.find((x) => x.id === id)
  if (dir.loading) return <p className="muted">Loading…</p>
  if (!s) return <p>Storefront not found. <Link to="/">Back to the map</Link></p>
  const m = dir.markets.find((x) => x.id === s.market_id)
  const salesAllowed = !!m?.allow_vendor_sales
  const cats = dir.sfCats.filter((c) => c.storefront_id === s.id).map((c) => dir.categories.find((x) => x.id === c.category_id)?.name).filter(Boolean)
  const today = new Date().toISOString().slice(0, 10)
  const live = offers.filter((o) => o.starts_on <= today && (!o.ends_on || o.ends_on >= today))
  const sales = live.filter((o) => o.kind === 'sale')
  const reviewDiscount = live.find((o) => o.kind === 'review_discount')
  const signupReward = live.find((o) => o.kind === 'signup_reward')

  const done = (t: string) => { setErr(null); setMsg(t) }

  async function review(n: number) {
    setStars(n); setMsg(null)
    const { data, error } = await supabase.rpc('leave_review', { p_stars: n, p_storefront_id: s!.id })
    if (error) { setErr(errText(error)); return }
    setRefresh((x) => x + 1)
    if (data?.coupon_serial) done(`Thanks for your review! A ${reviewDiscount?.percent_off ?? ''}% discount is in your wallet (${data.coupon_serial}).`)
    else done(data?.updated ? 'Your review was updated.' : 'Thanks for your review!')
  }
  async function toggleFollow() {
    if (following) { await supabase.from('follows').delete().eq('storefront_id', s!.id); setFollowing(false); done('Unfollowed.'); return }
    const { error } = await supabase.from('follows').insert({ user_id: session!.user.id, storefront_id: s!.id })
    if (error) setErr(errText(error)); else { setFollowing(true); done(`You'll be notified when ${s!.name} posts new items.`) }
  }
  async function signup() {
    const { data, error } = await supabase.rpc('opt_in', { p_target_type: 'storefront', p_storefront_id: s!.id })
    if (error) { setErr(errText(error)); return }
    if (data?.coupon_serial) done(`You're on the list! Your sign-up reward is in your wallet (${data.coupon_serial}).`)
    else done(data?.new ? "You're on the list!" : "You're already on this list.")
  }
  async function claim(o: Offer) {
    const { data, error } = await supabase.rpc('claim_offer', { p_offer_id: o.id })
    if (error) setErr(errText(error)); else done(`Certified sales flyer saved to your wallet: ${data}. Show it at checkout.`)
  }

  return (
    <div className="split">
      <div className="main-col stack">
        <div className="card">
          <p className="small muted" style={{ marginBottom: '.25rem' }}><Link to={`/market/${m?.id}`}>{m?.name}</Link> · {m?.city}, {m?.state}</p>
          <h1>{s.name}</h1>
          <p><span className="pill coral">Booth {s.booth_number}</span> {cats.map((c) => <span key={c} className="pill" style={{ marginRight: 4 }}>{c}</span>)}</p>
          {s.description && <p>{s.description}</p>}
          <Stars value={ratings[s.id]?.avg ?? null} count={ratings[s.id]?.count} />
        </div>

        {salesAllowed && sales.map((o) => (
          <div key={o.id} className="coupon">
            <span className="pill coral">Certified sale</span>
            <h2 style={{ marginTop: '.4rem' }}>{o.title}</h2>
            <p className="small muted">{o.percent_off}% off{o.ends_on ? ` · through ${shortDate(o.ends_on + 'T12:00')}` : ''}{o.terms ? ` · ${o.terms}` : ''}</p>
            {session ? <button className="coral" onClick={() => claim(o)}>Save flyer to my wallet</button>
              : <p className="small"><Link to="/account">Sign in</Link> to save this flyer.</p>}
          </div>
        ))}

        <div className="card">
          <h2>Items ({products.length})</h2>
          {products.length === 0 && <p className="muted">No items posted yet.</p>}
          <div className="grid">
            {products.map((p) => (
              <div key={p.id} className="card">
                {p.photo_url ? <img src={p.photo_url} alt={p.title} style={{ borderRadius: 8 }} />
                  : <div style={{ height: 110, borderRadius: 8, background: 'var(--teal-soft)', display: 'grid', placeItems: 'center' }} className="muted small">No photo</div>}
                <strong style={{ display: 'block', marginTop: '.5rem' }}>{p.title}</strong>
                <div className="small muted">{p.description}</div>
                <div style={{ fontWeight: 600, marginTop: '.25rem' }}>{money(p.price)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <aside className="side-col stack">
        <div className="card">
          <h3>Rate this booth</h3>
          {reviewDiscount && salesAllowed && <p className="small">Leave any review and get <strong>{reviewDiscount.percent_off}% off</strong>.</p>}
          {session ? <StarPicker value={stars} onPick={review} /> : <p className="small"><Link to="/account">Sign in</Link> to leave a review.</p>}
          <hr className="hr" />
          <h3>Stay in touch</h3>
          {session ? (
            <div className="stack">
              <button className="secondary" onClick={toggleFollow}>{following ? '✓ Following' : 'Follow for new items'}</button>
              <button className="secondary" onClick={signup}>Join {s.name}'s list{signupReward && salesAllowed ? ` (${signupReward.percent_off}% off)` : ''}</button>
            </div>
          ) : <p className="small"><Link to="/account">Sign in</Link> to follow and join the list.</p>}
          <div style={{ marginTop: '.75rem' }}><Msg text={msg} /><Msg text={err} kind="error" /></div>
        </div>
      </aside>
    </div>
  )
}
