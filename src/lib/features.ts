import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useApp } from './state'

/** Features this person is provisioned for. Screens use it to show or hide modules; the database enforces the same rule. */
export function useFeatures() {
  const { session } = useApp()
  const [features, setFeatures] = useState<string[]>([])
  useEffect(() => {
    if (!session) { setFeatures([]); return }
    let live = true
    supabase.rpc('my_features').then(({ data }) => { if (live) setFeatures((data ?? []) as string[]) })
    return () => { live = false }
  }, [session])
  return { has: (key: string) => features.includes(key), features }
}

export type Level = 'none' | 'view' | 'edit' | 'manage'
export type MarketAccess = {
  market_id: string; name: string; city: string; status: string
  role: 'owner' | 'staff'; title: string | null
  /** Team members: their Market's time clock is on, so they can clock in. */
  clock?: boolean
  /** Modules that are switched on for this Market, with this person's level in each. */
  modules: Partial<Record<string, Level>>
}
const RANK: Record<Level, number> = { none: 0, view: 1, edit: 2, manage: 3 }
export const atLeast = (have: Level | undefined, need: Level) => RANK[have ?? 'none'] >= RANK[need]

/** Every Market this person owns or works at, with their level in each module. The database enforces the same levels. */
export function useMarketAccess() {
  const { session } = useApp()
  const [list, setList] = useState<MarketAccess[] | null>(null)
  const reload = useCallback(async () => {
    if (!session) { setList([]); return }
    const { data } = await supabase.rpc('my_market_access')
    setList((data ?? []) as MarketAccess[])
  }, [session])
  useEffect(() => { void reload() }, [reload])
  return { list, reload }
}

export const MODULES: { key: string; label: string; icon: string; core?: boolean; levels: Partial<Record<Level, string>> }[] = [
  { key: 'redeem', label: 'Coupons & prizes', icon: '🎟️', core: true, levels: { edit: 'Redeem coupons and prizes at the counter' } },
  { key: 'games', label: 'Booth Bingo', icon: '🎲', core: true, levels: { edit: 'Schedule, start, pause and end games' } },
  { key: 'checkout', label: 'Checkout', icon: '🧾', levels: { view: 'See checkout settings', edit: 'Ring up sales; see their own sales', manage: 'All sales, voids, vendor settlements and checkout settings' } },
  { key: 'inventory', label: 'Inventory & tags', icon: '🏷️', levels: { view: 'Look up items and vendors', edit: 'Add, edit and print tags', manage: 'Also add and edit vendors' } },
  { key: 'holds', label: 'Holds & layaway', icon: '🛍️', levels: { view: 'See holds and layaways', edit: 'Start holds, take payments; finish them with Checkout: Edit', manage: 'Also cancel paid holds, refund, and set the rules' } },
  { key: 'audits', label: 'Audits & markdowns', icon: '🔍', levels: { view: 'See audits, schedules and aging inventory', edit: 'Audit booths, close follow-ups, set a vendor\'s markdowns at their request', manage: 'Also the Market markdown schedule and deleting audits' } },
  { key: 'facilities', label: 'Facilities', icon: '🛠️', levels: { view: 'See work orders, utilities and due dates', edit: 'Log and close work orders, read meters, track inspections and permits', manage: 'Also set add-ons and the electric rate, and bill vendors' } },
  { key: 'pricing', label: 'Pricing guide', icon: '💲', levels: { view: 'Look up prices, categories and benchmarks', manage: 'Also choose whether vendors can use it' } },
  { key: 'intake', label: 'Estate intake', icon: '📦', levels: { view: 'See lots, offers and results', edit: 'Log lots, estimate, price and put items on the floor', manage: 'Also pay sellers' } },
  { key: 'gate', label: 'Gate & snack bar', icon: '🎟️', levels: { view: 'See the day\'s totals and headcount', edit: 'Work the gate and snack bar registers', manage: 'Also set prices and void sales' } },
  { key: 'rewards', label: 'Gift cards & loyalty', icon: '🎁', levels: { view: 'See gift cards and members', edit: 'Sell and add money to gift cards, add members', manage: 'Also void cards, adjust points and set the rewards program' } },
  { key: 'staffing', label: 'Schedule & time clock', icon: '🗓️', levels: { view: 'See the full schedule and everyone\'s hours', edit: 'Build and publish the schedule', manage: 'Also fix punches, approve time and export hours' } },
  { key: 'vendor_mgmt', label: 'Vendor management', icon: '📋', levels: { view: 'See vendors, agreements, rent and documents', edit: 'Change them and post rent', manage: 'Also delete vendors' } },
  { key: 'social', label: 'Social media', icon: '📣', levels: { view: 'See the post calendar', edit: 'Write, schedule and post for the Market', manage: 'Also approve posts vendors send in' } },
  { key: 'floor_plan', label: 'Floor plan', icon: '🗺️', levels: { view: 'See the floor plan', edit: 'Draw and change the floor plan' } },
]
