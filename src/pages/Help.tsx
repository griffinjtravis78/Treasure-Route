import { useState, type FormEvent } from 'react'
import { Msg } from '../components/ui'
import { PRICES } from '../lib/config'
import { errText, supabase } from '../lib/supabase'

const FAQ: [string, string][] = [
  ['Is Treasure Route free for shoppers?', 'Yes. Browse and plan routes without an account. A free account lets you scan QR codes, leave reviews, play games and keep coupons.'],
  ['How do I plan a route?', 'Tap Add to route on any Market or Stop Along the Way, then open My Route. We put your stops in driving order and open them in Google Maps, Apple Maps or Waze.'],
  ['How do coupons work?', 'Coupons live in your Wallet. Show one at checkout; the clerk scans it or types its serial number. Each coupon works once.'],
  ['How do I list my Market?', `Find your Market on the map and claim it, or contact us to add it. Markets are ${'$'}${PRICES.marketMonthly}/month or ${'$'}${PRICES.marketAnnual}/year, with 3 months free for founding Markets.`],
  ['How do booth vendors join?', `Your Market gives you a one-time permission code (good for 14 days). Enter it under My Storefront. Storefronts are ${'$'}${PRICES.storefrontMonthly}/month or ${'$'}${PRICES.storefrontAnnual}/year; founding Storefronts are locked at ${'$'}${PRICES.storefrontFounding}/month.`],
  ['Who can win games?', 'Anyone 18 or older with a free account. No purchase necessary. One win per person every 90 days.'],
]

export default function Help() {
  const [w, setW] = useState({ market_name: '', city: '', state: '', email: '' })
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  async function waitlist(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('market_waitlist').insert(w)
    if (error) setErr(errText(error)); else { setMsg("You're on the waitlist. We'll email you when Treasure Route opens in your area."); setW({ market_name: '', city: '', state: '', email: '' }) }
  }
  return (
    <div className="split">
      <div className="main-col card">
        <h1>Help &amp; FAQ</h1>
        {FAQ.map(([q, a]) => <details key={q} style={{ marginBottom: '.75rem' }}><summary style={{ fontWeight: 600, cursor: 'pointer' }}>{q}</summary><p style={{ marginTop: '.4rem' }}>{a}</p></details>)}
        <p className="small muted">Questions? Email support (address to be set before launch).</p>
      </div>
      <form className="side-col card stack" onSubmit={waitlist}>
        <h3>Market outside our pilot area?</h3>
        <p className="small muted">We're starting in Tulsa, Pittsburg KS, Joplin MO and Northwest Arkansas. Join the waitlist.</p>
        <label>Market name<input required value={w.market_name} onChange={(e) => setW({ ...w, market_name: e.target.value })} /></label>
        <label>City<input value={w.city} onChange={(e) => setW({ ...w, city: e.target.value })} /></label>
        <label>State<input value={w.state} onChange={(e) => setW({ ...w, state: e.target.value })} /></label>
        <label>Email<input type="email" required value={w.email} onChange={(e) => setW({ ...w, email: e.target.value })} /></label>
        <button type="submit">Join waitlist</button>
        <Msg text={msg} /><Msg text={err} kind="error" />
      </form>
    </div>
  )
}
