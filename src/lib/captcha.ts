// Cloudflare Turnstile tokens for Supabase Auth's CAPTCHA protection.
// Every sign-in, sign-up, password reset and anonymous (register) sign-in asks for a fresh token. Most people never
// see anything; Cloudflare shows a small check box only when it is unsure. While CAPTCHA is off in Supabase the
// token is simply ignored, so this can ship before CAPTCHA is switched on.

// The site key is public by design (it is in every page that uses Turnstile). The secret key lives only in Supabase.
const SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? '0x4AAAAAAGkifPJR992T1HgL'
const ON_SITE = /(^|\.)mytreasureroute\.com$/.test(window.location.hostname)

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string
  remove: (id: string) => void
}
declare global { interface Window { turnstile?: Turnstile } }

let loading: Promise<void> | null = null
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      s.async = true
      s.onload = () => resolve()
      s.onerror = () => { loading = null; reject(new Error('The security check could not load. Check your connection and try again.')) }
      document.head.appendChild(s)
    })
  }
  return loading
}

/** A one-time Turnstile token, or undefined when not on mytreasureroute.com (local testing). */
export async function captchaToken(): Promise<string | undefined> {
  if (!ON_SITE || !SITE_KEY) return undefined
  await loadScript()
  const t = window.turnstile!
  return new Promise((resolve, reject) => {
    const host = document.createElement('div')
    host.setAttribute('role', 'dialog')
    host.setAttribute('aria-label', 'Security check')
    host.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9999'
    document.body.appendChild(host)
    let id = ''
    const done = () => setTimeout(() => { try { t.remove(id) } catch { /* already gone */ } host.remove() }, 0)
    const timer = setTimeout(() => { done(); reject(new Error('The security check took too long. Please try again.')) }, 60_000)
    id = t.render(host, {
      sitekey: SITE_KEY,
      appearance: 'interaction-only',
      action: 'auth',
      callback: (token: string) => { clearTimeout(timer); done(); resolve(token) },
      'error-callback': () => { clearTimeout(timer); done(); reject(new Error('The security check failed. Please try again.')) },
      'expired-callback': () => { clearTimeout(timer); done(); reject(new Error('The security check expired. Please try again.')) },
    })
  })
}
