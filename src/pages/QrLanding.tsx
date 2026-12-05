import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Msg } from '../components/ui'
import ShareWin from '../components/ShareWin'
import { useApp } from '../lib/state'
import { errText, supabase } from '../lib/supabase'

type ScanResult = { kind: 'market' | 'storefront'; market_id: string; storefront_id?: string; game?: string; coupon_serial?: string; bingo?: string | null; bingo_game_id?: string | null }

const BINGO_TEXT: Record<string, { text: string; kind: 'info' | 'warn' }> = {
  marked: { text: 'Booth Bingo: square marked! ✓', kind: 'info' },
  bingo: { text: '🎉 BINGO! Open your card to see if you can claim the prize.', kind: 'info' },
  already_marked: { text: 'Booth Bingo: you already marked this booth.', kind: 'info' },
  not_on_card: { text: 'Booth Bingo: this booth is not on your card. Check your card for the booths you need.', kind: 'info' },
  needs_location: { text: 'Booth Bingo: turn on location so we can confirm you are at the Market, then scan again.', kind: 'warn' },
}

const GAME_TEXT: Record<string, { text: string; kind: 'info' | 'warn' }> = {
  winner: { text: '🎉 You found the treasure! Your prize is in your wallet.', kind: 'info' },
  not_this_one: { text: 'Not the treasure this time. Keep hunting!', kind: 'info' },
  winner_needs_location: { text: 'This might be it! Turn on location so we can confirm you are at the Market, then scan again.', kind: 'warn' },
  winner_needs_age: { text: 'Prize winners must be 18 or older. Confirm your age in Account, then scan again.', kind: 'warn' },
  already_won_recently: { text: 'Nice find, but you have already won recently. Prizes are limited to one per person per 90 days.', kind: 'warn' },
  sign_in_to_play: { text: 'Sign in to play the weekly game and save deals.', kind: 'info' },
}

/** Where every printed QR code points. Records the scan, checks the live game, then shows the page. */
export default function QrLanding() {
  const { code } = useParams()
  const { session, refreshUnread, dir } = useApp()
  const nav = useNavigate()
  const [res, setRes] = useState<ScanResult | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!code) return
    const run = (lat: number | null, lng: number | null) =>
      supabase.rpc('scan_code', { p_code: code, p_lat: lat, p_lng: lng }).then(({ data, error }) => {
        if (error) { setErr(errText(error)); return }
        if (!data) { setErr('This QR code is not recognized.'); return }
        setRes(data as ScanResult); void refreshUnread()
      })
    if (session && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((p) => run(p.coords.latitude, p.coords.longitude), () => run(null, null), { timeout: 8000 })
    } else run(null, null)
  }, [code, session]) // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <Msg text={err} kind="error" />
  if (!res) return <p className="muted">Checking your scan…</p>
  const target = res.kind === 'storefront' ? `/storefront/${res.storefront_id}` : `/market/${res.market_id}`
  const g = res.game ? GAME_TEXT[res.game] : null
  const b = res.bingo ? BINGO_TEXT[res.bingo] : null

  return (
    <div className="card stack" style={{ maxWidth: 560, margin: '0 auto', textAlign: 'center' }}>
      <h1>Thanks for stopping by!</h1>
      {g && res.game !== 'not_this_one' && <Msg text={g.text} kind={g.kind} />}
      {g && res.game === 'not_this_one' && !b && <Msg text={g.text} kind={g.kind} />}
      {b && <Msg text={b.text} kind={b.kind} />}
      {res.bingo_game_id && <Link className="btn coral" to={`/bingo/${res.bingo_game_id}`}>Open my Bingo card</Link>}
      {res.coupon_serial && <p>Prize serial: <span className="serial">{res.coupon_serial}</span></p>}
      <button onClick={() => nav(target)}>Leave a review and see deals</button>
      {!session && <Link to="/account">Sign in or create a free account</Link>}
      {res.game === 'winner' && <Link className="btn coral" to="/wallet">Open my wallet</Link>}
      {res.game === 'winner' && <ShareWin prize="the weekly Treasure Hunt prize" where={dir.markets.find((x) => x.id === res.market_id)?.name} game="the Saturday games" />}
    </div>
  )
}
