import { Link } from 'react-router-dom'
import { LogoMark, SOCIAL_ICON_PATHS } from '../components/ui'
import { SOCIAL_PROFILES } from '../lib/social'

/** Link-in-bio page: every social profile plus the main ways into the app. The "Follow us" QR code points here. */
export default function Follow() {
  return (
    <div className="follow-page">
      <div className="follow-head">
        <LogoMark size={84} />
        <h1>Treasure Route</h1>
        <p className="muted">Flea market &amp; thrift adventures. Plan your route, find the good stuff and play the weekly hunt.</p>
      </div>

      <div className="follow-links">
        <Link className="btn follow-btn" to="/">🗺️ Find flea markets near me</Link>
        <Link className="btn follow-btn" to="/games">🎯 Play this week's treasure hunt</Link>
        <Link className="btn secondary follow-btn" to="/join/market">🏪 Own a Market? Get on the map</Link>
        <Link className="btn secondary follow-btn" to="/join/vendor">🛍️ Have a booth? Open your Storefront</Link>
      </div>

      {SOCIAL_PROFILES.length > 0 && (
        <>
          <h2 className="follow-sub">Follow us</h2>
          <div className="follow-links">
            {SOCIAL_PROFILES.map((p) => (
              <a key={p.network} className="btn coral follow-btn" href={p.url} target="_blank" rel="noopener noreferrer">
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d={SOCIAL_ICON_PATHS[p.network]} fill="currentColor" /></svg>
                {p.label}
              </a>
            ))}
          </div>
        </>
      )}
      <p className="small muted" style={{ textAlign: 'center' }}>Questions? <a href="mailto:help@mytreasureroute.com">help@mytreasureroute.com</a></p>
    </div>
  )
}
