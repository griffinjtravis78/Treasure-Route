import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { shortDate } from '../lib/util'
import { Msg } from './ui'

type Register = { id: string; label: string; user_id: string | null; idle_minutes: number; acting_staff_id: string | null; acting_until: string | null
  paired_at: string | null; last_seen_at: string | null; pair_expires_at: string | null }
type Code = { id: string; label: string; code: string; expires_at: string }

const REGISTER_URL = `${window.location.origin}${window.location.pathname}#/register`
const timeOf = (s: string) => new Date(s).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

/** Market setup > Team & modules: the Market's shared registers (tablets where clerks sign in with a PIN). */
export default function Registers({ marketId }: { marketId: string }) {
  const [list, setList] = useState<Register[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [label, setLabel] = useState('')
  const [code, setCode] = useState<Code | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const [r, t] = await Promise.all([
      supabase.from('vm_registers').select('id, label, user_id, idle_minutes, acting_staff_id, acting_until, paired_at, last_seen_at, pair_expires_at').eq('market_id', marketId).eq('is_demo', false).order('created_at'),
      supabase.from('market_staff').select('id, name, email').eq('market_id', marketId),
    ])
    setList((r.data ?? []) as Register[])
    setNames(Object.fromEntries(((t.data ?? []) as { id: string; name: string | null; email: string | null }[]).map((x) => [x.id, x.name || x.email || 'Team member'])))
  }, [marketId])
  useEffect(() => { void load() }, [load])

  async function newCode(registerId: string | null, e?: FormEvent) {
    e?.preventDefault(); setErr(null); setMsg(null)
    if (registerId && !confirm('Get a new code? The device using this register now stops working as a register until the code is entered.')) return
    const { data, error } = await supabase.rpc('owner_register_code', { p_market_id: marketId, p_register_id: registerId, p_label: label || null })
    if (error) { setErr(errText(error)); return }
    setCode(data as Code); setLabel(''); await load()
  }
  async function saveIdle(r: Register, minutes: number) {
    const { error } = await supabase.rpc('owner_register_save', { p_register_id: r.id, p_label: r.label, p_idle_minutes: minutes })
    if (error) setErr(errText(error)); else { setMsg(`${r.label} now locks after ${minutes} idle minute${minutes === 1 ? '' : 's'}.`); await load() }
  }
  async function remove(r: Register) {
    if (!confirm(`Remove ${r.label}? That device stops working as a register right away.`)) return
    const { error } = await supabase.rpc('owner_register_remove', { p_register_id: r.id })
    if (error) setErr(errText(error)); else { setMsg('Register removed.'); if (code?.id === r.id) setCode(null); await load() }
  }
  const now = new Date()

  return (
    <section className="stack">
      <h3 style={{ margin: 0 }}>Registers</h3>
      <p className="small muted" style={{ margin: 0 }}>
        A register is a tablet or computer at your counter or gate. Clerks tap their name and enter their PIN, and get only the access you gave them above.
        The register never uses your login, so nobody at the counter can reach your account. It locks itself when nobody touches it, and clerks can clock in and out from the lock screen.
      </p>
      <Msg text={msg} /><Msg text={err} kind="error" />
      {code && (
        <div className="card stack" style={{ borderColor: 'var(--teal)' }}>
          <strong>Set up “{code.label}”</strong>
          <ol className="small" style={{ margin: 0 }}>
            <li>On the tablet, open <strong>{REGISTER_URL.replace(/^https?:\/\//, '')}</strong>. If someone is signed in there, they will be asked to sign out first.</li>
            <li>Tap <strong>Set up this register</strong> and type this code:</li>
          </ol>
          <div aria-label="Pairing code" style={{ fontSize: '2rem', fontWeight: 700, letterSpacing: '.3rem', fontFamily: 'ui-monospace, monospace' }}>{code.code.slice(0, 4)} {code.code.slice(4)}</div>
          <p className="small muted" style={{ margin: 0 }}>Works once, until {timeOf(code.expires_at)}. Treasure Route will not show it again; get a new one any time.</p>
          <div><button className="secondary" onClick={() => setCode(null)}>Done</button></div>
        </div>
      )}
      {list.length > 0 && (
        <div className="table-wrap"><table>
          <thead><tr><th>Register</th><th>Status</th><th>Locks after</th><th></th></tr></thead>
          <tbody>{list.map((r) => {
            const waiting = !r.user_id
            const expired = waiting && (!r.pair_expires_at || new Date(r.pair_expires_at) < now)
            const acting = r.acting_staff_id && r.acting_until && new Date(r.acting_until) > now
            return (
              <tr key={r.id}>
                <td><strong>{r.label}</strong>{r.paired_at && <div className="small muted">Set up {shortDate(r.paired_at)}</div>}</td>
                <td className="small">{waiting ? (expired ? 'Not set up. Get a code to set it up.' : `Waiting for the code (until ${timeOf(r.pair_expires_at!)})`)
                  : acting ? <>In use by <strong>{names[r.acting_staff_id!] ?? 'a clerk'}</strong></> : 'Locked'}
                  {r.last_seen_at && !waiting && <div className="muted">Last seen {shortDate(r.last_seen_at)} {timeOf(r.last_seen_at)}</div>}</td>
                <td><select aria-label={`${r.label}: lock after`} value={r.idle_minutes} onChange={(e) => saveIdle(r, Number(e.target.value))}>
                  {[1, 2, 5, 10, 15, 30, 60].map((n) => <option key={n} value={n}>{n} min idle</option>)}</select></td>
                <td className="row" style={{ flexWrap: 'nowrap' }}>
                  <button className="secondary" onClick={() => newCode(r.id)}>{waiting ? 'Get code' : 'New code'}</button>
                  <button className="ghost" onClick={() => remove(r)}>Remove</button></td>
              </tr>)
          })}</tbody>
        </table></div>
      )}
      <form className="row" onSubmit={(e) => newCode(null, e)} style={{ alignItems: 'end' }}>
        <label>Name this register<input maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Front counter, Gate" /></label>
        <button type="submit">Add a register</button>
      </form>
      <p className="small muted" style={{ margin: 0 }}>Clerks need a PIN (set it in the team table above). For the time clock on the register, turn on Schedule &amp; time clock.</p>
    </section>
  )
}
