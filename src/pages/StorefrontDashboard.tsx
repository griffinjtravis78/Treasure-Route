import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Subscribe from '../components/Subscribe'
import { OwnerCustomers, OwnerMessages, OwnerReports } from '../components/OwnerTools'
import { OwnerInvoices } from '../components/Invoices'
import { OwnerHelp } from '../components/HelpDesk'
import AdRequest from '../components/AdRequest'
import Workspaces, { type Space, type Todo } from '../components/Workspaces'
import VendorSelf from '../components/VendorSelf'
import VendorBooth from '../components/VendorBooth'
import PricingGuide from '../components/PricingGuide'
import { VendorRepairs } from '../components/Facilities'
import ErpInventory from '../components/ErpInventory'
import VendorSales from '../components/VendorSales'
import { useFeatures } from '../lib/features'
import Social from '../components/Social'
import { isPaused } from '../components/Subscribe'
import { Msg } from '../components/ui'
import { useApp } from '../lib/state'
import { errText, supabase, type Offer, type Product, type Storefront } from '../lib/supabase'
import { money } from '../lib/util'

export default function StorefrontDashboard() {
  const { session, dir } = useApp()
  const [mine, setMine] = useState<Storefront | null>(null)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    if (!session) return
    const { data } = await supabase.from('storefronts').select('*').eq('owner_id', session.user.id).eq('status', 'active').limit(1)
    setMine((data?.[0] ?? null) as Storefront | null); setLoaded(true)
  }, [session])
  useEffect(() => { void load() }, [load])

  if (!session) return <p><Link to="/account">Sign in</Link> to manage a Storefront.</p>
  if (!loaded) return <p className="muted">Loading…</p>
  return (
    <div className="stack">
      <h1>My Storefront</h1>
      {mine ? <Manager s={mine} onChange={async () => { await load(); await dir.reload() }} /> : <Join onDone={async () => { await load(); await dir.reload() }} />}
    </div>
  )
}

function Join({ onDone }: { onDone: () => void }) {
  const { session, profile } = useApp()
  const [f, setF] = useState({ code: '', name: '', booth: '', first: profile?.first_name ?? '', last: profile?.last_name ?? '', email: session?.user.email ?? '', phone: '', tax: '', ein: '' })
  const [err, setErr] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null)
    const { error } = await supabase.rpc('join_market', { p_code: f.code, p_name: f.name, p_booth: f.booth, p_first: f.first, p_last: f.last, p_email: f.email, p_phone: f.phone, p_tax: f.tax, p_ein: f.ein })
    if (error) setErr(errText(error)); else onDone()
  }
  const fld = (k: keyof typeof f, l: string, req = false) => <label>{l}<input required={req} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  return (
    <form className="card stack" onSubmit={submit}>
      <h2>Join your Market</h2>
      <p className="small muted">Ask your Market for a permission code. Each code works once and expires after 14 days. Selling in more than one Market? Use a separate account for each.</p>
      <div className="form-grid">{fld('code', 'Permission code', true)}{fld('name', 'Storefront name', true)}{fld('booth', 'Booth number', true)}</div>
      <h3>Private details</h3>
      <p className="small muted">Never shown to shoppers. Only you, your Market's owner and Treasure Route staff can see these.</p>
      <div className="form-grid">{fld('first', 'First name', true)}{fld('last', 'Last name', true)}{fld('email', 'Email', true)}{fld('phone', 'Phone', true)}{fld('tax', 'Sales tax number (optional)')}{fld('ein', 'EIN (optional)')}</div>
      <button type="submit">Create my Storefront</button>
      <Msg text={err} kind="error" />
    </form>
  )
}

function Manager({ s, onChange }: { s: Storefront; onChange: () => Promise<void> }) {
  const { dir, session } = useApp()
  const market = dir.markets.find((m) => m.id === s.market_id)
  const [tab, setTab] = useState('overview')
  const features = useFeatures()
  const [vrec, setVrec] = useState<{ id: string; vendor_code: string; markdown_mode: 'none' | 'market' | 'own'; audits_on: boolean; pricing_on?: boolean; facilities_on?: boolean } | null>(null)
  useEffect(() => {
    if (!features.has('inventory')) { setVrec(null); return }
    supabase.rpc('my_vendor_records').then(({ data }) => setVrec(((data ?? []) as { id: string; market_id: string; vendor_code: string; markdown_mode: 'none' | 'market' | 'own'; audits_on: boolean; pricing_on?: boolean; facilities_on?: boolean }[]).find((r) => r.market_id === s.market_id) ?? null))
  }, [features.features.join(), s.market_id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [toSign, setToSign] = useState(0)
  useEffect(() => {
    if (!features.has('vendor_mgmt')) { setToSign(0); return }
    supabase.from('vm_agreement_docs').select('id', { count: 'exact', head: true }).eq('market_id', s.market_id).eq('status', 'sent').then(({ count }) => setToSign(count ?? 0))
  }, [features.features.join(), s.market_id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [socialOn, setSocialOn] = useState(false)
  useEffect(() => {
    if (!features.has('social')) { setSocialOn(false); return }
    supabase.rpc('market_module_on', { p_market_id: s.market_id, p_key: 'social' }).then(({ data }) => setSocialOn(!!data))
  }, [features.features.join(), s.market_id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [f, setF] = useState({ name: s.name, booth_number: s.booth_number ?? '', description: s.description ?? '' })
  const [cats, setCats] = useState<number[]>([])
  const [priv, setPriv] = useState({ first_name: '', last_name: '', email: '', phone: '', sales_tax_number: '', ein: '' })
  const [products, setProducts] = useState<Product[]>([])
  const [offers, setOffers] = useState<Offer[]>([])
  const [stats, setStats] = useState<Record<string, number | null>>({})
  const [np, setNp] = useState({ title: '', description: '', price: '', photo_url: '', item_id: '' })
  const [floor, setFloor] = useState<{ id: string; sku: string; title: string; description: string | null; price_cents: number }[]>([])
  useEffect(() => {
    if (!vrec) { setFloor([]); return }
    supabase.from('vm_items').select('id, sku, title, description, price_cents').eq('vendor_id', vrec.id).eq('status', 'available').order('created_at', { ascending: false }).limit(500)
      .then(({ data }) => setFloor((data ?? []) as typeof floor))
  }, [vrec, products.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const [no, setNo] = useState({ kind: 'sale' as Offer['kind'], title: '', percent_off: 10, terms: '', ends_on: '' })
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }

  const loadAll = useCallback(async () => {
    const [c, p, pr, o, st] = await Promise.all([
      supabase.from('storefront_categories').select('category_id').eq('storefront_id', s.id),
      supabase.from('storefront_private').select('*').eq('storefront_id', s.id).maybeSingle(),
      supabase.from('products').select('*').eq('storefront_id', s.id).order('created_at', { ascending: false }),
      supabase.from('offers').select('*').eq('storefront_id', s.id).order('created_at', { ascending: false }),
      supabase.rpc('storefront_stats', { p_storefront_id: s.id }),
    ])
    setCats((c.data ?? []).map((x) => x.category_id as number))
    if (p.data) setPriv({ first_name: p.data.first_name ?? '', last_name: p.data.last_name ?? '', email: p.data.email ?? '', phone: p.data.phone ?? '', sales_tax_number: p.data.sales_tax_number ?? '', ein: p.data.ein ?? '' })
    setProducts((pr.data ?? []) as Product[]); setOffers((o.data ?? []) as Offer[]); setStats(st.data ?? {})
  }, [s.id])
  useEffect(() => { void loadAll() }, [loadAll])

  async function saveProfile(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('storefronts').update(f).eq('id', s.id)
    if (error) { fail(error); return }
    const { error: e2 } = await supabase.from('storefront_private').update(priv).eq('storefront_id', s.id)
    if (e2) fail(e2); else { ok('Saved.'); await onChange() }
  }
  async function toggleCat(id: number, on: boolean) {
    if (on && cats.length >= 10) { fail('You can choose up to 10 categories.'); return }
    const { error } = on ? await supabase.from('storefront_categories').insert({ storefront_id: s.id, category_id: id })
      : await supabase.from('storefront_categories').delete().eq('storefront_id', s.id).eq('category_id', id)
    if (error) fail(error); else { setCats(on ? [...cats, id] : cats.filter((x) => x !== id)); await onChange() }
  }
  async function addProduct(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('products').insert({ storefront_id: s.id, title: np.title, description: np.description || null, price: np.price ? Number(np.price) : null, photo_url: np.photo_url || null, item_id: np.item_id || null })
    if (error) fail(error); else { ok(np.item_id ? 'Item posted. It comes off your Storefront by itself when it sells at the counter.' : 'Item posted.'); setNp({ title: '', description: '', price: '', photo_url: '', item_id: '' }); await loadAll() }
  }
  async function delProduct(id: string) {
    const { error } = await supabase.from('products').delete().eq('id', id)
    if (error) fail(error); else await loadAll()
  }
  async function addOffer(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('offers').insert({ storefront_id: s.id, kind: no.kind, title: no.title, percent_off: no.percent_off, terms: no.terms || null, ends_on: no.ends_on || null })
    if (error) fail(error); else { ok('Offer is live.'); setNo({ ...no, title: '', terms: '', ends_on: '' }); await loadAll() }
  }
  async function toggleOffer(o: Offer) {
    const { error } = await supabase.from('offers').update({ active: !o.active }).eq('id', o.id)
    if (error) fail(error); else await loadAll()
  }
  async function leave() {
    if (!confirm(`Leave ${market?.name}? Your Storefront will be removed.`)) return
    const { error } = await supabase.rpc('remove_storefront', { p_storefront_id: s.id })
    if (error) fail(error); else await onChange()
  }

  // Vendor workspaces (business plan): Today, Items, Customers, Money, My booth. Studio joins in Phase 1.
  const SPACES: Space[] = [
    { key: 'today', label: 'Today', icon: '☀️', tabs: [['overview', 'Today']] },
    { key: 'items', label: 'Items & Deals', icon: '🏷️', tabs: [['items', `Items (${products.length}/50)`], ['offers', 'Sales & discounts'], ...(vrec ? [['tagged', 'Tagged items'] as [string, string], ['mysales', 'My sales'] as [string, string]] : []), ...(vrec?.pricing_on ? [['pricing', 'Pricing guide'] as [string, string]] : [])] },
    { key: 'customers', label: 'Customers', icon: '🧑‍🤝‍🧑', tabs: [['customers', 'Customers'], ['messages', 'Messages'], ['reports', 'Reports'], ['ads', 'Featured ad']] },
    ...(socialOn ? [{ key: 'social', label: 'Social', icon: '📣', tabs: [['so_compose', 'Create post'], ['so_calendar', 'Calendar']] as [string, string][] }] : []),
    { key: 'money', label: 'Money', icon: '💵', tabs: [['billing', 'Subscription'], ['invoices', 'Invoices'], ...(features.has('vendor_mgmt') ? [['myrent', 'Rent & agreement'] as [string, string]] : [])] },
    { key: 'setup', label: 'My booth', icon: '⚙️', tabs: [['profile', 'Profile'], ...(vrec?.audits_on ? [['booth', 'Audits & markdowns'] as [string, string]] : []), ...(vrec?.facilities_on ? [['repairs', 'Report a problem'] as [string, string]] : []), ['help', 'Help']] },
  ]
  const today = new Date().toISOString().slice(0, 10)
  const liveOffers = offers.filter((o) => o.active && o.starts_on <= today && (!o.ends_on || o.ends_on >= today))
  const todos: Todo[] = [
    ...(toSign ? [{ text: `${market?.name ?? 'Your Market'} sent you a rental agreement to sign.`, action: { label: 'Review and sign', tab: 'myrent' }, tone: 'warn' as const }] : []),
    ...(isPaused(s.subscription_status) ? [{ text: 'Your subscription needs attention. Shoppers cannot see your Storefront until it is paid.', action: { label: 'Subscription', tab: 'billing' }, tone: 'warn' as const }] : []),
    ...(!f.description ? [{ text: 'Add a short description so shoppers know what you sell.', action: { label: 'Profile', tab: 'profile' } }] : []),
    ...(cats.length === 0 ? [{ text: 'Pick your categories so shoppers searching for them find your booth.', action: { label: 'Profile', tab: 'profile' } }] : []),
    ...(products.length < 5 ? [{ text: `Add some of your best items: ${products.length} listed so far (up to 50).`, action: { label: 'Items', tab: 'items' } }] : []),
    ...(market?.allow_vendor_sales && liveOffers.length === 0 ? [{ text: 'Your Market allows vendor deals. Post a sale or a review discount to bring shoppers to your booth.', action: { label: 'Sales & discounts', tab: 'offers' } }] : []),
  ]
  const KIND_LABEL = { sale: 'Certified sales flyer', review_discount: 'Review discount (any review)', signup_reward: 'Sign-up reward' }

  return (
    <div className="card">
      <h2>{s.name} <span className="pill coral">Booth {s.booth_number}</span></h2>
      <p className="small muted">at {market?.name}, {market?.city}</p>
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
            {[['Reviews', stats.reviews], ['Average stars', stats.avg_stars], ['QR scans', stats.scans], ['Followers', stats.followers], ['List sign-ups', stats.signups], ['Coupons issued', stats.coupons_issued], ['Coupons redeemed', stats.coupons_redeemed]]
              .map(([l, v]) => <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--teal)' }}>{v ?? 0}</div></div>)}
          </div>
          <div className="row">
            <Link className="btn" to={`/print/storefront/${s.id}`}>Print QR Code</Link>
            <Link className="btn secondary" to={`/storefront/${s.id}`}>View public page</Link>
            <button className="ghost" onClick={leave}>Leave this Market</button>
          </div>
        </div>
      )}

      {tab === 'profile' && (
        <form className="stack" onSubmit={saveProfile}>
          <div className="form-grid">
            <label>Storefront name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
            <label>Booth number<input value={f.booth_number} onChange={(e) => setF({ ...f, booth_number: e.target.value })} /></label>
          </div>
          <label>Description<textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
          <h3>Categories ({cats.length}/10)</h3>
          <div className="form-grid">{dir.categories.map((c) => (
            <label key={c.id} className="inline"><input type="checkbox" checked={cats.includes(c.id)} onChange={(e) => toggleCat(c.id, e.target.checked)} /> {c.name}</label>))}</div>
          <h3>Private details</h3>
          <p className="small muted">Never shown to shoppers.</p>
          <div className="form-grid">{(Object.keys(priv) as (keyof typeof priv)[]).map((k) => (
            <label key={k}>{{ first_name: 'First name', last_name: 'Last name', email: 'Email', phone: 'Phone', sales_tax_number: 'Sales tax number', ein: 'EIN' }[k]}
              <input value={priv[k]} onChange={(e) => setPriv({ ...priv, [k]: e.target.value })} /></label>))}</div>
          <button type="submit">Save</button>
        </form>
      )}

      {tab === 'items' && (
        <div className="stack">
          <form className="card stack" onSubmit={addProduct}>
            <h3>Post an item</h3>
            {vrec && floor.length > 0 && <label>Is this one of your tagged items at {market?.name ?? 'the Market'}? (optional)<select value={np.item_id} onChange={(e) => {
              const it = floor.find((x) => x.id === e.target.value)
              setNp(it ? { ...np, item_id: it.id, title: np.title || it.title, description: np.description || (it.description ?? ''), price: String(it.price_cents / 100) } : { ...np, item_id: '' })
            }}><option value="">Not tagged / sold elsewhere</option>
              {floor.filter((x) => x.id === np.item_id || !products.some((p) => p.item_id === x.id)).map((x) => <option key={x.id} value={x.id}>{x.sku} · {x.title} · {money(x.price_cents / 100)}</option>)}</select>
              <span className="small muted">Linked items come off your Storefront automatically when they sell at the counter.</span></label>}
            <div className="form-grid">
              <label>Title<input required value={np.title} onChange={(e) => setNp({ ...np, title: e.target.value })} /></label>
              <label>Price ($)<input type="number" min="0" step="0.01" value={np.price} onChange={(e) => setNp({ ...np, price: e.target.value })} /></label>
              <label>Photo link<input value={np.photo_url} onChange={(e) => setNp({ ...np, photo_url: e.target.value })} placeholder="https://…" /></label>
            </div>
            <label>Description<textarea value={np.description} onChange={(e) => setNp({ ...np, description: e.target.value })} /></label>
            <button type="submit" disabled={products.length >= 50}>Post item</button>
            <p className="small muted">Photo uploads from your phone come in the next version; for now paste a link.</p>
          </form>
          <div className="table-wrap"><table><thead><tr><th>Item</th><th>Price</th><th></th></tr></thead>
            <tbody>{products.map((p) => <tr key={p.id}><td><strong>{p.title}</strong>{p.item_id && <span className="pill grey" style={{ marginLeft: '.4rem' }}>Tag {floor.find((x) => x.id === p.item_id)?.sku ?? 'linked'}</span>}<div className="small muted">{p.description}</div></td><td>{money(p.price)}</td><td><button className="ghost" onClick={() => delProduct(p.id)}>Delete</button></td></tr>)}</tbody></table></div>
        </div>
      )}

      {tab === 'offers' && (
        <div className="stack">
          {!market?.allow_vendor_sales ? <Msg kind="warn" text={`${market?.name} has not turned on vendor sales yet. Ask the Market owner to allow vendor sales in their settings.`} /> : (
            <form className="card stack" onSubmit={addOffer}>
              <h3>New offer</h3>
              <div className="form-grid">
                <label>Type<select value={no.kind} onChange={(e) => setNo({ ...no, kind: e.target.value as Offer['kind'] })}>
                  {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                <label>Percent off<input type="number" min={1} max={90} required value={no.percent_off} onChange={(e) => setNo({ ...no, percent_off: Number(e.target.value) })} /></label>
                <label>Ends on (optional)<input type="date" value={no.ends_on} onChange={(e) => setNo({ ...no, ends_on: e.target.value })} /></label>
              </div>
              <label>Headline<input required value={no.title} onChange={(e) => setNo({ ...no, title: e.target.value })} placeholder="e.g. Saturday Sale: 20% off everything" /></label>
              <label>Terms<input value={no.terms} onChange={(e) => setNo({ ...no, terms: e.target.value })} /></label>
              {no.kind === 'review_discount' && <p className="small muted">Review discounts go to anyone who leaves a review, whatever the rating, as the law requires.</p>}
              <button type="submit">Publish offer</button>
            </form>
          )}
          <div className="table-wrap"><table><thead><tr><th>Offer</th><th>Type</th><th>Off</th><th>Status</th><th></th></tr></thead>
            <tbody>{offers.map((o) => <tr key={o.id}><td>{o.title}</td><td className="small">{KIND_LABEL[o.kind]}</td><td>{o.percent_off}%</td><td>{o.active ? 'Live' : 'Off'}</td>
              <td><button className="ghost" onClick={() => toggleOffer(o)}>{o.active ? 'Turn off' : 'Turn on'}</button></td></tr>)}</tbody></table></div>
        </div>
      )}

      {tab === 'reports' && <OwnerReports type="storefront" id={s.id} name={s.name} />}
      {tab === 'customers' && <OwnerCustomers type="storefront" id={s.id} name={s.name} />}
      {tab === 'messages' && <OwnerMessages type="storefront" id={s.id} name={s.name} />}
      {tab === 'help' && <OwnerHelp type="storefront" id={s.id} />}
      {tab === 'tagged' && vrec && <div className="stack"><p className="small muted" style={{ margin: 0 }}>Items you tag here ring up at {market?.name}'s counter, and each sale is credited to your account. Your vendor code is <strong>{vrec.vendor_code}</strong>.</p><ErpInventory marketId={s.market_id} vendorId={vrec.id} vendorCode={vrec.vendor_code} /></div>}
      {tab === 'mysales' && vrec && <VendorSales marketId={s.market_id} marketName={market?.name} />}
      {tab === 'repairs' && vrec?.facilities_on && <VendorRepairs vendorId={vrec.id} />}
      {tab === 'pricing' && vrec?.pricing_on && <PricingGuide marketId={s.market_id} vendorView />}
      {tab === 'booth' && vrec?.audits_on && <VendorBooth marketId={s.market_id} marketName={market?.name} vendorId={vrec.id} mode={vrec.markdown_mode} />}
      {tab === 'myrent' && features.has('vendor_mgmt') && <VendorSelf marketId={s.market_id} marketName={market?.name} />}
      {tab === 'invoices' && <OwnerInvoices type="storefront" id={s.id} />}
      {tab.startsWith('so_') && socialOn && <Social scope="storefront" ownerId={s.id} marketId={s.market_id} ownerName={s.name} boothNumber={s.booth_number} city={market?.city} marketName={market?.name} tab={tab} onTab={setTab} />}
      {tab === 'ads' && <AdRequest type="storefront" ownerId={s.id} ownerName={s.name} />}
      {tab === 'billing' && <Subscribe kind="storefront" email={session?.user.email} acct={s} onChange={onChange} />}
    </div>
  )
}
