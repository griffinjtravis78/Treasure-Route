import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { atLeast, type Level } from '../lib/features'
import { money, shortDate } from '../lib/util'
import { csv } from './OwnerTools'
import { Msg } from './ui'

type Card = { id: string; code: string; initial_cents: number; balance_cents: number; status: 'active' | 'void'; purchaser_name: string | null; issued_at: string; void_reason: string | null }
type Txn = { card_id: string; kind: string; amount_cents: number; method: string | null; at: string }
type Member = { id: string; phone: string; name: string; email: string | null; points: number; joined_at: string }
type Settings = { loyalty_on: boolean; loyalty_points_per_dollar: number; loyalty_reward_points: number; loyalty_reward_cents: number }
type Method = 'cash' | 'card' | 'check' | 'other'
const dollars = (c: number) => money(c / 100)
const toCents = (s: string) => Math.round(Number(s || 0) * 100)
const fmtPhone = (p: string) => `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}`

/** Customers > Gift cards & loyalty. Gift cards and rewards are ways to pay: vendors are credited the full sale and the Market funds rewards. */
export default function Rewards({ marketId, marketName, level, tab }: { marketId: string; marketName: string; level: Level; tab: string }) {
  const [cards, setCards] = useState<Card[]>([])
  const [txns, setTxns] = useState<Txn[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [set, setSet] = useState<Settings | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }
  const load = useCallback(async () => {
    const [c, t, m, s] = await Promise.all([
      supabase.from('vm_gift_cards').select('*').eq('market_id', marketId).order('issued_at', { ascending: false }).limit(1000),
      supabase.from('vm_gift_card_txns').select('card_id, kind, amount_cents, method, at').eq('market_id', marketId).gte('at', new Date(Date.now() - 400 * 864e5).toISOString()).limit(5000),
      supabase.from('vm_loyalty_members').select('*').eq('market_id', marketId).order('joined_at', { ascending: false }).limit(2000),
      supabase.from('vm_settings').select('loyalty_on, loyalty_points_per_dollar, loyalty_reward_points, loyalty_reward_cents').eq('market_id', marketId).maybeSingle(),
    ])
    setCards((c.data ?? []) as Card[]); setTxns((t.data ?? []) as Txn[]); setMembers((m.data ?? []) as Member[])
    setSet((s.data ?? { loyalty_on: false, loyalty_points_per_dollar: 1, loyalty_reward_points: 100, loyalty_reward_cents: 500 }) as Settings)
  }, [marketId])
  useEffect(() => { void load() }, [load])
  const ctx = { marketId, marketName, level, ok, fail, load }
  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      {tab === 'rw_cards' && <Cards {...ctx} cards={cards} txns={txns} />}
      {tab === 'rw_members' && set && <Members {...ctx} members={members} set={set} />}
    </div>
  )
}

type Ctx = { marketId: string; marketName: string; level: Level; ok: (t: string) => void; fail: (e: unknown) => void; load: () => Promise<void> }

function Cards({ marketId, marketName, level, ok, fail, load, cards, txns }: Ctx & { cards: Card[]; txns: Txn[] }) {
  const canEdit = atLeast(level, 'edit'); const canManage = atLeast(level, 'manage')
  const [f, setF] = useState({ amount: '25', method: 'cash' as Method, purchaser: '' })
  const [issued, setIssued] = useState<{ code: string; cents: number } | null>(null)
  const [q, setQ] = useState('')
  const month = new Date().toISOString().slice(0, 7)
  const sold = txns.filter((t) => ['issue', 'reload'].includes(t.kind) && t.at.slice(0, 7) === month).reduce((a, t) => a + t.amount_cents, 0)
  const used = -txns.filter((t) => t.kind === 'redeem' && t.at.slice(0, 7) === month).reduce((a, t) => a + t.amount_cents, 0)
  const outstanding = cards.filter((c) => c.status === 'active').reduce((a, c) => a + c.balance_cents, 0)

  async function issue(e: FormEvent) {
    e.preventDefault()
    const { data, error } = await supabase.rpc('gift_card_issue', { p_market_id: marketId, p_amount_cents: toCents(f.amount), p_method: f.method, p_purchaser: f.purchaser || null })
    if (error) { fail(error); return }
    const r = data as { code: string; balance_cents: number }
    setIssued({ code: r.code, cents: r.balance_cents }); ok(`Gift card sold. Write ${r.code} on the card or print it.`); setF({ ...f, purchaser: '' }); await load()
  }
  async function reload(c: Card) {
    const amt = prompt(`Add how much to card ${c.code}? ($)`); if (!amt) return
    const method = (prompt('Paid by cash, card, check or other?', 'cash') ?? '').trim().toLowerCase(); if (!method) return
    const { data, error } = await supabase.rpc('gift_card_reload', { p_market_id: marketId, p_code: c.code, p_amount_cents: toCents(amt), p_method: method })
    if (error) fail(error); else { ok(`Card ${c.code} now has ${dollars(data as number)}.`); await load() }
  }
  async function voidCard(c: Card) {
    const reason = prompt(`Void card ${c.code}? Its ${dollars(c.balance_cents)} balance goes to zero. Reason (e.g. reported lost, refunded):`); if (!reason) return
    const { error } = await supabase.rpc('gift_card_void', { p_card_id: c.id, p_reason: reason })
    if (error) fail(error); else { ok('Card voided.'); await load() }
  }
  const shown = cards.filter((c) => !q || c.code.includes(q.toUpperCase().trim()) || (c.purchaser_name ?? '').toLowerCase().includes(q.toLowerCase()))

  if (issued) return (
    <div className="stack">
      <div className="card stack receipt" style={{ maxWidth: 380, margin: '0 auto', textAlign: 'center' }}>
        <strong>{marketName}</strong><div className="small">Gift card</div>
        <div style={{ fontSize: '1.8rem', fontWeight: 700 }}>{dollars(issued.cents)}</div>
        <div className="serial" style={{ fontSize: '1.2rem' }}>{issued.code}</div>
        <div className="small">Use it at the {marketName} counter. Check your balance anytime at mytreasureroute.com/#/gift.</div>
        <div className="small muted">Keep this number safe; anyone with it can spend the card.</div>
      </div>
      <div className="row no-print" style={{ justifyContent: 'center' }}><button onClick={() => window.print()}>Print</button><button className="secondary" onClick={() => setIssued(null)}>Done</button></div>
    </div>
  )
  return (
    <div className="stack">
      <div className="grid">{[['Unspent on active cards', dollars(outstanding)], ['Sold this month', dollars(sold)], ['Used this month', dollars(used)], ['Active cards', cards.filter((c) => c.status === 'active' && c.balance_cents > 0).length]].map(([l, v]) =>
        <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--teal)' }}>{v}</div></div>)}</div>
      <p className="small muted" style={{ margin: 0 }}>Gift card money is not a sale: it's money you hold for the customer until they spend it, and it is taxed and credited to vendors only then. Unspent balances are a liability; ask your accountant how your state treats unused gift cards. Treasure Route cards don't expire.</p>
      {canEdit && <form className="card stack" onSubmit={issue}><strong>Sell a gift card</strong>
        <div className="form-grid">
          <label>Amount ($)<input type="number" min={1} max={1000} step="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
          <label>Paid by<select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as Method })}>{(['cash', 'card', 'check', 'other'] as Method[]).map((m) => <option key={m} value={m}>{m[0].toUpperCase() + m.slice(1)}</option>)}</select></label>
          <label>Bought by (optional)<input maxLength={80} value={f.purchaser} onChange={(e) => setF({ ...f, purchaser: e.target.value })} /></label>
        </div>
        <button type="submit">Sell card</button></form>}
      <div className="row"><input aria-label="Find a card" placeholder="Find by card number or buyer" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
        {canManage && <button className="secondary" onClick={() => csv(`${marketName} gift cards.csv`, [['Card', 'Bought by', 'Issued', 'Initial', 'Balance', 'Status'], ...cards.map((c) => [c.code, c.purchaser_name ?? '', c.issued_at.slice(0, 10), h(c.initial_cents), h(c.balance_cents), c.status])])}>Export</button>}</div>
      <div className="table-wrap"><table>
        <thead><tr><th>Card</th><th>Bought by</th><th>Issued</th><th>Value</th><th>Balance</th><th></th></tr></thead>
        <tbody>{shown.slice(0, 200).map((c) => <tr key={c.id}><td className="serial">{c.code}</td><td className="small">{c.purchaser_name ?? '—'}</td><td className="small">{shortDate(c.issued_at)}</td>
          <td>{dollars(c.initial_cents)}</td><td><strong>{c.status === 'void' ? <span className="pill grey" title={c.void_reason ?? ''}>Voided</span> : dollars(c.balance_cents)}</strong></td>
          <td>{c.status === 'active' && <div className="row" style={{ gap: '.3rem', flexWrap: 'nowrap' }}>{canEdit && <button className="ghost" onClick={() => reload(c)}>Add money</button>}{canManage && <button className="ghost" onClick={() => voidCard(c)}>Void</button>}</div>}</td></tr>)}</tbody>
      </table></div>
    </div>
  )
}
const h = (c: number) => (c / 100).toFixed(2)

function Members({ marketId, marketName, level, ok, fail, load, members, set }: Ctx & { members: Member[]; set: Settings }) {
  const canEdit = atLeast(level, 'edit'); const canManage = atLeast(level, 'manage')
  const [f, setF] = useState({ phone: '', name: '', email: '' })
  const [s, setS] = useState({ on: set.loyalty_on, per: String(set.loyalty_points_per_dollar), pts: String(set.loyalty_reward_points), cents: (set.loyalty_reward_cents / 100).toFixed(2) })
  const [q, setQ] = useState('')
  async function saveSettings(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.rpc('rewards_save_settings', { p_market_id: marketId, p_on: s.on, p_per_dollar: Number(s.per), p_reward_points: Number(s.pts), p_reward_cents: toCents(s.cents) })
    if (error) fail(error); else { ok(s.on ? 'Rewards program saved. Clerks see the rewards phone box at checkout.' : 'Rewards program is off.'); await load() }
  }
  async function enroll(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.rpc('loyalty_enroll', { p_market_id: marketId, p_phone: f.phone, p_name: f.name, p_email: f.email || null })
    if (error) fail(error); else { ok(`${f.name} joined.`); setF({ phone: '', name: '', email: '' }); await load() }
  }
  async function adjust(m: Member) {
    const p = prompt(`Add or remove points for ${m.name} (now ${m.points}). Use a minus sign to remove:`); if (!p) return
    const reason = prompt('Reason (kept on record):'); if (!reason) return
    const { error } = await supabase.rpc('loyalty_adjust', { p_member_id: m.id, p_points: Math.trunc(Number(p)), p_reason: reason })
    if (error) fail(error); else { ok('Points updated.'); await load() }
  }
  const ready = members.filter((m) => m.points >= set.loyalty_reward_points).length
  const digits = q.replace(/\D/g, '')
  const shown = members.filter((m) => !q || m.name.toLowerCase().includes(q.toLowerCase()) || (digits && m.phone.includes(digits)))
  return (
    <div className="stack">
      <div className="grid">{[['Members', members.length], ['Ready for a reward', ready], ['Points outstanding', members.reduce((a, m) => a + m.points, 0)],
        ['If all were redeemed', dollars(Math.floor(members.reduce((a, m) => a + Math.floor(m.points / set.loyalty_reward_points), 0)) * set.loyalty_reward_cents)]].map(([l, v]) =>
        <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--teal)' }}>{v}</div></div>)}</div>
      {canManage ? (
        <form className="card stack" onSubmit={saveSettings}><strong>Rewards program</strong>
          <label className="inline"><input type="checkbox" checked={s.on} onChange={(e) => setS({ ...s, on: e.target.checked })} /> <span>Rewards program is on</span></label>
          <div className="form-grid">
            <label>Points per $1 spent<input type="number" min={0} max={100} step="0.5" value={s.per} onChange={(e) => setS({ ...s, per: e.target.value })} /></label>
            <label>Points for a reward<input type="number" min={1} value={s.pts} onChange={(e) => setS({ ...s, pts: e.target.value })} /></label>
            <label>Reward value ($)<input type="number" min={0.01} step="0.01" value={s.cents} onChange={(e) => setS({ ...s, cents: e.target.value })} /></label>
          </div>
          <p className="small muted" style={{ margin: 0 }}>Example: 1 point per $1 and $5 off at 100 points gives back 5%. The Market pays for rewards; vendors are credited the full price. Points are earned on items, not tax.</p>
          <button type="submit">Save program</button>
        </form>
      ) : <p className="small muted">{set.loyalty_on ? `Customers earn ${set.loyalty_points_per_dollar} point${Number(set.loyalty_points_per_dollar) === 1 ? '' : 's'} per $1 and get ${dollars(set.loyalty_reward_cents)} off at ${set.loyalty_reward_points} points.` : 'The rewards program is off.'}</p>}
      {canEdit && set.loyalty_on && <form className="card stack" onSubmit={enroll}><strong>Add a member</strong>
        <div className="form-grid">
          <label>Phone<input type="tel" required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
          <label>Name<input required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label>Email (optional)<input type="email" maxLength={120} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        </div>
        <p className="small muted" style={{ margin: 0 }}>Ask the customer first. Their phone number is used only to find them at {marketName}'s counter.</p>
        <button type="submit">Add member</button></form>}
      <input aria-label="Find a member" placeholder="Find by name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="table-wrap"><table>
        <thead><tr><th>Member</th><th>Phone</th><th>Joined</th><th>Points</th><th></th></tr></thead>
        <tbody>{shown.slice(0, 300).map((m) => <tr key={m.id}><td>{m.name}{m.email && <div className="small muted">{m.email}</div>}</td><td className="small">{fmtPhone(m.phone)}</td>
          <td className="small">{shortDate(m.joined_at)}</td><td><strong>{m.points}</strong>{m.points >= set.loyalty_reward_points && <span className="pill" style={{ marginLeft: '.3rem' }}>Reward ready</span>}</td>
          <td>{canManage && <button className="ghost" onClick={() => adjust(m)}>Adjust</button>}</td></tr>)}</tbody>
      </table></div>
    </div>
  )
}
