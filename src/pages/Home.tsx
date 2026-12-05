import { isPaused } from '../components/Subscribe'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import MapView, { type Bounds, type Pin } from '../components/MapView'
import AdCarousel from '../components/AdCarousel'
import { TruckTrail, AccessibleBadge, FoodBadges } from '../components/ui'
import { useApp } from '../lib/state'
import { useRatings } from '../lib/ratings'
import { supabase } from '../lib/supabase'
import { DAYS, isOpenNow, isOpenOn, miles, type LatLng } from '../lib/util'

export default function Home() {
  const { dir, route, toggleRouteStop } = useApp()
  const ratings = useRatings()
  const [keyword, setKeyword] = useState('')
  const [place, setPlace] = useState('')
  const [radius, setRadius] = useState(0)
  const [day, setDay] = useState(-1)
  const [accessible, setAccessible] = useState(false)
  const [wantFood, setWantFood] = useState(false)
  const [wantDrinks, setWantDrinks] = useState(false)
  const [category, setCategory] = useState(0)
  const [showStops, setShowStops] = useState(true)
  const [bounds, setBounds] = useState<Bounds | null>(null)
  const [inView, setInView] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [me, setMe] = useState<LatLng | null>(null)
  const [locMsg, setLocMsg] = useState('')
  const [productHits, setProductHits] = useState<string[]>([]) // storefront ids whose products match the keyword

  useEffect(() => {
    const k = keyword.trim()
    if (k.length < 3) { setProductHits([]); return }
    const t = setTimeout(async () => {
      const { data } = await supabase.from('products').select('storefront_id').ilike('title', `%${k}%`).limit(200)
      setProductHits([...new Set((data ?? []).map((p) => p.storefront_id as string))])
    }, 300)
    return () => clearTimeout(t)
  }, [keyword])

  function nearMe() {
    if (!navigator.geolocation) { setLocMsg('Location is not available in this browser.'); return }
    setLocMsg('Finding you…')
    navigator.geolocation.getCurrentPosition(
      (p) => { setMe({ lat: p.coords.latitude, lng: p.coords.longitude }); setLocMsg(''); if (!radius) setRadius(50) },
      () => setLocMsg('Location permission was denied. Try a city or zip instead.'),
    )
  }

  const visibleMarkets = dir.markets.filter((m) => (m.status === 'approved' || m.status === 'unclaimed') && !isPaused(m.subscription_status))

  // which storefronts match keyword / category
  const sfMatch = useMemo(() => {
    const k = keyword.trim().toLowerCase()
    return dir.storefronts.filter((s) => {
      if (category && !dir.sfCats.some((c) => c.storefront_id === s.id && c.category_id === category)) return false
      if (!k) return !!category
      const cats = dir.sfCats.filter((c) => c.storefront_id === s.id).map((c) => dir.categories.find((x) => x.id === c.category_id)?.name ?? '')
      return s.name.toLowerCase().includes(k) || (s.description ?? '').toLowerCase().includes(k)
        || cats.some((n) => n.toLowerCase().includes(k)) || productHits.includes(s.id)
    })
  }, [keyword, category, dir, productHits])

  const results = useMemo(() => {
    const k = keyword.trim().toLowerCase()
    const p = place.trim().toLowerCase()
    const centre = me
    return visibleMarkets.filter((m) => {
      if (p && !(m.city.toLowerCase().includes(p) || (m.zip ?? '').startsWith(p) || m.state.toLowerCase() === p)) return false
      if (day >= 0 && !isOpenOn(dir.hours, m.id, day)) return false
      if (accessible && m.wheelchair_accessible !== true) return false
      if (wantFood && m.has_food !== true) return false
      if (wantDrinks && m.has_refreshments !== true && m.has_food !== true) return false
      if (centre && radius && miles(centre, m) > radius) return false
      if (k || category) {
        const nameHit = k && (m.name.toLowerCase().includes(k) || m.city.toLowerCase().includes(k))
        if (!nameHit && !sfMatch.some((s) => s.market_id === m.id)) return false
      }
      return true
    }).map((m) => ({ m, dist: centre ? miles(centre, m) : null }))
      .sort((a, b) => (a.dist ?? 0) - (b.dist ?? 0) || a.m.name.localeCompare(b.m.name))
  }, [visibleMarkets, keyword, place, day, radius, me, category, sfMatch, dir.hours, accessible, wantFood, wantDrinks])

  const inRoute = (id: string) => route.some((r) => r.id === id)

  // the list: optionally only what the map shows, grouped by town (nearest town first)
  const listed = inView && bounds ? results.filter(({ m }) => m.lat >= bounds.s && m.lat <= bounds.n && m.lng >= bounds.w && m.lng <= bounds.e) : results
  const groups = Object.values(listed.reduce<Record<string, { key: string; items: typeof listed; dist: number | null }>>((acc, x) => {
    const key = `${x.m.city}, ${x.m.state}`
    const g = acc[key] ?? (acc[key] = { key, items: [], dist: null })
    g.items.push(x); if (x.dist != null) g.dist = g.dist == null ? x.dist : Math.min(g.dist, x.dist)
    return acc
  }, {})).sort((a, b) => (a.dist ?? 0) - (b.dist ?? 0) || b.items.length - a.items.length || a.key.localeCompare(b.key))
  const allOpen = groups.length > 0 && groups.every((g, gi) => open[g.key] ?? (gi === 0 || listed.length <= 6 || !!place.trim()))

  const pins: Pin[] = [
    ...results.map(({ m }) => ({
      id: m.id, lat: m.lat, lng: m.lng, kind: 'market' as const, picked: inRoute(m.id),
      popup: <div><strong>{m.name}</strong><br />{m.city}, {m.state}<br /><Link to={`/market/${m.id}`}>View Market</Link></div>,
    })),
    ...(showStops ? dir.stops.map((s) => ({
      id: s.id, lat: s.lat, lng: s.lng, kind: 'stop' as const, picked: inRoute(s.id),
      popup: <div><strong>{s.name}</strong><br />Stop Along the Way · {s.kind}<br />
        <button className="ghost" onClick={() => toggleRouteStop({ kind: 'stop', id: s.id, name: s.name, lat: s.lat, lng: s.lng, city: s.city ?? '' })}>
          {inRoute(s.id) ? 'Remove from route' : 'Add to route'}</button></div>,
    })) : []),
  ]

  return (
    <div className="stack">
      <section className="card" style={{ background: 'linear-gradient(0deg, #fff, #fff)' }}>
        <div className="split" style={{ alignItems: 'center' }}>
          <div className="main-col">
            <h1>Plan your Saturday treasure hunt</h1>
            <p className="muted">Find flea markets, antique malls and thrift stores, pick your stops, and we'll map the route.</p>
          </div>
          <div className="side-col"><TruckTrail /></div>
        </div>
        <div className="form-grid" style={{ marginTop: '.5rem' }}>
          <label>Search booths, items or Markets
            <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="e.g. Pyrex, records, oak dresser" />
          </label>
          <label>City, state or zip
            <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="e.g. Joplin or 74120" />
          </label>
          <label>Category
            <select value={category} onChange={(e) => setCategory(Number(e.target.value))}>
              <option value={0}>Any category</option>
              {dir.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label>Open on
            <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
              <option value={-1}>Any day</option>
              {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          </label>
          <label className="inline"><input type="checkbox" checked={accessible} onChange={(e) => setAccessible(e.target.checked)} /> <span aria-hidden="true">♿</span> Wheelchair accessible only</label>
          <label className="inline"><input type="checkbox" checked={wantFood} onChange={(e) => setWantFood(e.target.checked)} /> <span aria-hidden="true">☕</span> Restaurant, snack bar or coffee</label>
          <label className="inline"><input type="checkbox" checked={wantDrinks} onChange={(e) => setWantDrinks(e.target.checked)} /> <span aria-hidden="true">🥤</span> Drinks or vending</label>
          <label>Distance
            <select value={radius} onChange={(e) => setRadius(Number(e.target.value))} disabled={!me}>
              <option value={0}>Any distance</option>
              {[10, 25, 50, 100, 200].map((r) => <option key={r} value={r}>Within {r} miles</option>)}
            </select>
          </label>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <button type="button" className="secondary" onClick={nearMe} style={{ width: '100%' }}>{me ? 'Using your location' : 'Near me'}</button>
          </div>
        </div>
        {locMsg && <p className="small muted" style={{ marginTop: '.5rem' }}>{locMsg}</p>}
      </section>

      <div className="split">
        <div className="main-col stack">
          <MapView pins={pins} onBounds={setBounds} />
          <label className="inline small"><input type="checkbox" checked={showStops} onChange={(e) => setShowStops(e.target.checked)} />
            Show Stops Along the Way (coffee and food) <span className="pill coral">coral pins</span></label>
          <AdCarousel near={me ?? (results[0] ? { lat: results[0].m.lat, lng: results[0].m.lng } : null)} />
        </div>
        <div className="side-col stack">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h2 style={{ margin: 0 }}>{listed.length} Market{listed.length === 1 ? '' : 's'}</h2>
            {groups.length > 1 && <button className="ghost small" onClick={() => setOpen(Object.fromEntries(groups.map((g) => [g.key, !allOpen])))}>{allOpen ? 'Collapse all' : 'Expand all'}</button>}
          </div>
          <label className="inline small"><input type="checkbox" checked={inView} onChange={(e) => setInView(e.target.checked)} /> Only Markets in the map view</label>
          {dir.loading && <p className="muted">Loading…</p>}
          {groups.map((g, gi) => {
            const isOpen = open[g.key] ?? (gi === 0 || listed.length <= 6 || !!place.trim())
            const openNow = g.items.filter(({ m }) => isOpenNow(dir.hours, m.id)).length
            return (
              <div key={g.key} className="town-group">
                <button className="town-head" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [g.key]: !isOpen })}>
                  <span><strong>{g.key}</strong> <span className="small muted">· {g.items.length} Market{g.items.length === 1 ? '' : 's'}{openNow ? ` · ${openNow} open now` : ''}{g.dist != null ? ` · ${g.dist.toFixed(0)} mi` : ''}</span></span>
                  <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                </button>
                {isOpen && g.items.map(({ m, dist }) => {
                  const r = ratings[m.id]
                  const hits = sfMatch.filter((s) => s.market_id === m.id)
                  return (
                    <article key={m.id} className="market-row">
                      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: '.4rem', flexWrap: 'nowrap' }}>
                        <div style={{ minWidth: 0 }}>
                          <Link to={`/market/${m.id}`} className="market-name">{m.name}</Link>
                          <div className="small muted">{isOpenNow(dir.hours, m.id) ? <span className="open-dot">Open now</span> : 'Closed now'}{dist != null && ` · ${dist.toFixed(0)} mi`}{r?.count ? ` · ★ ${r.avg.toFixed(1)} (${r.count})` : ''}</div>
                        </div>
                        <span className="row" style={{ gap: '.3rem', flexShrink: 0 }}>
                          {m.wheelchair_accessible && <AccessibleBadge compact notes={m.accessibility_notes} />}
                          <FoodBadges compact refreshments={m.has_refreshments} food={m.has_food} notes={m.food_notes} />
                          <button className={`route-btn${inRoute(m.id) ? ' on' : ''}`} aria-label={inRoute(m.id) ? `Remove ${m.name} from route` : `Add ${m.name} to route`}
                            onClick={() => toggleRouteStop({ kind: 'market', id: m.id, name: m.name, lat: m.lat, lng: m.lng, city: m.city })}>{inRoute(m.id) ? '✓' : '＋'}</button>
                        </span>
                      </div>
                      <MarketSize m={m} booths={dir.storefronts.filter((s) => s.market_id === m.id).length} />
                      {m.status === 'unclaimed' && <p className="small muted" style={{ margin: '.2rem 0 0' }}>Unclaimed. <Link to={`/market/${m.id}`}>Claim it</Link></p>}
                      {hits.length > 0 && <p className="small" style={{ margin: '.2rem 0 0' }}>Matching booths: {hits.map((s) => s.name).join(', ')}</p>}
                    </article>
                  )
                })}
              </div>
            )
          })}
          {!dir.loading && listed.length === 0 && <p className="muted">{inView && results.length ? 'No Markets in this part of the map. Zoom out or turn off "Only Markets in the map view".' : 'No Markets match. Try clearing a filter.'}</p>}
        </div>
      </div>
    </div>
  )
}

/** Size line on a Market card: square footage, vendor count, and booths already on Treasure Route. */
function MarketSize({ m, booths }: { m: { sq_ft: number | null; vendor_count: number | null }; booths: number }) {
  const parts = [
    m.sq_ft ? `${m.sq_ft.toLocaleString('en-US')} sq ft` : 'Size not listed',
    m.vendor_count ? `${m.vendor_count.toLocaleString('en-US')} vendors` : 'Vendor count not listed',
    `${booths} ${booths === 1 ? 'booth' : 'booths'} on Treasure Route`,
  ]
  return <p className="small" style={{ margin: '.3rem 0 0' }}>{parts.join(' · ')}</p>
}
