import { PAYMENT_LINKS, PRICES } from '../lib/config'

/** Stripe Payment Links in test mode. Use card 4242 4242 4242 4242, any future date, any CVC. */
export default function Subscribe({ kind, email, refId, founding }: { kind: 'market' | 'storefront'; email?: string; refId: string; founding?: boolean }) {
  const q = `?client_reference_id=${encodeURIComponent(refId)}${email ? `&prefilled_email=${encodeURIComponent(email)}` : ''}`
  const plans = kind === 'market'
    ? [{ label: `$${PRICES.marketMonthly}/month`, url: PAYMENT_LINKS.marketMonthly }, { label: `$${PRICES.marketAnnual}/year (2 months free)`, url: PAYMENT_LINKS.marketAnnual }]
    : founding
      ? [{ label: `Founding rate $${PRICES.storefrontFounding}/month, locked for life`, url: PAYMENT_LINKS.storefrontFounding }, { label: `$${PRICES.storefrontAnnual}/year`, url: PAYMENT_LINKS.storefrontAnnual }]
      : [{ label: `$${PRICES.storefrontMonthly}/month`, url: PAYMENT_LINKS.storefrontMonthly }, { label: `$${PRICES.storefrontAnnual}/year (2 months free)`, url: PAYMENT_LINKS.storefrontAnnual }]
  return (
    <div className="stack">
      <p className="small muted">Founding members get 3 months free. Choose a plan to start billing after that.</p>
      {plans.map((p) => p.url
        ? <a key={p.label} className="btn secondary" href={p.url + q} target="_blank" rel="noreferrer">{p.label}</a>
        : <button key={p.label} className="secondary" disabled>{p.label} (payment link not set)</button>)}
      <p className="small muted">Test mode: use card 4242 4242 4242 4242, any future date and any CVC. No real money moves.</p>
    </div>
  )
}
