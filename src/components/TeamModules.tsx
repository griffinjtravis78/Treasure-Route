import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, notify, supabase } from '../lib/supabase'
import Registers from './Registers'
import { MODULES, type Level } from '../lib/features'
import { shortDate } from '../lib/util'
import { Msg } from './ui'

type ModuleSetting = { key: string; name: string; description: string | null; available: boolean; enabled: boolean }
type Member = { id: string; email: string | null; name: string | null; pin_set_at: string | null; pin_locked_until: string | null; title: string | null; permissions: Partial<Record<string, Level>>; added_at: string; last_used_at: string | null; user_id: string | null }

const LEVEL_LABEL: Record<Level, string> = { none: 'No access', view: 'View', edit: 'Edit', manage: 'Manage' }
const PRESETS: Record<string, { label: string; perms: Partial<Record<string, Level>> }> = {
  clerk: { label: 'Clerk: checkout and coupons', perms: { redeem: 'edit', checkout: 'edit', inventory: 'view', holds: 'edit', rewards: 'edit', gate: 'edit' } },
  floor: { label: 'Floor manager: runs the day', perms: { redeem: 'edit', games: 'edit', checkout: 'manage', inventory: 'edit', holds: 'manage', audits: 'edit', staffing: 'edit', rewards: 'manage', gate: 'manage', intake: 'edit', pricing: 'view', facilities: 'edit', vendor_mgmt: 'view', floor_plan: 'view' } },
  books: { label: 'Bookkeeper: rent and settlements', perms: { vendor_mgmt: 'edit', checkout: 'manage', gate: 'view', rewards: 'view', staffing: 'manage', intake: 'view', pricing: 'view', facilities: 'manage' } },
  gate: { label: 'Gate or snack bar volunteer', perms: { gate: 'edit' } },
  custom: { label: 'Custom: start with no access', perms: {} },
}

/** Market setup > Team & modules. The owner's config portal: which modules are on, who is on the team, and what each person can do in each module. */
export default function TeamModules({ marketId, onChanged }: { marketId: string; onChanged?: () => void }) {
  const [mods, setMods] = useState<ModuleSetting[]>([])
  const [team, setTeam] = useState<Member[]>([])
  const [edits, setEdits] = useState<Record<string, Partial<Record<string, Level>>>>({})
  const [f, setF] = useState({ email: '', name: '', title: '', preset: 'clerk', how: 'email' as 'email' | 'pin' })
  const [pinFor, setPinFor] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [s, t] = await Promise.all([
      supabase.rpc('market_module_settings', { p_market_id: marketId }),
      supabase.from('market_staff').select('id, email, name, title, permissions, added_at, last_used_at, user_id, pin_set_at, pin_locked_until').eq('market_id', marketId).order('added_at'),
    ])
    setMods((s.data ?? []) as ModuleSetting[]); setTeam((t.data ?? []) as Member[]); setEdits({})
  }, [marketId])
  useEffect(() => { void load() }, [load])

  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }
  const setting = (key: string) => mods.find((x) => x.key === key)
  const isOn = (key: string) => { const s = setting(key); return MODULES.find((x) => x.key === key)?.core || (!!s && s.available && s.enabled) }

  async function toggle(s: ModuleSetting) {
    const { error } = await supabase.rpc('owner_set_module', { p_market_id: marketId, p_key: s.key, p_enabled: !s.enabled })
    if (error) { fail(error); return }
    ok(`${s.name} is now ${s.enabled ? 'off' : 'on'} for your Market.`); await load(); onChanged?.()
  }
  async function add(e: FormEvent) {
    e.preventDefault()
    if (f.how === 'pin') {
      const { data, error } = await supabase.rpc('owner_add_pin_member', { p_market_id: marketId, p_name: f.name, p_title: f.title || null, p_permissions: PRESETS[f.preset].perms })
      if (error) { fail(error); return }
      ok(`Added ${f.name.trim()}. Now give them a PIN so they can sign in on a register.`)
      setF({ ...f, email: '', name: '', title: '' }); await load(); setPinFor(data as string); setPin(''); return
    }
    const { data, error } = await supabase.rpc('owner_save_member', { p_market_id: marketId, p_email: f.email, p_name: f.name || null, p_title: f.title || null, p_permissions: PRESETS[f.preset].perms })
    if (error) { fail(error); return }
    const sent = await notify('team_invite', data as string)
    const email = f.email.trim().toLowerCase()
    ok(sent ? `Added. We emailed ${email} an invitation to sign in and find your Market under My Market.`
      : `Added. Ask ${f.name || 'them'} to sign in to Treasure Route with ${email} (or create a free account with it) and confirm the email. They will find your Market under My Market.`)
    setF({ ...f, email: '', name: '', title: '' }); await load()
  }
  async function save(mb: Member) {
    const perms = { ...mb.permissions, ...edits[mb.id] }
    const { error } = await supabase.rpc('owner_update_member', { p_member_id: mb.id, p_name: mb.name, p_title: mb.title, p_permissions: perms })
    if (error) fail(error); else { ok(`Saved ${mb.name || mb.email}. Changes apply the next time their screen loads.`); await load() }
  }
  async function savePin(e: FormEvent, mb: Member) {
    e.preventDefault()
    const { error } = await supabase.rpc('owner_set_pin', { p_member_id: mb.id, p_pin: pin })
    if (error) { fail(error); return }
    ok(`PIN saved for ${mb.name || mb.email}. Tell them in person; Treasure Route never shows it again.`); setPinFor(null); setPin(''); await load()
  }
  async function clearPin(mb: Member) {
    if (!confirm(`Remove ${mb.name || mb.email}'s PIN? They can no longer sign in on a register until you set a new one.`)) return
    const { error } = await supabase.rpc('owner_clear_pin', { p_member_id: mb.id })
    if (error) fail(error); else { ok('PIN removed.'); await load() }
  }
  async function invite(mb: Member) {
    const sent = await notify('team_invite', mb.id)
    if (sent) ok(`Invitation emailed to ${mb.email}.`)
    else fail('The invitation email could not be sent yet (email is not set up). Ask them to sign in with that email address.')
  }
  async function remove(mb: Member) {
    if (!confirm(`Remove ${mb.name || mb.email} from your team? They lose access to your Market right away.`)) return
    const { error } = await supabase.rpc('owner_remove_staff', { p_staff_id: mb.id })
    if (error) fail(error); else { ok('Removed.'); await load() }
  }

  return (
    <div className="stack">
      <section className="stack">
        <h3 style={{ margin: 0 }}>Modules</h3>
        <p className="small muted" style={{ margin: 0 }}>Turn on the tools your Market uses. Turning a module off hides it from you, your team and your vendors, and keeps its records safe until you turn it back on.</p>
        <div className="module-grid">
          {MODULES.map((md) => {
            const s = setting(md.key)
            return (
              <div key={md.key} className={`card module-card ${isOn(md.key) ? 'on' : ''}`}>
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong><span aria-hidden="true">{md.icon}</span> {md.label}</strong>
                  {md.core ? <span className="pill">Included</span>
                    : !s?.available ? <span className="pill muted" title="Treasure Route has not opened this module to your Market yet">Coming soon</span>
                    : <label className="switch"><input type="checkbox" checked={s.enabled} onChange={() => toggle(s)} aria-label={`${md.label} on or off`} /><span>{s.enabled ? 'On' : 'Off'}</span></label>}
                </div>
                {s?.description && <p className="small muted" style={{ margin: 0 }}>{s.description}</p>}
              </div>)
          })}
          {setting('training') && (
            <div className={`card module-card ${setting('training')!.available ? 'on' : ''}`}>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <strong><span aria-hidden="true">🎓</span> Training</strong>
                <span className="pill muted" title="Treasure Route turns Training on for Markets">{setting('training')!.available ? 'Managed by Treasure Route' : 'Coming soon'}</span>
              </div>
              <p className="small muted" style={{ margin: 0 }}>Courses from Treasure Route for you, your team and your vendors. Find them under Training; see your team's progress there too.</p>
            </div>)}
        </div>
      </section>

      <hr className="hr" />
      <section className="stack">
        <h3 style={{ margin: 0 }}>Team</h3>
        <p className="small muted" style={{ margin: 0 }}>
          Give each person their own login and choose what they can do in each module. <strong>View</strong> lets them look; <strong>Edit</strong> lets them do the daily work; <strong>Manage</strong> adds money and settings in that module.
          Everyone on the team can use the time clock when Schedule &amp; time clock is on; the levels decide who sees and changes the schedule and hours.
          Only you, the owner, can change modules, the team, your profile, customers and billing.
        </p>
        {team.length === 0 ? <p className="muted">No team members yet.</p> : (
          <div className="table-wrap"><table className="perm-table">
            <thead><tr><th>Person</th>{MODULES.map((md) => <th key={md.key} title={md.label}><span aria-hidden="true">{md.icon}</span> {md.label}</th>)}<th></th></tr></thead>
            <tbody>{team.map((mb) => {
              const cur = { ...mb.permissions, ...edits[mb.id] }
              const dirty = !!edits[mb.id]
              return (
                <tr key={mb.id}>
                  <td><strong>{mb.name || mb.email}</strong>{mb.title && <div className="small">{mb.title}</div>}
                    <div className="small muted">{mb.email ?? 'Signs in on a register with a PIN'}</div>
                    <div className="small">{mb.pin_set_at ? <>PIN set{mb.pin_locked_until && new Date(mb.pin_locked_until) > new Date() && <span className="pill coral">locked after wrong tries</span>}
                      {' '}<button type="button" className="link" onClick={() => { setPinFor(mb.id); setPin('') }}>Change</button> · <button type="button" className="link" onClick={() => clearPin(mb)}>Remove</button></>
                      : <button type="button" className="link" onClick={() => { setPinFor(mb.id); setPin('') }}>Set register PIN</button>}
                      {mb.email && !mb.user_id && <> · <button type="button" className="link" onClick={() => invite(mb)}>Email invite</button></>}</div>
                    {pinFor === mb.id && <form className="row" style={{ marginTop: '.3rem', flexWrap: 'nowrap' }} onSubmit={(e) => savePin(e, mb)}>
                      <input aria-label={`New PIN for ${mb.name || mb.email}`} type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{4,6}" maxLength={6} required
                        value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="4–6 digits" style={{ width: '7rem' }} />
                      <button type="submit">Save PIN</button><button type="button" className="ghost" onClick={() => setPinFor(null)}>Cancel</button></form>}
                    <div className="small muted">{mb.last_used_at ? `Last active ${shortDate(mb.last_used_at)}` : `Added ${shortDate(mb.added_at)}`}</div></td>
                  {MODULES.map((md) => (
                    <td key={md.key}>
                      <select aria-label={`${mb.name || mb.email}: ${md.label}`} value={cur[md.key] ?? 'none'} disabled={!isOn(md.key)}
                        title={!isOn(md.key) ? 'This module is off for your Market' : md.levels[(cur[md.key] ?? 'none') as Level] ?? ''}
                        onChange={(e) => setEdits({ ...edits, [mb.id]: { ...edits[mb.id], [md.key]: e.target.value as Level } })}>
                        {(['none', ...Object.keys(md.levels)] as Level[]).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
                      </select>
                    </td>))}
                  <td className="row" style={{ flexWrap: 'nowrap' }}>
                    <button onClick={() => save(mb)} disabled={!dirty}>Save</button>
                    <button className="ghost" onClick={() => remove(mb)}>Remove</button></td>
                </tr>)
            })}</tbody>
          </table></div>
        )}
        <details className="small"><summary>What each level allows</summary>
          <ul>{MODULES.map((md) => <li key={md.key}><strong>{md.label}:</strong> {Object.entries(md.levels).map(([l, d]) => `${LEVEL_LABEL[l as Level]}: ${d}`).join(' · ')}</li>)}</ul>
        </details>

        <form className="card stack" onSubmit={add}>
          <strong>Add a team member</strong>
          <div className="form-grid">
            <fieldset className="span2" style={{ border: 0, padding: 0, margin: 0 }}><legend className="small">How they sign in</legend>
              <label className="radio-line"><input type="radio" name="how" checked={f.how === 'email'} onChange={() => setF({ ...f, how: 'email' })} /> Their own email login (works on their phone too)</label>
              <label className="radio-line"><input type="radio" name="how" checked={f.how === 'pin'} onChange={() => setF({ ...f, how: 'pin' })} /> PIN only, on the Market's register (no email needed)</label>
            </fieldset>
            <label>Name{f.how === 'pin' ? ' (shown on the register)' : ''}<input required={f.how === 'pin'} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
            {f.how === 'email' && <label>Email (their Treasure Route login)<input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>}
            <label>Job title (optional)<input maxLength={40} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Saturday cashier" /></label>
            <label>Start with
              <select value={f.preset} onChange={(e) => setF({ ...f, preset: e.target.value })}>
                {Object.entries(PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
              </select></label>
          </div>
          <p className="small muted" style={{ margin: 0 }}>You can fine-tune every module for them in the table after you add them. Anyone can also get a register PIN. Up to 25 people per Market.</p>
          <button type="submit">Add to team</button>
        </form>
      </section>
      <Msg text={msg} /><Msg text={err} kind="error" />
      <hr className="hr" />
      <Registers marketId={marketId} />
    </div>
  )
}
