import JsBarcode from 'jsbarcode'
import { useEffect, useRef, useState } from 'react'
import type { Item } from '../components/ErpInventory'
import { supabase } from '../lib/supabase'
import { money } from '../lib/util'

/** A sheet of 2" x 1" price tags with a Code 128 barcode of each item's tag number, for a standard barcode scanner. */
function Tag({ item }: { item: Item }) {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    if (ref.current) JsBarcode(ref.current, item.sku, { format: 'CODE128', width: 1.4, height: 34, displayValue: true, fontSize: 11, margin: 0 })
  }, [item.sku])
  return (
    <div className="price-tag">
      <div className="price-tag-top"><span className="price-tag-title">{item.title}</span><strong>{money(item.price_cents / 100)}</strong></div>
      <svg ref={ref} aria-label={`Barcode ${item.sku}`} />
    </div>
  )
}

export default function PrintTags() {
  const [items, setItems] = useState<Item[] | null>(null)
  const [copies, setCopies] = useState(1)
  useEffect(() => {
    let req: { marketId: string; ids: string[] } | null = null
    try { req = JSON.parse(sessionStorage.getItem('tr-tags') ?? 'null') } catch { req = null }
    if (!req?.ids?.length) { setItems([]); return }
    supabase.from('vm_items').select('*').eq('market_id', req.marketId).in('id', req.ids).order('sku').then(({ data }) => setItems((data ?? []) as Item[]))
  }, [])
  if (items === null) return <p>Loading tags…</p>
  if (!items.length) return <p>No tags to print. Choose items in Inventory, then press Print tags.</p>
  const all = items.flatMap((i) => Array.from({ length: copies }, (_, n) => ({ i, n })))
  return (
    <div className="stack">
      <div className="card row no-print" style={{ alignItems: 'flex-end' }}>
        <strong>{items.length} item{items.length > 1 ? 's' : ''}</strong>
        <label>Tags per item<input type="number" min={1} max={20} value={copies} onChange={(e) => setCopies(Math.min(20, Math.max(1, Number(e.target.value))))} /></label>
        <button onClick={() => window.print()}>Print</button>
        <span className="small muted">Prints 2" × 1" tags on letter paper (three across). Use 100% scale.</span>
      </div>
      <div className="tag-sheet">{all.map(({ i, n }) => <Tag key={`${i.id}-${n}`} item={i} />)}</div>
    </div>
  )
}
