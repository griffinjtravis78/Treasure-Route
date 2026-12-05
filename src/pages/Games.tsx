import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, type Game } from '../lib/supabase'
import { useApp } from '../lib/state'

type Hint = { id: string; game_id: string; release_at: string; text: string }

const SCHEDULE = [
  ['Week 1', 'Treasure Hunt', 'One booth’s QR code is secretly the winner. Watch for three hints Thursday, Friday and Saturday. First signed-up shopper to scan it wins.'],
  ['Week 2', 'Treasure Route Rally', 'Coming in Phase 2: collect item categories like a board game. Until then, Week 2 repeats the Treasure Hunt.'],
  ['Week 3', 'Booth Bingo', 'Get a card of booths at a Market. Scan each booth’s QR code to mark it. First to finish wins and has 15 minutes to claim the prize in the app; if not, it goes to the next finisher.'],
  ['Week 4', 'Passport', 'Coming soon: visit 3 or more Markets in one Saturday to enter the drawing.'],
]

export default function Games() {
  const { dir } = useApp()
  const [games, setGames] = useState<Game[]>([])
  const [hints, setHints] = useState<Hint[]>([])

  useEffect(() => {
    supabase.from('games').select('*').order('game_date', { ascending: false }).limit(10).then(({ data }) => setGames((data ?? []) as Game[]))
    supabase.from('game_hints').select('*').order('release_at').then(({ data }) => setHints((data ?? []) as Hint[]))
  }, [])

  const live = games.find((g) => g.game_type === 'treasure_hunt' && (g.status === 'live' || g.status === 'paused'))
  const bingo = games.filter((g) => g.game_type === 'booth_bingo' && (g.status === 'live' || g.status === 'paused' || g.status === 'scheduled'))
  const recent = games.filter((g) => g.winner_found_at && g.game_type === 'treasure_hunt').slice(0, 5)
  const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')

  return (
    <div className="stack">
      <h1>Saturday games</h1>
      {bingo.map((b) => {
        const m = dir.markets.find((x) => x.id === b.market_id)
        return (
          <div key={b.id} className="card" style={{ borderColor: 'var(--coral)' }}>
            <span className={`pill ${b.status === 'live' ? 'coral' : 'grey'}`}>{b.status === 'live' ? 'Live now' : b.status}</span>
            <h2 style={{ marginTop: '.5rem' }}>Booth Bingo at {m?.name ?? 'a Market'}</h2>
            <p><strong>Prize:</strong> {b.prize_title}</p>
            <p className="small muted">Window: {fmt(b.window_start)} to {fmt(b.window_end)}</p>
            <Link className="btn" to={`/bingo/${b.id}`}>Open my Bingo card</Link>
          </div>
        )
      })}
      {live ? (
        <div className="card" style={{ borderColor: 'var(--coral)' }}>
          <span className={`pill ${live.status === 'paused' ? 'grey' : 'coral'}`}>{live.status === 'paused' ? 'Paused' : 'Live now'}</span>
          <h2 style={{ marginTop: '.5rem' }}>Treasure Hunt</h2>
          <p><strong>Prize:</strong> {live.prize_title}</p>
          <p className="small muted">Window: {fmt(live.window_start)} to {fmt(live.window_end)}</p>
          <h3>Hints so far</h3>
          <ol>{hints.filter((h) => h.game_id === live.id).map((h) => <li key={h.id}>{h.text}</li>)}</ol>
          <p className="small">Scan the QR code posted at any booth. You need a free account, and winners must be 18 or older.</p>
        </div>
      ) : bingo.length === 0 && <div className="card"><h2>No game is running right now</h2><p className="muted">Games run on Saturdays. Turn on Treasure Route alerts in Account to hear when the next one starts.</p></div>}

      <div className="card">
        <h2>Monthly rotation</h2>
        <div className="table-wrap"><table><tbody>
          {SCHEDULE.map(([w, n, d]) => <tr key={w}><td><strong>{w}</strong></td><td><strong>{n}</strong></td><td>{d}</td></tr>)}
          <tr><td><strong>5th Saturday</strong></td><td>Week off</td><td>Unclaimed Treasure Hunt prizes roll into a bulk prize given away each quarter.</td></tr>
        </tbody></table></div>
      </div>

      {recent.length > 0 && (
        <div className="card">
          <h2>Recent winners</h2>
          <ul>{recent.map((g) => {
            const s = dir.storefronts.find((x) => x.id === g.winner_storefront_id)
            const m = dir.markets.find((x) => x.id === s?.market_id)
            return <li key={g.id}>{fmt(g.winner_found_at)}: found at {m?.name}, Booth {s?.booth_number}</li>
          })}</ul>
        </div>
      )}
      <p className="small muted">No purchase necessary. Must be 18 or older to win. One win per person every 90 days. Official rules and free online entry will be posted before launch.</p>
    </div>
  )
}
