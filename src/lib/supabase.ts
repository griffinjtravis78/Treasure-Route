import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const isConfigured = Boolean(url && key)

export const supabase = createClient(url ?? 'http://localhost', key ?? 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true },
})

export type Market = {
  id: string; owner_id: string | null; name: string; street: string | null; city: string; state: string; zip: string | null
  website: string | null; email: string | null; phone: string | null; lat: number; lng: number
  sq_ft: number | null; vendor_count: number | null; photo_url: string | null
  wheelchair_accessible: boolean | null; accessibility_notes: string | null; has_refreshments: boolean | null; has_food: boolean | null; food_notes: string | null; past_due_since: string | null; setup_fee_due: boolean; bonus_month_pending: boolean
  status: 'unclaimed' | 'pending' | 'approved' | 'suspended'; allow_vendor_sales: boolean; qr_code: string
  plan: string | null; subscription_status: string
}
export type Hours = { market_id: string; day: number; open_time: string | null; close_time: string | null; closed: boolean }
export type Storefront = {
  id: string; market_id: string; owner_id: string | null; name: string; booth_number: string | null
  description: string | null; qr_code: string; status: string; founding: boolean; subscription_status: string; plan: string | null; past_due_since: string | null; setup_fee_due: boolean; bonus_month_pending: boolean
}
export type Product = { id: string; storefront_id: string; title: string; description: string | null; price: number | null; photo_url: string | null; item_id?: string | null }
export type Offer = {
  id: string; storefront_id: string; kind: 'sale' | 'review_discount' | 'signup_reward'; title: string
  percent_off: number; terms: string | null; starts_on: string; ends_on: string | null; active: boolean
}
export type Stop = { id: string; name: string; kind: string; street: string | null; city: string | null; state: string | null; lat: number; lng: number; phone: string | null; donation_plan: string | null; active: boolean
  agreement_signed_at: string | null; digital_ok: boolean; honor_months: number | null; certificate_value: string | null; certificate_terms: string | null }
export type Coupon = {
  id: string; serial: string; kind: string; title: string; percent_off: number | null; value_text: string | null
  market_id: string | null; storefront_id: string | null; stop_id?: string | null; issued_at: string; expires_at: string | null
  status: 'active' | 'redeemed' | 'expired'; redeemed_at: string | null
}
export type Game = {
  id: string; game_type: string; game_date: string; status: string; window_start: string | null; window_end: string | null
  prize_title: string | null; require_location: boolean; winner_user_id: string | null; winner_storefront_id: string | null; winner_found_at: string | null
  market_id: string | null; pattern: string; claim_minutes: number
  prize_gift_id?: string | null; scheduled_by?: string | null; owner_note?: string | null
}
export type Category = { id: number; name: string }

/** Turn a Supabase/Postgres error into a sentence a person can read. */
export function errText(e: unknown): string {
  if (!e) return 'Something went wrong.'
  if (typeof e === 'object' && e && 'message' in e) return String((e as { message: string }).message)
  return String(e)
}

/** Ask the send-notice function to email a notice. Never blocks the app: email is a courtesy on top of the in-app record. */
export async function notify(kind: 'ticket_reply' | 'ticket_new' | 'invoice' | 'team_invite', id: string): Promise<boolean> {
  try {
    const { data } = await supabase.functions.invoke('send-notice', { body: { kind, id } })
    return !!(data as { sent?: boolean } | null)?.sent
  } catch { return false }
}
