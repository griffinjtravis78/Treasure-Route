import { useCallback, useEffect, useState } from 'react'
import { useLivePoll } from '../lib/livePoll'
import { Link, useParams } from 'react-router-dom'
import { Msg } from '../components/ui'
import ShareWin from '../components/ShareWin'
import { useApp } from '../lib/state'
import { errText, supabase } from '../lib/supabase'

type Square = { i: number; free: boolean; marked: boolean; storefront_id: string | null; name: string | null; booth: string | null }
type Status = {
  game: { id: string; status: string; market_id: string; pattern: string; prize: string | null; window_start: string | null; window_end: string | null; claim_minutes: number; require_location: boolean }
  prize_status: 'open' | 'claim_pending' | 'claimed'
  finishers: number; players: number
  card: { size: number; completed_at: string | null; squares: Square[] } | null
  me: { place: number; status: 'waiting' | 'offered' | 'claimed' | 'expired' | 'skipped'; claim_deadline: string | null; coupon_serial: string | null; skip_reason: string | null } | null
  now: string
}

export const PATTERN_TEXT: Record<string, string> = {
  line: 'any full row, column or diagonal',
  four_corners: 'all four corners',
  x: 'both diagonals (an X)',
  blackout: 'every square on the card',
}

export default function Bingo() {
  const { id } = useParams()
  const { session, dir, refreshUnread } = useApp()
  const [st, setSt] = useState<Status | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [skew, setSkew] = useState(0)          // server clock minus phone clock
  const [, setTick] = useState(0)

  const load = useCallback(async () => {
    if (!id) return
    const { data, error } = await supabase.rpc('bingo_status', { p_game_id: id })
    if (error) { setErr(errText(error)); return }
    const s = data as Status
    setSkew(new Date(s.now).getTime() - Date.now()); setSt(s)
  }, [id])

  useEffect(() => { void load() }, [load, session])
  useLivePoll(() => { void load() }, 15000)
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(t) }, [])

  async function join() {
    setErr(null)
    const { error } = await supabase.rpc('bingo_join', { p_game_id: id })
    if (error) setErr(errText(error)); else await load()
  }
  async function claim() {
    setErr(null)
    const { data, error } = await supabase.rpc('bingo_claim', { p_game_id: id })
    if (error) setErr(errText(error)); else { setMsg(`Claimed! Your prize is in your wallet. Serial ${data}`); void refreshUnread() }
    await load()
  }

  if (err && !st) return <Msg text={err} kind="error" />
  if (!st) return <p className="muted">Loading your card…</p>
  const market = dir.markets.find((m) => m.id === st.game.market_id)
  const left = st.me?.claim_deadline ? Math.max(0, new Date(st.me.claim_deadline).getTime() - (Date.now() + skew)) : 0
  const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000)
  const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
  const over = st.game.status === 'completed' || st.game.status === 'cancelled' || st.prize_status === 'claimed'

  return (
    <div className="stack" style={{ maxWidth: 640, margin: '0 auto' }}>
      <div>
        <span className={`pill ${st.game.status === 'live' && !over ? 'coral' : 'grey'}`}>{over ? 'Game over' : st.game.status === 'live' ? 'Live now' : st.game.status}</span>
        <h1 style={{ margin: '.4rem 0 0' }}>Booth Bingo</h1>
        <p className="muted" style={{ margin: 0 }}>{market ? <Link to={`/market/${market.id}`}>{market.name}</Link> : 'Market'} · {fmt(st.game.window_start)} to {fmt(st.game.window_end)}</p>
      </div>

      <div className="card">
        <p style={{ margin: 0 }}><strong>Prize:</strong> {st.game.prize}</p>
        <p className="small" style={{ margin: '.3rem 0 0' }}>To win, mark <strong>{PATTERN_TEXT[st.game.pattern]}</strong> by scanning the QR code at each booth on your card. The first player to finish gets {st.game.claim_minutes} minutes to claim the prize in the app; if they don't, it goes to the next player who finished.</p>
        <p className="small muted" style={{ margin: '.3rem 0 0' }}>{st.players} playing · {st.finishers} finished{st.prize_status === 'claim_pending' && ' · a winner is claiming now'}</p>
      </div>

      <Msg text={msg} /><Msg text={err} kind="error" />

      {st.me?.status === 'offered' && (
        <div className="card stack" style={{ borderColor: 'var(--coral)', textAlign: 'center' }}>
          <h2 style={{ margin: 0 }}>🎉 BINGO! You won!</h2>
          <p style={{ margin: 0 }}>Claim your prize before the timer runs out.</p>
          <p className="serial" style={{ fontSize: '2rem', margin: 0 }}>{mm}:{String(ss).padStart(2, '0')}</p>
          <button className="coral" onClick={claim} disabled={left <= 0}>Claim my prize</button>
        </div>
      )}
      {st.me?.status === 'claimed' && <><Msg text={`You won! Your prize is in your wallet (serial ${st.me.coupon_serial}).`} />
        <ShareWin prize={st.game.prize ?? 'a prize'} where={market?.name} game="Booth Bingo" /></>}
      {st.me?.status === 'waiting' && <Msg kind="info" text={`BINGO! You finished #${st.me.place}. If the players ahead of you don't claim the prize in time, it comes to you, and we'll notify you right away.`} />}
      {st.me?.status === 'expired' && <Msg kind="warn" text="BINGO, but the claim time ran out, so the prize moved to the next player." />}
      {st.me?.status === 'skipped' && <Msg kind="warn" text={st.me.skip_reason === 'age not confirmed' ? 'BINGO! Prize winners must confirm they are 18 or older in Account settings.' : st.me.skip_reason === 'won in last 90 days' ? 'BINGO! You already won in the last 90 days, so this prize goes to the next player.' : 'BINGO! Owners and vendors cannot win prizes at their own Market.'} />}

      {!session ? (
        <div className="card"><p>Sign in with a free account to get your card. You'll scan booth QR codes with your phone's camera.</p><Link className="btn" to="/account">Sign in or create an account</Link></div>
      ) : !st.card ? (
        !over && <div className="card stack"><p style={{ margin: 0 }}>Get your card, then walk the Market and scan the QR code posted at each booth on it. You can also just start scanning: your card is created with your first scan.</p><button onClick={join}>Get my Bingo card</button></div>
      ) : (
        <div className="bingo" style={{ gridTemplateColumns: `repeat(${st.card.size}, 1fr)` }}>
          {st.card.squares.map((q) => (
            <div key={q.i} className={`bingo-sq${q.marked ? ' on' : ''}${q.free ? ' free' : ''}`}>
              {q.free ? <strong>FREE</strong> : <>
                {q.storefront_id ? <Link to={`/storefront/${q.storefront_id}`}>{q.name}</Link> : q.name}
                <span className="small">Booth {q.booth}</span>
              </>}
              {q.marked && !q.free && <span className="stamp" aria-label="marked">✓</span>}
            </div>
          ))}
        </div>
      )}
      {st.card && <p className="small muted">Open your phone camera and point it at a booth's QR code. Each scan marks that booth's square.{st.game.require_location && ' Location must be on so we can confirm you are at the Market.'}</p>}
      <p className="small muted">Free to play. No purchase necessary. Must be 18 or older to win. One win per person every 90 days. Owners and vendors can't win at their own Market. <Link to="/help">Rules</Link></p>
    </div>
  )
}
