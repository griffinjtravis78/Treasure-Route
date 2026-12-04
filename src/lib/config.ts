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
