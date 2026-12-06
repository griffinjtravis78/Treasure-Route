import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import MapView from '../components/MapView'
import { Msg } from '../components/ui'
import { useApp, type RouteStop } from '../lib/state'
import { errText, supabase } from '../lib/supabase'
import { track } from '../lib/track'
import { appleMapsLink, googleMapsLink, orderStops, totalMiles, wazeLink, type LatLng } from '../lib/util'

type Saved = { id: string; name: string; stops: RouteStop[]; created_at: string }

export default function RoutePlanner() {
  const { route, setRoute, toggleRouteStop, session, dir } = useApp()
  const [params] = useSearchParams()
  const [startMode, setStartMode] = useState<'me' | 'first' | 'typed'>('first')
  const [me, setMe] = useState<LatLng | null>(null)
  const [typed, setTyped] = useState('')
  const [typedLL, setTypedLL] = useState<LatLng | null>(null)
  const [saved, setSaved] = useState<Saved[]>([])
  const [name, setName] = useState('My Saturday route')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  // a shared route link: #/route?s=id1,id2
  useEffect(() => {
    const ids = params.get('s')?.split(',').filter(Boolean)
    if (!ids?.length || dir.loading) return
    const stops: RouteStop[] = ids.map((id) => {
      const m = dir.markets.find((x) => x.id === id)
      if (m) return { kind: 'market', id, name: m.name, lat: m.lat, lng: m.lng, city: m.city }
      const s = dir.stops.find((x) => x.id === id)
      return s ? { kind: 'stop', id, name: s.name, lat: s.lat, lng: s.lng, city: s.city ?? '' } : null
    }).filter(Boolean) as RouteStop[]
    if (stops.length) setRoute(stops)
  }, [params, dir.loading]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!session) return
    supabase.from('saved_routes').select('*').order('created_at', { ascending: false }).then(({ data }) => setSaved((data ?? []) as Saved[]))
  }, [session])

  async function lookUp() {
    setErr(null)
    // OpenStreetMap's free geocoder; fine for a prototype, light use only
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&q=${encodeURIComponent(typed)}`)
    const j = await r.json()
    if (!j[0]) { setErr('Could not find that address.'); return }
    setTypedLL({ lat: Number(j[0].lat), lng: Number(j[0].lon) }); setStartMode('typed')
  }
  function useMe() {
    navigator.geolocation?.getCurrentPosition((p) => { setMe({ lat: p.coords.latitude, lng: p.coords.longitude }); setStartMode('me') },
      () => setErr('Location permission was denied.'))
  }

  const start: LatLng | null = startMode === 'me' ? me : startMode === 'typed' ? typedLL : route[0] ?? null
  const ordered = useMemo(() => {
    if (!start) return route
    const rest = startMode === 'first' ? route.slice(1) : route
    const o = orderStops(start, rest)
    return startMode === 'first' ? [route[0], ...o] : o
  }, [route, start, startMode])
  const dist = start ? totalMiles(start, startMode === 'first' ? ordered.slice(1) : ordered) : 0
  const navStops = startMode === 'first' ? ordered.slice(1) : ordered

  async function save() {
    const { error } = await supabase.from('saved_routes').insert({ user_id: session!.user.id, name, stops: ordered })
    if (error) { setErr(errText(error)); return }
    setMsg('Route saved.')
    const { data } = await supabase.from('saved_routes').select('*').order('created_at', { ascending: false })
    setSaved((data ?? []) as Saved[])
  }
  async function share() {
    const link = `${window.location.origin}${window.location.pathname}#/route?s=${ordered.map((s) => s.id).join(',')}`
    if (navigator.share) { await navigator.share({ title: 'My Treasure Route', url: link }).catch(() => {}); return }
    await navigator.clipboard.writeText(link); setMsg('Link copied. Paste it in a text or email.')
  }

  if (route.length === 0) {
    return (
      <div className="card">
        <h1>My Route</h1>
        <p>No stops yet. <Link to="/">Explore the map</Link> and tap <strong>Add to route</strong> on the Markets and Stops you want to visit.</p>
        {saved.length > 0 && <SavedList saved={saved} onLoad={(r) => setRoute(r.stops)} />}
      </div>
    )
  }

  return (
    <div className="split">
      <div className="main-col stack">
        <MapView pins={ordered.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng, kind: s.kind, picked: true }))}
          line={start && startMode !== 'first' ? [start, ...ordered] : ordered} />
        <div className="card">
          <h2>Your stops, in driving order</h2>
          <ol>
            {ordered.map((s) => (
              <li key={s.id} style={{ marginBottom: '.4rem' }}>
                <strong>{s.name}</strong> <span className="small muted">{s.city}{s.kind === 'stop' ? ' · Stop Along the Way' : ''}</span>{' '}
                <button className="ghost small" onClick={() => toggleRouteStop(s)} aria-label={`Remove ${s.name}`}>Remove</button>
              </li>
            ))}
          </ol>
          <p className="small muted">About {dist.toFixed(0)} miles of driving, straight-line estimate.</p>
        </div>
      </div>
      <aside className="side-col stack">
        <div className="card stack">
          <h3>Start from</h3>
          <label className="inline"><input type="radio" checked={startMode === 'first'} onChange={() => setStartMode('first')} /> My first stop</label>
          <label className="inline"><input type="radio" checked={startMode === 'me'} onChange={useMe} /> My current location</label>
          <div className="row">
            <input aria-label="Starting address" placeholder="Home address or city" value={typed} onChange={(e) => setTyped(e.target.value)} style={{ flex: 1 }} />
            <button className="secondary" onClick={lookUp} disabled={!typed}>Use</button>
          </div>
        </div>
        <div className="card stack">
          <h3>Open in your map app</h3>
          {start && navStops.length > 0 ? (
            <>
              <a className="btn" href={googleMapsLink(start, navStops)} target="_blank" rel="noreferrer" onClick={() => track('directions_opened')}>Google Maps</a>
              <a className="btn" href={appleMapsLink(start, navStops)} target="_blank" rel="noreferrer" onClick={() => track('directions_opened')}>Apple Maps</a>
              <a className="btn" href={wazeLink(navStops[0])} target="_blank" rel="noreferrer" onClick={() => track('directions_opened')}>Waze (first stop)</a>
              <p className="small muted">Waze goes one stop at a time; come back here for the next one.</p>
            </>
          ) : <p className="small muted">Add at least two stops, or choose a different starting point.</p>}
        </div>
        <div className="card stack">
          <h3>Save and share</h3>
          {session ? (
            <><input aria-label="Route name" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="secondary" onClick={save}>Save route</button></>
          ) : <p className="small"><Link to="/account">Sign in</Link> to save routes.</p>}
          <button className="secondary" onClick={share}>Share route link</button>
          <button className="ghost" onClick={() => setRoute([])}>Clear route</button>
          <Msg text={msg} /><Msg text={err} kind="error" />
        </div>
        {saved.length > 0 && <div className="card"><SavedList saved={saved} onLoad={(r) => setRoute(r.stops)} /></div>}
      </aside>
    </div>
  )
}

function SavedList({ saved, onLoad }: { saved: Saved[]; onLoad: (r: Saved) => void }) {
  return (
    <div>
      <h3>Saved routes</h3>
      <ul>{saved.map((r) => <li key={r.id}><button className="ghost" onClick={() => onLoad(r)}>{r.name}</button> <span className="small muted">{r.stops.length} stops</span></li>)}</ul>
    </div>
  )
}
