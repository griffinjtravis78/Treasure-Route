import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { LogoMark, Msg } from '../components/ui'
import { useApp } from '../lib/state'
import { errText, supabase } from '../lib/supabase'
import { captchaToken } from '../lib/captcha'
import MarketDashboard from './MarketDashboard'
import Checkout from './Checkout'
import Redeem from './Redeem'
import GiftBalance from './GiftBalance'
import PrintTags from './PrintTags'
import Training, { GuideView, TrainingPlayer, useMyTrainings } from './Training'

type Clerk = { id: string; name: string; title: string | null; locked: boolean; clocked_in: boolean; demo?: boolean }
type Status = { id: string; label: string; market_id: string; market_name: string; idle_minutes: number; clock_on: boolean; demo?: boolean
  acting: { staff_id: string; name: string; title: string | null; until: string } | null; clerks: Clerk[] }

const timeNow = (d = new Date()) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

/** #/register on a normal session: explains registers and starts setup on this device. */
export function RegisterSetup() {
  const { session } = useApp()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function start(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null)
    let token: string | undefined
    try { token = await captchaToken() } catch (x) { setBusy(false); setErr(errText(x)); return }
    if (session) await supabase.auth.signOut()
    const { error } = await supabase.auth.signInAnonymously({ options: { captchaToken: token } })
    if (error) {
      setBusy(false)
      setErr(/anonymous/i.test(error.message) ? 'Register sign-in is not switched on for Treasure Route yet. Ask Treasure Route support.' : errText(error)); return
    }
    const { error: e2 } = await supabase.rpc('register_pair', { p_code: code })
    setBusy(false)
    if (e2) sessionStorage.setItem('tr-pair-error', errText(e2))
    // The register screen mounts as soon as the anonymous sign-in lands, before pairing finishes: reload so it reads the paired status.
    window.location.hash = '#/'; window.location.reload()
  }
  return (
    <div className="card stack" style={{ maxWidth: 560, margin: '0 auto' }}>
      <h1 style={{ margin: 0 }}>Set up this register</h1>
      <p>Turn this tablet or computer into your Market's register. Clerks sign in with their name and PIN; it never uses an owner's login.</p>
      <p className="small muted">The Market owner gets the code under <strong>My Market → Market setup → Team &amp; modules → Registers</strong>.</p>
      {session && !session.user.is_anonymous && <Msg kind="warn" text={`This device is signed in as ${session.user.email}. Setting up a register signs you out here first, so the counter can't reach your account.`} />}
      <form className="stack" onSubmit={start}>
        <label>Register code
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required minLength={8} maxLength={9} autoComplete="off" autoCapitalize="characters"
            placeholder="ABCD 2345" style={{ fontSize: '1.4rem', letterSpacing: '.2rem', fontFamily: 'ui-monospace, monospace' }} /></label>
        <button type="submit" disabled={busy}>{busy ? 'Setting up…' : session && !session.user.is_anonymous ? 'Sign out and set up this register' : 'Set up this register'}</button>
      </form>
      <Msg text={err} kind="error" />
    </div>
  )
}

/** Account page demo button: turns this browser into the Route 66 Relics demo register, unlocked as a demo clerk. */
export async function startDemoRegister(): Promise<string | null> {
  let token: string | undefined
  try { token = await captchaToken() } catch (x) { return errText(x) }
  await supabase.auth.signOut()
  const { error } = await supabase.auth.signInAnonymously({ options: { captchaToken: token } })
  if (error) return /anonymous/i.test(error.message) ? 'The demo register needs anonymous sign-ins switched on in Supabase (Authentication → Sign In / Providers).' : errText(error)
  const { error: e2 } = await supabase.rpc('register_demo_start')
  if (e2) { await supabase.auth.signOut(); return errText(e2) }
  window.location.hash = '#/owner/market'; window.location.reload()
  return null
}

async function endDemo() {
  await supabase.rpc('register_demo_end'); await supabase.auth.signOut(); window.location.hash = '#/account'
}

function DemoBanner() {
  return <div className="no-print" style={{ background: 'var(--gold)', color: 'var(--ink)', padding: '.4rem 1rem', textAlign: 'center', fontSize: '.92rem' }}>
    Demo register at Route 66 Relics: try anything; it's sample data. <button type="button" className="link" onClick={endDemo}>End the demo</button></div>
}

/** The whole app on a register device: pairing, the clerk lock screen, and the clerk's screens once unlocked. */
export function RegisterShell() {
  const [st, setSt] = useState<Status | null | undefined>(undefined)
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('register_status')
    setSt(error ? null : (data as Status | null))
  }, [])
  useEffect(() => { void load() }, [load])
  if (st === undefined) return <Frame><p className="muted">Loading the register…</p></Frame>
  if (st === null) return <Frame><Pair onDone={load} /></Frame>
  if (!st.acting) return <>{st.demo && <DemoBanner />}<Frame title={`${st.market_name} · ${st.label}`}><LockScreen st={st} reload={load} /></Frame></>
  return <>{st.demo && <DemoBanner />}<Unlocked st={st} reload={load} /></>
}

function Frame({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <>
      <header className="topbar no-print"><div className="topbar-inner">
        <span className="brand"><LogoMark size={34} /><span><span className="brand-name">{title ?? 'Treasure Route register'}</span></span></span>
        <nav className="nav" aria-label="Register">{right}</nav>
      </div></header>
      <main>{children}</main>
    </>
  )
}

function Pair({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState('')
  const [err, setErr] = useState<string | null>(() => { const e = sessionStorage.getItem('tr-pair-error'); sessionStorage.removeItem('tr-pair-error'); return e })
  async function pair(e: FormEvent) {
    e.preventDefault(); setErr(null)
    const { error } = await supabase.rpc('register_pair', { p_code: code })
    if (error) setErr(errText(error)); else onDone()
  }
  return (
    <div className="card stack" style={{ maxWidth: 520, margin: '0 auto' }}>
      <h1 style={{ margin: 0 }}>Enter the register code</h1>
      <p className="small muted">This device is not linked to a Market, or the owner removed it. The owner gets a new code under Market setup → Team &amp; modules → Registers.</p>
      <form className="stack" onSubmit={pair}>
        <input aria-label="Register code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required minLength={8} maxLength={9} autoComplete="off"
          placeholder="ABCD 2345" style={{ fontSize: '1.4rem', letterSpacing: '.2rem', fontFamily: 'ui-monospace, monospace' }} />
        <button type="submit">Link this register</button>
      </form>
      <Msg text={err} kind="error" />
      <button className="ghost" onClick={() => supabase.auth.signOut()}>Stop using this device as a register</button>
    </div>
  )
}

function PinPad({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const press = (k: string) => onChange(k === 'del' ? value.slice(0, -1) : k === 'clr' ? '' : (value + k).slice(0, 6))
  return (
    <div className="stack" style={{ alignItems: 'center' }}>
      <div aria-live="polite" aria-label={`${value.length} digits entered`} style={{ fontSize: '2rem', letterSpacing: '.6rem', minHeight: '2.6rem' }}>{'•'.repeat(value.length) || <span className="muted" style={{ fontSize: '1rem', letterSpacing: 0 }}>Enter your PIN</span>}</div>
      <div className="pin-pad">{['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clr', '0', 'del'].map((k) => (
        <button type="button" key={k} className="secondary" onClick={() => press(k)} aria-label={k === 'del' ? 'Delete' : k === 'clr' ? 'Clear' : k}>{k === 'del' ? '⌫' : k === 'clr' ? 'Clear' : k}</button>))}</div>
    </div>
  )
}

function LockScreen({ st, reload }: { st: Status; reload: () => Promise<void> }) {
  const [pick, setPick] = useState<Clerk | null>(null)
  const [pin, setPin] = useState('')
  const [brk, setBrk] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t) }, [])
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 8000); return () => clearTimeout(t) }, [msg])
  function choose(c: Clerk | null) { setPick(c); setPin(''); setErr(null); setBrk(0); if (c?.demo) void demoUnlock(c) }
  async function demoUnlock(c: Clerk) {
    setBusy(true)
    const { data, error } = await supabase.rpc('register_demo_unlock', { p_staff_id: c.id })
    setBusy(false)
    const r = data as { ok: boolean; error?: string } | null
    if (error || !r?.ok) { setErr(error ? errText(error) : r?.error ?? 'Could not sign in'); return }
    window.location.hash = '#/owner/market'; await reload()
  }
  async function unlock() {
    if (!pick) return
    setBusy(true); setErr(null)
    const { data, error } = await supabase.rpc('register_unlock', { p_staff_id: pick.id, p_pin: pin })
    setBusy(false)
    const r = data as { ok: boolean; error?: string } | null
    if (error || !r?.ok) { setErr(error ? errText(error) : r?.error ?? 'Could not sign in'); setPin(''); await reload(); return }
    window.location.hash = '#/owner/market'; await reload()
  }
  async function clock() {
    if (!pick) return
    setBusy(true); setErr(null)
    const { data, error } = await supabase.rpc('register_clock', { p_staff_id: pick.id, p_pin: pin, p_break_minutes: brk })
    setBusy(false)
    const r = data as { ok: boolean; error?: string; action?: string; hours?: number } | null
    if (error || !r?.ok) { setErr(error ? errText(error) : r?.error ?? 'Could not clock'); setPin(''); await reload(); return }
    setMsg(r.action === 'in' ? `${pick.name} clocked in at ${timeNow()}.` : `${pick.name} clocked out at ${timeNow()}: ${r.hours?.toFixed(2)} hours.`)
    choose(null); await reload()
  }
  return (
    <div className="stack" style={{ maxWidth: 900, margin: '0 auto' }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <h1 style={{ margin: 0 }}>{pick ? `Hi, ${pick.name}` : 'Who is working?'}</h1>
        <span className="muted" style={{ fontSize: '1.3rem' }}>{timeNow()}</span>
      </div>
      <Msg text={msg} />
      {!pick ? (
        st.clerks.length === 0 ? <p className="muted">No one has a register PIN yet. The owner sets PINs under Market setup → Team &amp; modules.</p> : (
          <div className="tap-grid">{st.clerks.map((c) => (
            <button key={c.id} type="button" className="tap" onClick={() => choose(c)} disabled={c.locked}>
              <strong>{c.name}</strong>{c.title && <span className="small">{c.title}</span>}{c.demo && <span className="small">Demo: no PIN needed</span>}
              {c.locked ? <span className="small">Locked for now</span> : c.clocked_in && st.clock_on && <em>On the clock</em>}
            </button>))}</div>)
      ) : pick.demo ? <><p className="muted">Signing in…</p><Msg text={err} kind="error" /></> : (
        <div className="card stack" style={{ maxWidth: 380, margin: '0 auto', width: '100%' }}>
          <PinPad value={pin} onChange={setPin} />
          <Msg text={err} kind="error" />
          <button onClick={unlock} disabled={busy || pin.length < 4} style={{ fontSize: '1.2rem', padding: '.8rem' }}>Sign in</button>
          {st.clock_on && <>
            {pick.clocked_in && <label className="small">Break taken this shift
              <select value={brk} onChange={(e) => setBrk(Number(e.target.value))}>{[0, 15, 30, 45, 60, 90].map((n) => <option key={n} value={n}>{n ? `${n} minutes` : 'No break'}</option>)}</select></label>}
            <button className="secondary" onClick={clock} disabled={busy || pin.length < 4}>{pick.clocked_in ? 'Clock out' : 'Clock in'}</button></>}
          <button className="ghost" onClick={() => choose(null)}>Back</button>
        </div>
      )}
    </div>
  )
}

function Unlocked({ st, reload }: { st: Status; reload: () => Promise<void> }) {
  const navigate = useNavigate()
  const last = useRef(Date.now())
  const lock = useCallback(async () => {
    await supabase.rpc('register_lock'); navigate('/'); await reload()
  }, [navigate, reload])
  useEffect(() => {
    const bump = () => { last.current = Date.now() }
    const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }))
    const t = setInterval(() => { if (Date.now() - last.current > st.idle_minutes * 60_000) void lock() }, 10_000)
    return () => { evs.forEach((e) => window.removeEventListener(e, bump)); clearInterval(t) }
  }, [st.idle_minutes, lock])
  const who = st.acting!
  const { list: trainings } = useMyTrainings()
  return (
    <Frame title={`${st.market_name} · ${st.label}`} right={<>
      <NavLink to="/owner/market">Today</NavLink>
      <NavLink to="/checkout">Checkout</NavLink>
      <NavLink to="/redeem">Coupons</NavLink>
      <NavLink to="/learn">Learn{(trainings ?? []).some((t) => t.required && t.status !== 'completed' && t.status !== 'passed') ? ' !' : ''}</NavLink>
      <span className="pill" title={who.title ?? undefined}>{who.name}</span>
      <button type="button" className="nav-signout" onClick={lock}>Lock</button></>}>
      <Routes>
        <Route path="/owner/market" element={<MarketDashboard />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/redeem" element={<Redeem />} />
        <Route path="/redeem/:serial" element={<Redeem />} />
        <Route path="/gift" element={<GiftBalance />} />
        <Route path="/print/tags" element={<PrintTags />} />
        <Route path="/training" element={<Training />} />
        <Route path="/training/:id" element={<TrainingPlayer />} />
          <Route path="/learn" element={<Training />} />
          <Route path="/learn/guide/:slug" element={<GuideView />} />
        <Route path="*" element={<Navigate to="/owner/market" replace />} />
      </Routes>
      <p className="small muted no-print" style={{ textAlign: 'center', marginTop: '2rem' }}>Locks after {st.idle_minutes} idle minute{st.idle_minutes === 1 ? '' : 's'}. <Link to="/owner/market" onClick={lock}>Lock now</Link></p>
    </Frame>
  )
}
