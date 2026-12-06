import { Link, useParams } from 'react-router-dom'
import { LogoMark } from '../components/ui'
import { PRICES, SETUP_FEE } from '../lib/config'
import { useApp } from '../lib/state'

/** Landing pages for owners who scan a flyer: /join/market and /join/vendor. */
export default function JoinLanding() {
  const { kind } = useParams()
  const { session } = useApp()
  const isMarket = kind !== 'vendor'
  const dest = isMarket ? '/owner/market' : '/owner/storefront'
  const start = session ? dest : `/account?next=${encodeURIComponent(dest)}&mode=up`

  const points = isMarket
    ? [
      ['Shoppers find you', 'Your Market shows on the map with hours, accessibility and food icons, and in every route a shopper plans.'],
      ['Games bring them in', 'The weekly treasure hunt and Booth Bingo send shoppers through your doors and down every aisle.'],
      ['Talk to your regulars', 'Shoppers who scan your QR code can get one message a week from you about sales and events.'],
      ['Your booths get their own pages', 'Give each vendor a permission code. They list items, deals and flyers, and you see it all.'],
    ]
    : [
      ['Your booth gets its own page', 'Up to 50 items with photos, your categories and your booth number, so shoppers walk straight to you.'],
      ['Post your deals', 'Sales flyers, review discounts and sign-up rewards, when your Market allows vendor sales.'],
      ['Shoppers follow you', 'Anyone who scans your booth sign can get your weekly message about new arrivals.'],
      ['Be part of the games', 'Your booth can be a Booth Bingo square, which brings players right to your space.'],
    ]
  const price = isMarket
    ? `$${PRICES.marketMonthly} a month or $${PRICES.marketAnnual} a year, plus a one-time $${SETUP_FEE.market.toFixed(2)} setup fee.`
    : `$${PRICES.storefrontMonthly} a month or $${PRICES.storefrontAnnual} a year, plus a one-time $${SETUP_FEE.storefront.toFixed(2)} setup fee. Founding vendors lock in $${PRICES.storefrontFounding} a month.`

  return (
    <div className="follow-page" style={{ maxWidth: 640 }}>
      <div className="follow-head">
        <LogoMark size={72} />
        <h1>{isMarket ? 'Put your Market on the map' : 'Open your Treasure Route Storefront'}</h1>
        <p className="muted">{isMarket
          ? 'Treasure Route helps shoppers plan their flea market Saturdays, and gives them a reason to come back every week.'
          : 'Let shoppers find your booth before they walk in the door, and keep them coming back.'}</p>
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
        {points.map(([h, t]) => <div key={h} className="card"><h3>{h}</h3><p className="small" style={{ margin: 0 }}>{t}</p></div>)}
      </div>
      <div className="card stack" style={{ textAlign: 'center' }}>
        <p style={{ margin: 0 }}><strong>Pricing:</strong> {price}</p>
        {!isMarket && <p className="small muted" style={{ margin: 0 }}>You need a permission code from your Market to join. Ask the front desk, or send them this page.</p>}
        {isMarket && <p className="small muted" style={{ margin: 0 }}>Already listed? Find your Market on the map and choose <strong>Claim it</strong>.</p>}
        <Link className="btn coral" to={start}>{session ? 'Go to my dashboard' : 'Create my free account to start'}</Link>
        <p className="small muted" style={{ margin: 0 }}>Questions? <a href="mailto:help@mytreasureroute.com">help@mytreasureroute.com</a></p>
      </div>
    </div>
  )
}
