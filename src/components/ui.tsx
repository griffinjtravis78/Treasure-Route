import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

/** The Dotted Trail logo: trail, little pickup and X. */
export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 80 80" aria-hidden="true">
      <rect width="80" height="80" rx="18" fill="#0F5E5A" />
      <circle cx="14" cy="64" r="6" fill="#fff" />
      <path d="M24 58 C 32 30, 50 54, 52 30" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeDasharray="0.5 11" />
      <path d="M54 10 L70 26 M70 10 L54 26" stroke="#FF7A5C" strokeWidth="7" strokeLinecap="round" />
    </svg>
  )
}

export function TruckTrail() {
  return (
    <svg viewBox="0 0 560 92" width="100%" style={{ maxWidth: 560 }} role="img" aria-label="A vintage pickup piled with flea market finds driving a dotted trail to an X">
      <g transform="translate(0,36)">
        <circle cx="10" cy="44" r="7" fill="#0F5E5A" />
        <path d="M24 42 C 120 6, 200 52, 300 30 S 470 8, 520 26" fill="none" stroke="#0F5E5A" strokeWidth="5" strokeLinecap="round" strokeDasharray="0.5 14" />
        <path d="M530 18 L550 38 M550 18 L530 38" stroke="#E8573F" strokeWidth="7" strokeLinecap="round" />
      </g>
      <g transform="translate(246,68) rotate(-4)">
        <rect x="-9" y="-36" width="26" height="7" rx="3.5" fill="#8C6BB1" stroke="#0F5E5A" strokeWidth="1.5" />
        <rect x="9" y="-46" width="19" height="18" rx="1.5" fill="#C8A26B" stroke="#0F5E5A" strokeWidth="1.5" />
        <path d="M11 -46 L11 -53 L25 -53 L25 -46 M11 -53 L11 -68" fill="none" stroke="#0F5E5A" strokeWidth="2.5" strokeLinecap="round" />
        <rect x="29" y="-40" width="10" height="12" rx="1" fill="#E9D5A8" stroke="#0F5E5A" strokeWidth="1.3" />
        <circle cx="46" cy="-37" r="8" fill="none" stroke="#0F5E5A" strokeWidth="2" />
        <path d="M36 -28 L36 -60" stroke="#0F5E5A" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M29 -60 L43 -60 L40 -70 L32 -70 Z" fill="#F2C14E" stroke="#0F5E5A" strokeWidth="1.5" />
        <rect x="4" y="-29" width="50" height="15" rx="2" fill="#E8573F" stroke="#0F5E5A" strokeWidth="2" />
        <path d="M54 -14 L54 -41 Q54 -45 58 -45 L69 -45 Q73 -45 75 -40 L79 -30 L89 -28 Q95 -27 96 -21 L96 -14 Z" fill="#E8573F" stroke="#0F5E5A" strokeWidth="2" />
        <path d="M58 -41 L68 -41 Q70 -41 71 -38 L74 -31 L58 -31 Z" fill="#CFE7E4" />
        <circle cx="20" cy="-11" r="8" fill="#0F5E5A" /><circle cx="20" cy="-11" r="3.2" fill="#fff" />
        <circle cx="79" cy="-11" r="8" fill="#0F5E5A" /><circle cx="79" cy="-11" r="3.2" fill="#fff" />
      </g>
    </svg>
  )
}

export function Stars({ value, count }: { value: number | null; count?: number }) {
  if (!value) return <span className="muted small">No reviews yet</span>
  const full = Math.round(value)
  return (
    <span className="small">
      <span className="stars" aria-label={`${value.toFixed(1)} out of 5 stars`}>{'★'.repeat(full)}{'☆'.repeat(5 - full)}</span>{' '}
      {value.toFixed(1)}{count != null && <span className="muted"> ({count})</span>}
    </span>
  )
}

export function StarPicker({ value, onPick }: { value: number; onPick: (n: number) => void }) {
  return (
    <div className="row" role="radiogroup" aria-label="Your rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" className={`star-btn ${n <= value ? 'on' : ''}`} onClick={() => onPick(n)}
          role="radio" aria-checked={n === value} aria-label={`${n} star${n > 1 ? 's' : ''}`}>★</button>
      ))}
    </div>
  )
}

export function QR({ text, size = 220 }: { text: string; size?: number }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    QRCode.toDataURL(text, { width: size * 2, margin: 1, color: { dark: '#0F5E5A', light: '#FFFFFF' } }).then(setSrc)
  }, [text, size])
  return src ? <img src={src} width={size} height={size} alt={`QR code for ${text}`} /> : <div style={{ width: size, height: size }} />
}

export function Msg({ text, kind = 'info' }: { text: string | null; kind?: 'info' | 'error' | 'warn' }) {
  if (!text) return null
  return <div className={`notice ${kind === 'error' ? 'error' : kind === 'warn' ? 'warn' : ''}`} role="status">{text}</div>
}

/** International Symbol of Access, shown when a Market says it is wheelchair accessible. */
export function AccessibleBadge({ notes, compact }: { notes?: string | null; compact?: boolean }) {
  return (
    <span className="pill access" title={notes ?? 'Wheelchair accessible'} aria-label="Wheelchair accessible">
      <span aria-hidden="true">♿</span>{compact ? '' : ' Wheelchair accessible'}
    </span>
  )
}

/** Refreshment icons a Market chooses in its profile: 🥤 drinks or vending machines, ☕ restaurant, snack bar or coffee shop. */
export function FoodBadges({ refreshments, food, notes, compact }: { refreshments?: boolean | null; food?: boolean | null; notes?: string | null; compact?: boolean }) {
  return <>
    {refreshments && <span className="pill food" title={notes ?? 'Drinks or vending machines'} aria-label="Drinks or vending machines"><span aria-hidden="true">🥤</span>{compact ? '' : ' Drinks & vending'}</span>}
    {food && <span className="pill food" title={notes ?? 'Restaurant, snack bar or coffee shop'} aria-label="Restaurant, snack bar or coffee shop"><span aria-hidden="true">☕</span>{compact ? '' : ' Food & coffee'}</span>}
  </>
}
