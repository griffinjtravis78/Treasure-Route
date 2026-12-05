import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errText, supabase } from '../lib/supabase'
import { Msg } from './ui'

type Row = { type: 'market' | 'storefront'; id: string; name: string; subscription_status: string; plan: string | null; past_due_since: string | null; setup_fee_due: boolean; bonus_month_pending: boolean; stripe_subscription_id: string | null }
type Code = { id: string; code: string; kind: string; description: string | null; campaign: string | null; for_type: string | null; max_redemptions: number | null; expires_at: string | null; active: boolean; created_at: string }

const STATES = ['founding_trial', 'trialing', 'active', 'past_due', 'lapsed', 'canceled']
const LABEL: Record<string, string> = { founding_trial: 'Founding trial', trialing: 'Trial', active: 'Active', past_due: 'Past due', lapsed: 'Lapsed', canceled: 'Canceled' }
const KIND: Record<string, string> = { ad_week_free: 'Free 7-day featured ad', bonus_month_13: 'Month 13 free (day-6 offer)' }
const STRIPE_CODES = [
  ['SETUPFREE', 'Setup fee waived', 'Any account'],
  ['FOUNDER3', '3 months free (monthly plans)', 'First-time customers'],
  ['FOUNDER3-SETUP', '3 months free + no setup fee', 'First-time customers'],
  ['FIRSTMONTH', '1 month free (monthly plans)', 'First-time customers'],
  ['FIRSTMONTH-SETUP', '1 month free + no setup fee', 'First-time customers'],
]

/** Admin: subscription states and promo codes. */
export default function BillingAdmin() {
  const [rows, setRows] = useState<Row[]>([])
  const [codes, setCodes] = useState<Code[]>([])
  const [uses, setUses] = useState<Record<string, number>>({})
  const [show, setShow] = useState<'attention' | 'all'>('attention')
  const [f, setF] = useState({ code: '', kind: 'ad_week_free', description: '', campaign: '', for_type: '', max: '', expires: '' })
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const cols = 'id, name, subscription_status, plan, past_due_since, setup_fee_due, bonus_month_pending, stripe_subscription_id'
  const load = useCallback(async () => {
    const [m, s, c, r] = await Promise.all([
      supabase.from('markets').select(cols).not('owner_id', 'is', null).order('name'),
      supabase.from('storefronts').select(cols).eq('status', 'active').order('name'),
      supabase.from('promo_codes').select('*').order('created_at', { ascending: false }),
      supabase.from('promo_redemptions').select('code_id')])
    setRows([...(m.data ?? []).map((x) => ({ ...x, type: 'market' as const })), ...(s.data ?? []).map((x) => ({ ...x, type: 'storefront' as const }))] as Row[])
    setCodes((c.data ?? []) as Code[])
    const u: Record<string, number> = {}; (r.data ?? []).forEach((x) => { u[x.code_id] = (u[x.code_id] ?? 0) + 1 }); setUses(u)
  }, [])
  useEffect(() => { void load() }, [load])

  async function setState(r: Row, state: string) {
    const reason = prompt(`Move ${r.name} to "${LABEL[state]}"? Reason (for the log):`)
    if (reason === null) return
    const { error } = await supabase.rpc('admin_set_billing_state', { p_type: r.type, p_id: r.id, p_state: state, p_reason: reason || null })
    if (error) setErr(errText(error)); else { setMsg(`${r.name}: ${LABEL[state]}. The owner was notified.`); await load() }
  }
  async function createCode(e: FormEvent) {
    e.preventDefault(); setErr(null); setMsg(null)
    const { error } = await supabase.rpc('admin_create_promo', { p_code: f.code, p_kind: f.kind, p_description: f.description || null, p_campaign: f.campaign || null,
      p_for_type: f.for_type || null, p_max: f.max ? Number(f.max) : null, p_expires: f.expires || null })
    if (error) setErr(errText(error)); else { setMsg(`Code ${f.code} created.`); setF({ ...f, code: '', description: '', max: '', expires: '' }); await load() }
  }
  async function toggle(c: Code) {
    const { error } = await supabase.rpc('admin_set_promo_active', { p_id: c.id, p_active: !c.active })
    if (error) setErr(errText(error)); else await load()
  }

  const day = (r: Row) => r.past_due_since ? Math.floor((Date.now() - new Date(r.past_due_since).getTime()) / 864e5) + 1 : null
  const shown = rows.filter((r) => show === 'all' || ['past_due', 'lapsed', 'canceled'].includes(r.subscription_status) || r.bonus_month_pending)
  const count = (s: string) => rows.filter((r) => r.subscription_status === s).length

  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      <div className="grid">
        {[['Active', count('active')], ['Trials', count('founding_trial') + count('trialing')], ['Past due (7-day window)', count('past_due')], ['Lapsed', count('lapsed') + count('canceled')]].map(([l, v]) =>
          <div key={l} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--teal)' }}>{v}</div></div>)}
      </div>
      <div className="card table-wrap">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0 }}>Subscriptions</h3>
          <select value={show} onChange={(e) => setShow(e.target.value as typeof show)}><option value="attention">Needs attention</option><option value="all">All accounts</option></select>
        </div>
        <p className="small muted">Stripe updates these on its own once the webhook is connected. Until then, change them here; the owner gets the same notices either way.</p>
        <table>
          <thead><tr><th>Account</th><th>Status</th><th>Plan</th><th>Notes</th><th>Change to</th></tr></thead>
          <tbody>{shown.map((r) => <tr key={r.type + r.id}>
            <td>{r.name}<div className="small muted">{r.type === 'market' ? 'Market' : 'Storefront'}</div></td>
            <td><span className={`pill ${r.subscription_status === 'active' ? '' : ['past_due', 'lapsed', 'canceled'].includes(r.subscription_status) ? 'coral' : 'grey'}`}>{LABEL[r.subscription_status] ?? r.subscription_status}</span>
              {r.subscription_status === 'past_due' && <div className="small">Day {day(r)} of 7</div>}</td>
            <td className="small">{r.plan === 'annual' ? 'Yearly' : r.plan === 'monthly' ? 'Monthly' : '–'}</td>
            <td className="small">{r.setup_fee_due && 'Setup fee due. '}{r.bonus_month_pending && 'Month 13 owed: add one month in Stripe. '}{r.stripe_subscription_id ?? ''}</td>
            <td><select value="" onChange={(e) => e.target.value && setState(r, e.target.value)}><option value="">…</option>{STATES.filter((s) => s !== r.subscription_status).map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}</select></td>
          </tr>)}
            {shown.length === 0 && <tr><td colSpan={5} className="muted">Nothing needs attention.</td></tr>}</tbody>
        </table>
      </div>
      <div className="split">
        <div className="main-col stack">
          <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>App codes</h3>
            <p className="small muted">Owners type these in their portal: free-week codes on the Featured ad tab, month-13 codes on Subscription.</p>
            <table>
              <thead><tr><th>Code</th><th>Gives</th><th>Used</th><th>Limits</th><th></th></tr></thead>
              <tbody>{codes.map((c) => <tr key={c.id} style={{ opacity: c.active ? 1 : 0.55 }}>
                <td><strong>{c.code}</strong>{c.campaign && <div className="small muted">{c.campaign}</div>}</td>
                <td className="small">{KIND[c.kind]}{c.description && <div className="muted">{c.description}</div>}</td>
                <td>{uses[c.id] ?? 0}{c.max_redemptions ? ` / ${c.max_redemptions}` : ''}</td>
                <td className="small">{c.for_type ? (c.for_type === 'market' ? 'Markets only' : 'Storefronts only') : 'Anyone'}{c.expires_at && `, until ${new Date(c.expires_at).toLocaleDateString()}`}</td>
                <td><button className="ghost" onClick={() => toggle(c)}>{c.active ? 'Turn off' : 'Turn on'}</button></td></tr>)}</tbody>
            </table>
          </div>
          <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Checkout codes (in Stripe)</h3>
            <p className="small muted">Entered on the Stripe checkout page. Stripe counts every use. Make more in Stripe under Product catalog, then Coupons: open a coupon and add a promotion code (one per campaign or person makes tracking easy). Stripe takes one code per checkout, so the "-SETUP" codes combine both discounts.</p>
            <table><thead><tr><th>Code</th><th>Gives</th><th>Who</th></tr></thead>
              <tbody>{STRIPE_CODES.map(([c, g, w]) => <tr key={c}><td><strong>{c}</strong></td><td className="small">{g}</td><td className="small">{w}</td></tr>)}</tbody></table>
          </div>
        </div>
        <form className="side-col card stack" onSubmit={createCode}>
          <h3 style={{ margin: 0 }}>New app code</h3>
          <label>Code<input required minLength={3} maxLength={30} value={f.code} placeholder="JOPLINAD" onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') })} /></label>
          <label>Gives<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>For<select value={f.for_type} onChange={(e) => setF({ ...f, for_type: e.target.value })}><option value="">Markets and Storefronts</option><option value="market">Markets only</option><option value="storefront">Storefronts only</option></select></label>
          <label>Campaign (for reports)<input value={f.campaign} placeholder="Joplin visit, Dec 2026" onChange={(e) => setF({ ...f, campaign: e.target.value })} /></label>
          <label>Note<input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
          <div className="row" style={{ gap: '.5rem' }}>
            <label style={{ flex: 1 }}>Max uses<input type="number" min={1} value={f.max} placeholder="No limit" onChange={(e) => setF({ ...f, max: e.target.value })} /></label>
            <label style={{ flex: 1 }}>Last day<input type="date" value={f.expires} onChange={(e) => setF({ ...f, expires: e.target.value })} /></label>
          </div>
          <button type="submit">Create code</button>
          <p className="small muted" style={{ margin: 0 }}>Each account can use a code once.</p>
        </form>
      </div>
    </div>
  )
}
