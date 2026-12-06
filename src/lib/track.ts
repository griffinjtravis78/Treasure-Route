import { isConfigured, supabase } from './supabase'

/** Light usage tracking: an anonymous browser id, the page, and the flyer or QR tag (?src=) that brought the visitor.
 *  No advertising cookies, nothing shared outside Treasure Route. */
type EventName = 'page_view' | 'signup_started' | 'signup_done' | 'directions_opened'

function store(kind: 'local' | 'session') {
  try { return kind === 'local' ? window.localStorage : window.sessionStorage } catch { return null }
}

function anonId(): string {
  const ls = store('local')
  let id = ls?.getItem('tr-anon') ?? null
  if (!id) {
    id = (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 36)
    try { ls?.setItem('tr-anon', id) } catch { /* storage blocked: a new id each visit */ }
  }
  return id
}

/** The ?src= tag in the current link, remembered for this visit; the first one ever seen is kept as the first touch. */
export function currentSource(): string | null {
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const src = q.get('src')
  const ss = store('session'), ls = store('local')
  if (src) {
    try { ss?.setItem('tr-src', src); if (!ls?.getItem('tr-first-src')) ls?.setItem('tr-first-src', src) } catch { /* ignore */ }
    return src
  }
  return ss?.getItem('tr-src') ?? null
}
export const firstSource = () => store('local')?.getItem('tr-first-src') ?? currentSource()

export function track(event: EventName, path = window.location.hash.replace(/^#/, '').split('?')[0] || '/') {
  if (!isConfigured) return
  void supabase.rpc('track', { p_event: event, p_anon: anonId(), p_path: path, p_src: currentSource() }).then(() => undefined, () => undefined)
}
