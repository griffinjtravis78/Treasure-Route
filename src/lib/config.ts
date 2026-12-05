// Prices shown in the app. Stripe Payment Links (test mode) are filled in from env variables.
export const PRICES = {
  marketMonthly: 28, marketAnnual: 280,
  storefrontMonthly: 9, storefrontAnnual: 90,
  storefrontFounding: 6,
}

export const SETUP_FEE = { market: 9.99, storefront: 4.99 }

/** Stripe Payment Links (test mode). Every link accepts promotion codes at checkout. */
export const SUB_LINKS = {
  // new accounts and anyone coming back after lapsing: plan + one-time setup fee
  setup: {
    marketMonthly: 'https://buy.stripe.com/test_bJe28s9ER8qDdFx5YR6g80b',
    marketAnnual: 'https://buy.stripe.com/test_cNiaEY5oB0Yb591drj6g80c',
    storefrontMonthly: 'https://buy.stripe.com/test_bJeeVedV7bCP8lddrj6g80d',
    storefrontAnnual: 'https://buy.stripe.com/test_eVq8wQ4kxbCP44X9b36g80e',
    storefrontFounding: 'https://buy.stripe.com/test_bJeaEY6sF5er8ldgDv6g80f',
  },
  // existing accounts, including the 7-day past-due window: plan only
  renew: {
    marketMonthly: 'https://buy.stripe.com/test_00weVedV7bCP6d5evn6g80i',
    marketAnnual: 'https://buy.stripe.com/test_00w6oI2cpayL9phfzr6g80j',
    storefrontMonthly: 'https://buy.stripe.com/test_eVq28sg3fayL7h9evn6g80k',
    storefrontAnnual: 'https://buy.stripe.com/test_bJeaEY5oB8qD44X1IB6g80l',
    storefrontFounding: 'https://buy.stripe.com/test_3cI3cwdV7eP1dFxbjb6g80m',
  },
  // day-6 offer after code YEAR13: yearly plan, renewal pushed out one month
  bonus13: {
    market: 'https://buy.stripe.com/test_28EeVecR37mzcBt72V6g80g',
    storefront: 'https://buy.stripe.com/test_3cIaEY3gt5ercBtcnf6g80h',
  },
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
