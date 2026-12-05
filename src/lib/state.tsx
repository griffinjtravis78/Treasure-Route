import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, isConfigured, type Category, type Hours, type Market, type Stop, type Storefront } from './supabase'

export type Profile = {
  id: string; first_name: string | null; last_name: string | null; email: string | null
  home_city: string | null; home_state: string | null; home_zip: string | null; age_confirmed: boolean; is_admin: boolean; seller_messages?: boolean
}

type Directory = {
  markets: Market[]; hours: Hours[]; storefronts: Storefront[]; stops: Stop[]
  categories: Category[]; sfCats: { storefront_id: string; category_id: number }[]
  loading: boolean; reload: () => Promise<void>
}

export type RouteStop = { kind: 'market' | 'stop'; id: string; name: string; lat: number; lng: number; city?: string }

type AppState = {
  session: Session | null; profile: Profile | null; refreshProfile: () => Promise<void>
  dir: Directory
  route: RouteStop[]; toggleRouteStop: (s: RouteStop) => void; setRoute: (r: RouteStop[]) => void
  unread: number; refreshUnread: () => Promise<void>
}

const Ctx = createContext<AppState | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [unread, setUnread] = useState(0)
  const [dirState, setDirState] = useState<Omit<Directory, 'reload'>>({
    markets: [], hours: [], storefronts: [], stops: [], categories: [], sfCats: [], loading: true,
  })
  const [route, setRouteState] = useState<RouteStop[]>(() => {
    try { return JSON.parse(localStorage.getItem('tr-route') || '[]') } catch { return [] }
  })

  const setRoute = useCallback((r: RouteStop[]) => {
    setRouteState(r)
    try { localStorage.setItem('tr-route', JSON.stringify(r)) } catch { /* storage unavailable */ }
  }, [])
  const toggleRouteStop = useCallback((s: RouteStop) => {
    setRouteState((cur) => {
      const next = cur.some((x) => x.id === s.id) ? cur.filter((x) => x.id !== s.id) : [...cur, s]
      try { localStorage.setItem('tr-route', JSON.stringify(next)) } catch { /* storage unavailable */ }
      return next
    })
  }, [])

  const loadDirectory = useCallback(async () => {
    if (!isConfigured) { setDirState((d) => ({ ...d, loading: false })); return }
    const [m, h, s, st, c, sc] = await Promise.all([
      supabase.from('markets').select('*').order('name'),
      supabase.from('market_hours').select('*'),
      supabase.from('storefronts').select('*').eq('status', 'active').not('subscription_status', 'in', '(past_due,lapsed,canceled)').order('name'),
      supabase.from('stops').select('*').eq('active', true),
      supabase.from('categories').select('*').order('name'),
      supabase.from('storefront_categories').select('*'),
    ])
    setDirState({
      markets: (m.data ?? []) as Market[], hours: (h.data ?? []) as Hours[], storefronts: (s.data ?? []) as Storefront[],
      stops: (st.data ?? []) as Stop[], categories: (c.data ?? []) as Category[], sfCats: sc.data ?? [], loading: false,
    })
  }, [])

  const refreshProfile = useCallback(async () => {
    const { data: { session: s } } = await supabase.auth.getSession()
    if (!s) { setProfile(null); return }
    const { data } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle()
    setProfile(data as Profile | null)
  }, [])

  const refreshUnread = useCallback(async () => {
    const { data: { session: s } } = await supabase.auth.getSession()
    if (!s) { setUnread(0); return }
    const { count } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)
    setUnread(count ?? 0)
  }, [])

  useEffect(() => {
    if (!isConfigured) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => { void loadDirectory() }, [loadDirectory, session?.user.id])
  useEffect(() => { void refreshProfile(); void refreshUnread() }, [refreshProfile, refreshUnread, session?.user.id])

  const value = useMemo<AppState>(() => ({
    session, profile, refreshProfile,
    dir: { ...dirState, reload: loadDirectory },
    route, toggleRouteStop, setRoute, unread, refreshUnread,
  }), [session, profile, refreshProfile, dirState, loadDirectory, route, toggleRouteStop, setRoute, unread, refreshUnread])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside provider')
  return v
}
