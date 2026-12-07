import ReportsAdmin from '../components/ReportsAdmin'
import ProvisioningAdmin from '../components/ProvisioningAdmin'
import HelpDeskAdmin from '../components/HelpDeskAdmin'
import BillingAdmin from '../components/BillingAdmin'
import InvoicesAdmin from '../components/InvoicesAdmin'
import TrainingAdmin from '../components/TrainingAdmin'
import UsageAdmin from '../components/UsageAdmin'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Msg } from '../components/ui'
import { useApp } from '../lib/state'
import { errText, supabase, type Game } from '../lib/supabase'
import { shortDate } from '../lib/util'
import { STOP_AGREEMENT_VERSION } from './StopsAgreement'
import type { Ad } from '../components/AdCarousel'
import { uploadAdImage } from '../lib/upload'

type Hint = { id: string; game_id: string; release_at: string; text: string }
type LogRow = { id: string; action: string; reason: string | null; details: Record<string, unknown>; created_at: string }
type MsgRow = { id: string; audience: string; audience_detail: string | null; channels: string[]; title: string; body: string; sent_at: string; recipient_count: number }
type Review = { id: string; market_id: string | null; storefront_id: string | null; stars: number; hidden: boolean; updated_at: string }
type QueueRow = { place: number; name: string; status: string; finished_at: string; claim_deadline: string | null; skip_reason: string | null; coupon_serial: string | null }
type Gift = { id: string; stop_id: string; title: string; status: 'available' | 'reserved' | 'awarded' | 'withdrawn'; game_id: string | null; coupon_serial: string | null; notes: string | null; added_at: string; awarded_at: string | null }
type Wait = { id: string; market_name: string; city: string | null; state: string | null; email: string; created_at: string }

export default function Admin() {
  const { profile } = useApp()
  const [tab, setTab] = useState('reports')
  if (!profile) return <p><Link to="/account">Sign in</Link> as an admin.</p>
  if (!profile.is_admin) return <p>Admins only.</p>
  const TABS = [['reports', 'Reports'], ['access', 'Provisioning'], ['training', 'Training'], ['games', 'Games & overrides'], ['prizes', 'Prize bank'], ['ads', 'Featured ads'], ['invoices', 'Invoices'], ['billing', 'Billing & codes'], ['help', 'Help desk'], ['messages', 'Bulk messages'], ['markets', 'Markets'], ['stops', 'Stops Along the Way'], ['reviews', 'Moderation'], ['team', 'Admin team'], ['usage', 'Usage & costs'], ['log', 'Activity log']]
  return (
    <div className="stack">
      <h1>Company admin</h1>
      <div className="tabs">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'reports' && <ReportsAdmin />}
      {tab === 'access' && <ProvisioningAdmin />}
      {tab === 'training' && <TrainingAdmin />}
      {tab === 'games' && <GamesAdmin />}
      {tab === 'prizes' && <PrizeBankAdmin />}
      {tab === 'ads' && <AdsAdmin />}
      {tab === 'invoices' && <InvoicesAdmin />}
      {tab === 'billing' && <BillingAdmin />}
      {tab === 'help' && <HelpDeskAdmin />}
      {tab === 'team' && <TeamAdmin />}
      {tab === 'messages' && <MessagesAdmin />}
      {tab === 'markets' && <MarketsAdmin />}
      {tab === 'stops' && <StopsAdmin />}
      {tab === 'reviews' && <ReviewsAdmin />}
      {tab === 'usage' && <UsageAdmin />}
      {tab === 'log' && <LogAdmin />}
    </div>
  )
}

const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
const nextSaturday = () => { const d = new Date(); d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7)); return d }

function GamesAdmin() {
  const { dir } = useApp()
  const [games, setGames] = useState<Game[]>([])
  const [hints, setHints] = useState<Hint[]>([])
  const [secrets, setSecrets] = useState<Record<string, { storefront: string; booth: string; market: string } | null>>({})
  const sat = nextSaturday()
  const [g, setG] = useState({ type: 'treasure_hunt', date: sat.toISOString().slice(0, 10), start: toLocalInput(new Date(sat.setHours(9, 0, 0, 0))), end: toLocalInput(new Date(sat.setHours(16, 0, 0, 0))), prize: '', loc: true, pick: '', market: '', pattern: 'line', claim: 15 })
  const [queues, setQueues] = useState<Record<string, QueueRow[] | undefined>>({})
  const [hint, setHint] = useState({ game: '', text: '', at: '', cats: [] as number[] })
  const [matchCount, setMatchCount] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }

  const [gifts, setGifts] = useState<Gift[]>([])
  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from('games').select('*').order('game_date', { ascending: false }).limit(20),
      supabase.from('game_hints').select('*').order('release_at'),
      supabase.from('prize_bank').select('*').in('status', ['available', 'reserved']).order('added_at'),
    ])
    setGames((a.data ?? []) as Game[]); setHints((b.data ?? []) as Hint[]); setGifts((c.data ?? []) as Gift[])
  }, [])
  const available = gifts.filter((x) => x.status === 'available')
  // one option per distinct gift title + stop, with how many are left
  const giftChoices = Object.values(available.reduce<Record<string, { id: string; label: string; n: number }>>((acc, x) => {
    const k = `${x.stop_id}|${x.title}`; acc[k] = acc[k] ? { ...acc[k], n: acc[k].n + 1 } : { id: x.id, label: x.title, n: 1 }; return acc
  }, {}))
  async function assign(game: Game, giftId: string) {
    if (!giftId) return
    const { error } = await supabase.rpc('admin_assign_gift', { p_game_id: game.id, p_gift_id: giftId })
    if (error) fail(error); else { ok('Prize assigned from the bank.'); await load() }
  }
  useEffect(() => { void load() }, [load])

  async function create(e: FormEvent) {
    e.preventDefault()
    const gift = available.find((x) => x.id === g.prize)
    if (!gift) { fail(new Error('Choose a gift from the prize bank. Add gifts on the Prize bank tab first.')); return }
    if (g.type === 'booth_bingo') {
      const { data, error } = await supabase.rpc('admin_create_bingo', { p_market_id: g.market || null, p_date: g.date, p_start: new Date(g.start).toISOString(), p_end: new Date(g.end).toISOString(), p_prize: gift.title, p_pattern: g.pattern, p_require_location: g.loc, p_claim_minutes: g.claim })
      if (error) { fail(error); return }
      const r = await supabase.rpc('admin_assign_gift', { p_game_id: data, p_gift_id: gift.id })
      if (r.error) fail(r.error); else { ok('Booth Bingo scheduled with its prize. Press Go live when it should start.'); setG({ ...g, prize: '' }); await load() }
      return
    }
    const { data: newId, error } = await supabase.rpc('admin_create_game', { p_type: g.type, p_date: g.date, p_start: new Date(g.start).toISOString(), p_end: new Date(g.end).toISOString(), p_prize: gift.title, p_require_location: g.loc, p_storefront_id: g.pick || null })
    if (!error) { const r = await supabase.rpc('admin_assign_gift', { p_game_id: newId, p_gift_id: gift.id }); if (r.error) { fail(r.error); return } }
    if (error) fail(error); else { setG({ ...g, prize: '' }); ok(g.pick ? 'Game scheduled with your chosen booth.' : 'Game scheduled. The randomizer picked a booth at a Market open that day.'); await load() }
  }
  async function act(game: Game, action: string, extra: Record<string, unknown> = {}) {
    if (['cancel', 'void_win'].includes(action) && !confirm(`Are you sure? This will ${action === 'cancel' ? 'cancel the game' : 'void the win, expire the prize and redraw'}.`)) return
    const { error } = await supabase.rpc('admin_game_action', { p_game_id: game.id, p_action: action, p_reason: reason || null, ...extra })
    if (error) fail(error); else { ok(`Done: ${action.replace('_', ' ')}. Logged.`); setReason(''); await load(); setSecrets((s) => ({ ...s, [game.id]: undefined as never })) }
  }
  async function showQueue(game: Game) {
    const { data, error } = await supabase.rpc('admin_bingo_queue', { p_game_id: game.id })
    if (error) fail(error); else setQueues((q) => ({ ...q, [game.id]: data as QueueRow[] }))
  }
  async function skipClaimer(game: Game) {
    if (!confirm('End the current winner\'s claim time now and offer the prize to the next finisher?')) return
    const { error } = await supabase.rpc('admin_bingo_skip', { p_game_id: game.id, p_reason: reason || null })
    if (error) fail(error); else { ok('Moved to the next finisher. Logged.'); setReason(''); await showQueue(game) }
  }
  async function reveal(game: Game) {
    const { data, error } = await supabase.rpc('admin_game_secret', { p_game_id: game.id })
    if (error) fail(error); else setSecrets((s) => ({ ...s, [game.id]: data }))
  }
  async function addHint(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('game_hints').insert({ game_id: hint.game, text: hint.text, release_at: hint.at ? new Date(hint.at).toISOString() : new Date().toISOString() })
    if (error) fail(error); else { ok('Hint saved.'); setHint({ ...hint, text: '', at: '' }); await load() }
  }
  async function checkMatch(ids: number[]) {
    setHint((h) => ({ ...h, cats: ids }))
    if (!ids.length) { setMatchCount(null); return }
    const { data } = await supabase.rpc('admin_hint_match_count', { p_category_ids: ids }); setMatchCount(data as number)
  }
  async function releaseNow(id: string) {
    const { error } = await supabase.rpc('admin_release_hint_now', { p_hint_id: id })
    if (error) fail(error); else { ok('Hint released.'); await load() }
  }

  const open = games.filter((x) => !['completed', 'cancelled'].includes(x.status))
  const sfName = (id: string | null) => { const s = dir.storefronts.find((x) => x.id === id); return s ? `${s.name} (Booth ${s.booth_number})` : '' }
  const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')

  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      <div className="card stack">
        <h2>Games</h2>
        <label>Reason for override (saved to the log)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Storm warning in Joplin" /></label>
        <div className="table-wrap"><table>
          <thead><tr><th>Date</th><th>Game</th><th>Status</th><th>Window</th><th>Prize / winner</th><th>Overrides</th></tr></thead>
          <tbody>{games.map((x) => (
            <tr key={x.id}>
              <td>{shortDate(x.game_date + 'T12:00')}</td><td>{x.game_type.replace(/_/g, ' ')}{x.market_id && <div className="small muted">{dir.markets.find((m) => m.id === x.market_id)?.name} · {x.pattern.replace('_', ' ')} · {x.claim_minutes} min to claim</div>}</td>
              <td><span className={`pill ${x.status === 'live' ? 'coral' : 'grey'}`}>{x.status}</span>{!x.require_location && <div className="small muted">location check off</div>}</td>
              <td className="small">{fmt(x.window_start)} – {fmt(x.window_end)}</td>
              <td className="small">{x.prize_gift_id ? x.prize_title : <strong style={{ color: 'var(--coral-dark)' }}>No prize yet</strong>}
                {x.scheduled_by && <div className="muted">Scheduled by the Market{x.owner_note ? `: “${x.owner_note}”` : ''}</div>}
                {!['completed', 'cancelled'].includes(x.status) && giftChoices.length > 0 && <div><select aria-label="Assign or change prize" value="" onChange={(e) => assign(x, e.target.value)} style={{ marginTop: 4, maxWidth: 220 }}>
                  <option value="">{x.prize_title ? 'Change prize…' : 'Assign a prize…'}</option>
                  {giftChoices.map((c) => <option key={c.id} value={c.id}>{c.label} ({c.n} left)</option>)}</select></div>}
                {x.winner_found_at && <div><strong>Won</strong> {fmt(x.winner_found_at)} at {sfName(x.winner_storefront_id)}</div>}
                {queues[x.id] && <div className="notice small" style={{ marginTop: 4 }}>{queues[x.id]!.length === 0 ? 'No one has finished yet.' : <ol style={{ margin: 0, paddingLeft: '1.1rem' }}>{queues[x.id]!.map((q) => <li key={q.place}>{q.name || 'Player'} · {q.status}{q.status === 'offered' && q.claim_deadline ? ` until ${fmt(q.claim_deadline)}` : ''}{q.skip_reason ? ` (${q.skip_reason})` : ''}{q.coupon_serial ? ` · ${q.coupon_serial}` : ''}</li>)}</ol>}</div>}
                {secrets[x.id] && <div className="notice small" style={{ marginTop: 4 }}>Answer: {secrets[x.id]!.storefront}, Booth {secrets[x.id]!.booth}, {secrets[x.id]!.market}</div>}</td>
              <td><div className="row" style={{ gap: '.25rem' }}>
                {x.status === 'scheduled' && <button className="ghost" onClick={() => act(x, 'go_live')}>Go live</button>}
                {x.status === 'live' && <button className="ghost" onClick={() => act(x, 'pause')}>Pause</button>}
                {x.status === 'paused' && <button className="ghost" onClick={() => act(x, 'resume')}>Resume</button>}
                {!['completed', 'cancelled'].includes(x.status) && <>
                  <button className="ghost" onClick={() => act(x, 'extend', { p_minutes: 30 })}>+30 min</button>
                  {x.game_type === 'treasure_hunt' && <button className="ghost" onClick={() => act(x, 'redraw')}>Redraw booth</button>}
                  <button className="ghost" onClick={() => act(x, 'complete')}>End</button>
                  <button className="ghost" onClick={() => act(x, 'cancel')}>Cancel</button></>}
                {x.winner_user_id && x.game_type === 'treasure_hunt' && <button className="ghost" onClick={() => act(x, 'void_win')}>Void win</button>}
                {x.game_type === 'treasure_hunt' && <button className="ghost" onClick={() => reveal(x)}>Reveal answer</button>}
                {x.game_type === 'booth_bingo' && <><button className="ghost" onClick={() => showQueue(x)}>Finishers</button>
                  <button className="ghost" onClick={() => skipClaimer(x)}>Skip current claimer</button></>}
              </div></td>
            </tr>))}</tbody>
        </table></div>
      </div>

      <div className="split">
        <form className="main-col card stack" onSubmit={create}>
          <h3>Schedule a game</h3>
          <div className="form-grid">
            <label>Game<select value={g.type} onChange={(e) => setG({ ...g, type: e.target.value })}>
              <option value="treasure_hunt">Treasure Hunt</option><option value="booth_bingo">Booth Bingo</option>
              <option value="passport">Passport (coming soon)</option><option value="treasure_route_rally">Treasure Route Rally (Phase 2)</option></select></label>
            <label>Saturday<input type="date" value={g.date} onChange={(e) => setG({ ...g, date: e.target.value })} /></label>
            <label>Window opens<input type="datetime-local" value={g.start} onChange={(e) => setG({ ...g, start: e.target.value })} /></label>
            <label>Window closes<input type="datetime-local" value={g.end} onChange={(e) => setG({ ...g, end: e.target.value })} /></label>
          </div>
          <label>Prize from the prize bank (Stops Along the Way gifts)<select required value={g.prize} onChange={(e) => setG({ ...g, prize: e.target.value })}>
            <option value="">{giftChoices.length ? 'Choose a gift…' : 'No gifts in the bank: add some on the Prize bank tab'}</option>
            {giftChoices.map((c) => <option key={c.id} value={c.id}>{c.label} ({c.n} left)</option>)}</select></label>
          {g.type === 'booth_bingo' ? <div className="form-grid">
            <label>Market<select required value={g.market} onChange={(e) => setG({ ...g, market: e.target.value })}>
              <option value="">Choose…</option>
              {dir.markets.filter((m) => m.status === 'approved').map((m) => <option key={m.id} value={m.id}>{m.name} ({dir.storefronts.filter((s) => s.market_id === m.id).length} booths)</option>)}</select></label>
            <label>Winning pattern<select value={g.pattern} onChange={(e) => setG({ ...g, pattern: e.target.value })}>
              <option value="line">Any line</option><option value="four_corners">Four corners</option><option value="x">X (both diagonals)</option><option value="blackout">Blackout</option></select></label>
            <label>Minutes to claim<input type="number" min={1} max={120} value={g.claim} onChange={(e) => setG({ ...g, claim: Number(e.target.value) })} /></label>
            <p className="small muted" style={{ gridColumn: '1 / -1' }}>Card size follows the Market's booth count: 8+ booths → 3×3, 16+ → 4×4, 24+ → 5×5.</p>
          </div> :
          <label>Winning booth<select value={g.pick} onChange={(e) => setG({ ...g, pick: e.target.value })}>
            <option value="">Randomizer picks (recommended)</option>
            {dir.storefronts.map((s) => <option key={s.id} value={s.id}>{s.name}, Booth {s.booth_number} · {dir.markets.find((m) => m.id === s.market_id)?.name}</option>)}
          </select></label>}
          <label className="inline"><input type="checkbox" checked={g.loc} onChange={(e) => setG({ ...g, loc: e.target.checked })} /> Require shoppers to be at the Market (location check)</label>
          <button type="submit">Schedule</button>
        </form>

        <form className="side-col card stack" onSubmit={addHint}>
          <h3>Hints</h3>
          <label>Game<select required value={hint.game} onChange={(e) => setHint({ ...hint, game: e.target.value })}>
            <option value="">Choose…</option>{open.map((x) => <option key={x.id} value={x.id}>{x.game_date} · {x.game_type.replace(/_/g, ' ')}</option>)}</select></label>
          <label>Hint text<textarea required value={hint.text} onChange={(e) => setHint({ ...hint, text: e.target.value })} placeholder="Describe items or a vibe, never a city, Market or booth." /></label>
          <label>Release at (blank = now)<input type="datetime-local" value={hint.at} onChange={(e) => setHint({ ...hint, at: e.target.value })} /></label>
          <label>Vagueness check: which categories could this hint point to?
            <select multiple size={5} value={hint.cats.map(String)} onChange={(e) => checkMatch([...e.target.selectedOptions].map((o) => Number(o.value)))}>
              {dir.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          {matchCount != null && <Msg kind={matchCount < 5 ? 'warn' : 'info'} text={`Matches booths at ${matchCount} Market${matchCount === 1 ? '' : 's'}.${matchCount < 5 ? ' Too specific: it could send everyone to one place.' : ' Vague enough.'}`} />}
          <button type="submit">Save hint</button>
          <ul className="small">{hints.filter((h) => open.some((x) => x.id === h.game_id)).map((h) => (
            <li key={h.id}>{h.text} <span className="muted">({new Date(h.release_at) <= new Date() ? 'released' : `releases ${fmt(h.release_at)}`})</span>
              {new Date(h.release_at) > new Date() && <button type="button" className="ghost" onClick={() => releaseNow(h.id)}>Release now</button>}</li>))}</ul>
        </form>
      </div>
    </div>
  )
}

function MessagesAdmin() {
  const { dir } = useApp()
  const [f, setF] = useState({ audience: 'all_shoppers', detail: '', title: '', body: '', push: true, email: true })
  const [history, setHistory] = useState<MsgRow[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const { data } = await supabase.from('messages').select('*').order('created_at', { ascending: false }).limit(50); setHistory((data ?? []) as MsgRow[])
  }, [])
  useEffect(() => { void load() }, [load])
  const AUD: Record<string, string> = { all_shoppers: 'All shoppers who opted in', city: 'Shoppers in a home city', market_followers: 'Followers of one Market', market_owners: 'All Market owners', storefront_owners: 'All Storefront owners' }

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!confirm(`Send "${f.title}" to: ${AUD[f.audience]}${f.detail ? ` (${f.detail})` : ''}?`)) return
    const channels = [f.push && 'push', f.email && 'email'].filter(Boolean)
    const { data, error } = await supabase.rpc('admin_send_message', { p_audience: f.audience, p_title: f.title, p_body: f.body, p_detail: f.detail || null, p_channels: channels })
    if (error) { setMsg(null); setErr(errText(error)); return }
    setErr(null); setMsg(`Sent to ${data} people.`); setF({ ...f, title: '', body: '' }); await load()
  }
  return (
    <div className="split">
      <form className="main-col card stack" onSubmit={send}>
        <h2>Send a bulk message</h2>
        <label>Audience<select value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value, detail: '' })}>
          {Object.entries(AUD).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {f.audience === 'city' && <label>Home city<input required value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} /></label>}
        {f.audience === 'market_followers' && <label>Market<select required value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })}>
          <option value="">Choose…</option>{dir.markets.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
        <label>Title<input required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
        <label>Message<textarea required value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
        <div className="row">
          <label className="inline"><input type="checkbox" checked={f.push} onChange={(e) => setF({ ...f, push: e.target.checked })} /> Push</label>
          <label className="inline"><input type="checkbox" checked={f.email} onChange={(e) => setF({ ...f, email: e.target.checked })} /> Email</label>
          <label className="inline"><input type="checkbox" disabled /> Text (Phase 2)</label>
        </div>
        <p className="small muted">Only people who opted in receive messages, and every email includes an unsubscribe link. In the prototype, messages arrive in each person's Inbox.</p>
        <button type="submit" className="coral">Send</button>
        <Msg text={msg} /><Msg text={err} kind="error" />
      </form>
      <div className="side-col card">
        <h3>History</h3>
        {history.length === 0 && <p className="muted small">Nothing sent yet.</p>}
        {history.map((h) => <div key={h.id} style={{ marginBottom: '.75rem' }}><strong>{h.title}</strong><div className="small muted">{AUD[h.audience] ?? h.audience} · {h.recipient_count} people · {shortDate(h.sent_at)}</div></div>)}
      </div>
    </div>
  )
}

function MarketsAdmin() {
  const { dir } = useApp()
  const [wait, setWait] = useState<Wait[]>([])
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { supabase.from('market_waitlist').select('*').order('created_at', { ascending: false }).then(({ data }) => setWait((data ?? []) as Wait[])) }, [])
  async function setStatus(id: string, status: string) {
    const reason = status === 'suspended' ? prompt('Reason for suspending?') ?? '' : ''
    const { error } = await supabase.rpc('admin_set_market_status', { p_market_id: id, p_status: status, p_reason: reason || null })
    if (error) setErr(errText(error)); else await dir.reload()
  }
  const order = { pending: 0, unclaimed: 1, approved: 2, suspended: 3 }
  return (
    <div className="stack">
      <Msg text={err} kind="error" />
      <div className="card table-wrap"><table>
        <thead><tr><th>Market</th><th>City</th><th>Status</th><th>Vendor sales</th><th></th></tr></thead>
        <tbody>{[...dir.markets].sort((a, b) => order[a.status] - order[b.status]).map((m) => (
          <tr key={m.id}><td><Link to={`/market/${m.id}`}>{m.name}</Link></td><td>{m.city}, {m.state}</td>
            <td><span className={`pill ${m.status === 'pending' ? 'coral' : 'grey'}`}>{m.status}</span></td><td>{m.allow_vendor_sales ? 'Allowed' : 'Off'}</td>
            <td className="row" style={{ gap: '.25rem' }}>
              {m.status !== 'approved' && m.status !== 'unclaimed' && <button className="ghost" onClick={() => setStatus(m.id, 'approved')}>Approve</button>}
              {m.status !== 'suspended' && <button className="ghost" onClick={() => setStatus(m.id, 'suspended')}>Suspend</button>}
            </td></tr>))}</tbody>
      </table></div>
      <div className="card"><h3>Waitlist (outside the pilot area)</h3>
        {wait.length === 0 ? <p className="small muted">No one yet.</p> : <ul>{wait.map((w) => <li key={w.id}>{w.market_name}, {w.city} {w.state} · {w.email}</li>)}</ul>}</div>
    </div>
  )
}

function StopsAdmin() {
  const { dir } = useApp()
  const [f, setF] = useState({ name: '', kind: 'coffee', street: '', city: '', state: '', lat: '', lng: '', phone: '', donation_plan: 'monthly' })
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [signing, setSigning] = useState<string | null>(null)
  const blankAg = { name: '', title: '', email: '', phone: '', value: '$10 gift certificate', count: 1, period: 'monthly', months: 12, terms: '', digital: true, guarantee: false, authorized: false }
  const [ag, setAg] = useState(blankAg)
  async function add(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('stops').insert({ ...f, lat: Number(f.lat), lng: Number(f.lng) })
    if (error) setErr(errText(error)); else { setF({ ...f, name: '', street: '', lat: '', lng: '' }); await dir.reload() }
  }
  async function pause(id: string) { await supabase.from('stops').update({ active: false }).eq('id', id); await dir.reload() }
  async function sign(e: FormEvent) {
    e.preventDefault(); setErr(null)
    const { error } = await supabase.rpc('admin_record_stop_agreement', { p_stop_id: signing, p_version: STOP_AGREEMENT_VERSION,
      p_signer_name: ag.name, p_signer_title: ag.title || null, p_signer_email: ag.email || null, p_signer_phone: ag.phone || null,
      p_authorized: ag.authorized, p_guarantee: ag.guarantee, p_digital_ok: ag.digital, p_value: ag.value, p_count: ag.count,
      p_period: ag.period, p_honor_months: ag.months, p_terms: ag.terms || null })
    if (error) setErr(errText(error)); else { setMsg('Agreement recorded.'); setSigning(null); setAg(blankAg); await dir.reload() }
  }
  const stop = dir.stops.find((s) => s.id === signing)
  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      <div className="split">
        <div className="main-col card table-wrap"><table>
          <thead><tr><th>Stop</th><th>City</th><th>Gift and agreement</th><th></th></tr></thead>
          <tbody>{dir.stops.map((s) => <tr key={s.id}><td>{s.name}<div className="small muted">{s.kind}</div></td><td>{s.city}, {s.state}</td>
            <td className="small">{s.agreement_signed_at ? <>
              <span className="pill">Signed {shortDate(s.agreement_signed_at)}</span>
              <div>{s.certificate_value} · {s.donation_plan} · honored {s.honor_months} months</div>
              <div>{s.digital_ok ? 'Digital gifts allowed' : <strong>Paper only: no digital permission</strong>}</div></>
              : <span className="pill grey">No agreement on file</span>}</td>
            <td><div className="row" style={{ gap: '.25rem' }}>
              <button className="ghost" onClick={() => { setSigning(s.id); setMsg(null) }}>{s.agreement_signed_at ? 'Re-sign' : 'Record agreement'}</button>
              <button className="ghost" onClick={() => pause(s.id)}>Pause listing</button></div></td></tr>)}</tbody>
        </table></div>
        <form className="side-col card stack" onSubmit={add}>
          <h3>Add a Stop</h3>
          {(['name', 'street', 'city', 'state', 'phone', 'lat', 'lng'] as const).map((k) => <label key={k}>{k[0].toUpperCase() + k.slice(1)}<input required={['name', 'lat', 'lng'].includes(k)} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}
          <label>Type<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option>coffee</option><option>restaurant</option><option>bakery</option></select></label>
          <label>Donation<select value={f.donation_plan} onChange={(e) => setF({ ...f, donation_plan: e.target.value })}><option value="monthly">Monthly: one $10 certificate</option><option value="quarterly">Quarterly: two $15 certificates</option></select></label>
          <button type="submit">Add Stop</button>
        </form>
      </div>
      {stop && (
        <form className="card stack" onSubmit={sign} style={{ borderColor: 'var(--coral)' }}>
          <h3 style={{ margin: 0 }}>Gift agreement: {stop.name}</h3>
          <p className="small" style={{ margin: 0 }}>Hand the device to the owner or manager. They read the <Link to="/legal/stops-agreement" target="_blank">Stops Along the Way Gift Sponsor Agreement</Link> (version {STOP_AGREEMENT_VERSION}) and fill this in.</p>
          <div className="form-grid">
            <label>Certificate value<input required value={ag.value} onChange={(e) => setAg({ ...ag, value: e.target.value })} /></label>
            <label>How many<input type="number" min={1} value={ag.count} onChange={(e) => setAg({ ...ag, count: Number(e.target.value) })} /></label>
            <label>Every<select value={ag.period} onChange={(e) => setAg({ ...ag, period: e.target.value })}><option value="monthly">Month</option><option value="quarterly">Quarter</option></select></label>
            <label>Honored for (months, 12 or more)<input type="number" min={12} value={ag.months} onChange={(e) => setAg({ ...ag, months: Number(e.target.value) })} /></label>
          </div>
          <label>Limits on the certificate (optional)<input value={ag.terms} onChange={(e) => setAg({ ...ag, terms: e.target.value })} placeholder="e.g. Dine-in only, one per visit" /></label>
          <label className="inline"><input type="checkbox" checked={ag.guarantee} onChange={(e) => setAg({ ...ag, guarantee: e.target.checked })} /> We guarantee to honor every certificate we donate for its full value for the months above (Section 2).</label>
          <label className="inline"><input type="checkbox" checked={ag.digital} onChange={(e) => setAg({ ...ag, digital: e.target.checked })} /> Treasure Route may issue our certificates as digital certificates in winners' Wallets, and we will accept them (Section 3).</label>
          <div className="form-grid">
            <label>Signer's full name<input required value={ag.name} onChange={(e) => setAg({ ...ag, name: e.target.value })} /></label>
            <label>Title<input value={ag.title} onChange={(e) => setAg({ ...ag, title: e.target.value })} placeholder="Owner, Manager…" /></label>
            <label>Email<input type="email" value={ag.email} onChange={(e) => setAg({ ...ag, email: e.target.value })} /></label>
            <label>Phone<input value={ag.phone} onChange={(e) => setAg({ ...ag, phone: e.target.value })} /></label>
          </div>
          <label className="inline"><input type="checkbox" checked={ag.authorized} onChange={(e) => setAg({ ...ag, authorized: e.target.checked })} /> I am authorized to sign for {stop.name}, and typing my name here is my signature.</label>
          <div className="row"><button type="submit" disabled={!ag.guarantee || !ag.authorized || !ag.name}>Sign agreement</button><button type="button" className="ghost" onClick={() => setSigning(null)}>Cancel</button></div>
        </form>
      )}
    </div>
  )
}

function ReviewsAdmin() {
  const { dir } = useApp()
  const [rows, setRows] = useState<Review[]>([])
  const load = useCallback(async () => { const { data } = await supabase.from('reviews').select('*').order('updated_at', { ascending: false }).limit(100); setRows((data ?? []) as Review[]) }, [])
  useEffect(() => { void load() }, [load])
  async function hide(id: string) { const r = prompt('Reason for hiding this review?'); if (r === null) return; await supabase.rpc('admin_hide_review', { p_review_id: id, p_reason: r }); await load() }
  const name = (r: Review) => r.market_id ? dir.markets.find((m) => m.id === r.market_id)?.name : dir.storefronts.find((s) => s.id === r.storefront_id)?.name
  return (
    <div className="card table-wrap"><table>
      <thead><tr><th>For</th><th>Stars</th><th>Date</th><th></th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id}><td>{name(r)}</td><td>{'★'.repeat(r.stars)}</td><td>{shortDate(r.updated_at)}</td>
        <td>{r.hidden ? <span className="pill grey">Hidden</span> : <button className="ghost" onClick={() => hide(r.id)}>Hide</button>}</td></tr>)}</tbody>
    </table></div>
  )
}

function LogAdmin() {
  const [rows, setRows] = useState<LogRow[]>([])
  useEffect(() => { supabase.from('admin_log').select('*').order('created_at', { ascending: false }).limit(200).then(({ data }) => setRows((data ?? []) as LogRow[])) }, [])
  return (
    <div className="card table-wrap"><table>
      <thead><tr><th>When</th><th>Action</th><th>Reason</th><th>Details</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id}><td className="small">{new Date(r.created_at).toLocaleString()}</td><td>{r.action}</td><td>{r.reason}</td><td className="small serial">{JSON.stringify(r.details)}</td></tr>)}</tbody>
    </table></div>
  )
}

function PrizeBankAdmin() {
  const { dir } = useApp()
  const [rows, setRows] = useState<Gift[]>([])
  const [games, setGames] = useState<Game[]>([])
  const [f, setF] = useState({ stop: '', title: '', qty: 1, notes: '' })
  const [show, setShow] = useState<'open' | 'all'>('open')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.from('prize_bank').select('*').order('added_at', { ascending: false }).limit(500),
      supabase.from('games').select('*').order('game_date', { ascending: false }).limit(100),
    ])
    setRows((a.data ?? []) as Gift[]); setGames((b.data ?? []) as Game[])
  }, [])
  useEffect(() => { void load() }, [load])
  const eligible = dir.stops.filter((s) => s.agreement_signed_at && s.digital_ok)
  const notReady = dir.stops.filter((s) => !(s.agreement_signed_at && s.digital_ok))
  const stopName = (id: string) => dir.stops.find((s) => s.id === id)?.name ?? 'Stop'
  const gameLabel = (id: string | null) => { const g = games.find((x) => x.id === id); return g ? `${g.game_date} · ${g.game_type.replace(/_/g, ' ')}` : '' }
  async function add(e: FormEvent) {
    e.preventDefault(); setErr(null)
    const { error } = await supabase.rpc('admin_add_gifts', { p_stop_id: f.stop, p_title: f.title || null, p_quantity: f.qty, p_notes: f.notes || null })
    if (error) setErr(errText(error)); else { setMsg(`Added ${f.qty} gift${f.qty === 1 ? '' : 's'} to the bank.`); setF({ ...f, title: '', qty: 1, notes: '' }); await load() }
  }
  async function withdraw(id: string) {
    const r = prompt('Why is this gift being withdrawn? (saved to the log)'); if (r === null) return
    const { error } = await supabase.rpc('admin_withdraw_gift', { p_gift_id: id, p_reason: r || null })
    if (error) setErr(errText(error)); else await load()
  }
  const count = (st: Gift['status']) => rows.filter((x) => x.status === st).length
  const list = show === 'open' ? rows.filter((x) => x.status === 'available' || x.status === 'reserved') : rows
  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      <div className="card"><div className="row" style={{ gap: '1.5rem', flexWrap: 'wrap' }}>
        {([['Available', 'available'], ['Assigned to a game', 'reserved'], ['Awarded', 'awarded'], ['Withdrawn', 'withdrawn']] as const).map(([l, k]) =>
          <div key={k}><div style={{ fontSize: '1.6rem', fontWeight: 700 }}>{count(k)}</div><div className="small muted">{l}</div></div>)}
      </div></div>
      <div className="split">
        <div className="main-col card stack">
          <div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Gifts</h3>
            <select value={show} onChange={(e) => setShow(e.target.value as 'open' | 'all')} aria-label="Show"><option value="open">Available and assigned</option><option value="all">All, including awarded</option></select></div>
          <div className="table-wrap"><table>
            <thead><tr><th>Gift</th><th>Stop</th><th>Status</th><th>Game / winner serial</th><th></th></tr></thead>
            <tbody>{list.map((x) => <tr key={x.id}><td>{x.title}{x.notes && <div className="small muted">{x.notes}</div>}</td><td className="small">{stopName(x.stop_id)}</td>
              <td><span className={`pill ${x.status === 'available' ? '' : x.status === 'reserved' ? 'coral' : 'grey'}`}>{x.status === 'reserved' ? 'assigned' : x.status}</span></td>
              <td className="small">{gameLabel(x.game_id)}{x.coupon_serial && <div className="serial">{x.coupon_serial}</div>}</td>
              <td>{x.status === 'available' && <button className="ghost" onClick={() => withdraw(x.id)}>Withdraw</button>}</td></tr>)}</tbody>
          </table></div>
          {list.length === 0 && <p className="muted">No gifts yet.</p>}
        </div>
        <form className="side-col card stack" onSubmit={add}>
          <h3 style={{ margin: 0 }}>Add pre-authorized gifts</h3>
          <p className="small muted" style={{ margin: 0 }}>Only Stops with a signed gift agreement that allows digital gifts can add to the bank.</p>
          <label>Stop<select required value={f.stop} onChange={(e) => { const st = dir.stops.find((s) => s.id === e.target.value); setF({ ...f, stop: e.target.value, title: st ? `${st.certificate_value ?? 'Gift certificate'} from ${st.name}` : '' }) }}>
            <option value="">Choose…</option>{eligible.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.city})</option>)}</select></label>
          <label>Gift title<input required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="$20 gift certificate from …" /></label>
          <label>How many<input type="number" min={1} max={50} value={f.qty} onChange={(e) => setF({ ...f, qty: Number(e.target.value) })} /></label>
          <label>Notes (optional)<input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. January pledge" /></label>
          <button type="submit" disabled={!f.stop}>Add to bank</button>
          {notReady.length > 0 && <p className="small muted" style={{ margin: 0 }}>Not ready yet: {notReady.map((s) => s.name).join(', ')}. Record their gift agreement (with digital permission) on the Stops tab.</p>}
        </form>
      </div>
    </div>
  )
}

function TeamAdmin() {
  const [admins, setAdmins] = useState<{ email: string; name: string }[]>([])
  const [email, setEmail] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => { const { data } = await supabase.rpc('admin_list_admins'); setAdmins((data ?? []) as { email: string; name: string }[]) }, [])
  useEffect(() => { void load() }, [load])
  async function set(e: string, make: boolean) {
    setErr(null); setMsg(null)
    if (!make && !confirm(`Remove admin access for ${e}?`)) return
    const { error } = await supabase.rpc('admin_set_admin', { p_email: e, p_make_admin: make })
    if (error) setErr(errText(error)); else { setMsg(make ? `${e} is now an admin.` : `${e} is no longer an admin.`); setEmail(''); await load() }
  }
  return (
    <div className="split">
      <div className="main-col card stack">
        <h3 style={{ margin: 0 }}>Admins</h3>
        <Msg text={msg} /><Msg text={err} kind="error" />
        <div className="table-wrap"><table><thead><tr><th>Email</th><th>Name</th><th></th></tr></thead>
          <tbody>{admins.map((a) => <tr key={a.email}><td>{a.email}</td><td>{a.name}</td><td><button className="ghost" onClick={() => set(a.email, false)}>Remove</button></td></tr>)}</tbody></table></div>
      </div>
      <form className="side-col card stack" onSubmit={(e) => { e.preventDefault(); void set(email, true) }}>
        <h3 style={{ margin: 0 }}>Add an admin</h3>
        <p className="small muted" style={{ margin: 0 }}>They need a Treasure Route account first: have them sign up on the Account page, then enter their email here.</p>
        <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <button type="submit">Make admin</button>
        <p className="small muted" style={{ margin: 0 }}>Every grant and removal is saved to the Activity log.</p>
      </form>
    </div>
  )
}

// Ad prices in cents: 7 days; 30 days = 25% off the weekly rate; 90 days = 40% off.
export const AD_PRICES: Record<'storefront' | 'stop' | 'market', Record<'week' | 'month' | 'season', number>> = {
  storefront: { week: 1000, month: 3200, season: 7500 },
  stop: { week: 1500, month: 4800, season: 11500 },
  market: { week: 2500, month: 8000, season: 19000 },
}
const AD_DAYS = { week: 7, month: 30, season: 90 } as const

function AdsAdmin() {
  const { dir, session } = useApp()
  const [uploading, setUploading] = useState(false)
  const [ads, setAds] = useState<Ad[]>([])
  const [stats, setStats] = useState<Record<string, { views: number; clicks: number; route_adds: number }>>({})
  const today = new Date().toISOString().slice(0, 10)
  const blank = { type: 'storefront' as 'storefront' | 'stop' | 'market' | 'house', owner: '', headline: '', body: '', image: '', link: '', radius: 50, plan: 'week' as 'week' | 'month' | 'season', start: today, price: AD_PRICES.storefront.week / 100, paid: false }
  const [f, setF] = useState(blank)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([supabase.from('ads').select('*').order('created_at', { ascending: false }), supabase.from('ad_stats').select('*')])
    setAds((a.data ?? []) as Ad[])
    const t: Record<string, { views: number; clicks: number; route_adds: number }> = {}
    for (const r of (b.data ?? []) as { ad_id: string; views: number; clicks: number; route_adds: number }[]) {
      const x = t[r.ad_id] ?? (t[r.ad_id] = { views: 0, clicks: 0, route_adds: 0 }); x.views += r.views; x.clicks += r.clicks; x.route_adds += r.route_adds
    }
    setStats(t)
  }, [])
  useEffect(() => { void load() }, [load])

  const owners = f.type === 'storefront' ? dir.storefronts.map((x) => ({ id: x.id, label: `${x.name}, Booth ${x.booth_number} · ${dir.markets.find((m) => m.id === x.market_id)?.name ?? ''}` }))
    : f.type === 'stop' ? dir.stops.map((x) => ({ id: x.id, label: `${x.name} · ${x.city}` }))
    : f.type === 'market' ? dir.markets.map((x) => ({ id: x.id, label: `${x.name} · ${x.city}` })) : []
  const setPlan = (type: typeof f.type, plan: typeof f.plan) => setF({ ...f, type, plan, owner: type === f.type ? f.owner : '', price: type === 'house' ? 0 : AD_PRICES[type][plan] / 100 })
  const endOf = (start: string, plan: typeof f.plan) => { const d = new Date(start + 'T12:00'); d.setDate(d.getDate() + AD_DAYS[plan] - 1); return d.toISOString().slice(0, 10) }

  async function create(e: FormEvent) {
    e.preventDefault(); setErr(null); setMsg(null)
    const sf = dir.storefronts.find((x) => x.id === f.owner), st = dir.stops.find((x) => x.id === f.owner), mk = dir.markets.find((x) => x.id === (f.type === 'storefront' ? sf?.market_id : f.owner))
    const spot = st ?? mk
    const link = f.link || (f.type === 'storefront' ? `/storefront/${f.owner}` : f.type === 'market' ? `/market/${f.owner}` : f.type === 'stop' ? '/' : '')
    const { error } = await supabase.from('ads').insert({
      owner_type: f.type, storefront_id: f.type === 'storefront' ? f.owner : null, market_id: f.type === 'storefront' ? sf?.market_id ?? null : f.type === 'market' ? f.owner : null,
      stop_id: f.type === 'stop' ? f.owner : null, headline: f.headline, body: f.body || null, image_url: f.image || null, link: link || null,
      area_lat: f.type === 'house' ? null : spot?.lat ?? null, area_lng: f.type === 'house' ? null : spot?.lng ?? null, radius_mi: f.type === 'house' ? 500 : f.radius,
      starts_on: f.start, ends_on: f.type === 'house' ? endOf(f.start, 'season') : endOf(f.start, f.plan), plan: f.type === 'house' ? 'house' : f.plan,
      price_cents: Math.round(f.price * 100), paid: f.paid, status: 'pending',
    })
    if (error) setErr(errText(error)); else { setMsg('Ad saved as pending. Approve it in the list when it is ready to run.'); setF(blank); await load() }
  }
  async function update(a: Ad, patch: Partial<Ad>, note?: string) {
    const { error } = await supabase.from('ads').update(patch).eq('id', a.id)
    if (error) setErr(errText(error)); else { setMsg(note ?? 'Updated.'); await load() }
  }
  const live = (a: Ad) => a.status === 'approved' && (a.paid || a.owner_type === 'house') && today >= a.starts_on && today <= a.ends_on
  const money = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`
  const revenue = ads.filter((a) => a.paid).reduce((s2, a) => s2 + a.price_cents, 0)

  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      <div className="card"><div className="row" style={{ gap: '1.5rem', flexWrap: 'wrap' }}>
        {[['Live now', ads.filter(live).length], ['Waiting for approval', ads.filter((a) => a.status === 'pending').length], ['Approved but unpaid', ads.filter((a) => a.status === 'approved' && !a.paid && a.owner_type !== 'house').length], ['Paid ad revenue', money(revenue)]].map(([l, v]) =>
          <div key={String(l)}><div style={{ fontSize: '1.6rem', fontWeight: 700 }}>{v}</div><div className="small muted">{l}</div></div>)}
      </div></div>
      <div className="split">
        <div className="main-col card table-wrap"><table>
          <thead><tr><th>Ad</th><th>Plan and dates</th><th>Status</th><th>Results</th><th></th></tr></thead>
          <tbody>{ads.map((a) => { const s2 = stats[a.id]; return (
            <tr key={a.id}>
              <td>{a.image_url && <img src={a.image_url} alt="" style={{ width: 56, height: 44, objectFit: 'cover', borderRadius: 6, float: 'left', marginRight: 8 }} />}<strong>{a.headline}</strong><div className="small muted">{a.owner_type}{a.radius_mi < 500 ? ` · ${a.radius_mi} mi around its location` : ''}</div></td>
              <td className="small">{a.plan}{a.price_cents ? ` · ${money(a.price_cents)}` : ''}<div>{shortDate(a.starts_on + 'T12:00')} – {shortDate(a.ends_on + 'T12:00')}</div></td>
              <td><span className={`pill ${live(a) ? 'coral' : 'grey'}`}>{live(a) ? 'live' : a.status}</span>{a.owner_type !== 'house' && <div className="small">{a.paid ? 'Paid' : 'Not paid'}</div>}{a.owner_type !== 'house' && !a.paid && <div className="small muted" title="Matches Client reference ID on the Stripe payment">Ref {a.id.slice(0, 8)}</div>}</td>
              <td className="small">{s2 ? `${s2.views} views · ${s2.clicks} clicks · ${s2.route_adds} route adds` : 'No views yet'}</td>
              <td><div className="row" style={{ gap: '.25rem' }}>
                {a.status !== 'approved' && <button className="ghost" onClick={() => update(a, { status: 'approved' }, 'Approved.')}>Approve</button>}
                {a.status === 'approved' && <button className="ghost" onClick={() => update(a, { status: 'paused' }, 'Paused.')}>Pause</button>}
                {a.status === 'pending' && <button className="ghost" onClick={() => { const r = prompt('Reason for rejecting (shared with the advertiser)?'); if (r !== null) void update(a, { status: 'rejected', review_note: r }, 'Rejected.') }}>Reject</button>}
                {a.owner_type !== 'house' && !a.paid && <button className="ghost" onClick={() => update(a, { paid: true }, 'Marked paid.')}>Mark paid</button>}
              </div></td>
            </tr>) })}</tbody>
        </table></div>
        <form className="side-col card stack" onSubmit={create}>
          <h3 style={{ margin: 0 }}>New ad</h3>
          <label>Advertiser type<select value={f.type} onChange={(e) => setPlan(e.target.value as typeof f.type, f.plan)}>
            <option value="storefront">Storefront (booth)</option><option value="stop">Stop Along the Way</option><option value="market">Market</option><option value="house">Treasure Route (house ad)</option></select></label>
          {f.type !== 'house' && <label>Advertiser<select required value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })}><option value="">Choose…</option>{owners.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>}
          <label>Headline (60 max)<input required maxLength={60} value={f.headline} onChange={(e) => setF({ ...f, headline: e.target.value })} /></label>
          <label>Text (140 max)<input maxLength={140} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
          <label>Thumbnail photo<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={async (e) => {
            const file = e.target.files?.[0]; if (!file || !session) return
            setUploading(true); setErr(null)
            try { const url = await uploadAdImage(file, session.user.id); setF((x) => ({ ...x, image: url })) } catch (er) { setErr(errText(er)) } finally { setUploading(false) }
          }} /></label>
          {f.image && <img src={f.image} alt="Thumbnail preview" style={{ width: 120, height: 90, objectFit: 'cover', borderRadius: 8 }} />}
          {uploading && <p className="small muted" style={{ margin: 0 }}>Uploading…</p>}
          <label>Link (blank = their Treasure Route page)<input value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></label>
          {f.type !== 'house' && <>
            <div className="form-grid">
              <label>Length<select value={f.plan} onChange={(e) => setPlan(f.type, e.target.value as typeof f.plan)}><option value="week">7 days</option><option value="month">30 days (25% off)</option><option value="season">90 days (40% off)</option></select></label>
              <label>Show within<select value={f.radius} onChange={(e) => setF({ ...f, radius: Number(e.target.value) })}>{[25, 50, 100, 200].map((r) => <option key={r} value={r}>{r} miles</option>)}</select></label>
              <label>Starts<input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
              <label>Price ($)<input type="number" min={0} step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: Number(e.target.value) })} /></label>
            </div>
            <p className="small muted" style={{ margin: 0 }}>Runs {shortDate(f.start + 'T12:00')} to {shortDate(endOf(f.start, f.plan) + 'T12:00')}. Starting price filled in; change it for discounts.</p>
            <label className="inline"><input type="checkbox" checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} /> Paid</label>
          </>}
          <button type="submit">Save as pending</button>
          <p className="small muted" style={{ margin: 0 }}>Ads show only when approved, paid (house ads excepted) and inside their dates. Every slide is labeled Sponsored.</p>
        </form>
      </div>
    </div>
  )
}
