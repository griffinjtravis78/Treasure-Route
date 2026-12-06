import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { shortDate } from '../lib/util'
import { Msg } from './ui'

type Staff = { id: string; email: string; name: string | null; added_at: string; last_used_at: string | null }

/** Owner's list of clerks who can redeem coupons with their own Treasure Route login. */
export default function StaffLogins({ marketId }: { marketId: string }) {
  const [rows, setRows] = useState<Staff[]>([])
  const [f, setF] = useState({ email: '', name: '' })
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const { data } = await supabase.from('market_staff').select('*').eq('market_id', marketId).order('added_at')
    setRows((data ?? []) as Staff[])
  }, [marketId])
  useEffect(() => { void load() }, [load])

  async function add(e: FormEvent) {
    e.preventDefault(); setErr(null); setMsg(null)
    const { error } = await supabase.rpc('owner_add_staff', { p_market_id: marketId, p_email: f.email, p_name: f.name || null })
    if (error) { setErr(errText(error)); return }
    setMsg(`Added. Ask ${f.name || 'them'} to create a free Treasure Route account with ${f.email.trim().toLowerCase()}, confirm the email, then use the Clerk redemption page signed in.`)
    setF({ email: '', name: '' }); await load()
  }
  async function remove(s: Staff) {
    if (!confirm(`Remove ${s.name || s.email}? They will no longer be able to redeem coupons for your Market.`)) return
    const { error } = await supabase.rpc('owner_remove_staff', { p_staff_id: s.id })
    if (error) setErr(errText(error)); else await load()
  }

  return (
    <div className="stack">
      <h3 style={{ margin: 0 }}>Staff logins</h3>
      <p className="small muted" style={{ margin: 0 }}>Give each clerk their own login instead of sharing the PIN. They redeem coupons signed in, and every redemption records who did it. Removing someone takes effect right away. Staff can only redeem coupons; they cannot see or change your dashboard.</p>
      {rows.length > 0 && (
        <div className="table-wrap"><table>
          <thead><tr><th>Name</th><th>Email</th><th>Added</th><th>Last redeemed</th><th></th></tr></thead>
          <tbody>{rows.map((s) => (
            <tr key={s.id}><td>{s.name ?? '—'}</td><td className="small">{s.email}</td><td className="small">{shortDate(s.added_at)}</td>
              <td className="small">{s.last_used_at ? shortDate(s.last_used_at) : <span className="muted">Not yet</span>}</td>
              <td><button className="ghost" onClick={() => remove(s)}>Remove</button></td></tr>))}</tbody>
        </table></div>
      )}
      <form className="row" onSubmit={add}>
        <input aria-label="Clerk name" placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} style={{ flex: '1 1 160px' }} />
        <input aria-label="Clerk email" type="email" required placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} style={{ flex: '2 1 220px' }} />
        <button type="submit">Add staff login</button>
      </form>
      <Msg text={msg} /><Msg text={err} kind="error" />
    </div>
  )
}
