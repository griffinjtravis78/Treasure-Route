import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { shortDate } from '../lib/util'
import { Msg } from './ui'

type Feature = { key: string; name: string; description: string | null; status: 'off' | 'admins' | 'pilot' | 'on'; updated_at: string }
type Overview = {
  admins: { id: string; name: string; email: string }[]
  markets: { id: string; name: string; city: string; status: string; owner: string | null; staff: number; storefronts: number; vendor_records: number; features: string[] }[]
  grants: { id: string; feature: string; note: string | null; granted_at: string; target: string }[]
}
const STATUS: Record<Feature['status'], string> = { off: 'Off for everyone', admins: 'Admins only', pilot: 'Admins + pilot list', on: 'On for everyone' }

/** Who can see what, across the board: feature switches, pilot grants, admins and each Market's access. */
export default function ProvisioningAdmin() {
  const [features, setFeatures] = useState<Feature[]>([])
  const [ov, setOv] = useState<Overview | null>(null)
  const [g, setG] = useState({ feature: '', market: '', email: '', note: '' })
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const [f, o] = await Promise.all([supabase.from('features').select('*').order('name'), supabase.rpc('admin_access_overview')])
    if (f.error || o.error) setErr(errText(f.error ?? o.error))
    setFeatures((f.data ?? []) as Feature[]); setOv(o.data as Overview)
    setG((x) => ({ ...x, feature: x.feature || (f.data?.[0] as Feature | undefined)?.key || '' }))
  }, [])
  useEffect(() => { void load() }, [load])

  async function setStatus(f: Feature, status: Feature['status']) {
    if (status === 'on' && !confirm(`Turn "${f.name}" on for EVERY Market and vendor? Use the pilot list to try it with a few first.`)) return
    if (status === 'off' && !confirm(`Turn "${f.name}" off for everyone, including admins? Its data is kept but nobody can open it.`)) return
    setErr(null)
    const { error } = await supabase.rpc('admin_set_feature', { p_key: f.key, p_status: status })
    if (error) setErr(errText(error)); else { setMsg(`${f.name}: ${STATUS[status]}.`); await load() }
  }
  async function grant(e: FormEvent) {
    e.preventDefault(); setErr(null)
    if (!g.market && !g.email.trim()) { setErr('Choose a Market or enter a person’s email.'); return }
    const { error } = await supabase.rpc('admin_grant_feature', { p_key: g.feature, p_market_id: g.market || null, p_email: g.market ? null : g.email, p_note: g.note || null })
    if (error) { setErr(errText(error)); return }
    const f = features.find((x) => x.key === g.feature)
    setMsg(`Added to the pilot list.${f?.status !== 'pilot' ? ` "${f?.name}" is set to ${STATUS[f!.status]}, so switch it to "Admins + pilot list" for this to take effect.` : ''}`)
    setG({ ...g, market: '', email: '', note: '' }); await load()
  }
  async function revoke(id: string, target: string) {
    if (!confirm(`Remove access for ${target}? It takes effect right away.`)) return
    const { error } = await supabase.rpc('admin_revoke_grant', { p_grant_id: id })
    if (error) setErr(errText(error)); else { setMsg('Access removed.'); await load() }
  }

  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>New modules are built on the live site but stay hidden until provisioned here. The database enforces these settings: a Market or person without access cannot open the screens or reach the data. Every change is recorded in the admin log.</p>
      <Msg text={msg} /><Msg text={err} kind="error" />

      <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Modules</h3>
        <table><thead><tr><th>Module</th><th>Who can use it</th><th>Last changed</th></tr></thead>
          <tbody>{features.map((f) => <tr key={f.key}>
            <td><strong>{f.name}</strong><div className="small muted">{f.description}</div></td>
            <td><select aria-label={`Who can use ${f.name}`} value={f.status} onChange={(e) => setStatus(f, e.target.value as Feature['status'])}>
              {Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
            <td className="small">{shortDate(f.updated_at)}</td></tr>)}</tbody></table></div>

      <div className="card stack"><h3 style={{ margin: 0 }}>Pilot list</h3>
        <p className="small muted" style={{ margin: 0 }}>When a module is set to "Admins + pilot list," these Markets and people get it. Granting a Market gives it to that Market's owner and lets its linked vendors see their own records.</p>
        {ov?.grants.length ? <div className="table-wrap"><table><thead><tr><th>Module</th><th>Who</th><th>Note</th><th>Granted</th><th></th></tr></thead>
          <tbody>{ov.grants.map((x) => <tr key={x.id}><td>{features.find((f) => f.key === x.feature)?.name ?? x.feature}</td><td>{x.target}</td><td className="small">{x.note}</td>
            <td className="small">{shortDate(x.granted_at)}</td><td><button className="ghost" onClick={() => revoke(x.id, x.target)}>Remove</button></td></tr>)}</tbody></table></div>
          : <p className="small muted" style={{ margin: 0 }}>Nobody is on a pilot list yet.</p>}
        <form className="row" onSubmit={grant} style={{ alignItems: 'flex-end' }}>
          <label>Module<select value={g.feature} onChange={(e) => setG({ ...g, feature: e.target.value })}>{features.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</select></label>
          <label>Market<select value={g.market} onChange={(e) => setG({ ...g, market: e.target.value, email: '' })}><option value="">—</option>
            {ov?.markets.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.city})</option>)}</select></label>
          <span className="small muted">or</span>
          <label>Person's email<input type="email" value={g.email} disabled={!!g.market} onChange={(e) => setG({ ...g, email: e.target.value })} /></label>
          <label>Note<input value={g.note} maxLength={200} onChange={(e) => setG({ ...g, note: e.target.value })} placeholder="e.g. pilot from Jan 5" /></label>
          <button type="submit">Grant</button>
        </form>
      </div>

      <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Markets (tenants)</h3>
        <table><thead><tr><th>Market</th><th>Owner</th><th>Status</th><th>Storefronts</th><th>Staff logins</th><th>Vendor records</th><th>Modules</th></tr></thead>
          <tbody>{ov?.markets.map((m) => <tr key={m.id}><td>{m.name}<div className="small muted">{m.city}</div></td><td className="small">{m.owner ?? '—'}</td>
            <td className="small">{m.status}</td><td>{m.storefronts}</td><td>{m.staff}</td><td>{m.vendor_records}</td>
            <td className="small">{m.features.length ? m.features.map((k) => features.find((f) => f.key === k)?.name ?? k).join(', ') : '—'}</td></tr>)}</tbody></table></div>

      <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Admins ({ov?.admins.length ?? 0})</h3>
        <p className="small muted">Admins can see and change everything, including every module. Keep this list short.</p>
        <table><tbody>{ov?.admins.map((a) => <tr key={a.id}><td>{a.name || '—'}</td><td className="small">{a.email}</td></tr>)}</tbody></table></div>
    </div>
  )
}
