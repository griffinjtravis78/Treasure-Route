import { useEffect, useMemo, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { money } from '../lib/util'
import { csv } from './OwnerTools'
import { Msg } from './ui'
import { printReport, xlsx, type Fmt } from '../lib/exportFiles'

type Line = { account: string; debit: number; credit: number }
type Entry = { date: string; entry: string; lines: Line[]; balance: number }

/** Every account key the journal uses, with a suggested name and the account type to create in QuickBooks or Wave. */
const ACCOUNTS: { key: string; name: string; type: string; what: string }[] = [
  { key: 'cash', name: 'Cash on hand', type: 'Bank', what: 'Cash taken at every register' },
  { key: 'card', name: 'Card payments clearing', type: 'Bank (or Other current asset)', what: 'Card sales until the processor deposits them' },
  { key: 'check', name: 'Undeposited funds', type: 'Other current asset', what: 'Checks received, before you bank them' },
  { key: 'bank', name: 'Checking', type: 'Bank', what: 'Bank transfers from or to vendors' },
  { key: 'other_tender', name: 'Other payments clearing', type: 'Other current asset', what: '"Other" payment method' },
  { key: 'market_sales', name: 'Market merchandise sales', type: 'Income', what: 'Items the Market sells itself, open-ring items with no vendor, layaway fees' },
  { key: 'commission', name: 'Vendor commission income', type: 'Income', what: 'Your cut of vendor sales, booked when you settle' },
  { key: 'rent_income', name: 'Booth rent income', type: 'Income', what: 'Rent charged to vendors' },
  { key: 'fees_income', name: 'Vendor fees income', type: 'Income', what: 'Late fees and other vendor charges' },
  { key: 'utility_income', name: 'Utility reimbursements', type: 'Income', what: 'Electric and other utility charges to vendors' },
  { key: 'gate_rev', name: 'Admissions and parking income', type: 'Income', what: 'Gate register' },
  { key: 'snack_rev', name: 'Concessions income', type: 'Income', what: 'Snack bar register' },
  { key: 'forfeit_income', name: 'Forfeited deposits income', type: 'Other income', what: 'Hold and layaway deposits kept on cancel' },
  { key: 'gift_breakage', name: 'Gift card breakage income', type: 'Other income', what: 'Gift card balances you voided (check your state rules first)' },
  { key: 'vendor_credits', name: 'Vendor credits and discounts', type: 'Income (contra) or Expense', what: 'Credits you gave vendors' },
  { key: 'rewards_exp', name: 'Customer rewards expense', type: 'Expense', what: 'Loyalty rewards customers used; the vendor is still paid in full' },
  { key: 'cogs', name: 'Cost of goods sold', type: 'Cost of goods sold', what: 'What you paid for Market-owned items that sold' },
  { key: 'inventory', name: 'Inventory', type: 'Other current asset', what: 'Items bought outright from sellers' },
  { key: 'sales_tax', name: 'Sales tax payable', type: 'Other current liability', what: 'Sales tax collected at checkout, gate and snack bar' },
  { key: 'gift_liab', name: 'Gift card liability', type: 'Other current liability', what: 'Unused gift card balances' },
  { key: 'cust_deposits', name: 'Customer deposits', type: 'Other current liability', what: 'Hold and layaway payments until the sale is finished' },
  { key: 'unsettled_vendor', name: 'Vendor sales clearing', type: 'Other current liability', what: 'Vendor sales not yet settled' },
  { key: 'vendor_accounts', name: 'Vendor accounts (net)', type: 'Other current liability', what: 'Settled sales owed to vendors, less rent and charges they owe you' },
  { key: 'opening_equity', name: 'Opening balance equity', type: 'Equity', what: 'Opening vendor balances you imported' },
]
const DEFAULT_NAMES = Object.fromEntries(ACCOUNTS.map((a) => [a.key, a.name])) as Record<string, string>

type Group = 'day' | 'week' | 'month'
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const atNoon = (s: string) => new Date(`${s}T12:00:00`)
const usDate = (s: string) => { const [y, m, d] = s.split('-'); return `${m}/${d}/${y}` }
const dollars = (c: number) => Math.round(c) / 100
function lastMonth() { const n = new Date(); const from = new Date(n.getFullYear(), n.getMonth() - 1, 1); const to = new Date(n.getFullYear(), n.getMonth(), 0); return { from: iso(from), to: iso(to) } }
function periodEnd(date: string, g: Group, to: string) {
  if (g === 'day') return date
  const d = atNoon(date)
  const end = g === 'week' ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + ((7 - d.getDay()) % 7)) : new Date(d.getFullYear(), d.getMonth() + 1, 0)
  const e = iso(end); return e > to ? to : e
}

/** Group daily entries into weekly or monthly ones (one journal entry per source per period). */
function regroup(entries: Entry[], g: Group, to: string): Entry[] {
  const map = new Map<string, Entry>()
  for (const e of entries) {
    const date = periodEnd(e.date, g, to); const k = `${date}|${e.entry}`
    const cur = map.get(k) ?? { date, entry: e.entry, lines: [], balance: 0 }
    for (const l of e.lines) {
      const x = cur.lines.find((y) => y.account === l.account)
      if (x) { x.debit += l.debit; x.credit += l.credit } else cur.lines.push({ ...l })
    }
    cur.balance += e.balance; map.set(k, cur)
  }
  return [...map.values()].map((e) => ({ ...e, lines: e.lines.map((l) => { const net = l.debit - l.credit; return { account: l.account, debit: Math.max(net, 0), credit: Math.max(-net, 0) } })
    .filter((l) => l.debit || l.credit).sort((a, b) => (b.debit - a.debit) || a.account.localeCompare(b.account)) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.entry.localeCompare(b.entry))
}

/** Money → Accounting export: balanced journal entries for QuickBooks Online, Wave or any accountant. */
export default function AccountingExport({ marketId, marketName }: { marketId: string; marketName: string }) {
  const [range, setRange] = useState(lastMonth)
  const [group, setGroup] = useState<Group>('day')
  const [raw, setRaw] = useState<Entry[] | null>(null)
  const [names, setNames] = useState<Record<string, string>>(DEFAULT_NAMES)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    supabase.rpc('get_acct_map', { p_market_id: marketId }).then(({ data }) => { if (data && typeof data === 'object') setNames({ ...DEFAULT_NAMES, ...(data as Record<string, string>) }) })
  }, [marketId])

  async function load() {
    setBusy(true); setErr(null); setMsg(null)
    const { data, error } = await supabase.rpc('accounting_journal', { p_market_id: marketId, p_from: range.from, p_to: range.to })
    setBusy(false)
    if (error) { setErr(errText(error)); setRaw(null) } else setRaw((data ?? []) as Entry[])
  }
  useEffect(() => { setRaw(null) }, [range.from, range.to])

  const entries = useMemo(() => (raw ? regroup(raw, group, range.to) : []), [raw, group, range.to])
  const nm = (k: string) => (names[k] || DEFAULT_NAMES[k] || k).trim()
  const totals = useMemo(() => {
    const t = new Map<string, number>()
    for (const e of entries) for (const l of e.lines) t.set(l.account, (t.get(l.account) ?? 0) + l.debit - l.credit)
    return ACCOUNTS.filter((a) => t.get(a.key)).map((a) => ({ ...a, net: t.get(a.key)! }))
  }, [entries])
  const unbalanced = entries.filter((e) => e.balance !== 0).length
  const lineCount = entries.reduce((t, e) => t + e.lines.length, 0)
  const slug = `${marketName} books ${range.from} to ${range.to}`
  // The same day and source always get the same number, so QuickBooks can warn about a period imported twice.
  const CODE: Record<string, string> = { 'Checkout sales': 'POS', 'Cost of Market stock sold': 'COGS', 'Vendor settlement': 'SET', 'Vendor accounts': 'VEN', 'Gift cards': 'GC', 'Holds and layaway': 'HLD', Gate: 'GATE', 'Snack bar': 'SNK', 'Bought from sellers': 'BUY' }
  const jno = (i: number) => { const e = entries[i]; return `TR${group === 'day' ? '' : group[0].toUpperCase()}-${e.date.replace(/-/g, '').slice(2)}-${CODE[e.entry] ?? 'X'}` }
  const memo = (e: Entry) => `${e.entry}${group === 'day' ? '' : ` (${group === 'week' ? 'week' : 'month'} ending ${usDate(e.date)})`} · Treasure Route`

  async function saveNames() {
    const changed = Object.fromEntries(Object.entries(names).filter(([k, v]) => v.trim() && v.trim() !== DEFAULT_NAMES[k]).map(([k, v]) => [k, v.trim().slice(0, 100)]))
    const { error } = await supabase.rpc('save_acct_map', { p_market_id: marketId, p_map: changed })
    if (error) setErr(errText(error)); else { setMsg('Account names saved. Every export uses them.'); setEditing(false) }
  }

  // QuickBooks Online: Settings ⚙ → Import data → Journal entries. One row per line; rows with the same Journal No. form one entry.
  // QuickBooks takes under 1,000 rows per file, so big exports are split into parts that never break an entry.
  function exportQbo() {
    const head = ['Journal No.', 'Journal Date', 'Account Name', 'Description', 'Debits', 'Credits']
    const files: (string | number)[][][] = [[]]
    entries.forEach((e, i) => {
      const rows = e.lines.map((l) => [jno(i), usDate(e.date), nm(l.account), memo(e), l.debit ? dollars(l.debit).toFixed(2) : '', l.credit ? dollars(l.credit).toFixed(2) : ''])
      if (files[files.length - 1].length + rows.length > 990) files.push([])
      files[files.length - 1].push(...rows)
    })
    files.forEach((rows, i) => csv(`${slug} QuickBooks${files.length > 1 ? ` part ${i + 1}` : ''}.csv`, [head, ...rows]))
    setMsg(files.length > 1 ? `Downloaded ${files.length} files: QuickBooks imports under 1,000 rows at a time. Import them in order.` : 'Downloaded. In QuickBooks Online: Settings ⚙ → Import data → Journal entries.')
  }
  // One row per line with signed amounts: for Wave (entered as journal transactions), Xero, or an accountant.
  function exportGeneral() {
    csv(`${slug} journal.csv`, [['Date', 'Entry', 'Journal no.', 'Account', 'Account type', 'Debit', 'Credit', 'Description'],
      ...entries.flatMap((e, i) => e.lines.map((l) => [e.date, e.entry, jno(i), nm(l.account), ACCOUNTS.find((a) => a.key === l.account)?.type ?? '',
        l.debit ? dollars(l.debit).toFixed(2) : '', l.credit ? dollars(l.credit).toFixed(2) : '', memo(e)]))])
  }
  const journalRows = () => entries.flatMap((e, i) => e.lines.map((l) => [jno(i), e.date, e.entry, nm(l.account),
    l.debit ? dollars(l.debit) : null, l.credit ? dollars(l.credit) : null]))
  const totalRows = () => [...totals.map((a) => [nm(a.key), a.type, a.net > 0 ? dollars(a.net) : null, a.net < 0 ? dollars(-a.net) : null]),
    ['Total', '', dollars(totals.reduce((t, a) => t + Math.max(a.net, 0), 0)), dollars(totals.reduce((t, a) => t + Math.max(-a.net, 0), 0))]]
  const jFmt: Fmt[] = ['text', 'date', 'text', 'text', 'money', 'money']
  const tFmt: Fmt[] = ['text', 'text', 'money', 'money']
  function exportExcel() {
    xlsx(`${slug}.xlsx`, [
      { name: 'Totals by account', rows: [['Account', 'Type', 'Debit', 'Credit'], ...totalRows()], fmt: tFmt, totalsRow: true },
      { name: 'Journal', rows: [['Journal no.', 'Date', 'Entry', 'Account', 'Debit', 'Credit'], ...journalRows()], fmt: jFmt },
      { name: 'Accounts', rows: [['Account', 'Type', 'What goes here'], ...ACCOUNTS.map((a) => [nm(a.key), a.type, a.what])] },
    ])
  }
  function exportPdf() {
    printReport({ title: `${marketName}: accounting summary`, subtitle: `${usDate(range.from)} – ${usDate(range.to)} · ${entries.length} journal entries, grouped by ${group}`,
      tables: [{ heading: 'Totals by account', rows: [['Account', 'Type', 'Debit', 'Credit'], ...totalRows()], fmt: tFmt, totalsRow: true },
        { heading: 'Journal entries', rows: [['No.', 'Date', 'Entry', 'Account', 'Debit', 'Credit'], ...journalRows()], fmt: jFmt }],
      footer: 'From Treasure Route. Vendor sales are held in "Vendor sales clearing" until settled; commission is booked at settlement. Review with your accountant before filing.' })
  }

  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      <div className="card stack">
        <h3 style={{ margin: 0 }}>Accounting export</h3>
        <p className="small muted" style={{ margin: 0 }}>Balanced journal entries for everything that moved money: checkout, vendor settlements, rent and utilities, vendor payments and payouts, gift cards, holds and layaway, the gate and snack bar, and items bought from sellers.</p>
        <div className="row" style={{ alignItems: 'end' }}>
          <label>From<input type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
          <label>To<input type="date" value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
          <label>One entry per<select value={group} onChange={(e) => setGroup(e.target.value as Group)}><option value="day">Day</option><option value="week">Week (Mon–Sun)</option><option value="month">Month</option></select></label>
          <button onClick={load} disabled={busy}>{busy ? 'Building…' : raw ? 'Refresh' : 'Build journal'}</button>
        </div>
      </div>

      {raw && (
        <div className="card stack">
          {entries.length === 0 ? <p className="muted" style={{ margin: 0 }}>No money moved in these dates.</p> : <>
            <div className="row">
              <span><strong>{entries.length}</strong> entries · {lineCount} lines</span>
              {unbalanced ? <span className="pill coral">{unbalanced} entr{unbalanced === 1 ? 'y does' : 'ies do'} not balance. Tell Treasure Route support before importing.</span> : <span className="pill">Every entry balances</span>}
            </div>
            <div className="row">
              <button onClick={exportQbo} disabled={!!unbalanced}>QuickBooks Online (CSV)</button>
              <button className="secondary" onClick={exportExcel}>Excel</button>
              <button className="secondary" onClick={exportPdf} title="Opens the print dialog: choose Save as PDF">Print / PDF</button>
              <button className="secondary" onClick={exportGeneral}>Wave &amp; other apps (CSV)</button>
            </div>
            <details className="small"><summary>How to import</summary>
              <ol>
                <li><strong>Create the accounts first.</strong> Each name below must exist in your chart of accounts with the type shown. Rename them here to match accounts you already have.</li>
                <li><strong>QuickBooks Online:</strong> turn on "Warn me if duplicate journal number is used" so a period imported twice gets caught. Turn off account numbers, then Settings ⚙ → Import data → Journal entries. Choose the CSV and map Journal No., Journal Date, Account Name, Description, Debits and Credits. Keep vendor balances in an "Other current liability" account, not Accounts Payable, so QuickBooks doesn't ask for a vendor on every line.</li>
                <li><strong>Wave:</strong> its file import is for bank statements, not journal entries. Use the Wave CSV or the PDF and add one journal transaction per entry (Accounting → Transactions → Add journal transaction). Grouping by week or month keeps that short.</li>
                <li><strong>Accountant:</strong> send the Excel file. It has totals by account, every entry, and what each account is for.</li>
              </ol>
              <p className="muted">Export each period once. Importing the same dates twice books them twice.</p>
            </details>
            <div className="table-wrap"><table>
              <thead><tr><th>Account</th><th>Type</th><th className="n">Debit</th><th className="n">Credit</th></tr></thead>
              <tbody>{totals.map((a) => <tr key={a.key}><td>{nm(a.key)}</td><td className="small muted">{a.type}</td>
                <td className="n">{a.net > 0 ? money(a.net / 100) : ''}</td><td className="n">{a.net < 0 ? money(-a.net / 100) : ''}</td></tr>)}</tbody>
            </table></div>
            <details><summary>See the entries</summary>
              <div className="stack" style={{ marginTop: '.5rem' }}>{entries.map((e, i) => (
                <div key={`${e.date}${e.entry}`} className="small"><strong>{jno(i)} · {usDate(e.date)} · {e.entry}</strong>
                  <div className="table-wrap"><table><tbody>{e.lines.map((l) => <tr key={l.account}><td>{nm(l.account)}</td>
                    <td className="n">{l.debit ? money(l.debit / 100) : ''}</td><td className="n">{l.credit ? money(l.credit / 100) : ''}</td></tr>)}</tbody></table></div></div>))}</div>
            </details>
          </>}
        </div>
      )}

      <div className="card stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <strong>Account names</strong>
          {editing ? <div className="row"><button onClick={saveNames}>Save names</button><button className="secondary" onClick={() => setEditing(false)}>Cancel</button></div>
            : <button className="secondary" onClick={() => setEditing(true)}>Rename to match my books</button>}
        </div>
        <div className="table-wrap"><table>
          <thead><tr><th>Name in the export</th><th>Type to create</th><th>What goes here</th></tr></thead>
          <tbody>{ACCOUNTS.map((a) => <tr key={a.key}>
            <td>{editing ? <input aria-label={`Account name for ${a.what}`} value={names[a.key] ?? ''} maxLength={100} placeholder={a.name}
              onChange={(e) => setNames({ ...names, [a.key]: e.target.value })} /> : nm(a.key)}</td>
            <td className="small">{a.type}</td><td className="small muted">{a.what}</td></tr>)}</tbody>
        </table></div>
        <p className="small muted" style={{ margin: 0 }}>For a QuickBooks sub-account, write Parent:Child (for example "Income:Booth rent"). Treasure Route is not a tax advisor; have your accountant confirm the setup once.</p>
      </div>
    </div>
  )
}
