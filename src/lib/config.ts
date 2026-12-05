// Prices shown in the app. Stripe Payment Links (test mode) are filled in from env variables.
export const PRICES = {
  marketMonthly: 28, marketAnnual: 280,
  storefrontMonthly: 9, storefrontAnnual: 90,
  storefrontFounding: 6,
}

export const PAYMENT_LINKS = {
  marketMonthly: import.meta.env.VITE_STRIPE_LINK_MARKET_MONTHLY as string | undefined,
  marketAnnual: import.meta.env.VITE_STRIPE_LINK_MARKET_ANNUAL as string | undefined,
  storefrontMonthly: import.meta.env.VITE_STRIPE_LINK_STOREFRONT_MONTHLY as string | undefined,
  storefrontAnnual: import.meta.env.VITE_STRIPE_LINK_STOREFRONT_ANNUAL as string | undefined,
  storefrontFounding: import.meta.env.VITE_STRIPE_LINK_STOREFRONT_FOUNDING as string | undefined,
}

export const PILOT_STATES = ['MO', 'KS', 'OK', 'AR']

/** The public link a QR code points at, e.g. https://site/#/q/joplin66 */
export function qrUrl(code: string) {
  const base = window.location.origin + window.location.pathname
  return `${base}#/q/${code}`
}
export function redeemUrl(serial: string) {
  const base = window.location.origin + window.location.pathname
  return `${base}#/redeem/${encodeURIComponent(serial)}`
}

/** Stripe payment links by price in cents (test mode for now). */
export const AD_PAY_LINKS: Record<number, string> = {
  1000: 'https://buy.stripe.com/test_6oUaEY8ANdKX9phgDv6g805',
  3200: 'https://buy.stripe.com/test_fZu4gA8ANfT5eJB4UN6g806',
  7500: 'https://buy.stripe.com/test_4gM4gAeZb36jdFxdrj6g807',
  2500: 'https://buy.stripe.com/test_6oU9AU6sF0Yb8ld9b36g808',
  8000: 'https://buy.stripe.com/test_5kQ4gA18lgX9dFx72V6g809',
  19000: 'https://buy.stripe.com/test_aFa00k3gtayL6d51IB6g80a',
}

/** Who invoices come from. Add a mailing address once you have one. */
export const BILLING_FROM = { name: 'Treasure Route', company: 'a division of Simmons & Griffin Ventures', address: '' }
