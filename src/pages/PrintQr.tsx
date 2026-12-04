import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { QR } from '../components/ui'
import { qrUrl } from '../lib/config'
import { useApp } from '../lib/state'
import { supabase, type Offer } from '../lib/supabase'

/** Letter-size sign: name (and booth), QR code, "Thanks for Stopping By!" in script, and the review discount if one is live. */
export default function PrintQr() {
  const { kind, id } = useParams()
  const { dir } = useApp()
  const [discount, setDiscount] = useState<Offer | null>(null)

  const sf = kind === 'storefront' ? dir.storefronts.find((s) => s.id === id) : undefined
  const market = kind === 'market' ? dir.markets.find((m) => m.id === id) : dir.markets.find((m) => m.id === sf?.market_id)

  useEffect(() => {
    if (!sf || !market?.allow_vendor_sales) return
    const today = new Date().toISOString().slice(0, 10)
    supabase.from('offers').select('*').eq('storefront_id', sf.id).eq('kind', 'review_discount').eq('active', true)
      .then(({ data }) => setDiscount(((data ?? []) as Offer[]).find((o) => o.starts_on <= today && (!o.ends_on || o.ends_on >= today)) ?? null))
  }, [sf, market])

  if (dir.loading) return <p className="muted">Loading…</p>
  const code = sf?.qr_code ?? market?.qr_code
  if (!code || !market) return <p>Not found. <Link to="/">Back</Link></p>

  return (
    <div>
      <div className="row no-print" style={{ marginBottom: '1rem' }}>
        <button onClick={() => window.print()}>Print this page</button>
        <span className="small muted">Prints on standard 8½ × 11 letter paper. Post it where shoppers can scan it.</span>
      </div>
      <div className="print-page card">
        <div>
          <div className="print-name">{sf ? sf.name : market.name}</div>
          {sf && <div className="print-booth">Booth {sf.booth_number}</div>}
        </div>
        <QR text={qrUrl(code)} size={330} />
        <div className="print-thanks">Thanks for Stopping By!</div>
        {discount && <div className="print-discount">Leave a review and get {discount.percent_off}% off your purchase!</div>}
        <div className="print-foot">Scan to leave a review, see deals and play the Saturday games · Treasure Route</div>
      </div>
    </div>
  )
}
