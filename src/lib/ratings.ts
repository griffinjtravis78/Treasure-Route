import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export type Rating = { avg: number; count: number }

/** Average public stars per Market and per Storefront. */
export function useRatings(refreshKey = 0) {
  const [ratings, setRatings] = useState<Record<string, Rating>>({})
  useEffect(() => {
    supabase.from('reviews').select('market_id, storefront_id, stars').eq('hidden', false).then(({ data }) => {
      const acc: Record<string, { sum: number; count: number }> = {}
      for (const r of data ?? []) {
        const k = (r.market_id ?? r.storefront_id) as string
        acc[k] = acc[k] ?? { sum: 0, count: 0 }
        acc[k].sum += r.stars; acc[k].count += 1
      }
      setRatings(Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, { avg: v.sum / v.count, count: v.count }])))
    })
  }, [refreshKey])
  return ratings
}
