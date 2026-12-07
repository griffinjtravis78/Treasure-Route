// Prices shown in the app. Stripe Payment Links (test mode) are filled in from env variables.
export const PRICES = {
  marketMonthly: 28, marketAnnual: 280,
  storefrontMonthly: 9, storefrontAnnual: 90,
  storefrontFounding: 6,
}

export const SETUP_FEE = { market: 9.99, storefront: 4.99 }

/** Market operating-system plans (setup included). Stripe Payment Links, test mode. */
export const MARKET_TIERS = [
  { key: 'starter', name: 'Market Starter', monthly: 79, annual: 790, for: 'Small flea markets and booth halls',
    includes: 'Market listing + booth rental, floor plan editor, vendor portal, rent ledger, agreements with e-signing, waitlist and applications, training library',
    links: { monthly: 'https://buy.stripe.com/test_14AeVe8ANeP17h95YR6g80n', annual: 'https://buy.stripe.com/test_7sY3cwg3fdKXdFxdrj6g80o' } },
  { key: 'pro', name: 'Market Pro', monthly: 179, annual: 1790, for: 'Antique malls and consignment shops',
    includes: 'Starter + 2 registers, inventory and consignment, vendor settlements, holds and layaway, markdown rules, gift cards and loyalty, staff and time clock, accounting export',
    links: { monthly: 'https://buy.stripe.com/test_6oUdRa6sF9uHbxp5YR6g80p', annual: 'https://buy.stripe.com/test_9B6eVe18l5er1WPgDv6g80q' } },
  { key: 'mall', name: 'Market Mall', monthly: 299, annual: 2990, for: 'Large malls and multi-hall Markets',
    includes: 'Pro + unlimited registers, estate intake, pricing guide, facilities and work orders, compliance tracking, training reports, Social Pro, priority support',
    links: { monthly: 'https://buy.stripe.com/test_fZueVe04heP16d50Ex6g80r', annual: 'https://buy.stripe.com/test_5kQaEYdV7fT56d5fzr6g80s' } },
] as const

/** Add-ons. `link` buys it; items without a link are billed another way. */
export const ADDONS = {
  market: [
    { key: 'extra_register', name: 'Extra register', price: '$15 a month each', note: 'For Market Pro, which includes 2. Choose how many at checkout. Mall includes unlimited.', link: 'https://buy.stripe.com/test_14A6oI2cp6iv8ldbjb6g80t' },
    { key: 'extra_location', name: 'Extra location', price: '$99 a month', note: 'A second Market under the same owner.', link: 'https://buy.stripe.com/test_5kQ00k6sF6ivcBt5YR6g80u' },
    { key: 'social_pro', name: 'Social Pro', price: '$29 a month', note: 'Content calendar, vendor post approvals, 5 networks. Included in Mall.', link: 'https://buy.stripe.com/test_9B63cwg3f9uHbxpfzr6g80v' },
    { key: 'migration', name: 'Setup and data migration: standard', price: '$199 one time', note: 'We import your vendors, booths and inventory from a spreadsheet or another system.', link: 'https://buy.stripe.com/test_9B6cN64kx8qDgRJevn6g80x' },
    { key: 'migration', name: 'Setup and data migration: full', price: '$499 one time', note: 'Larger Markets: inventory history, opening balances and a guided go-live.', link: 'https://buy.stripe.com/test_bJebJ2bMZfT544X2MF6g80y' },
    { key: 'processing', name: 'Card processing', price: "Stripe's rate + 0.35% (Starter, Pro) or + 0.25% (Mall)", note: 'Charged per sale through Stripe once card payments are connected. No monthly fee.', link: null },
    { key: 'hardware', name: 'Hardware', price: 'At cost', note: 'Card readers, receipt printers and label printers. Ask us for a quote.', link: null },
  ],
  storefront: [
    { key: 'social_basic', name: 'Social Basic', price: '$5 a month', note: 'Compose and schedule posts and send them to your Market to share.', link: 'https://buy.stripe.com/test_9B67sMaIVbCPbxpfzr6g80w' },
  ],
} as const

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
