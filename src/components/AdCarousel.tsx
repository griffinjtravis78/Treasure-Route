import { isPaused } from './Subscribe'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../lib/state'
import { supabase } from '../lib/supabase'
import { miles, type LatLng } from '../lib/util'
import { LogoMark } from './ui'

export type Ad = {
  id: string; owner_type: 'market' | 'storefront' | 'stop' | 'house'; market_id: string | null; storefront_id: string | null; stop_id: string | null
  headline: string; body: string | null; image_url: string | null; link: string | null
  area_lat: number | null; area_lng: number | null; radius_mi: number; starts_on: string; ends_on: string
  plan: string; price_cents: number; paid: boolean; status: string; review_note: string | null; created_at: string
}

const seen = (id: string) => { try { const k = `ad-seen-${id}`; if (sessionStorage.getItem(k)) return true; sessionStorage.setItem(k, '1') } catch { /* storage blocked */ } return false }
const track = (id: string, kind: 'view' | 'click' | 'route') => { void supabase.rpc('ad_event', { p_ad_id: id, p_kind: kind }) }

/** "Featured" rotating carousel of sponsored ads near the shopper; house ads fill empty slots. */
export default function AdCarousel({ near }: { near: LatLng | null }) {
  const { dir, route, toggleRouteStop } = useApp()
  const [ads, setAds] = useState<Ad[]>([])
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const touchX = useRef<number | null>(null)

  useEffect(() => { supabase.from('ads').select('*').then(({ data }) => setAds((data ?? []) as Ad[])) }, [])

  const slides = useMemo(() => {
    const listed = (a: Ad) => a.owner_type === 'market' ? !isPaused(dir.markets.find((m) => m.id === a.market_id)?.subscription_status ?? '') : a.owner_type === 'storefront' ? dir.storefronts.some((s) => s.id === a.storefront_id) : true
    const local = ads.filter((a) => a.owner_type !== 'house' && listed(a) && (!near || a.area_lat == null || a.area_lng == null || miles(near, { lat: a.area_lat, lng: a.area_lng }) <= a.radius_mi))
    const shuffled = [...local].sort(() => Math.random() - 0.5).slice(0, 5)
    const house = ads.filter((a) => a.owner_type === 'house')
    return [...shuffled, ...house].slice(0, Math.max(3, shuffled.length))
  }, [ads, near?.lat, near?.lng, dir.markets, dir.storefronts]) // eslint-disable-line react-hooks/exhaustive-deps

  const n = slides.length
  useEffect(() => { if (i >= n) setI(0) }, [n, i])
  useEffect(() => {
    if (paused || n < 2) return
    const t = setInterval(() => setI((x) => (x + 1) % n), 6000)
    return () => clearInterval(t)
  }, [paused, n])
  const ad = slides[i]
  useEffect(() => { if (ad && !seen(ad.id)) track(ad.id, 'view') }, [ad?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!ad) return null

  // where "Add to route" goes: the Market (also for a booth) or the Stop
  const sf = dir.storefronts.find((s) => s.id === ad.storefront_id)
  const mk = dir.markets.find((m) => m.id === (ad.market_id ?? sf?.market_id))
  const st = dir.stops.find((s) => s.id === ad.stop_id)
  const target = st ? { kind: 'stop' as const, id: st.id, name: st.name, lat: st.lat, lng: st.lng, city: st.city ?? '' }
    : mk ? { kind: 'market' as const, id: mk.id, name: mk.name, lat: mk.lat, lng: mk.lng, city: mk.city } : null
  const inRoute = target ? route.some((r) => r.id === target.id) : false
  const external = ad.link?.startsWith('http')
  const go = (d: number) => setI((x) => (x + d + n) % n)

  return (
    <section className="ad-carousel card" aria-roledescription="carousel" aria-label="Featured"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX; setPaused(true) }}
      onTouchEnd={(e) => { const s = touchX.current; touchX.current = null; if (s != null) { const dx = e.changedTouches[0].clientX - s; if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1) } }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: '.5rem' }}>
        <strong>Featured</strong>
        <span className="small muted">{ad.owner_type === 'house' ? 'From Treasure Route' : 'Sponsored'}</span>
      </div>
      <div className="ad-slide" aria-live={paused ? 'polite' : 'off'}>
        <div className="ad-img">{ad.image_url ? <img src={ad.image_url} alt="" /> : <LogoMark size={56} />}</div>
        <div className="stack" style={{ gap: '.35rem', flex: 1 }}>
          <h3 style={{ margin: 0 }}>{ad.headline}</h3>
          {ad.body && <p className="small" style={{ margin: 0 }}>{ad.body}</p>}
          <div className="row" style={{ gap: '.4rem', flexWrap: 'wrap' }}>
            {ad.link && (external
              ? <a className="btn secondary" href={ad.link} target="_blank" rel="noreferrer sponsored" onClick={() => track(ad.id, 'click')}>Learn more</a>
              : <Link className="btn secondary" to={ad.link} onClick={() => track(ad.id, 'click')}>Learn more</Link>)}
            {target && <button className={inRoute ? 'secondary' : ''} onClick={() => { if (!inRoute) track(ad.id, 'route'); toggleRouteStop(target) }}>{inRoute ? '✓ In my route' : 'Add to route'}</button>}
          </div>
        </div>
      </div>
      {n > 1 && (
        <div className="row" style={{ justifyContent: 'center', gap: '.5rem', marginTop: '.6rem' }}>
          <button className="ghost small" onClick={() => go(-1)} aria-label="Previous">‹</button>
          {slides.map((s, k) => <button key={s.id} className={`ad-dot${k === i ? ' on' : ''}`} onClick={() => setI(k)} aria-label={`Show ad ${k + 1} of ${n}`} />)}
          <button className="ghost small" onClick={() => go(1)} aria-label="Next">›</button>
        </div>
      )}
    </section>
  )
}
