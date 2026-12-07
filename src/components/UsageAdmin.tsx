import { useEffect, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { shortDate } from '../lib/util'
import { Msg } from './ui'

type Usage = { db_bytes: number; file_bytes: number; buckets: Record<string, number>; tables: { table: string; bytes: number; rows: number }[]
  alert_db_bytes: number; alert_files_bytes: number; db_allowance_bytes: number; files_allowance_bytes: number; history: { taken_at: string; db_bytes: number; file_bytes: number }[] }

const size = (b: number) => b >= 1 << 30 ? `${(b / (1 << 30)).toFixed(2)} GB` : b >= 1 << 20 ? `${(b / (1 << 20)).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`

function Meter({ label, used, alert, allowance, note }: { label: string; used: number; alert: number; allowance: number; note: string }) {
  const pct = Math.min(100, (used / allowance) * 100), warn = used >= alert
  return <div className="card stack" style={{ gap: '.3rem' }}>
    <div className="small muted">{label}</div>
    <div style={{ fontSize: '1.5rem', fontWeight: 700, color: warn ? 'var(--coral-dark)' : 'var(--teal)' }}>{size(used)} <span className="small muted" style={{ fontWeight: 400 }}>of {size(allowance)} included</span></div>
    <div style={{ height: 8, background: '#EEF1F1', borderRadius: 4 }}><div style={{ width: `${Math.max(pct, 0.5)}%`, height: 8, borderRadius: 4, background: warn ? 'var(--coral-dark)' : 'var(--teal)' }} /></div>
    <div className="small muted">{pct < 0.1 ? 'Under 0.1%' : `${pct.toFixed(1)}%`} used · alert at {size(alert)} · {note}</div>
  </div>
}

/** What we use of the Supabase Pro allowances, what is growing, and the guardrails that keep it in check. */
export default function UsageAdmin() {
  const [u, setU] = useState<Usage | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { supabase.rpc('usage_report').then(({ data, error }) => { if (error) setErr(errText(error)); else setU(data as Usage) }) }, [])
  if (err) return <Msg text={err} kind="error" />
  if (!u) return null
  const first = u.history[0], growth = first && u.history.length > 1 ? (u.db_bytes - first.db_bytes) : null
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>Our Supabase Pro plan includes an 8 GB database and 100 GB of files. Past that, extra database space is $0.125 per GB a month and extra file space $0.021 per GB. Admins get an inbox alert from the Monday check when either reaches the alert line.</p>
      <div className="grid">
        <Meter label="Database" used={u.db_bytes} alert={u.alert_db_bytes} allowance={u.db_allowance_bytes} note="items, sales, ledgers, accounts" />
        <Meter label="Files" used={u.file_bytes} alert={u.alert_files_bytes} allowance={u.files_allowance_bytes} note={Object.entries(u.buckets).map(([b, s]) => `${b} ${size(s)}`).join(', ') || 'none yet'} />
      </div>
      {growth !== null && <p className="small" style={{ margin: 0 }}>Database growth since {shortDate(first.taken_at)}: {size(Math.max(growth, 0))}.</p>}
      <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Largest tables</h3><table>
        <thead><tr><th>Table</th><th>Rows</th><th>Size</th></tr></thead>
        <tbody>{u.tables.map((t) => <tr key={t.table}><td className="small"><code>{t.table}</code></td><td>{t.rows.toLocaleString()}</td><td>{size(t.bytes)}</td></tr>)}</tbody></table></div>
      <div className="card stack" style={{ gap: '.3rem' }}>
        <h3 style={{ margin: 0 }}>Guardrails in place</h3>
        <ul className="small" style={{ margin: 0, paddingLeft: '1.1rem' }}>
          <li>At most 5,000 items on the floor per vendor and 100,000 per Market; an import past that is stopped with a clear message.</li>
          <li>Ad photos are shrunk to 800 px (about 150 KB) before upload, capped at 1 MB each and 40 per person.</li>
          <li>Live screens (inventory, My sales, Booth Bingo) refresh only while the tab is open and someone has used it in the last 20 minutes.</li>
          <li>Every Monday at 2:17 AM: shopper activity events and game scans older than 25 months and read inbox notices older than 6 months are removed. Sales, items, ledgers, settlements and the admin activity log are kept.</li>
          <li>Inbox alert to admins at 6 GB of database or 80 GB of files.</li>
        </ul>
      </div>
    </div>
  )
}
