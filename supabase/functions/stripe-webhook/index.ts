// Stripe -> Treasure Route billing. Verifies Stripe's signature, then updates subscriptions and ads.
// Needs two secrets on the function: STRIPE_WEBHOOK_SECRET (whsec_...) and STRIPE_SECRET_KEY (a restricted key is enough:
// Subscriptions write, Checkout Sessions read). Without STRIPE_SECRET_KEY the month-13 extension and
// closing an old past-due subscription are skipped and flagged for an admin instead.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import Stripe from 'npm:stripe@17'
import { createClient } from 'npm:@supabase/supabase-js@2'

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY') ?? 'sk_unset', { httpClient: Stripe.createFetchHttpClient() })
const cryptoProvider = Stripe.createSubtleCryptoProvider()
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const hasKey = !!Deno.env.get('STRIPE_SECRET_KEY')

type Target = { type: 'market' | 'storefront'; id: string }

async function targetFromRef(ref: string | null): Promise<Target | null> {
  if (!ref || !/^[0-9a-f-]{36}$/i.test(ref)) return null
  const { data } = await db.rpc('find_billing_target', { p_id: ref })
  return data ? { type: data, id: ref } : null
}
async function targetFromSub(sub: string | null): Promise<Target | null> {
  if (!sub) return null
  const { data } = await db.rpc('find_by_subscription', { p_subscription: sub })
  return (data as Target | null) ?? null
}
async function event(t: Target, state: string | null, extra: { plan?: string | null; customer?: string | null; subscription?: string | null; bonus?: boolean } = {}) {
  const { error } = await db.rpc('stripe_billing_event', { p_type: t.type, p_id: t.id, p_state: state, p_plan: extra.plan ?? null,
    p_customer: extra.customer ?? null, p_subscription: extra.subscription ?? null, p_bonus: extra.bonus ?? false })
  if (error) throw error
}
async function addon(t: Target | null, key: string | null, sub: string | null, status: string, extra: { qty?: number | null; amount?: number | null; session?: string | null } = {}) {
  const { error } = await db.rpc('stripe_addon_event', { p_type: t?.type ?? null, p_id: t?.id ?? null, p_addon: key, p_quantity: extra.qty ?? null,
    p_amount_cents: extra.amount ?? null, p_status: status, p_subscription: sub, p_session: extra.session ?? null })
  if (error) throw error
}
async function flag(note: string) {
  const { data: admins } = await db.from('profiles').select('id').eq('is_admin', true)
  if (admins?.length) await db.from('notifications').insert(admins.map((a) => ({ user_id: a.id, title: 'Billing: action needed in Stripe', body: note })))
}

// add one month before the next renewal: the yearly plan's month 13 is free
async function addBonusMonth(t: Target, subId: string) {
  if (!hasKey) { await flag(`Add one free month to subscription ${subId} (yearly plan, month 13 free), then clear it in Admin.`); return }
  const sub = await stripe.subscriptions.retrieve(subId)
  const end = (sub as unknown as { current_period_end?: number }).current_period_end ?? sub.items.data[0]?.current_period_end
  if (!end) return
  const d = new Date(end * 1000); d.setMonth(d.getMonth() + 1)
  await stripe.subscriptions.update(subId, { trial_end: Math.floor(d.getTime() / 1000), proration_behavior: 'none' })
  await db.rpc('clear_bonus_month', { p_type: t.type, p_id: t.id })
}

const subOf = (inv: Stripe.Invoice & { subscription?: string }) =>
  inv.subscription ?? (inv as unknown as { parent?: { subscription_details?: { subscription?: string } } }).parent?.subscription_details?.subscription ?? null

async function handle(e: Stripe.Event) {
  switch (e.type) {
    case 'checkout.session.completed': {
      const s = e.data.object as Stripe.Checkout.Session
      const ref = s.client_reference_id
      const addonKey = s.metadata?.addon ? String(s.metadata.addon) : null
      if (addonKey) {                                  // add-on: extra register, extra location, social, data migration
        const t = await targetFromRef(ref)
        if (!t) { await flag(`An add-on (${addonKey}) was paid (${s.id}) but did not say which Market or Storefront it is for.`); return }
        const subId = typeof s.subscription === 'string' ? s.subscription : s.subscription?.id ?? null
        let qty: number | null = null
        if (hasKey) { const items = await stripe.checkout.sessions.listLineItems(s.id, { limit: 5 }).catch(() => null); qty = items?.data[0]?.quantity ?? null }
        await addon(t, addonKey, subId, s.mode === 'payment' ? 'paid' : 'active', { qty, amount: s.amount_total, session: s.id })
        return
      }
      if (s.mode === 'payment' && ref) {               // featured ad
        await db.from('ads').update({ paid: true }).eq('id', ref).eq('paid', false)
        return
      }
      if (s.mode !== 'subscription') return
      const t = await targetFromRef(ref)
      if (!t) { await flag(`A subscription was paid (${s.id}) but did not say which Market or Storefront it is for.`); return }
      const link = String(s.metadata?.link ?? '')
      const plan = link.includes('annual') ? 'annual' : 'monthly'
      const subId = typeof s.subscription === 'string' ? s.subscription : s.subscription?.id ?? null
      const customer = typeof s.customer === 'string' ? s.customer : s.customer?.id ?? null
      const old = await db.from(t.type === 'market' ? 'markets' : 'storefronts').select('stripe_subscription_id, bonus_month_pending').eq('id', t.id).single()
      const bonus = link.includes('bonus13') && !!old.data?.bonus_month_pending
      await event(t, 'active', { plan, customer, subscription: subId, bonus })
      const tier = s.metadata?.tier ? String(s.metadata.tier) : (t.type === 'market' ? 'listing' : null)
      if (t.type === 'market' && tier) await db.rpc('set_plan_tier', { p_id: t.id, p_tier: tier })
      const prev = old.data?.stripe_subscription_id
      if (prev && prev !== subId) {
        if (hasKey) await stripe.subscriptions.cancel(prev).catch(() => undefined)
        else await flag(`Cancel the old subscription ${prev}; ${t.type} ${t.id} started a new one.`)
      }
      if (bonus && subId) await addBonusMonth(t, subId)
      return
    }
    case 'invoice.payment_failed': {
      const inv = e.data.object as Stripe.Invoice & { subscription?: string }
      const t = await targetFromSub(subOf(inv))
      if (t) await event(t, 'past_due')
      else await addon(null, null, subOf(inv), 'past_due')
      return
    }
    case 'invoice.paid': {
      const inv = e.data.object as Stripe.Invoice & { subscription?: string }
      const t = await targetFromSub(subOf(inv))
      if (t && inv.amount_paid >= 0) await event(t, 'active')
      else if (!t) await addon(null, null, subOf(inv), 'active')
      return
    }
    case 'customer.subscription.updated': {
      const sub = e.data.object as Stripe.Subscription
      const t = await targetFromSub(sub.id)
      if (!t) {
        const st = sub.status === 'past_due' || sub.status === 'unpaid' ? 'past_due' : sub.status === 'active' || sub.status === 'trialing' ? 'active' : null
        if (st) await addon(null, null, sub.id, st, { qty: sub.items.data[0]?.quantity ?? null })
        return
      }
      if (sub.status === 'past_due' || sub.status === 'unpaid') await event(t, 'past_due')
      else if (sub.status === 'active' || sub.status === 'trialing') await event(t, 'active')
      return
    }
    case 'customer.subscription.deleted': {
      const sub = e.data.object as Stripe.Subscription
      const t = await targetFromSub(sub.id)
      if (!t) { await addon(null, null, sub.id, 'canceled'); return }
      const row = await db.from(t.type === 'market' ? 'markets' : 'storefronts').select('subscription_status').eq('id', t.id).single()
      // a past-due account keeps its 7-day window; the hourly job lapses it
      if (row.data?.subscription_status !== 'past_due') await event(t, 'canceled')
      return
    }
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok')
  const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET')
  if (!secret) return new Response('Webhook secret not set', { status: 503 })
  const sig = req.headers.get('stripe-signature')
  const body = await req.text()
  let e: Stripe.Event
  try { e = await stripe.webhooks.constructEventAsync(body, sig ?? '', secret, undefined, cryptoProvider) }
  catch { return new Response('Bad signature', { status: 400 }) }
  try { await handle(e) }
  catch (err) { console.error(e.type, err); return new Response('Error', { status: 500 }) }
  return new Response(JSON.stringify({ received: true }), { headers: { 'Content-Type': 'application/json' } })
})
