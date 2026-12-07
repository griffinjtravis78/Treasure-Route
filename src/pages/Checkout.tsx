import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import type { Item } from '../components/ErpInventory'
import { Msg } from '../components/ui'
import { useApp } from '../lib/state'
import { atLeast, type MarketAccess } from '../lib/features'
import { errText, supabase } from '../lib/supabase'
import { money } from '../lib/util'

type Line = { key: string; item?: Item; vendor_id: string | null; description: string; unit_cents: number; qty: number; discount_cents: number; taxable: boolean; md_pct?: number }
type Sale = { id: string; sale_number: string; sold_at: string; total_cents: number; method: string; status: string }
type Receipt = { sale_number: string; lines: Line[]; subtotal: number; tax: number; total: number; method: string; tendered?: number; change?: number | null; at: Date
  tenders?: { kind: string; cents: number; code_end?: string; balance_after?: number }[]; points?: number; member?: { name: string; points: number } | null }
type Member = { id: string; name: string; points: number; reward_points: number; reward_cents: number; reward_ready: boolean }
const TENDER: Record<string, string> = { cash: 'Cash', card: 'Card', check: 'Check', other: 'Other', gift_card: 'Gift card', reward: 'Rewards' }
const dollars = (c: number) => money(c / 100)
const lineTotal = (l: Line) => Math.max(l.unit_cents * l.qty - l.discount_cents, 0)

/** The counter: scan tags, ring untagged items for a vendor, take payment, print a receipt. Owners and staff logins only. */
export default function Checkout() {
  const { session } = useApp()
  const [markets, setMarkets] = useState<{ id: string; name: string; city: string }[] | null>(null)
  const [marketId, setMarketId] = useState('')
  const [tax, setTax] = useState(0)
  const [note, setNote] = useState<string | null>(null)
  const [vendors, setVendors] = useState<{ id: string; name: string; vendor_code: string }[]>([])
  const [cart, setCart] = useState<Line[]>([])
  const [scan, setScan] = useState('')
  const [misc, setMisc] = useState({ vendor: '', description: '', price: '', taxable: true })
  const [method, setMethod] = useState<'cash' | 'card' | 'check' | 'other'>('cash')
  const [tendered, setTendered] = useState('')
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [recent, setRecent] = useState<Sale[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const scanRef = useRef<HTMLInputElement>(null)
  // Gift cards and rewards (module 'rewards'); they are ways to pay, so vendors are still credited the full sale.
  const [giftOn, setGiftOn] = useState(false)
  const [loyaltyOn, setLoyaltyOn] = useState(false)
  const [phone, setPhone] = useState('')
  const [member, setMember] = useState<Member | null | 'none'>(null)
  const [enrollName, setEnrollName] = useState('')
  const [useReward, setUseReward] = useState(false)
  const [gift, setGift] = useState<{ code: string; balance: number } | null>(null)
  const [giftCode, setGiftCode] = useState('')

  useEffect(() => {
    if (!session) return
    // Markets where this person can ring sales (owner, or a team member with Checkout: Edit or Manage).
    supabase.rpc('my_market_access').then(({ data }) => {
      const list = ((data ?? []) as MarketAccess[]).filter((a) => atLeast(a.modules.checkout, 'edit'))
        .map((a) => ({ id: a.market_id, name: a.name, city: a.city }))
      setMarkets(list)
      let saved = ''; try { saved = localStorage.getItem('tr-pos-market') ?? '' } catch { /* ignore */ }
      setMarketId(list.find((m) => m.id === saved)?.id ?? list[0]?.id ?? '')
    })
  }, [session])
  const loadRecent = useCallback(async () => {
    if (!marketId || !session) return
    const { data } = await supabase.from('vm_sales').select('id, sale_number, sold_at, total_cents, method, status').eq('market_id', marketId)
      .eq('clerk_id', session.user.id).gte('sold_at', new Date(Date.now() - 864e5).toISOString()).order('sold_at', { ascending: false }).limit(15)
    setRecent((data ?? []) as Sale[])
  }, [marketId, session])
  useEffect(() => {
    if (!marketId) return
    try { localStorage.setItem('tr-pos-market', marketId) } catch { /* ignore */ }
    supabase.from('vm_settings').select('sales_tax_pct, receipt_note, loyalty_on').eq('market_id', marketId).maybeSingle()
      .then(({ data }) => { setTax(Number(data?.sales_tax_pct ?? 0)); setNote(data?.receipt_note ?? null); setLoyaltyOn(!!data?.loyalty_on) })
    supabase.rpc('market_module_on', { p_market_id: marketId, p_key: 'rewards' }).then(({ data }) => setGiftOn(!!data))
    clearPay()
    supabase.rpc('pos_vendor_list', { p_market_id: marketId }).then(({ data }) => setVendors((data ?? []) as typeof vendors))
    void loadRecent(); setCart([])
  }, [marketId, loadRecent])

  async function addScan(e: FormEvent) {
    e.preventDefault(); setErr(null)
    const sku = scan.trim().toUpperCase(); if (!sku) return
    const { data } = await supabase.from('vm_items').select('*').eq('market_id', marketId).eq('sku', sku).maybeSingle()
    setScan(''); scanRef.current?.focus()
    const it = data as Item | null
    if (!it) return setErr(`No item with tag ${sku} at this Market.`)
    if (it.status !== 'available') return setErr(`${sku} "${it.title}" is ${it.status === 'sold' ? 'already sold' : it.status === 'on_hold' ? 'on hold for a customer' : 'not on the floor'}.`)
    // Markdown schedule the vendor chose (checkout applies it again on the server, so this is the preview the customer sees).
    const { data: now } = await supabase.rpc('item_price_now', { p_item_id: it.id })
    const pct = Number((now as { pct_off?: number } | null)?.pct_off ?? 0)
    const md = (qty: number) => Math.round(it.price_cents * qty * pct / 100)
    setCart((c) => {
      const have = c.find((l) => l.item?.id === it.id)
      if (have) {
        if (have.qty >= it.quantity) { setErr(`Only ${it.quantity} of ${sku} in stock.`); return c }
        return c.map((l) => (l === have ? { ...l, qty: l.qty + 1, discount_cents: Math.max(l.discount_cents, md(l.qty + 1)) } : l))
      }
      return [...c, { key: it.id, item: it, vendor_id: it.vendor_id, description: `${it.sku} ${it.title}${pct ? ` (${pct}% markdown)` : ''}`, unit_cents: it.price_cents, qty: 1, discount_cents: md(1), taxable: it.taxable, md_pct: pct }]
    })
  }
  function addMisc(e: FormEvent) {
    e.preventDefault()
    const v = vendors.find((x) => x.id === misc.vendor)
    setCart((c) => [...c, { key: crypto.randomUUID?.() ?? String(Date.now()), vendor_id: misc.vendor || null, description: misc.description || (v ? `${v.vendor_code} item` : 'Item'),
      unit_cents: Math.round(Number(misc.price || 0) * 100), qty: 1, discount_cents: 0, taxable: misc.taxable }])
    setMisc({ ...misc, description: '', price: '' })
  }
  const setLine = (key: string, p: Partial<Line>) => setCart((c) => c.map((l) => (l.key === key ? { ...l, ...p } : l)))
  const subtotal = cart.reduce((t, l) => t + lineTotal(l), 0)
  const taxCents = Math.round(cart.filter((l) => l.taxable).reduce((t, l) => t + lineTotal(l), 0) * tax / 100)
  const total = subtotal + taxCents
  const tenderedCents = Math.round(Number(tendered || 0) * 100)
  const m = member && member !== 'none' ? member : null
  const rewardCents = useReward && m?.reward_ready ? Math.min(m.reward_cents, total) : 0
  const giftCents = gift ? Math.min(gift.balance, total - rewardCents) : 0
  const due = total - rewardCents - giftCents
  function clearPay() { setPhone(''); setMember(null); setEnrollName(''); setUseReward(false); setGift(null); setGiftCode('') }
  async function findMember() {
    setErr(null)
    const { data, error } = await supabase.rpc('loyalty_lookup', { p_market_id: marketId, p_phone: phone })
    if (error) return setErr(errText(error))
    setMember((data as Member | null) ?? 'none'); setUseReward(false)
  }
  async function enroll() {
    setErr(null)
    const { error } = await supabase.rpc('loyalty_enroll', { p_market_id: marketId, p_phone: phone, p_name: enrollName })
    if (error) return setErr(errText(error))
    await findMember()
  }
  async function checkGift() {
    setErr(null)
    const { data } = await supabase.rpc('gift_card_balance', { p_code: giftCode })
    const g = data as { market_id: string; balance_cents: number; status: string } | null
    if (!g || g.market_id !== marketId) return setErr('No gift card with that number at this Market.')
    if (g.status !== 'active' || g.balance_cents === 0) return setErr('That gift card is empty or voided.')
    setGift({ code: giftCode.trim().toUpperCase(), balance: g.balance_cents })
  }

  async function complete() {
    setErr(null); setBusy(true)
    const lines = cart.map((l) => l.item ? { item_id: l.item.id, qty: l.qty, discount_cents: l.discount_cents }
      : { vendor_id: l.vendor_id, description: l.description, unit_cents: l.unit_cents, qty: l.qty, discount_cents: l.discount_cents, taxable: l.taxable })
    const { data, error } = await supabase.rpc('pos_checkout', { p_market_id: marketId, p_lines: lines,
      p_pay: { use_reward: rewardCents > 0, gift_code: gift?.code ?? null, method, tendered_cents: method === 'cash' ? tenderedCents : null },
      p_member_phone: m ? phone : null })
    setBusy(false)
    if (error) return setErr(errText(error))
    const r = data as { sale_number: string; subtotal_cents: number; tax_cents: number; total_cents: number; change_cents: number | null
      tenders: { kind: string; cents: number; code_end?: string; balance_after?: number }[]; points_earned: number; member: { name: string; points: number } | null }
    setReceipt({ sale_number: r.sale_number, lines: cart, subtotal: r.subtotal_cents, tax: r.tax_cents, total: r.total_cents, method, tendered: method === 'cash' && due > 0 ? tenderedCents : undefined,
      change: r.change_cents, at: new Date(), tenders: r.tenders, points: r.points_earned, member: r.member })
    setCart([]); setTendered(''); clearPay(); await loadRecent()
  }

  if (!session) return <p><Link to="/account?next=%2Fcheckout">Sign in</Link> with your owner or staff login to use checkout.</p>
  if (markets === null) return <p className="muted">Loading…</p>
  if (!markets.length) return <p>Checkout isn't available for your login. Market owners turn it on under <strong>Market setup → Team &amp; modules</strong> once Treasure Route has opened it to their Market; team members need <strong>Checkout: Edit</strong> there.</p>
  const market = markets.find((m) => m.id === marketId)

  if (receipt) return (
    <div className="card stack receipt" style={{ maxWidth: 380, margin: '0 auto' }}>
      <div style={{ textAlign: 'center' }}><strong>{market?.name}</strong><div className="small">{market?.city}</div>
        <div className="small">Sale {receipt.sale_number} · {receipt.at.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</div></div>
      <table><tbody>{receipt.lines.map((l) => <tr key={l.key}><td className="small">{l.qty > 1 ? `${l.qty} × ` : ''}{l.description}{l.discount_cents ? ` (−${dollars(l.discount_cents)})` : ''}</td><td style={{ textAlign: 'right' }}>{dollars(lineTotal(l))}</td></tr>)}
        <tr><td>Subtotal</td><td style={{ textAlign: 'right' }}>{dollars(receipt.subtotal)}</td></tr>
        <tr><td>Sales tax</td><td style={{ textAlign: 'right' }}>{dollars(receipt.tax)}</td></tr>
        <tr><td><strong>Total</strong></td><td style={{ textAlign: 'right' }}><strong>{dollars(receipt.total)}</strong></td></tr>
        {(receipt.tenders ?? []).map((t, i) => <tr key={i}><td className="small">{TENDER[t.kind] ?? t.kind}{t.code_end ? ` ending ${t.code_end} (left: ${dollars(t.balance_after ?? 0)})` : ''}</td><td style={{ textAlign: 'right' }} className="small">{dollars(t.cents)}</td></tr>)}
        {receipt.tendered != null && <tr><td className="small">Cash given</td><td style={{ textAlign: 'right' }} className="small">{dollars(receipt.tendered)}</td></tr>}
        {receipt.change != null && <tr><td><strong>Change</strong></td><td style={{ textAlign: 'right' }}><strong>{dollars(receipt.change)}</strong></td></tr>}
      </tbody></table>
      {receipt.member && <p className="small" style={{ textAlign: 'center', margin: 0 }}>{receipt.member.name}: {receipt.points ? `+${receipt.points} points, ` : ''}{receipt.member.points} points now</p>}
      {note && <p className="small" style={{ textAlign: 'center', margin: 0 }}>{note}</p>}
      <div className="row no-print"><button onClick={() => window.print()}>Print receipt</button><button className="secondary" onClick={() => { setReceipt(null); setTimeout(() => scanRef.current?.focus(), 50) }}>New sale</button></div>
    </div>
  )

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ margin: 0 }}>Checkout</h1>
        {markets.length > 1 ? <select aria-label="Market" value={marketId} onChange={(e) => setMarketId(e.target.value)}>{markets.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
          : <span className="muted">{market?.name}</span>}
      </div>
      <Msg text={err} kind="error" />
      <div className="split">
        <div className="main-col stack">
          <form className="card row" onSubmit={addScan}>
            <input ref={scanRef} autoFocus aria-label="Scan or type a tag number" placeholder="Scan a tag or type its number (e.g. 12-1-0042)" value={scan} onChange={(e) => setScan(e.target.value)} style={{ flex: '1 1 240px', fontSize: '1.1rem' }} />
            <button type="submit">Add</button>
          </form>
          <div className="card table-wrap">
            {cart.length === 0 ? <p className="muted" style={{ margin: 0 }}>Cart is empty. Scan a tag to start.</p> : <table>
              <thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Discount ($)</th><th>Total</th><th></th></tr></thead>
              <tbody>{cart.map((l) => <tr key={l.key}>
                <td>{l.description}{!l.taxable && <div className="small muted">no tax</div>}</td>
                <td><input type="number" min={1} max={l.item?.quantity ?? 99} value={l.qty} style={{ width: 64 }} onChange={(e) => setLine(l.key, { qty: Math.max(1, Math.min(Number(e.target.value), l.item?.quantity ?? 99)) })} /></td>
                <td>{dollars(l.unit_cents)}</td>
                <td><input type="number" min={0} step="0.01" value={l.discount_cents / 100 || ''} style={{ width: 80 }} onChange={(e) => setLine(l.key, { discount_cents: Math.round(Number(e.target.value || 0) * 100) })} /></td>
                <td>{dollars(lineTotal(l))}</td>
                <td><button className="ghost" onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))} aria-label={`Remove ${l.description}`}>✕</button></td>
              </tr>)}</tbody></table>}
          </div>
          <form className="card stack" onSubmit={addMisc}>
            <strong>Item without a tag</strong>
            <div className="form-grid">
              <label>Vendor<select value={misc.vendor} onChange={(e) => setMisc({ ...misc, vendor: e.target.value })}><option value="">The Market itself</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.vendor_code} · {v.name}</option>)}</select></label>
              <label>Description<input maxLength={120} value={misc.description} onChange={(e) => setMisc({ ...misc, description: e.target.value })} placeholder="e.g. Blue vase" /></label>
              <label>Price ($)<input type="number" required min={0} step="0.01" value={misc.price} onChange={(e) => setMisc({ ...misc, price: e.target.value })} /></label>
            </div>
            <div className="row"><label className="inline"><input type="checkbox" checked={misc.taxable} onChange={(e) => setMisc({ ...misc, taxable: e.target.checked })} /> Taxable</label><button type="submit" className="secondary">Add to cart</button></div>
          </form>
        </div>
        <div className="side-col stack">
          <div className="card stack">
            <div className="row" style={{ justifyContent: 'space-between' }}><span>Subtotal</span><span>{dollars(subtotal)}</span></div>
            <div className="row" style={{ justifyContent: 'space-between' }}><span>Sales tax ({tax}%)</span><span>{dollars(taxCents)}</span></div>
            <div className="row" style={{ justifyContent: 'space-between', fontSize: '1.4rem' }}><strong>Total</strong><strong>{dollars(total)}</strong></div>
            {giftOn && loyaltyOn && <div className="stack" style={{ gap: '.4rem', borderTop: '1px solid var(--line)', paddingTop: '.5rem' }}>
              <div className="row" style={{ gap: '.3rem' }}><input aria-label="Rewards phone number" type="tel" placeholder="Rewards phone #" value={phone} onChange={(e) => { setPhone(e.target.value); setMember(null) }} style={{ flex: 1 }} />
                <button type="button" className="secondary" onClick={findMember} disabled={phone.replace(/\D/g, '').length < 10}>Find</button></div>
              {m && <div className="small">⭐ <strong>{m.name}</strong> · {m.points} points{m.reward_ready
                ? <label className="inline"><input type="checkbox" checked={useReward} onChange={(e) => setUseReward(e.target.checked)} /> Use {dollars(m.reward_cents)} reward ({m.reward_points} points)</label>
                : ` · ${m.reward_points - m.points} to the next reward`}</div>}
              {member === 'none' && <div className="row" style={{ gap: '.3rem' }}><input aria-label="Name to join rewards" placeholder="Not a member. Name to join" value={enrollName} onChange={(e) => setEnrollName(e.target.value)} style={{ flex: 1 }} />
                <button type="button" className="secondary" onClick={enroll} disabled={!enrollName.trim()}>Join</button></div>}
            </div>}
            {giftOn && <div className="stack" style={{ gap: '.4rem', borderTop: '1px solid var(--line)', paddingTop: '.5rem' }}>
              {gift ? <div className="row small" style={{ justifyContent: 'space-between' }}><span>🎁 Gift card …{gift.code.slice(-4)} ({dollars(gift.balance)})</span><span>−{dollars(giftCents)} <button type="button" className="linklike" onClick={() => setGift(null)}>remove</button></span></div>
                : <div className="row" style={{ gap: '.3rem' }}><input aria-label="Gift card number" placeholder="Gift card #" value={giftCode} onChange={(e) => setGiftCode(e.target.value)} style={{ flex: 1 }} />
                  <button type="button" className="secondary" onClick={checkGift} disabled={giftCode.trim().length < 8}>Apply</button></div>}
              {rewardCents > 0 && <div className="row small" style={{ justifyContent: 'space-between' }}><span>⭐ Reward</span><span>−{dollars(rewardCents)}</span></div>}
              {(rewardCents > 0 || giftCents > 0) && <div className="row" style={{ justifyContent: 'space-between' }}><strong>Still due</strong><strong>{dollars(due)}</strong></div>}
            </div>}
            {due > 0 && <div className="row" style={{ gap: '.3rem' }}>{(['cash', 'card', 'check', 'other'] as const).map((m) => <button key={m} type="button" className={method === m ? '' : 'secondary'} onClick={() => setMethod(m)}>{m[0].toUpperCase() + m.slice(1)}</button>)}</div>}
            {method === 'cash' && due > 0 && <>
              <label>Cash given ($)<input type="number" min={0} step="0.01" value={tendered} onChange={(e) => setTendered(e.target.value)} /></label>
              <div className="row" style={{ gap: '.3rem' }}>{[due / 100, 20, 50, 100].filter((v, i) => i === 0 || v * 100 >= due).map((v, i) =>
                <button key={i} type="button" className="ghost" onClick={() => setTendered(v.toFixed(2))}>{i === 0 ? 'Exact' : `$${v}`}</button>)}</div>
              {tenderedCents >= due && due > 0 && <div className="row" style={{ justifyContent: 'space-between' }}><span>Change</span><strong>{dollars(tenderedCents - due)}</strong></div>}
            </>}
            {method === 'card' && due > 0 && <p className="small muted" style={{ margin: 0 }}>Run the card on your card reader, then complete the sale here.</p>}
            <button disabled={!cart.length || busy || (due > 0 && method === 'cash' && tenderedCents < due)} onClick={complete}>{busy ? 'Saving…' : `Complete sale ${total ? dollars(total) : ''}`}</button>
          </div>
          {recent.length > 0 && <div className="card"><strong>Your recent sales</strong>
            <ul className="small" style={{ margin: '.4rem 0 0', paddingLeft: '1rem' }}>{recent.map((r) => <li key={r.id}>{r.sale_number} · {dollars(r.total_cents)} {r.method}{r.status === 'voided' ? ' · voided' : ''}</li>)}</ul></div>}
        </div>
      </div>
    </div>
  )
}
