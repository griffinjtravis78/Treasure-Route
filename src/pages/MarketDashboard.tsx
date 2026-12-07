import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import MapView from '../components/MapView'
import Subscribe from '../components/Subscribe'
import { OwnerCustomers, OwnerMessages, OwnerReports } from '../components/OwnerTools'
import { OwnerInvoices } from '../components/Invoices'
import { OwnerHelp } from '../components/HelpDesk'
import AdRequest from '../components/AdRequest'
import OwnerGames from '../components/OwnerGames'
import TeamModules from '../components/TeamModules'
import VendorManagement from '../components/VendorManagement'
import ErpInventory from '../components/ErpInventory'
import ErpSales from '../components/ErpSales'
import Holds from '../components/Holds'
import AuditsMarkdowns from '../components/AuditsMarkdowns'
import Staffing, { TimeClock } from '../components/Staffing'
import Rewards from '../components/Rewards'
import GateRegister from '../components/GateRegister'
import Intake from '../components/Intake'
import PricingGuide from '../components/PricingGuide'
import Facilities from '../components/Facilities'
import DataImport from '../components/DataImport'
import AccountingExport from '../components/AccountingExport'
import FloorPlanner from '../components/FloorPlanner'
import { atLeast, useMarketAccess, type MarketAccess } from '../lib/features'
import Workspaces, { type Space, type Todo } from '../components/Workspaces'
import { isPaused } from '../components/Subscribe'
import { Msg } from '../components/ui'
import { PILOT_STATES } from '../lib/config'
import { useApp } from '../lib/state'
import Social from '../components/Social'
import { errText, supabase, type Game, type Hours, type Market, type Storefront } from '../lib/supabase'
import { DAYS, shortDate } from '../lib/util'

type Code = { code: string; created_at: string; expires_at: string; used_at: string | null }
type Private = { storefront_id: string; first_name: string | null; last_name: string | null; email: string | null; phone: string | null; sales_tax_number: string | null; ein: string | null }

export default function MarketDashboard() {
  const { session, dir } = useApp()
  const [markets, setMarkets] = useState<Market[]>([])
  const [selId, setSelId] = useState<string>('')
  const [loaded, setLoaded] = useState(false)
  const { list: access, reload: reloadAccess } = useMarketAccess()

  const load = useCallback(async () => {
    if (!session) return
    const { data } = await supabase.from('markets').select('*').eq('owner_id', session.user.id).order('name')
    setMarkets((data ?? []) as Market[]); setLoaded(true)
  }, [session])
  useEffect(() => { void load() }, [load])
  // Markets this person owns come first, then the ones where they are on the team.
  const staffAt = (access ?? []).filter((a) => a.role === 'staff')
  useEffect(() => {
    if (!loaded || access === null || selId) return
    setSelId(markets[0]?.id ?? staffAt[0]?.market_id ?? '')
  }, [loaded, access, markets, staffAt, selId])

  if (!session) return <p><Link to="/account">Sign in</Link> to manage a Market.</p>
  if (!loaded || access === null) return <p className="muted">Loading…</p>
  const m = markets.find((x) => x.id === selId)
  const staff = staffAt.find((x) => x.market_id === selId)
  const mine = access.find((x) => x.market_id === selId && x.role === 'owner')
  const choices = [...markets.map((x) => ({ id: x.id, label: x.name })), ...staffAt.map((x) => ({ id: x.market_id, label: `${x.name} (team)` }))]

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>My Market</h1>
        {choices.length > 1 && (
          <select aria-label="Choose Market" value={selId} onChange={(e) => setSelId(e.target.value)}>
            {choices.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        )}
      </div>
      {m ? <MarketManager key={m.id} m={m} access={mine} onChange={async () => { await load(); await reloadAccess(); await dir.reload() }} />
        : staff ? <StaffMarket key={staff.market_id} a={staff} />
        : <RegisterMarket onDone={async (id) => { setSelId(id); await load(); await reloadAccess(); await dir.reload() }} />}
    </div>
  )
}

/** What a team member sees: only the modules the owner gave them, at their level. The database enforces the same levels. */
function StaffMarket({ a }: { a: MarketAccess }) {
  const [tab, setTab] = useState('overview')
  const [booths, setBooths] = useState<Storefront[]>([])
  const lv = (k: string, need: 'view' | 'edit' | 'manage' = 'view') => atLeast(a.modules[k], need)
  useEffect(() => {
    supabase.from('storefronts').select('*').eq('market_id', a.market_id).order('booth_number').then(({ data }) => setBooths((data ?? []) as Storefront[]))
  }, [a.market_id])
  const SPACES: Space[] = [{ key: 'today', label: 'Today', icon: '☀️', tabs: [['overview', 'Today']] }]
  const erp: [string, string][] = [
    ...(lv('inventory') ? [['erp_inventory', 'Inventory & tags'] as [string, string]] : []),
    ...(lv('intake') ? [['erp_intake', 'Estate intake'] as [string, string]] : []),
    ...(lv('pricing') ? [['erp_pricing', 'Pricing guide'] as [string, string]] : []),
    ...(lv('inventory', 'edit') || lv('vendor_mgmt', 'edit') || lv('floor_plan', 'edit') ? [['import', 'Import data'] as [string, string]] : []),
    ...(lv('holds') ? [['erp_holds', 'Holds & layaway'] as [string, string]] : []),
    ...(lv('checkout', 'edit') ? [['erp_sales', lv('checkout', 'manage') ? 'Sales' : 'My sales'] as [string, string]] : []),
    ...(lv('checkout', 'manage') ? [['erp_settle', 'Vendor settlements'], ['erp_settings', 'Checkout settings']] as [string, string][] : []),
  ]
  if (erp.length) SPACES.push({ key: 'erp', label: 'Sales & Inventory', icon: '🧾', tabs: erp })
  if (lv('vendor_mgmt')) SPACES.push({ key: 'vm', label: 'Vendor management', icon: '📋', tabs: [['vm_vendors', 'Vendors'], ['vm_spaces', 'Spaces'], ['vm_agreements', 'Agreements'], ['vm_rent', 'Rent & ledger'], ['vm_docs', 'Documents']] })
  const floorTabs: [string, string][] = [...(lv('games', 'edit') ? [['games', 'Booth Bingo'] as [string, string]] : []), ...(lv('floor_plan') ? [['floor', 'Floor plan'] as [string, string]] : []),
    ...(lv('audits') ? [['audits', 'Audits & markdowns'] as [string, string]] : [])]
  if (floorTabs.length) SPACES.push({ key: 'booths', label: 'Vendors & Booths', icon: '🏬', tabs: floorTabs })
  const gateTabs: [string, string][] = [...(lv('gate', 'edit') ? [['gate_gate', 'Gate'], ['gate_snack', 'Snack bar']] as [string, string][] : []),
    ...(lv('gate') ? [['gate_day', 'Day totals'] as [string, string]] : []), ...(lv('gate', 'manage') ? [['gate_prices', 'Prices'] as [string, string]] : [])]
  if (gateTabs.length) SPACES.push({ key: 'gate', label: 'Gate & snack bar', icon: '🎟️', tabs: gateTabs })
  if (lv('rewards')) SPACES.push({ key: 'customers', label: 'Customers', icon: '🧑‍🤝‍🧑', tabs: [['rw_cards', 'Gift cards'], ['rw_members', 'Rewards']] })
  if (lv('facilities')) SPACES.push({ key: 'facilities', label: 'Facilities', icon: '🛠️', tabs: [['fac_wo', 'Work orders'], ['fac_util', 'Utilities'], ['fac_comp', 'Inspections & permits']] })
  if (lv('staffing')) SPACES.push({ key: 'staff', label: 'Staff', icon: '🗓️', tabs: [['st_schedule', 'Schedule'], ['st_time', 'Time clock'], ['st_sheets', 'Timesheets']] })
  if (lv('social')) SPACES.push({ key: 'social', label: 'Social', icon: '📣', tabs: [['so_compose', 'Create post'], ['so_calendar', 'Calendar'], ...(lv('social', 'manage') ? [['so_vendors', 'Vendor posts'] as [string, string]] : [])] })
  if (lv('checkout', 'manage') || lv('vendor_mgmt', 'manage')) SPACES.push({ key: 'money', label: 'Books', icon: '📒', tabs: [['books', 'Accounting export']] })
  const levelWord = (k: string) => ({ view: 'View', edit: 'Edit', manage: 'Manage' } as Record<string, string>)[a.modules[k] ?? ''] ?? ''
  const LABEL: Record<string, string> = { redeem: 'Coupons & prizes', games: 'Booth Bingo', checkout: 'Checkout', inventory: 'Inventory & tags', holds: 'Holds & layaway', audits: 'Audits & markdowns', staffing: 'Schedule & time clock', rewards: 'Gift cards & loyalty', gate: 'Gate & snack bar', intake: 'Estate intake', pricing: 'Pricing guide', facilities: 'Facilities', vendor_mgmt: 'Vendor management', floor_plan: 'Floor plan', social: 'Social media' }

  return (
    <div className="card">
      <h2 style={{ marginBottom: 0 }}>{a.name}</h2>
      <p className="small muted">{a.title ? `${a.title} · ` : ''}Team member. The Market owner chooses what you can do here.</p>
      <Workspaces spaces={SPACES} tab={tab} setTab={setTab} />
      {tab === 'overview' && (
        <div className="stack">
          {a.clock && <TimeClock marketId={a.market_id} />}
          <div className="row">
            {lv('checkout', 'edit') && <Link className="btn" to="/checkout">Open checkout</Link>}
            {lv('redeem', 'edit') && <Link className="btn secondary" to="/redeem">Redeem a coupon</Link>}
          </div>
          <div className="card stack" style={{ gap: '.4rem' }}>
            <strong>Your access</strong>
            {Object.keys(a.modules).length === 0 ? <p className="muted" style={{ margin: 0 }}>The owner has not given you access to any module yet.</p>
              : Object.keys(a.modules).map((k) => <div key={k} className="small">{LABEL[k] ?? k}: <strong>{levelWord(k)}</strong></div>)}
          </div>
        </div>
      )}
      {tab === 'erp_inventory' && <ErpInventory marketId={a.market_id} />}
      {['erp_sales', 'erp_settle', 'erp_settings'].includes(tab) && <ErpSales marketId={a.market_id} marketName={a.name} tab={tab} />}
      {tab === 'books' && (lv('checkout', 'manage') || lv('vendor_mgmt', 'manage')) && <AccountingExport marketId={a.market_id} marketName={a.name} />}
      {tab.startsWith('so_') && lv('social') && <Social scope="market" ownerId={a.market_id} marketId={a.market_id} ownerName={a.name} city={a.city} marketName={a.name} level={a.modules.social === 'manage' ? 'manage' : a.modules.social === 'edit' ? 'edit' : 'view'} tab={tab} onTab={setTab} />}
      {tab === 'erp_holds' && <Holds marketId={a.market_id} marketName={a.name} level={a.modules.holds ?? 'none'} checkoutLevel={a.modules.checkout} />}
      {tab.startsWith('vm_') && <VendorManagement marketId={a.market_id} marketName={a.name} tab={tab} booths={booths} />}
      {tab === 'floor' && <FloorPlanner marketId={a.market_id} />}
      {tab === 'audits' && <AuditsMarkdowns marketId={a.market_id} level={a.modules.audits ?? 'none'} />}
      {tab === 'import' && <DataImport marketId={a.market_id} marketName={a.name} allowed={{ vendors: lv('vendor_mgmt', 'edit') || lv('inventory', 'manage'), spaces: lv('vendor_mgmt', 'edit') || lv('floor_plan', 'edit'),
        items: lv('inventory', 'edit'), balances: lv('vendor_mgmt', 'manage') }} />}
      {tab.startsWith('fac_') && <Facilities marketId={a.market_id} level={a.modules.facilities ?? 'none'} tab={tab} />}
      {tab === 'erp_pricing' && <PricingGuide marketId={a.market_id} canManage={lv('pricing', 'manage')} />}
      {tab === 'erp_intake' && <Intake marketId={a.market_id} marketName={a.name} level={a.modules.intake ?? 'none'} />}
      {tab.startsWith('gate_') && <GateRegister marketId={a.market_id} marketName={a.name} level={a.modules.gate ?? 'none'} tab={tab} />}
      {tab.startsWith('rw_') && <Rewards marketId={a.market_id} marketName={a.name} level={a.modules.rewards ?? 'none'} tab={tab} />}
      {tab.startsWith('st_') && <Staffing marketId={a.market_id} marketName={a.name} level={a.modules.staffing ?? 'none'} tab={tab} />}
      {tab === 'games' && <OwnerGames marketId={a.market_id} activeBooths={booths.filter((b) => b.status === 'active').length} />}
    </div>
  )
}

function RegisterMarket({ onDone }: { onDone: (id: string) => void }) {
  const { session } = useApp()
  const [f, setF] = useState({ name: '', street: '', city: '', state: 'MO', zip: '', phone: '', email: '', website: '' })
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null)
    if (!PILOT_STATES.includes(f.state.toUpperCase())) { setErr('We are only in the Four-State pilot area for now. Join the waitlist on the Help page.'); return }
    if (!pos) { setErr('Tap the map to place your Market’s pin.'); return }
    const { data, error } = await supabase.from('markets').insert({ ...f, state: f.state.toUpperCase(), lat: pos.lat, lng: pos.lng, owner_id: session!.user.id, status: 'pending' }).select('id').single()
    if (error) { setErr(errText(error)); return }
    onDone(data.id)
  }
  const fld = (k: keyof typeof f, l: string, req = false) => <label>{l}<input required={req} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  return (
    <form className="card stack" onSubmit={submit}>
      <h2>Register your Market</h2>
      <p className="small muted">Already on the map? Find it on <Link to="/">Explore</Link> and choose <strong>Claim it</strong> instead. New Markets are reviewed by our team before they go live.</p>
      <div className="form-grid">{fld('name', 'Market name', true)}{fld('street', 'Street address', true)}{fld('city', 'City', true)}{fld('state', 'State', true)}{fld('zip', 'Zip', true)}{fld('phone', 'Phone')}{fld('email', 'Email')}{fld('website', 'Website')}</div>
      <p className="small">Tap the map to place your pin{pos ? `: ${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)}` : ''}.</p>
      <MapView pins={pos ? [{ id: 'new', ...pos, kind: 'market' }] : []} onPick={(lat, lng) => setPos({ lat, lng })} height={300} />
      <button type="submit">Submit for approval</button>
      <Msg text={err} kind="error" />
    </form>
  )
}

function MarketManager({ m, access, onChange }: { m: Market; access?: MarketAccess; onChange: () => Promise<void> }) {
  const { session } = useApp()
  const [tab, setTab] = useState('overview')
  const [f, setF] = useState(m)
  const [hours, setHours] = useState<Hours[]>([])
  const [codes, setCodes] = useState<Code[]>([])
  const [booths, setBooths] = useState<Storefront[]>([])
  const [priv, setPriv] = useState<Private[]>([])
  const [stats, setStats] = useState<Record<string, number | null>>({})
  const [pin, setPin] = useState('')
  // Modules that are provisioned to this Market and switched on in Team & modules.
  const features = { has: (k: string) => !!access?.modules[k] }
  const [games, setGames] = useState<Game[]>([])
  const [openTickets, setOpenTickets] = useState(0)
  const [social, setSocial] = useState({ due: 0, waiting: 0 })
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const loadAll = useCallback(async () => {
    const [h, c, b, p, s] = await Promise.all([
      supabase.from('market_hours').select('*').eq('market_id', m.id),
      supabase.from('permission_codes').select('*').eq('market_id', m.id).order('created_at', { ascending: false }),
      supabase.from('storefronts').select('*').eq('market_id', m.id).order('booth_number'),
      supabase.from('storefront_private').select('*'),
      supabase.rpc('market_stats', { p_market_id: m.id }),
    ])
    supabase.from('games').select('*').eq('market_id', m.id).eq('game_type', 'booth_bingo').in('status', ['scheduled', 'live', 'paused'])
      .order('window_start').then(({ data }) => setGames((data ?? []) as Game[]))
    supabase.from('tickets').select('id', { count: 'exact', head: true }).eq('market_id', m.id).eq('status', 'waiting_on_owner')
      .then(({ count }) => setOpenTickets(count ?? 0))
    Promise.all([
      supabase.from('social_posts').select('id', { count: 'exact', head: true }).eq('market_id', m.id).eq('scope', 'market').eq('status', 'scheduled').lte('scheduled_for', new Date(Date.now() + 2 * 36e5).toISOString()),
      supabase.from('social_posts').select('id', { count: 'exact', head: true }).eq('market_id', m.id).eq('scope', 'storefront').eq('share_status', 'submitted'),
    ]).then(([a, b]) => setSocial({ due: a.count ?? 0, waiting: b.count ?? 0 }))
    const base = (h.data ?? []) as Hours[]
    setHours(DAYS.map((_, d) => base.find((x) => x.day === d) ?? { market_id: m.id, day: d, open_time: '09:00', close_time: '17:00', closed: false }))
    setCodes((c.data ?? []) as Code[]); setBooths((b.data ?? []) as Storefront[]); setPriv((p.data ?? []) as Private[]); setStats(s.data ?? {})
  }, [m.id])
  useEffect(() => { void loadAll() }, [loadAll])

  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }

  async function saveProfile(e: FormEvent) {
    e.preventDefault()
    const { name, street, city, state, zip, website, email, phone, sq_ft, vendor_count, photo_url, allow_vendor_sales, wheelchair_accessible, accessibility_notes, has_refreshments, has_food, food_notes } = f
    const { error } = await supabase.from('markets').update({ name, street, city, state, zip, website, email, phone, sq_ft, vendor_count, photo_url, allow_vendor_sales, wheelchair_accessible, accessibility_notes: accessibility_notes || null, has_refreshments, has_food, food_notes: food_notes || null }).eq('id', m.id)
    if (error) fail(error); else { ok('Saved.'); await onChange() }
  }
  async function saveHours() {
    const rows = hours.map((h) => ({ ...h, open_time: h.closed ? null : h.open_time, close_time: h.closed ? null : h.close_time }))
    const { error } = await supabase.from('market_hours').upsert(rows)
    if (error) fail(error); else ok('Hours saved.')
  }
  async function newCode() {
    const { data, error } = await supabase.rpc('create_permission_code', { p_market_id: m.id })
    if (error) fail(error); else { ok(`New code: ${data}. Give it to one vendor; it works once and expires in 14 days.`); await loadAll() }
  }
  async function savePin() {
    const { error } = await supabase.rpc('set_staff_pin', { p_market_id: m.id, p_pin: pin })
    if (error) fail(error); else { ok('Staff PIN updated. Clerks use it on the redemption page.'); setPin('') }
  }
  async function remove(s: Storefront) {
    if (!confirm(`Remove ${s.name} from ${m.name}?`)) return
    const { error } = await supabase.rpc('remove_storefront', { p_storefront_id: s.id })
    if (error) fail(error); else { ok(`${s.name} was removed.`); await loadAll(); await onChange() }
  }

  const fld = (k: keyof Market, l: string, type = 'text') => (
    <label>{l}<input type={type} value={(f[k] as string | number | null) ?? ''} onChange={(e) => setF({ ...f, [k]: type === 'number' ? (e.target.value ? Number(e.target.value) : null) : e.target.value })} /></label>
  )
  // Five workspaces (business plan): Today, Vendors & Booths, Customers, Money, and Market setup.
  // Sales & Inventory joins them when checkout and inventory are built (Phase 3).
  const SPACES: Space[] = [
    { key: 'today', label: 'Today', icon: '☀️', tabs: [['overview', 'Today']] },
    { key: 'booths', label: 'Vendors & Booths', icon: '🏬', tabs: [['vendors', 'Storefronts'], ['games', 'Booth Bingo'], ...(features.has('floor_plan') ? [['floor', 'Floor plan'] as [string, string]] : []),
      ...(features.has('audits') ? [['audits', 'Audits & markdowns'] as [string, string]] : [])] },
    { key: 'customers', label: 'Customers', icon: '🧑‍🤝‍🧑', tabs: [['customers', 'Customers'], ['messages', 'Messages'], ['reports', 'Reports'], ['ads', 'Featured ad'],
      ...(features.has('rewards') ? [['rw_cards', 'Gift cards'], ['rw_members', 'Rewards']] as [string, string][] : [])] },
    { key: 'money', label: 'Money', icon: '💵', tabs: [['billing', 'Subscription'], ['invoices', 'Invoices'],
      ...(['checkout', 'vendor_mgmt', 'gate', 'rewards', 'holds', 'intake'].some((k) => features.has(k)) ? [['books', 'Accounting export'] as [string, string]] : [])] },
    { key: 'setup', label: 'Market setup', icon: '⚙️', tabs: [['profile', 'Profile'], ['hours', 'Hours'], ['team', 'Team & modules'], ['settings', 'Settings'],
      ...(features.has('vendor_mgmt') || features.has('inventory') || features.has('floor_plan') ? [['import', 'Import data'] as [string, string]] : []), ['help', 'Help']] },
  ]
  // Provisioned modules. The database enforces the same switch, so hiding the tab is only the visible half.
  if (features.has('inventory') || features.has('checkout') || features.has('holds') || features.has('intake') || features.has('pricing')) SPACES.splice(2, 0, { key: 'erp', label: 'Sales & Inventory', icon: '🧾',
    tabs: [...(features.has('inventory') ? [['erp_inventory', 'Inventory & tags'] as [string, string]] : []),
      ...(features.has('intake') ? [['erp_intake', 'Estate intake'] as [string, string]] : []),
      ...(features.has('pricing') ? [['erp_pricing', 'Pricing guide'] as [string, string]] : []),
      ...(features.has('holds') ? [['erp_holds', 'Holds & layaway'] as [string, string]] : []),
      ...(features.has('checkout') ? [['erp_sales', 'Sales'], ['erp_settle', 'Vendor settlements'], ['erp_settings', 'Checkout settings']] as [string, string][] : [])] })
  if (features.has('gate')) SPACES.splice(2, 0, { key: 'gate', label: 'Gate & snack bar', icon: '🎟️', tabs: [['gate_gate', 'Gate'], ['gate_snack', 'Snack bar'], ['gate_day', 'Day totals'], ['gate_prices', 'Prices']] })
  if (features.has('facilities')) SPACES.splice(SPACES.length - 1, 0, { key: 'facilities', label: 'Facilities', icon: '🛠️', tabs: [['fac_wo', 'Work orders'], ['fac_util', 'Utilities'], ['fac_comp', 'Inspections & permits']] })
  if (features.has('staffing')) SPACES.splice(SPACES.length - 1, 0, { key: 'staff', label: 'Staff', icon: '🗓️', tabs: [['st_schedule', 'Schedule'], ['st_time', 'Time clock'], ['st_sheets', 'Timesheets']] })
  if (features.has('social')) SPACES.splice(SPACES.length - 1, 0, { key: 'social', label: 'Social', icon: '📣', tabs: [['so_compose', 'Create post'], ['so_calendar', 'Calendar'], ['so_vendors', 'Vendor posts']] })
  if (features.has('vendor_mgmt')) SPACES.splice(2, 0, { key: 'vm', label: 'Vendor management', icon: '📋',
    tabs: [['vm_vendors', 'Vendors'], ['vm_spaces', 'Spaces'], ['vm_agreements', 'Agreements'], ['vm_rent', 'Rent & ledger'], ['vm_docs', 'Documents']] })
  const active = booths.filter((b) => b.status === 'active')
  const toCountersign = useCountersignCount(m.id, features.has('vendor_mgmt'))
  const now = Date.now()
  const fac = useFacilityTodos(m.id, features.has('facilities'))
  const todayGame = games.find((g) => g.status !== 'scheduled' || (g.window_start && new Date(g.window_start).getTime() - now < 12 * 36e5))
  const todos: Todo[] = [
    ...(toCountersign ? [{ text: `${toCountersign} vendor${toCountersign > 1 ? 's have' : ' has'} signed a rental agreement and ${toCountersign > 1 ? 'are' : 'is'} waiting for your countersignature.`, action: { label: 'Agreements', tab: 'vm_agreements' }, tone: 'warn' as const }] : []),
    ...(m.status === 'pending' ? [{ text: 'Your Market is waiting for Treasure Route approval. Finish your profile and hours meanwhile.', action: { label: 'Profile', tab: 'profile' }, tone: 'warn' as const }] : []),
    ...(isPaused(m.subscription_status) ? [{ text: 'Your subscription needs attention. Shoppers cannot see your Market until it is paid.', action: { label: 'Subscription', tab: 'billing' }, tone: 'warn' as const }] : []),
    ...(social.due ? [{ text: `${social.due} social post${social.due > 1 ? 's are' : ' is'} due to post now.`, action: { label: 'Calendar', tab: 'so_calendar' }, tone: 'warn' as const }] : []),
    ...(social.waiting ? [{ text: `${social.waiting} vendor post${social.waiting > 1 ? 's are' : ' is'} waiting for your approval.`, action: { label: 'Vendor posts', tab: 'so_vendors' } }] : []),
    ...(openTickets ? [{ text: `Treasure Route answered ${openTickets} help request${openTickets > 1 ? 's' : ''} and is waiting on you.`, action: { label: 'Help', tab: 'help' }, tone: 'warn' as const }] : []),
    ...(todayGame ? [{ text: todayGame.status === 'live' ? 'Booth Bingo is live right now.' : todayGame.status === 'paused' ? 'Booth Bingo is paused.' : `Booth Bingo starts ${new Date(todayGame.window_start!).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}. Press Start when you open.`, action: { label: 'Booth Bingo', tab: 'games' } }] : []),
    ...(games.some((g) => g.status === 'scheduled' && !g.prize_gift_id) ? [{ text: 'A scheduled Booth Bingo game is waiting for Treasure Route to assign a prize.', action: { label: 'Booth Bingo', tab: 'games' } }] : []),
    ...(active.filter((b) => b.subscription_status === 'past_due').length ? [{ text: `${active.filter((b) => b.subscription_status === 'past_due').length} booth${active.filter((b) => b.subscription_status === 'past_due').length > 1 ? 's are' : ' is'} behind on payment. Their listings are hidden until they pay.`, action: { label: 'Storefronts', tab: 'vendors' } }] : []),
    ...(fac.urgent ? [{ text: `${fac.urgent} urgent work order${fac.urgent > 1 ? 's are' : ' is'} open.`, action: { label: 'Work orders', tab: 'fac_wo' }, tone: 'warn' as const }] : []),
    ...fac.due.map((c) => ({ text: c.days < 0 ? `${c.title} is ${-c.days} day${c.days === -1 ? '' : 's'} overdue.` : `${c.title} is due in ${c.days} day${c.days === 1 ? '' : 's'}.`, action: { label: 'Inspections & permits', tab: 'fac_comp' }, tone: c.days < 0 ? 'warn' as const : undefined })),
    ...(!f.photo_url ? [{ text: 'Add a storefront photo. Listings with a photo get more visits.', action: { label: 'Profile', tab: 'profile' } }] : []),
    ...(active.length < 8 ? [{ text: `Invite more vendors: ${active.length} of your booths are on Treasure Route. Booth Bingo needs 8.`, action: { label: 'Create a code', tab: 'vendors' } }] : []),
  ]

  return (
    <div className="card">
      <h2>{m.name}</h2>
      {m.status === 'pending' && <Msg kind="warn" text="Waiting for admin approval. You can set everything up now; shoppers will see your Market once it's approved." />}
      <Workspaces spaces={SPACES} tab={tab} setTab={(t) => { setMsg(null); setErr(null); setTab(t) }} />
      <div style={{ marginBottom: '1rem' }}><Msg text={msg} /><Msg text={err} kind="error" /></div>

      {tab === 'overview' && (
        <div className="stack">
          <div className="card stack" style={{ gap: '.6rem' }}>
            <h3 style={{ margin: 0 }}>To do</h3>
            {todos.length === 0 ? <p className="muted" style={{ margin: 0 }}>You're all caught up. ✓</p> : todos.map((t) => (
              <div key={t.text} className={`todo ${t.tone ?? ''}`}>
                <span>{t.text}</span>
                {t.action?.tab && <button className="secondary" onClick={() => setTab(t.action!.tab!)}>{t.action.label}</button>}
              </div>))}
          </div>
          <div className="grid">
            {[['Active Storefronts', stats.storefronts], ['Reviews', stats.reviews], ['Average stars', stats.avg_stars], ['QR scans', stats.scans], ['News sign-ups', stats.signups], ['Coupons issued', stats.coupons_issued], ['Coupons redeemed', stats.coupons_redeemed]]
              .map(([l, v]) => <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--teal)' }}>{v ?? 0}</div></div>)}
          </div>
          <div className="row">
            <Link className="btn" to={`/print/market/${m.id}`}>Print QR Code</Link>
            <Link className="btn secondary" to={`/market/${m.id}`}>View public page</Link>
          </div>
        </div>
      )}

      {tab === 'profile' && (
        <form className="stack" onSubmit={saveProfile}>
          <div className="form-grid">{fld('name', 'Market name')}{fld('street', 'Street')}{fld('city', 'City')}{fld('state', 'State')}{fld('zip', 'Zip')}{fld('website', 'Website')}{fld('email', 'Email')}{fld('phone', 'Phone')}{fld('sq_ft', 'Square footage', 'number')}{fld('vendor_count', 'Number of vendors', 'number')}{fld('photo_url', 'Storefront photo link (recommended)')}</div>
          <fieldset className="stack" style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '.75rem' }}>
            <legend><span aria-hidden="true">♿</span> Accessibility</legend>
            <label>Is your Market wheelchair accessible?
              <select value={f.wheelchair_accessible == null ? '' : f.wheelchair_accessible ? 'yes' : 'no'}
                onChange={(e) => setF({ ...f, wheelchair_accessible: e.target.value === '' ? null : e.target.value === 'yes' })}>
                <option value="">Not stated</option>
                <option value="yes">Yes: shoppers using a wheelchair can enter and get around</option>
                <option value="no">No, or only partly</option>
              </select></label>
            <label>Details for shoppers (optional, 300 characters)
              <input maxLength={300} value={f.accessibility_notes ?? ''} onChange={(e) => setF({ ...f, accessibility_notes: e.target.value })} placeholder="e.g. Ramp at the side door; accessible restroom; some aisles narrow" /></label>
            <p className="small muted" style={{ margin: 0 }}>When you choose Yes, your Market shows the ♿ icon and appears when shoppers filter for wheelchair-accessible Markets. Only choose Yes if it is true for your building.</p>
          </fieldset>
          <fieldset className="stack" style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '.75rem' }}>
            <legend><span aria-hidden="true">🥤☕</span> Food and drinks</legend>
            <label>Does your Market have drinks for sale or vending machines?
              <select value={f.has_refreshments == null ? '' : f.has_refreshments ? 'yes' : 'no'} onChange={(e) => setF({ ...f, has_refreshments: e.target.value === '' ? null : e.target.value === 'yes' })}>
                <option value="">Not stated</option><option value="yes">Yes</option><option value="no">No</option></select></label>
            <label>Is there a restaurant, snack bar or coffee shop inside?
              <select value={f.has_food == null ? '' : f.has_food ? 'yes' : 'no'} onChange={(e) => setF({ ...f, has_food: e.target.value === '' ? null : e.target.value === 'yes' })}>
                <option value="">Not stated</option><option value="yes">Yes</option><option value="no">No</option></select></label>
            <label>Details for shoppers (optional, 300 characters)
              <input maxLength={300} value={f.food_notes ?? ''} onChange={(e) => setF({ ...f, food_notes: e.target.value })} placeholder="e.g. Coffee bar by the front door, Saturdays; Coke machines in the back" /></label>
            <p className="small muted" style={{ margin: 0 }}>Yes adds the 🥤 or ☕ icon to your Market card and lets shoppers find you with the food and drink filters.</p>
          </fieldset>
          <button type="submit">Save profile</button>
        </form>
      )}

      {tab === 'hours' && (
        <div className="stack">
          <div className="table-wrap"><table>
            <thead><tr><th>Day</th><th>Open</th><th>Close</th><th>Closed all day</th></tr></thead>
            <tbody>{hours.map((h, i) => (
              <tr key={h.day}>
                <td>{DAYS[h.day]}</td>
                <td><input type="time" aria-label={`${DAYS[h.day]} open`} disabled={h.closed} value={h.open_time?.slice(0, 5) ?? ''} onChange={(e) => setHours(hours.map((x, j) => j === i ? { ...x, open_time: e.target.value } : x))} /></td>
                <td><input type="time" aria-label={`${DAYS[h.day]} close`} disabled={h.closed} value={h.close_time?.slice(0, 5) ?? ''} onChange={(e) => setHours(hours.map((x, j) => j === i ? { ...x, close_time: e.target.value } : x))} /></td>
                <td><input type="checkbox" aria-label={`${DAYS[h.day]} closed`} checked={h.closed} onChange={(e) => setHours(hours.map((x, j) => j === i ? { ...x, closed: e.target.checked } : x))} /></td>
              </tr>))}</tbody>
          </table></div>
          <button onClick={saveHours}>Save hours</button>
        </div>
      )}

      {tab === 'vendors' && (
        <div className="stack">
          <div className="row"><button onClick={newCode}>Create permission code</button><span className="small muted">One code per vendor. Works once, expires in 14 days.</span></div>
          {codes.length > 0 && (
            <div className="table-wrap"><table><thead><tr><th>Code</th><th>Created</th><th>Status</th></tr></thead>
              <tbody>{codes.slice(0, 10).map((c) => (
                <tr key={c.code}><td className="serial">{c.code}</td><td>{shortDate(c.created_at)}</td>
                  <td>{c.used_at ? `Used ${shortDate(c.used_at)}` : new Date(c.expires_at) < new Date() ? 'Expired' : `Open until ${shortDate(c.expires_at)}`}</td></tr>))}</tbody></table></div>
          )}
          <h3>Storefronts ({booths.filter((b) => b.status === 'active').length})</h3>
          <p className="small muted" style={{ margin: 0 }}>Each booth pays Treasure Route for its own listing, so you can remove a booth only after its service has ended. To report a problem booth, contact Treasure Route.</p>
          <div className="table-wrap"><table>
            <thead><tr><th>Booth</th><th>Storefront</th><th>Owner (private)</th><th>Tax # / EIN (private)</th><th>Service</th></tr></thead>
            <tbody>{booths.filter((b) => b.status === 'active').map((b) => {
              const p = priv.find((x) => x.storefront_id === b.id)
              return (
                <tr key={b.id}><td>{b.booth_number}</td><td><Link to={`/storefront/${b.id}`}>{b.name}</Link></td>
                  <td className="small">{p ? <>{p.first_name} {p.last_name}<br />{p.email}<br />{p.phone}</> : <span className="muted">Not on file</span>}</td>
                  <td className="small">{p?.sales_tax_number ?? '—'} / {p?.ein ?? '—'}</td>
                  <td className="small">{['lapsed', 'canceled'].includes(b.subscription_status)
                    ? <>Service ended<br /><button className="ghost" onClick={() => remove(b)}>Remove</button></>
                    : b.subscription_status === 'past_due' ? <span title="Booths can be removed only after their service ends">Payment due (7-day window)</span>
                    : <span className="muted" title="Booths can be removed only after their service ends">Active</span>}</td></tr>)
            })}</tbody>
          </table></div>
        </div>
      )}

      {tab === 'settings' && (
        <div className="stack">
          <label className="inline"><input type="checkbox" checked={f.allow_vendor_sales} onChange={(e) => setF({ ...f, allow_vendor_sales: e.target.checked })} />
            <span><strong>Allow vendor sales.</strong> Storefronts can post certified sales flyers, review discounts and sign-up rewards.</span></label>
          <button onClick={saveProfile as unknown as () => void}>Save setting</button>
          <hr className="hr" />
          <h3>Staff PIN for coupon redemption</h3>
          <p className="small muted">Clerks enter this PIN on the redemption page (link at the bottom of every page). 4 to 8 digits.</p>
          <div className="row"><input type="password" inputMode="numeric" aria-label="New staff PIN" value={pin} onChange={(e) => setPin(e.target.value)} /><button onClick={savePin} disabled={!pin}>Set PIN</button></div>
          <p className="small muted">The PIN is a backup for a shared counter device. Team logins are safer: each person uses their own account. Add them in <button className="linklike" onClick={() => setTab('team')}>Team &amp; modules</button>.</p>
        </div>
      )}
      {tab === 'team' && <TeamModules marketId={m.id} onChanged={onChange} />}

      {tab === 'floor' && features.has('floor_plan') && <FloorPlanner marketId={m.id} />}
      {tab === 'erp_inventory' && features.has('inventory') && <ErpInventory marketId={m.id} />}
      {['erp_sales', 'erp_settle', 'erp_settings'].includes(tab) && features.has('checkout') && <ErpSales marketId={m.id} marketName={m.name} tab={tab} />}
      {tab === 'audits' && features.has('audits') && <AuditsMarkdowns marketId={m.id} level="manage" />}
      {tab === 'import' && <DataImport marketId={m.id} marketName={m.name} allowed={{ vendors: features.has('vendor_mgmt') || features.has('inventory'), spaces: features.has('vendor_mgmt') || features.has('floor_plan'),
        items: features.has('inventory'), balances: features.has('vendor_mgmt') }} />}
      {tab.startsWith('fac_') && features.has('facilities') && <Facilities marketId={m.id} level="manage" tab={tab} />}
      {tab === 'erp_pricing' && features.has('pricing') && <PricingGuide marketId={m.id} canManage />}
      {tab === 'erp_intake' && features.has('intake') && <Intake marketId={m.id} marketName={m.name} level="manage" />}
      {tab.startsWith('gate_') && features.has('gate') && <GateRegister marketId={m.id} marketName={m.name} level="manage" tab={tab} />}
      {tab.startsWith('rw_') && features.has('rewards') && <Rewards marketId={m.id} marketName={m.name} level="manage" tab={tab} />}
      {tab.startsWith('st_') && features.has('staffing') && <Staffing marketId={m.id} marketName={m.name} level="manage" tab={tab} />}
      {tab === 'erp_holds' && features.has('holds') && <Holds marketId={m.id} marketName={m.name} level="manage" checkoutLevel={access?.modules.checkout} />}
      {tab.startsWith('vm_') && features.has('vendor_mgmt') && <VendorManagement marketId={m.id} marketName={m.name} tab={tab} booths={booths} />}
      {tab === 'games' && <OwnerGames marketId={m.id} activeBooths={booths.filter((b) => b.status === 'active').length} />}
      {tab === 'reports' && <OwnerReports type="market" id={m.id} name={m.name} />}
      {tab === 'customers' && <OwnerCustomers type="market" id={m.id} name={m.name} />}
      {tab === 'messages' && <OwnerMessages type="market" id={m.id} name={m.name} />}
      {tab === 'help' && <OwnerHelp type="market" id={m.id} />}
      {tab === 'invoices' && <OwnerInvoices type="market" id={m.id} />}
      {tab === 'books' && <AccountingExport marketId={m.id} marketName={m.name} />}
      {tab.startsWith('so_') && features.has('social') && <Social scope="market" ownerId={m.id} marketId={m.id} ownerName={m.name} city={m.city} marketName={m.name} level="manage" tab={tab} onTab={setTab} />}
      {tab === 'ads' && <AdRequest type="market" ownerId={m.id} ownerName={m.name} />}
      {tab === 'billing' && <Subscribe kind="market" email={session?.user.email} acct={m} onChange={onChange} />}
    </div>
  )
}

/** Today screen reminders: urgent work orders and inspections, licenses or permits coming due. */
function useFacilityTodos(marketId: string, on: boolean) {
  const [r, setR] = useState<{ urgent: number; due: { title: string; days: number }[] }>({ urgent: 0, due: [] })
  useEffect(() => {
    if (!on) return
    void (async () => {
      const [w, c] = await Promise.all([
        supabase.from('vm_work_orders').select('id', { count: 'exact', head: true }).eq('market_id', marketId).eq('priority', 'urgent').in('status', ['open', 'in_progress', 'waiting']),
        supabase.from('vm_compliance').select('title, due_on, remind_days, repeat_months, last_done_on').eq('market_id', marketId).order('due_on').limit(50),
      ])
      const today = new Date(`${new Date().toLocaleDateString('en-CA')}T12:00:00`).getTime()
      const due = ((c.data ?? []) as { title: string; due_on: string; remind_days: number; repeat_months: number | null; last_done_on: string | null }[])
        .filter((x) => x.repeat_months || !x.last_done_on)
        .map((x) => ({ title: x.title, days: Math.round((new Date(`${x.due_on}T12:00:00`).getTime() - today) / 864e5), remind: x.remind_days }))
        .filter((x) => x.days <= x.remind).slice(0, 5)
      setR({ urgent: w.count ?? 0, due })
    })()
  }, [marketId, on])
  return r
}

function useCountersignCount(marketId: string, on: boolean) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!on) { setN(0); return }
    supabase.from('vm_agreement_docs').select('id', { count: 'exact', head: true }).eq('market_id', marketId).eq('status', 'vendor_signed').then(({ count }) => setN(count ?? 0))
  }, [marketId, on])
  return n
}
