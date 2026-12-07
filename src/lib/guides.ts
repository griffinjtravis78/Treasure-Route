// The quick start guides and user guides shown under Learn → Resources, by role.
import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useApp } from './state'
import qsAdmin from '../content/guides/quick-start-admin.md?raw'
import qsOwner from '../content/guides/quick-start-market-owner.md?raw'
import qsClerk from '../content/guides/quick-start-market-clerk.md?raw'
import qsStore from '../content/guides/quick-start-storefront-owner.md?raw'
import ugAdmin from '../content/guides/user-guide-admin.md?raw'
import ugOwner from '../content/guides/user-guide-market-owner.md?raw'
import ugClerk from '../content/guides/user-guide-market-clerk.md?raw'
import ugStore from '../content/guides/user-guide-storefront-owner.md?raw'

export type Role = 'admin' | 'market_owner' | 'market_staff' | 'storefront_owner'
export type Guide = { slug: string; title: string; kind: 'Quick start' | 'User guide'; role: Role; blurb: string; body: string }

export const GUIDES: Guide[] = [
  { slug: 'quick-start-market-owner', title: 'Quick Start: Market Owner', kind: 'Quick start', role: 'market_owner', blurb: 'Set up your Market, invite vendors, add your team and registers.', body: qsOwner },
  { slug: 'user-guide-market-owner', title: 'User Guide: Market Owner', kind: 'User guide', role: 'market_owner', blurb: 'Every area of My Market, including the modules.', body: ugOwner },
  { slug: 'quick-start-market-clerk', title: 'Quick Start: Market Clerk', kind: 'Quick start', role: 'market_staff', blurb: 'Sign in, clock in, ring a sale and redeem coupons.', body: qsClerk },
  { slug: 'user-guide-market-clerk', title: 'User Guide: Market Clerk', kind: 'User guide', role: 'market_staff', blurb: 'The register, checkout, gate, holds and troubleshooting.', body: ugClerk },
  { slug: 'quick-start-storefront-owner', title: 'Quick Start: Storefront Owner', kind: 'Quick start', role: 'storefront_owner', blurb: 'Join your Market and set up your booth page.', body: qsStore },
  { slug: 'user-guide-storefront-owner', title: 'User Guide: Storefront Owner', kind: 'User guide', role: 'storefront_owner', blurb: 'Items, deals, vendor tools and help.', body: ugStore },
  { slug: 'quick-start-admin', title: 'Quick Start: Admin', kind: 'Quick start', role: 'admin', blurb: 'The admin tabs, provisioning, training and the help desk.', body: qsAdmin },
  { slug: 'user-guide-admin', title: 'User Guide: Admin', kind: 'User guide', role: 'admin', blurb: 'Access model, every admin tab, training and the course host.', body: ugAdmin },
]

/** Owners also see the clerk guides, to train their team. Admins see everything. */
export function guidesFor(roles: string[]): Guide[] {
  if (roles.includes('admin')) return GUIDES
  const see = new Set<string>(roles)
  if (see.has('market_owner')) see.add('market_staff')
  return GUIDES.filter((g) => see.has(g.role))
}

export function useMyRoles() {
  const { session } = useApp()
  const [roles, setRoles] = useState<string[] | null>(null)
  useEffect(() => {
    if (!session) { setRoles([]); return }
    supabase.rpc('my_roles').then(({ data }) => setRoles((data ?? []) as string[]))
  }, [session])
  return roles
}
