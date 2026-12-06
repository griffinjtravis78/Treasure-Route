import BoothMap from '../components/BoothMap'
import { isPaused } from '../components/Subscribe'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import MapView from '../components/MapView'
import { Msg, StarPicker, Stars, AccessibleBadge, FoodBadges } from '../components/ui'
import { useApp } from '../lib/state'
import { useRatings } from '../lib/ratings'
import { errText, supabase } from '../lib/supabase'
import { DAYS, hoursLine } from '../lib/util'

export default function MarketPage() {
  const { id } = useParams()
  const { dir, session, route, toggleRouteStop } = useApp()
  const [refresh, setRefresh] = useState(0)
  const ratings = useRatings(refresh)
  const [stars, setStars] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const m = dir.markets.find((x) => x.id === id)
  if (dir.loading) return <p className="muted">Loading…</p>
  if (!m) return <p>Market not found. <Link to="/">Back to the map</Link></p>

  const booths = dir.storefronts.filter((s) => s.market_id === m.id)
  if (isPaused(m.subscription_status) && m.owner_id !== session?.user.id) return (
    <div className="stack">
      <h1>{m.name}</h1>
      <p className="muted">This Market isn't listed on Treasure Route right now.{booths.length ? ' These booths here still are:' : ''}</p>
      {booths.length > 0 && <div className="grid">{booths.map((b) => <Link key={b.id} className="card" to={`/storefront/${b.id}`}><strong>{b.name}</strong>{b.booth_number && <div className="small muted">Booth {b.booth_number}</div>}</Link>)}</div>}
      <Link to="/">Back to the map</Link>
    </div>)
  const hours = DAYS.map((d, i) => ({ d, h: dir.hours.find((x) => x.market_id === m.id && x.day === i) }))
  const r = ratings[m.id]
  const inRoute = route.some((x) => x.id === m.id)

  async function review(n: number) {
    setStars(n); setErr(null); setMsg(null)
    const { data, error } = await supabase.rpc('leave_review', { p_stars: n, p_market_id: m!.id })
    if (error) { setErr(errText(error)); return }
    setMsg(data?.updated ? 'Your review was updated.' : 'Thanks for your review!')
    setRefresh((x) => x + 1)
  }

  async function follow() {
    setErr(null)
    const { error } = await supabase.rpc('opt_in', { p_target_type: 'market', p_market_id: m!.id })
    if (error) setErr(errText(error)); else setMsg(`You'll get news from ${m!.name}. Unsubscribe anytime in Account.`)
  }

  async function claim() {
    setErr(null)
    const { error } = await supabase.rpc('claim_market', { p_market_id: m!.id })
    if (error) { setErr(errText(error)); return }
    setMsg('Claim sent. An admin will approve it, then you can manage it from My Market.')
    await dir.reload()
  }

  return (
    <div className="split">
      <div className="main-col stack">
        <div className="card">
          {m.photo_url && <img src={m.photo_url} alt={`Storefront of ${m.name}`} style={{ borderRadius: 10, marginBottom: '.75rem' }} />}
          <h1>{m.name}</h1>
          <p className="muted">{[m.street, m.city, m.state, m.zip].filter(Boolean).join(', ')}</p>
          <Stars value={r?.avg ?? null} count={r?.count} />
          <div className="row" style={{ marginTop: '.75rem' }}>
            <button className={inRoute ? 'secondary' : ''} onClick={() => toggleRouteStop({ kind: 'market', id: m.id, name: m.name, lat: m.lat, lng: m.lng, city: m.city })}>
              {inRoute ? '✓ In my route' : 'Add to route'}</button>
            {m.phone && <a className="btn secondary" href={`tel:${m.phone}`}>Call</a>}
            {m.website && <a className="btn secondary" href={m.website} target="_blank" rel="noreferrer">Website</a>}
          </div>
          {m.status === 'unclaimed' && (
            <div className="notice" style={{ marginTop: '1rem' }}>
              <strong>Own this Market?</strong> Claim this listing to manage hours, photos and booths.{' '}
              {session ? <button className="ghost" onClick={claim}>Claim it</button> : <Link to="/account">Sign in to claim it</Link>}
            </div>
          )}
          {m.wheelchair_accessible === true && <p style={{ marginTop: '.75rem' }}><AccessibleBadge notes={m.accessibility_notes} />{m.accessibility_notes && <span className="small"> {m.accessibility_notes}</span>}</p>}
          {(m.has_refreshments || m.has_food) && <p style={{ marginTop: '.75rem' }}><FoodBadges refreshments={m.has_refreshments} food={m.has_food} notes={m.food_notes} />{m.food_notes && <span className="small"> {m.food_notes}</span>}</p>}
          {m.wheelchair_accessible === false && <p className="small muted" style={{ marginTop: '.75rem' }}>The Market says it is not wheelchair accessible.{m.accessibility_notes ? ` ${m.accessibility_notes}` : ''}</p>}
          <p className="small" style={{ marginTop: '.75rem' }}>
            {m.sq_ft ? `${m.sq_ft.toLocaleString('en-US')} sq ft` : 'Size not listed'} · {m.vendor_count ? `${m.vendor_count.toLocaleString('en-US')} vendors` : 'Vendor count not listed'} · {dir.storefronts.filter((s) => s.market_id === m.id).length} booths on Treasure Route
          </p>
        </div>

        <BoothMap marketId={m.id} />
        <div className="card">
          <h2>Booths on Treasure Route ({booths.length})</h2>
          {booths.length === 0 && <p className="muted">No Storefronts have joined yet.</p>}
          <div className="grid">
            {booths.map((s) => {
              const cats = dir.sfCats.filter((c) => c.storefront_id === s.id).map((c) => dir.categories.find((x) => x.id === c.category_id)?.name).filter(Boolean)
              return (
                <Link key={s.id} to={`/storefront/${s.id}`} className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
                  <strong style={{ color: 'var(--teal)' }}>{s.name}</strong>
                  <div className="small muted">Booth {s.booth_number}</div>
                  <div className="small" style={{ marginTop: '.35rem' }}>{cats.slice(0, 3).join(' · ')}</div>
                  <Stars value={ratings[s.id]?.avg ?? null} count={ratings[s.id]?.count} />
                </Link>
              )
            })}
          </div>
        </div>

        <MapView pins={[{ id: m.id, lat: m.lat, lng: m.lng, kind: 'market' }]} height={260} />
      </div>

      <aside className="side-col stack">
        <div className="card">
          <h3>Hours</h3>
          <table><tbody>
            {hours.map(({ d, h }, i) => (
              <tr key={d} style={i === new Date().getDay() ? { fontWeight: 600 } : undefined}><td>{d}</td><td>{hoursLine(h)}</td></tr>
            ))}
          </tbody></table>
        </div>
        <div className="card">
          <h3>Rate this Market</h3>
          {session ? <StarPicker value={stars} onPick={review} /> : <p className="small"><Link to="/account">Sign in</Link> to leave a review.</p>}
          <hr className="hr" />
          <h3>Get news and deals</h3>
          {session ? <button className="secondary" onClick={follow}>Sign up for {m.name} news</button>
            : <p className="small"><Link to="/account">Sign in</Link> to sign up.</p>}
          <div style={{ marginTop: '.75rem' }}><Msg text={msg} /><Msg text={err} kind="error" /></div>
        </div>
      </aside>
    </div>
  )
}
