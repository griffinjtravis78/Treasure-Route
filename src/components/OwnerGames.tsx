import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { PATTERN_TEXT } from '../pages/Bingo'
import { errText, supabase, type Game } from '../lib/supabase'
import { Msg } from './ui'

const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
const STATUS: Record<string, string> = { scheduled: 'Scheduled', live: 'Live now', paused: 'Paused', completed: 'Ended', cancelled: 'Cancelled' }
const dayAhead = (n: number) => { const d = new Date(Date.now() + n * 864e5); return d.toISOString().slice(0, 10) }

/** A Market owner's Booth Bingo: schedule games, then start, pause and end them on the day. */
export default function OwnerGames({ marketId, activeBooths }: { marketId: string; activeBooths: number }) {
  const [games, setGames] = useState<Game[]>([])
  const [f, setF] = useState({ date: dayAhead(7), start: '10:00', end: '14:00', pattern: 'line', claim: 15, loc: true, note: '' })
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('games').select('*').eq('market_id', marketId).eq('game_type', 'booth_bingo')
      .order('window_start', { ascending: false }).limit(20)
    setGames((data ?? []) as typeof games)
  }, [marketId])
  useEffect(() => { void load() }, [load])

  async function schedule(e: FormEvent) {
    e.preventDefault(); setErr(null); setMsg(null)
    const start = new Date(`${f.date}T${f.start}`), end = new Date(`${f.date}T${f.end}`)
    const { error } = await supabase.rpc('owner_schedule_bingo', { p_market_id: marketId, p_start: start.toISOString(), p_end: end.toISOString(),
      p_pattern: f.pattern, p_claim_minutes: f.claim, p_require_location: f.loc, p_note: f.note || null })
    if (error) { setErr(errText(error)); return }
    setMsg('Booth Bingo scheduled. Treasure Route will assign a prize from a local Stop, usually within 2 business days, and it will show here.')
    setF({ ...f, note: '' }); await load()
  }
  async function act(g: Game, action: string) {
    const ask: Record<string, string> = { end: 'End this game now? Players can no longer finish.', cancel: 'Cancel this game? Its prize goes back to Treasure Route.' }
    if (ask[action] && !confirm(ask[action])) return
    setErr(null); setMsg(null)
    const { error } = await supabase.rpc('owner_bingo_action', { p_game_id: g.id, p_action: action })
    if (error) setErr(errText(error)); else { setMsg(action === 'go_live' ? 'The game is live. Shoppers can open their cards now.' : 'Done.'); await load() }
  }

  const upcoming = games.filter((g) => ['scheduled', 'live', 'paused'].includes(g.status))
  const past = games.filter((g) => !['scheduled', 'live', 'paused'].includes(g.status)).slice(0, 8)

  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>Booth Bingo sends players down every aisle: each gets a card of your booths and scans their QR signs to mark squares. Treasure Route supplies the prize from a local Stop Along the Way.</p>
      {activeBooths < 8 && <Msg kind="warn" text={`Booth Bingo needs at least 8 active Storefronts. You have ${activeBooths}. Give your vendors permission codes to add more.`} />}
      <Msg text={msg} /><Msg text={err} kind="error" />

      <h3 style={{ margin: 0 }}>Your games</h3>
      {upcoming.length === 0 ? <p className="small muted" style={{ margin: 0 }}>No games scheduled.</p> : (
        <div className="table-wrap"><table>
          <thead><tr><th>When</th><th>Pattern</th><th>Prize</th><th>Status</th><th></th></tr></thead>
          <tbody>{upcoming.map((g) => (
            <tr key={g.id}>
              <td>{fmt(g.window_start)}<br /><span className="small muted">to {fmt(g.window_end)}</span></td>
              <td className="small">{PATTERN_TEXT[g.pattern] ?? g.pattern}</td>
              <td className="small">{g.prize_gift_id ? g.prize_title : <span className="muted">Waiting for Treasure Route</span>}</td>
              <td><span className={`pill ${g.status === 'live' ? 'coral' : 'grey'}`}>{STATUS[g.status]}</span></td>
              <td><div className="row" style={{ gap: '.3rem' }}>
                {g.status === 'scheduled' && <button onClick={() => act(g, 'go_live')} disabled={!g.prize_gift_id} title={g.prize_gift_id ? '' : 'A prize must be assigned first'}>Start</button>}
                {g.status === 'scheduled' && <button className="ghost" onClick={() => act(g, 'cancel')}>Cancel</button>}
                {g.status === 'live' && <button className="secondary" onClick={() => act(g, 'pause')}>Pause</button>}
                {g.status === 'paused' && <button onClick={() => act(g, 'resume')}>Resume</button>}
                {['live', 'paused'].includes(g.status) && <button className="ghost" onClick={() => act(g, 'end')}>End</button>}
                <Link className="btn secondary" to={`/bingo/${g.id}`}>View</Link>
              </div></td>
            </tr>))}</tbody>
        </table></div>
      )}
      <p className="small muted" style={{ margin: 0 }}>On game day, press <strong>Start</strong> any time from 30 minutes before the start time. Players' cards fill in as they scan.</p>

      <form className="card stack" onSubmit={schedule}>
        <h3 style={{ margin: 0 }}>Schedule a Booth Bingo game</h3>
        <div className="form-grid">
          <label>Date<input type="date" required min={dayAhead(2)} max={dayAhead(90)} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label>Starts<input type="time" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
          <label>Ends<input type="time" required value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
          <label>Winning pattern
            <select value={f.pattern} onChange={(e) => setF({ ...f, pattern: e.target.value })}>
              {Object.entries(PATTERN_TEXT).map(([k, v]) => <option key={k} value={k}>{v[0].toUpperCase() + v.slice(1)}</option>)}
            </select></label>
          <label>Minutes the winner has to claim<input type="number" min={5} max={60} value={f.claim} onChange={(e) => setF({ ...f, claim: Number(e.target.value) })} /></label>
        </div>
        <label className="inline"><input type="checkbox" checked={f.loc} onChange={(e) => setF({ ...f, loc: e.target.checked })} /> Players must be at the Market to mark squares (recommended)</label>
        <label>Note to Treasure Route (optional)<input maxLength={300} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Tie-in with our anniversary sale" /></label>
        <p className="small muted" style={{ margin: 0 }}>Schedule at least 2 days ahead and up to 90 days out. Games follow the <Link to="/legal/rules">Official Game Rules</Link>: you, your staff and your vendors cannot win your own Market's game.</p>
        <button type="submit" disabled={activeBooths < 8}>Schedule game</button>
      </form>

      {past.length > 0 && <>
        <h3 style={{ margin: 0 }}>Past games</h3>
        <ul className="small" style={{ margin: 0 }}>{past.map((g) => <li key={g.id}>{fmt(g.window_start)}: {STATUS[g.status]}{g.prize_gift_id ? ` · ${g.prize_title}` : ''}</li>)}</ul>
      </>}
    </div>
  )
}
