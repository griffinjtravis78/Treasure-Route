import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { errText, supabase } from '../lib/supabase'
import { money, shortDate } from '../lib/util'
import { Msg } from './ui'

export type Item = { id: string; market_id: string; vendor_id: string; sku: string; title: string; description: string | null; category: string | null
  price_cents: number; quantity: number; consignment: boolean; taxable: boolean; status: 'available' | 'on_hold' | 'sold' | 'removed'; created_at: string; sold_at: string | null }
type V = { id: string; name: string; vendor_code: string | null }
const dollars = (c: number) => money(c / 100)

/** Inventory with barcode tags. Owners see every vendor's items; a vendor (sub-tenant) sees and adds only their own. */
export default function ErpInventory({ marketId, vendorId, vendorCode }: { marketId: string; vendorId?: string; vendorCode?: string }) {
  const [vendors, setVendors] = useState<V[]>([])
  useEffect(() => {
    if (vendorId) { setVendors([{ id: vendorId, name: 'You', vendor_code: vendorCode ?? null }]); return }
    supabase.from('vm_vendors').select('id, name, vendor_code').eq('market_id', marketId).in('status', ['active', 'applicant']).order('vendor_code')
      .then(({ data }) => setVendors((data ?? []) as V[]))
  }, [marketId, vendorId, vendorCode])
  const nav = useNavigate()
  const isVendor = !!vendorId
  const [items, setItems] = useState<Item[]>([])
  const [q, setQ] = useState('')
  const [who, setWho] = useState(vendorId ?? '')
  const [status, setStatus] = useState<'available' | 'on_hold' | 'sold' | 'removed'>('available')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const blank = { vendor: vendorId ?? '', title: '', price: '', quantity: 1, category: '', description: '', consignment: false, taxable: true }
  const [f, setF] = useState(blank)
  const [editing, setEditing] = useState<Item | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const [justSold, setJustSold] = useState<Item[]>([])
  const [checked, setChecked] = useState<Date | null>(null)
  const prev = useRef<{ key: string; items: Item[] }>({ key: '', items: [] })
  const load = useCallback(async (quiet = false) => {
    let query = supabase.from('vm_items').select('*').eq('market_id', marketId).eq('status', status).order('created_at', { ascending: false }).limit(1000)
    if (who) query = query.eq('vendor_id', who)
    const { data, error } = await query
    if (error) { if (!quiet) setErr(errText(error)); return }
    const next = (data ?? []) as Item[], key = `${marketId}|${who}|${status}`
    // On a quiet refresh of the floor list, anything that dropped off has been rung up or pulled; show it as sold just now.
    if (quiet && status === 'available' && prev.current.key === key) {
      const still = new Set(next.map((i) => i.id)), gone = prev.current.items.filter((i) => !still.has(i.id))
      if (gone.length) {
        const { data: now } = await supabase.from('vm_items').select('*').in('id', gone.map((i) => i.id)).eq('status', 'sold')
        if (now?.length) setJustSold((j) => [...(now as Item[]), ...j].slice(0, 8))
      }
    }
    if (!quiet || prev.current.key !== key) setPicked(new Set())
    else setPicked((p) => new Set([...p].filter((id) => next.some((i) => i.id === id))))
    prev.current = { key, items: next }
    setItems(next); setChecked(new Date())
  }, [marketId, who, status])
  useEffect(() => { void load() }, [load])
  // Keep the list live: refresh every 15 seconds while the page is open, and as soon as the window comes back into view.
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') void load(true) }
    const t = window.setInterval(tick, 15000)
    window.addEventListener('focus', tick); document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(t); window.removeEventListener('focus', tick); document.removeEventListener('visibilitychange', tick) }
  }, [load])

  const code = useMemo(() => new Map(vendors.map((v) => [v.id, `${v.vendor_code ?? ''} ${v.name}`.trim()])), [vendors])
  const shown = items.filter((i) => !q || `${i.sku} ${i.title} ${i.category ?? ''}`.toLowerCase().includes(q.toLowerCase()))

  async function save(e: FormEvent) {
    e.preventDefault(); setErr(null); setMsg(null)
    const row = { title: f.title.trim(), price_cents: Math.round(Number(f.price || 0) * 100), quantity: f.quantity, category: f.category || null,
      description: f.description || null, consignment: f.consignment, taxable: f.taxable }
    if (editing) {
      const { error } = await supabase.from('vm_items').update(row).eq('id', editing.id)
      if (error) return setErr(errText(error))
      setMsg(`Saved ${editing.sku}.`)
    } else {
      const { data, error } = await supabase.from('vm_items').insert({ ...row, market_id: marketId, vendor_id: f.vendor, sku: 'new' }).select('id, sku').single()
      if (error) return setErr(errText(error))
      setMsg(`Added ${(data as { sku: string }).sku}. Tick it below and print its tag.`)
    }
    setF({ ...blank, vendor: f.vendor }); setEditing(null); await load(true)
  }
  async function remove(i: Item) {
    if (!confirm(`Take ${i.sku} "${i.title}" off the floor? It will no longer ring up at checkout.`)) return
    const { error } = await supabase.from('vm_items').update({ status: 'removed' }).eq('id', i.id)
    if (error) setErr(errText(error)); else await load()
  }
  function printTags() {
    try { sessionStorage.setItem('tr-tags', JSON.stringify({ marketId, ids: [...picked] })) } catch { /* fall through */ }
    nav('/print/tags')
  }
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      <form className="card stack" onSubmit={save}>
        <h3 style={{ margin: 0 }}>{editing ? `Edit ${editing.sku}` : 'Add an item'}</h3>
        <div className="form-grid">
          {!isVendor && !editing && <label>Vendor<select required value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })}><option value="">Choose…</option>
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.vendor_code} · {v.name}</option>)}</select></label>}
          <label>Item<input required maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Pyrex mixing bowl, blue" /></label>
          <label>Price ($)<input type="number" required min={0} step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>
          <label>Quantity<input type="number" min={editing ? 0 : 1} value={f.quantity} onChange={(e) => setF({ ...f, quantity: Number(e.target.value) })} /></label>
          <label>Category<input maxLength={60} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="e.g. Kitchen" /></label>
        </div>
        <label>Description (optional)<input maxLength={1000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        <div className="row">
          <label className="inline"><input type="checkbox" checked={f.taxable} onChange={(e) => setF({ ...f, taxable: e.target.checked })} /> Charge sales tax</label>
          <label className="inline"><input type="checkbox" checked={f.consignment} onChange={(e) => setF({ ...f, consignment: e.target.checked })} /> Consignment item</label>
        </div>
        <p className="small muted" style={{ margin: 0 }}>Treasure Route gives each item a tag number like V12-0042 (your vendor code, then a count). Print the tag and attach it; the counter scans it at checkout.</p>
        <div className="row"><button type="submit">{editing ? 'Save item' : 'Add item'}</button>{editing && <button type="button" className="ghost" onClick={() => { setEditing(null); setF(blank) }}>Cancel</button>}</div>
      </form>

      {justSold.length > 0 && <div className="card" style={{ borderLeft: '4px solid var(--teal)' }}>
        <div className="row" style={{ justifyContent: 'space-between' }}><strong>Sold just now</strong><button className="ghost" onClick={() => setJustSold([])}>Dismiss</button></div>
        <ul className="small" style={{ margin: '.3rem 0 0', paddingLeft: '1.1rem' }}>{justSold.map((i) => <li key={i.id}><code>{i.sku}</code> {i.title} · {dollars(i.price_cents)}{!isVendor && code.get(i.vendor_id) ? ` · ${code.get(i.vendor_id)}` : ''}</li>)}</ul>
      </div>}
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <input aria-label="Search items" placeholder="Search tag number or item" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: '2 1 200px' }} />
        {!isVendor && <select aria-label="Vendor" value={who} onChange={(e) => setWho(e.target.value)}><option value="">All vendors</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.vendor_code} · {v.name}</option>)}</select>}
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}><option value="available">On the floor</option><option value="on_hold">On hold</option><option value="sold">Sold</option><option value="removed">Removed</option></select>
        <button className="ghost" onClick={() => load()} title="Refresh now">↻ Refresh</button>
        <button className="secondary" disabled={!picked.size} onClick={printTags}>Print {picked.size || ''} tag{picked.size === 1 ? '' : 's'}</button>
      </div>
      {checked && <p className="small muted" style={{ margin: 0 }}>Updates on its own every 15 seconds · last checked {checked.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</p>}
      {shown.length === 0 ? <p className="muted">No items here.</p> : <div className="table-wrap"><table>
        <thead><tr><th><input type="checkbox" aria-label="Select all" checked={picked.size === shown.length} onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((i) => i.id)) : new Set())} /></th>
          <th>Tag</th><th>Item</th>{!isVendor && <th>Vendor</th>}<th>Price</th><th>Qty</th><th>{status === 'sold' ? 'Sold' : 'Added'}</th><th></th></tr></thead>
        <tbody>{shown.map((i) => <tr key={i.id}>
          <td><input type="checkbox" aria-label={`Select ${i.sku}`} checked={picked.has(i.id)} onChange={() => toggle(i.id)} /></td>
          <td className="small"><code>{i.sku}</code></td>
          <td>{i.title}{i.category && <div className="small muted">{i.category}{i.consignment ? ' · consignment' : ''}{!i.taxable ? ' · no tax' : ''}</div>}</td>
          {!isVendor && <td className="small">{code.get(i.vendor_id)}</td>}
          <td>{dollars(i.price_cents)}</td><td>{i.quantity}</td>
          <td className="small">{shortDate(status === 'sold' ? i.sold_at : i.created_at)}</td>
          <td>{i.status === 'available' && <div className="row" style={{ gap: '.3rem' }}>
            <button className="ghost" onClick={() => { setEditing(i); setF({ vendor: i.vendor_id, title: i.title, price: String(i.price_cents / 100), quantity: i.quantity, category: i.category ?? '', description: i.description ?? '', consignment: i.consignment, taxable: i.taxable }) }}>Edit</button>
            <button className="ghost" onClick={() => remove(i)}>Remove</button></div>}</td>
        </tr>)}</tbody></table></div>}
    </div>
  )
}
