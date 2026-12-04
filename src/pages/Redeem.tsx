import { useEffect, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { Msg } from '../components/ui'
import { useApp } from '../lib/state'
import { errText, supabase } from '../lib/supabase'
import { shortDate } from '../lib/util'

type Check = { serial: string; title: string; percent_off: number | null; value_text: string | null; status: string; expires_at: string | null
  redeemed_at: string | null; market_id: string | null; market: string | null; storefront: string | null; booth: string | null }

/** Clerk page: no app needed. Scan the coupon QR or type the serial, then redeem with the Market's staff PIN. */
export default function Redeem() {
  const { serial: fromUrl } = useParams()
  const { dir } = useApp()
  const [serial, setSerial] = useState(fromUrl ?? '')
  const [check, setCheck] = useState<Check | null>(null)
  const [marketId, setMarketId] = useState(() => localStorage.getItem('tr-clerk-market') ?? '')
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  async function look(s = serial) {
    setErr(null); setMsg(null); setCheck(null)
    const { data, error } = await supabase.rpc('check_coupon', { p_serial: s })
    if (error) { setErr(errText(error)); return }
    if (!data) { setErr('No coupon has that serial number.'); return }
    setCheck(data as Check)
    if ((data as Check).market_id && !marketId) setMarketId((data as Check).market_id!)
  }
  useEffect(() => { if (fromUrl) void look(fromUrl) }, [fromUrl]) // eslint-disable-line react-hooks/exhaustive-deps

  async function redeem(e: FormEvent) {
    e.preventDefault(); setErr(null)
    try { localStorage.setItem('tr-clerk-market', marketId) } catch { /* ignore */ }
    const { error } = await supabase.rpc('redeem_coupon', { p_serial: serial, p_market_id: marketId, p_pin: pin })
    if (error) { setErr(errText(error)); return }
    setMsg('✅ Redeemed. Apply the discount at the register.'); setPin('')
    await look()
  }

  const ok = check?.status === 'active'
  return (
    <div className="card stack" style={{ maxWidth: 560, margin: '0 auto' }}>
      <h1>Redeem a coupon</h1>
      <p className="small muted">For Market clerks. Scan the shopper's coupon QR code, or type the serial number.</p>
      <div className="row">
        <input aria-label="Serial number" placeholder="e.g. SALE-2026-001001" value={serial} onChange={(e) => setSerial(e.target.value.toUpperCase())} style={{ flex: 1 }} />
        <button onClick={() => look()} disabled={!serial}>Check</button>
      </div>
      {check && (
        <div className={`coupon ${ok ? '' : 'used'}`}>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, color: ok ? 'var(--teal)' : 'var(--coral-dark)' }}>
            {ok ? '✔ Valid' : check.status === 'redeemed' ? `✖ Already used ${shortDate(check.redeemed_at)}` : '✖ Expired'}
          </div>
          <strong>{check.title}</strong>{check.percent_off ? ` · ${check.percent_off}% off` : ''}
          <div className="small">Honored at {check.storefront ? `${check.storefront}, Booth ${check.booth}, ` : ''}{check.market}</div>
          <div className="small muted">Serial <span className="serial">{check.serial}</span>{check.expires_at ? ` · Expires ${shortDate(check.expires_at)}` : ''}</div>
        </div>
      )}
      {ok && (
        <form className="stack" onSubmit={redeem}>
          <label>Your Market
            <select required value={marketId} onChange={(e) => setMarketId(e.target.value)}>
              <option value="">Choose…</option>
              {dir.markets.filter((m) => m.status === 'approved').map((m) => <option key={m.id} value={m.id}>{m.name} ({m.city})</option>)}
            </select>
          </label>
          <label>Staff PIN<input type="password" inputMode="numeric" required value={pin} onChange={(e) => setPin(e.target.value)} /></label>
          <button type="submit" className="coral">Redeem now</button>
        </form>
      )}
      <Msg text={msg} /><Msg text={err} kind="error" />
    </div>
  )
}
