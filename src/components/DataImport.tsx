import { useCallback, useEffect, useMemo, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { shortDate } from '../lib/util'
import { csv } from './OwnerTools'
import { Msg } from './ui'

type Kind = 'vendors' | 'spaces' | 'items' | 'balances'
type Field = { key: string; label: string; required?: boolean; hint?: string; also: string[] }
type Imp = { id: string; kind: Kind; file_name: string | null; rows_added: number; rows_skipped: number; created_at: string; undone_at: string | null }

const FIELDS: Record<Kind, Field[]> = {
  vendors: [
    { key: 'vendor_code', label: 'Vendor / dealer number', hint: 'Kept as-is (up to 8 letters or digits). Blank = we number them V1, V2…', also: ['dealer', 'dealer number', 'dealer #', 'dealer no', 'dealer id', 'vendor #', 'vendor no', 'vendor id', 'vendor number', 'booth number', 'id', 'code', 'number'] },
    { key: 'name', label: 'Name', required: true, also: ['vendor', 'vendor name', 'dealer name', 'contact', 'full name'] },
    { key: 'business_name', label: 'Business name', also: ['business', 'company', 'shop name', 'dba'] },
    { key: 'email', label: 'Email', also: ['e-mail', 'email address'] },
    { key: 'phone', label: 'Phone', also: ['phone number', 'cell', 'mobile', 'telephone'] },
    { key: 'status', label: 'Status', hint: 'active, applicant, waitlist or former (inactive works too)', also: ['active'] },
    { key: 'commission_pct', label: 'Commission %', hint: 'The Market’s cut of their sales, if different from your default', also: ['commission', 'percent', 'split'] },
    { key: 'categories', label: 'What they sell', also: ['categories', 'category', 'specialty'] },
    { key: 'notes', label: 'Notes', also: ['note', 'comments'] },
  ],
  spaces: [
    { key: 'label', label: 'Space name', required: true, hint: 'e.g. A-12, Case 4', also: ['space', 'booth', 'booth number', 'name', 'location'] },
    { key: 'kind', label: 'Type', hint: 'booth, case, shelf, wall, outdoor or other', also: ['type'] },
    { key: 'size', label: 'Size', also: ['dimensions', 'sq ft'] },
    { key: 'monthly_rent', label: 'Monthly rent', also: ['rent', 'rate', 'monthly rate', 'price'] },
    { key: 'status', label: 'Status', hint: 'available, held or inactive', also: [] },
    { key: 'notes', label: 'Notes', also: ['note'] },
  ],
  items: [
    { key: 'vendor', label: 'Vendor', required: true, hint: 'Their vendor number or exact name. Import vendors first.', also: ['dealer', 'dealer #', 'dealer no', 'dealer number', 'dealer id', 'vendor number', 'vendor #', 'vendor no', 'vendor id', 'consignor', 'vendor code', 'booth'] },
    { key: 'sku', label: 'Tag number', hint: 'Keep the tags already on your items. Blank = we number them.', also: ['tag', 'tag number', 'item number', 'item #', 'barcode', 'stock number', 'inventory number'] },
    { key: 'title', label: 'Item name', required: true, also: ['item', 'name', 'description', 'title', 'item name'] },
    { key: 'price', label: 'Price', required: true, also: ['tag price', 'retail', 'amount', 'cost to customer'] },
    { key: 'quantity', label: 'Quantity', hint: 'Blank = 1', also: ['qty', 'count', 'on hand'] },
    { key: 'category', label: 'Category', also: ['dept', 'department', 'type'] },
    { key: 'description', label: 'Details', also: ['notes', 'details', 'long description'] },
    { key: 'taxable', label: 'Taxable?', hint: 'yes/no, blank = yes', also: ['tax'] },
    { key: 'consignment', label: 'Consignment?', hint: 'yes/no, blank = no', also: [] },
  ],
  balances: [
    { key: 'vendor', label: 'Vendor', required: true, hint: 'Their vendor number or exact name', also: ['dealer', 'dealer #', 'dealer no', 'dealer number', 'vendor number', 'vendor #', 'vendor no', 'vendor id', 'name'] },
    { key: 'amount', label: 'Balance', required: true, hint: 'What they owe the Market. Use a minus sign for money the Market owes them.', also: ['balance', 'amount', 'owes', 'balance due'] },
    { key: 'as_of', label: 'As of date', hint: 'Blank = today', also: ['date', 'as of'] },
    { key: 'memo', label: 'Note', also: ['memo', 'notes', 'description'] },
  ],
}
const KIND_LABEL: Record<Kind, string> = { vendors: 'Vendors', spaces: 'Booths & spaces', items: 'Inventory & tags', balances: 'Opening balances' }
const ORDER: Kind[] = ['vendors', 'spaces', 'items', 'balances']

/** Parse CSV (or tab-separated text pasted from a spreadsheet) into rows of cells. Handles quoted fields with commas and line breaks. */
export function parseTable(text: string): string[][] {
  const t = text.replace(/^﻿/, '')
  const sep = (t.split('\n', 1)[0].match(/\t/g)?.length ?? 0) > 0 ? '\t' : ','
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (q) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false; else cell += c
    } else if (c === '"' && cell === '') q = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((x) => x.trim() !== ''))
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9#%]+/g, ' ').trim()

/** Market setup > Import data: bring vendors, spaces, inventory and opening balances in from a spreadsheet. */
export default function DataImport({ marketId, marketName, allowed }: { marketId: string; marketName: string; allowed: Record<Kind, boolean> }) {
  const kinds = ORDER.filter((k) => allowed[k])
  const [kind, setKind] = useState<Kind>(kinds[0] ?? 'vendors')
  const [file, setFile] = useState<string>('')
  const [table, setTable] = useState<string[][] | null>(null)
  const [paste, setPaste] = useState('')
  const [map, setMap] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<Imp[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [errs, setErrs] = useState<string[]>([])
  const fields = FIELDS[kind]
  const head = table?.[0] ?? []
  const body = useMemo(() => table?.slice(1) ?? [], [table])

  const loadHistory = useCallback(async () => {
    const { data } = await supabase.from('vm_imports').select('*').eq('market_id', marketId).order('created_at', { ascending: false }).limit(30)
    setHistory((data ?? []) as Imp[])
  }, [marketId])
  useEffect(() => { void loadHistory() }, [loadHistory])

  function loadTable(rows: string[][], name: string) {
    setErrs([]); setMsg(null)
    if (rows.length < 2) { setErrs(['The file needs a header row and at least one row of data.']); setTable(null); return }
    setTable(rows); setFile(name)
    // Match spreadsheet columns to our fields by name.
    const h = rows[0].map(norm); const m: Record<string, number> = {}
    for (const f of FIELDS[kind]) {
      const names = [norm(f.label), norm(f.key), ...f.also.map(norm)]
      const idx = h.findIndex((x) => names.includes(x))
      if (idx >= 0 && !Object.values(m).includes(idx)) m[f.key] = idx
    }
    setMap(m)
  }
  async function onFile(f: File | undefined) {
    if (!f) return
    if (!/\.(csv|txt|tsv)$/i.test(f.name)) { setErrs(['Save the spreadsheet as CSV first (File → Save As / Download → CSV), or copy the rows and paste them below.']); return }
    if (f.size > 5 * 1024 * 1024) { setErrs(['That file is over 5 MB. Split it into smaller files.']); return }
    loadTable(parseTable(await f.text()), f.name)
  }
  function template() {
    csv(`${KIND_LABEL[kind]} template.csv`, [fields.map((f) => f.label), ...(kind === 'vendors' ? [['A12', 'Pat Jones', 'Prairie Finds', 'pat@example.com', '417-555-0100', 'active', '', 'Kitchen, Glassware', '']]
      : kind === 'spaces' ? [['A-12', 'booth', '10x10', '150', 'available', '']] : kind === 'items' ? [['A12', 'A12-0001', 'Pyrex mixing bowl', '18.00', '1', 'Kitchen', '', 'yes', 'no']]
      : [['A12', '85.00', '', 'Rent owed from old system']])])
  }
  async function run() {
    if (!table) return
    const missing = fields.filter((f) => f.required && map[f.key] === undefined)
    if (missing.length) { setErrs([`Choose a column for: ${missing.map((f) => f.label).join(', ')}`]); return }
    const rows = body.map((r) => Object.fromEntries(fields.filter((f) => map[f.key] !== undefined).map((f) => [f.key, (r[map[f.key]] ?? '').trim()])))
    setBusy(true); setErrs([]); setMsg(null)
    const { data, error } = await supabase.rpc('import_rows', { p_market_id: marketId, p_kind: kind, p_rows: rows, p_file: file })
    setBusy(false)
    if (error) { const lines = errText(error).split('\n').filter(Boolean); setErrs(lines); return }
    const r = data as { added: number; skipped: number }
    setMsg(`Imported ${r.added} ${KIND_LABEL[kind].toLowerCase()}${r.skipped ? `. Skipped ${r.skipped} already in ${marketName} (same number, email, name or tag).` : '.'} You can undo this below for 14 days.`)
    setTable(null); setPaste(''); setFile(''); await loadHistory()
  }
  async function undo(i: Imp) {
    if (!confirm(`Undo the ${KIND_LABEL[i.kind].toLowerCase()} import from ${shortDate(i.created_at)}? This removes the ${i.rows_added} rows it added.`)) return
    const { data, error } = await supabase.rpc('import_undo', { p_import_id: i.id })
    if (error) setErrs([errText(error)]); else { setMsg(`Removed ${data} rows.`); await loadHistory() }
  }

  if (!kinds.length) return <p className="muted">Importing needs Vendor management, Inventory or Floor plan to be on for your Market.</p>
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>Moving from spreadsheets or another system? Import in this order: <strong>vendors</strong>, then <strong>booths & spaces</strong>, then <strong>inventory</strong>, then <strong>opening balances</strong>. Nothing is saved unless every row is right, and you can undo an import for 14 days.</p>
      <div className="tabs" role="tablist" aria-label="What to import">
        {kinds.map((k) => <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => { setKind(k); setTable(null); setErrs([]); setMsg(null) }}>{KIND_LABEL[k]}</button>)}
      </div>
      <Msg text={msg} />
      {errs.length > 0 && <div className="msg error" role="alert"><ul style={{ margin: 0, paddingLeft: '1.1rem' }}>{errs.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
      {!table ? <div className="card stack">
        <div className="small"><strong>Columns:</strong> {fields.map((f) => <span key={f.key}>{f.label}{f.required ? '*' : ''}{f.hint ? <span className="muted"> ({f.hint})</span> : null}; </span>)}</div>
        <div className="row">
          <label className="btn">Choose a CSV file<input type="file" accept=".csv,.txt,.tsv,text/csv" onChange={(e) => onFile(e.target.files?.[0])} style={{ display: 'none' }} /></label>
          <button className="secondary" onClick={template}>Download a template</button>
        </div>
        <label>…or copy the rows (with the header row) from Excel or Google Sheets and paste here
          <textarea rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={fields.map((f) => f.label).join('\t')} /></label>
        <div><button className="secondary" disabled={!paste.trim()} onClick={() => loadTable(parseTable(paste), 'Pasted rows')}>Use pasted rows</button></div>
      </div> : <div className="card stack">
        <div className="row" style={{ justifyContent: 'space-between' }}><strong>{file}: {body.length} row{body.length === 1 ? '' : 's'}</strong><button className="ghost" onClick={() => setTable(null)}>Start over</button></div>
        <p className="small muted" style={{ margin: 0 }}>Check which column fills each field. Fields marked * are required.</p>
        <div className="form-grid">{fields.map((f) => <label key={f.key}>{f.label}{f.required ? ' *' : ''}
          <select value={map[f.key] ?? ''} onChange={(e) => { const m = { ...map }; if (e.target.value === '') delete m[f.key]; else m[f.key] = Number(e.target.value); setMap(m) }}>
            <option value="">(not in file)</option>{head.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}</select></label>)}</div>
        <div className="table-wrap"><table className="small">
          <thead><tr><th>Row</th>{fields.filter((f) => map[f.key] !== undefined).map((f) => <th key={f.key}>{f.label}</th>)}</tr></thead>
          <tbody>{body.slice(0, 8).map((r, i) => <tr key={i}><td className="muted">{i + 2}</td>{fields.filter((f) => map[f.key] !== undefined).map((f) => <td key={f.key}>{r[map[f.key]]}</td>)}</tr>)}</tbody>
        </table></div>
        {body.length > 8 && <p className="small muted" style={{ margin: 0 }}>Showing the first 8 of {body.length} rows.</p>}
        {body.length > 5000 && <p className="small" style={{ margin: 0 }}>Imports take up to 5,000 rows at a time. Split the file.</p>}
        <div><button onClick={run} disabled={busy || body.length > 5000}>{busy ? 'Importing…' : `Import ${body.length} row${body.length === 1 ? '' : 's'}`}</button></div>
      </div>}
      {history.length > 0 && <><h3 style={{ margin: 0 }}>Past imports</h3>
        <div className="table-wrap"><table className="small">
          <thead><tr><th>When</th><th>What</th><th>File</th><th>Added</th><th>Skipped</th><th></th></tr></thead>
          <tbody>{history.map((i) => { const fresh = Date.now() - new Date(i.created_at).getTime() < 14 * 864e5; return (
            <tr key={i.id} className={i.undone_at ? 'muted' : ''}><td>{shortDate(i.created_at)}</td><td>{KIND_LABEL[i.kind]}</td><td>{i.file_name}</td><td>{i.rows_added}</td><td>{i.rows_skipped}</td>
              <td>{i.undone_at ? `Undone ${shortDate(i.undone_at)}` : fresh && allowed[i.kind] && i.rows_added > 0 ? <button className="ghost" onClick={() => undo(i)}>Undo</button> : ''}</td></tr>) })}</tbody>
        </table></div></>}
    </div>
  )
}
