import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/util'

/** Public: check a Market gift card balance with its number. */
export default function GiftBalance() {
  const [code, setCode] = useState('')
  const [res, setRes] = useState<{ market: string; balance_cents: number; status: string } | null | 'none'>(null)
  async function look(e: FormEvent) {
    e.preventDefault()
    const { data } = await supabase.rpc('gift_card_balance', { p_code: code })
    setRes((data as typeof res) ?? 'none')
  }
  return (
    <div className="card stack" style={{ maxWidth: 480, margin: '0 auto' }}>
      <h1 style={{ margin: 0 }}>Gift card balance</h1>
      <form className="row" onSubmit={look}>
        <input aria-label="Gift card number" placeholder="XXXX-XXXX-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value)} style={{ flex: 1 }} />
        <button type="submit" disabled={code.trim().length < 8}>Check</button>
      </form>
      {res === 'none' && <p>We couldn't find that card. Check the number, or ask the Market that sold it.</p>}
      {res && res !== 'none' && (res.status === 'void'
        ? <p>This {res.market} card is no longer active. Please contact the Market.</p>
        : <p style={{ fontSize: '1.3rem' }}><strong>{money(res.balance_cents / 100)}</strong> left to spend at <strong>{res.market}</strong>.</p>)}
      <p className="small muted" style={{ margin: 0 }}>Gift cards are sold and honored by each Market. Keep your card number private; anyone with it can spend the card.</p>
    </div>
  )
}
