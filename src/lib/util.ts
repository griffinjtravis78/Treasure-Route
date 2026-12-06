import type { Hours } from './supabase'

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function time12(t: string | null) {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  const ap = h >= 12 ? 'PM' : 'AM'
  const hh = h % 12 === 0 ? 12 : h % 12
  return `${hh}${m ? ':' + String(m).padStart(2, '0') : ''} ${ap}`
}

export function hoursLine(h?: Hours) {
  if (!h || h.closed) return 'Closed'
  return `${time12(h.open_time)} – ${time12(h.close_time)}`
}

export function isOpenOn(hours: Hours[], marketId: string, day: number) {
  const h = hours.find((x) => x.market_id === marketId && x.day === day)
  return !!h && !h.closed
}

export function isOpenNow(hours: Hours[], marketId: string) {
  const now = new Date()
  const h = hours.find((x) => x.market_id === marketId && x.day === now.getDay())
  if (!h || h.closed || !h.open_time || !h.close_time) return false
  const mins = now.getHours() * 60 + now.getMinutes()
  const toMin = (t: string) => { const [a, b] = t.split(':').map(Number); return a * 60 + b }
  return mins >= toMin(h.open_time) && mins < toMin(h.close_time)
}

export type LatLng = { lat: number; lng: number }

export function miles(a: LatLng, b: LatLng) {
  const R = 3958.8, toR = (d: number) => (d * Math.PI) / 180
  const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng)
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(x))
}

/** Greedy nearest-next ordering from a starting point: good enough for a Saturday of up to ~10 stops. */
export function orderStops<T extends LatLng>(start: LatLng, stops: T[]): T[] {
  const left = [...stops], out: T[] = []
  let cur = start
  while (left.length) {
    let bi = 0
    left.forEach((s, i) => { if (miles(cur, s) < miles(cur, left[bi])) bi = i })
    const next = left.splice(bi, 1)[0]
    out.push(next); cur = next
  }
  return out
}

export function totalMiles(start: LatLng, stops: LatLng[]) {
  let m = 0, cur = start
  for (const s of stops) { m += miles(cur, s); cur = s }
  return m
}

const ll = (p: LatLng) => `${p.lat},${p.lng}`

export function googleMapsLink(start: LatLng, stops: LatLng[]) {
  const dest = stops[stops.length - 1]
  const way = stops.slice(0, -1).map(ll).join('|')
  return `https://www.google.com/maps/dir/?api=1&origin=${ll(start)}&destination=${ll(dest)}${way ? `&waypoints=${encodeURIComponent(way)}` : ''}&travelmode=driving`
}
export function appleMapsLink(start: LatLng, stops: LatLng[]) {
  return `https://maps.apple.com/?saddr=${ll(start)}&daddr=${stops.map(ll).join('+to:')}&dirflg=d`
}
/** Waze takes one destination at a time, so this opens the first stop. */
export function wazeLink(stop: LatLng) {
  return `https://waze.com/ul?ll=${ll(stop)}&navigate=yes`
}

export function money(n: number | null | undefined) {
  if (n == null) return ''
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n % 1 ? 2 : 0 })
}

export function shortDate(s: string | null) {
  if (!s) return ''
  // A bare calendar date ("2027-02-04") would be read as midnight UTC and show a day early in the US; read it at local noon.
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00` : s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
