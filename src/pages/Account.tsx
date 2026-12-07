import { startDemoRegister } from './RegisterApp'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Msg } from '../components/ui'
import { useApp } from '../lib/state'
import { errText, supabase } from '../lib/supabase'
import { firstSource, track } from '../lib/track'
import { captchaToken } from '../lib/captcha'

const DEMO = [
  ['Shopper', 'shopper@treasureroute.demo'],
  ['Storefront owner', 'vendor@treasureroute.demo'],
  ['Market owner', 'market@treasureroute.demo'],
  ['Company admin', 'admin@treasureroute.demo'],
]
const DEMO_PASSWORD = 'TreasureDemo!2026'

type OptIn = { id: string; target_type: string; market_id: string | null; storefront_id: string | null }

export default function Account() {
  const { session, profile, refreshProfile, dir } = useApp()
  const nav = useNavigate()
  const query = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const next = query.get('next')
  const [mode, setMode] = useState<'in' | 'up'>(query.get('mode') === 'up' ? 'up' : 'in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [f, setF] = useState({ first_name: '', last_name: '', home_city: '', home_state: '', home_zip: '' })
  const [company, setCompany] = useState(true)
  const [age, setAge] = useState(false)
  const [optins, setOptins] = useState<OptIn[]>([])
  const [msg, setMsg] = useState<string | null>(() => {
    const q = window.location.hash.split('?')[1] ?? ''
    if (q.includes('confirmed=1')) return 'Your email is confirmed. Welcome to Treasure Route!'
    if (q.includes('ad_paid=1')) return 'Thanks, your featured ad payment went through. It starts running on its start date once Treasure Route confirms the payment, usually within one business day.'
    if (q.includes('link=expired')) return 'That email link has expired or was already used. Sign in below, or use "Forgot password" for a new link.'
    return null
  })
  const [err, setErr] = useState<string | null>(null)

  // After signing in from a join page, go on to the dashboard it asked for (same-site paths only).
  useEffect(() => {
    if (session && next && next.startsWith('/') && !next.startsWith('//')) nav(next, { replace: true })
  }, [session, next, nav])

  useEffect(() => {
    if (profile) {
      void supabase.rpc('set_signup_source', { p_src: firstSource() })
      setF({ first_name: profile.first_name ?? '', last_name: profile.last_name ?? '', home_city: profile.home_city ?? '',
        home_state: profile.home_state ?? '', home_zip: profile.home_zip ?? '' })
      setAge(profile.age_confirmed)
      supabase.from('optins').select('*').then(({ data }) => setOptins((data ?? []) as OptIn[]))
    }
  }, [profile])

  async function signIn(e?: FormEvent, demoEmail?: string) {
    e?.preventDefault(); setErr(null)
    let token: string | undefined
    try { token = await captchaToken() } catch (x) { setErr(errText(x)); return }
    const { error } = await supabase.auth.signInWithPassword({ email: demoEmail ?? email, password: demoEmail ? DEMO_PASSWORD : password, options: { captchaToken: token } })
    if (error) setErr(errText(error))
  }
  async function signUp(e: FormEvent) {
    e.preventDefault(); setErr(null)
    track('signup_started')
    let token: string | undefined
    try { token = await captchaToken() } catch (x) { setErr(errText(x)); return }
    const { data, error } = await supabase.auth.signUp({ email, password, options: { captchaToken: token, emailRedirectTo: window.location.origin + window.location.pathname, data: { first_name: f.first_name, last_name: f.last_name, app: 'treasure_route' } } })
    if (error) { setErr(errText(error)); return }
    track('signup_done')
    if (!data.session) { setMsg('Check your email to confirm your account, then sign in.'); return }
    await supabase.from('profiles').update({ ...f, age_confirmed: age }).eq('id', data.user!.id)
    if (company) await supabase.rpc('opt_in', { p_target_type: 'company' })
    await refreshProfile()
  }
  async function saveProfile(e: FormEvent) {
    e.preventDefault(); setErr(null)
    const { error } = await supabase.from('profiles').update({ ...f, age_confirmed: age }).eq('id', profile!.id)
    if (error) setErr(errText(error)); else { setMsg('Saved.'); await refreshProfile() }
  }
  async function toggleCompany(on: boolean) {
    if (on) await supabase.rpc('opt_in', { p_target_type: 'company' })
    else await supabase.from('optins').delete().eq('target_type', 'company')
    const { data } = await supabase.from('optins').select('*'); setOptins((data ?? []) as OptIn[])
  }
  async function unsubscribe(id: string) {
    await supabase.from('optins').delete().eq('id', id)
    setOptins((o) => o.filter((x) => x.id !== id))
  }

  const field = (k: keyof typeof f, label: string) => (
    <label>{label}<input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  )

  if (!session) {
    return (
      <div className="split">
        <div className="main-col card" style={{ maxWidth: 560 }}>
          <div className="tabs">
            <button className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>Sign in</button>
            <button className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>Create account</button>
          </div>
          <form className="stack" onSubmit={mode === 'in' ? signIn : signUp}>
            <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
            <label>Password<input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
            {mode === 'up' && (
              <>
                <div className="form-grid">{field('first_name', 'First name')}{field('last_name', 'Last name')}{field('home_city', 'Home city')}{field('home_state', 'Home state')}{field('home_zip', 'Home zip')}</div>
                <label className="inline"><input type="checkbox" checked={company} onChange={(e) => setCompany(e.target.checked)} /> Send me Treasure Route news, game alerts and deals</label>
                <label className="inline"><input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} /> I am 18 or older (required to win prizes)</label>
                <p className="small muted" style={{ margin: 0 }}>When you scan a booth's QR code, that booth and its Market can send you up to one message a week each about sales and events, delivered in your Treasure Route inbox. They never see your email or phone. You get no more than 3 such messages a week in total, and you can turn any sender, or all of them, off in Account.</p>
              </>
            )}
            {mode === 'up' && <p className="small muted" style={{ margin: 0 }}>By creating an account you agree to the <a href="#/legal/terms" target="_blank" rel="noopener">Terms of Service</a> and <a href="#/legal/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</p>}
            <button type="submit">{mode === 'in' ? 'Sign in' : 'Create free account'}</button>
            {mode === 'in' && <button type="button" className="ghost" onClick={async () => {
              if (!email) { setErr('Type your email first.'); return }
              let token: string | undefined
              try { token = await captchaToken() } catch (x) { setErr(errText(x)); return }
              await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname, captchaToken: token })
              setMsg('If that email has an account, a reset link is on its way.')
            }}>Forgot password?</button>}
            <Msg text={msg} /><Msg text={err} kind="error" />
          </form>
        </div>
        <aside className="side-col card">
          <h3>Demo accounts</h3>
          <p className="small muted">For trying the prototype. Each shows a different side of the app.</p>
          <div className="stack">
            {DEMO.map(([label, em]) => <button key={em} className="secondary" onClick={() => signIn(undefined, em)}>Sign in as {label}</button>)}
            <button className="secondary" onClick={async () => { setErr(null); const e = await startDemoRegister(); if (e) setErr(e) }}>Sign in as Market clerk</button>
            <p className="small muted" style={{ margin: 0 }}>The clerk demo opens the Route 66 Relics register the way a clerk sees it: checkout, coupons and the gate, with no owner tools.</p>
          </div>
        </aside>
      </div>
    )
  }

  const company_on = optins.some((o) => o.target_type === 'company')
  const others = optins.filter((o) => o.target_type !== 'company')
  return (
    <div className="split">
      <form className="main-col card stack" onSubmit={saveProfile}>
        <h1>My account</h1>
        <p className="muted">{session.user.email}{profile?.is_admin && <span className="pill" style={{ marginLeft: 8 }}>Admin</span>}</p>
        <div className="form-grid">{field('first_name', 'First name')}{field('last_name', 'Last name')}{field('home_city', 'Home city')}{field('home_state', 'Home state')}{field('home_zip', 'Home zip')}</div>
        <label className="inline"><input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} /> I am 18 or older (required to win prizes)</label>
        <div className="row"><button type="submit">Save</button><button type="button" className="secondary" onClick={() => supabase.auth.signOut()}>Sign out</button></div>
        <Msg text={msg} /><Msg text={err} kind="error" />
      </form>
      <aside className="side-col stack">
        <div className="card stack">
          <h3>Messages I get</h3>
          <label className="inline"><input type="checkbox" checked={company_on} onChange={(e) => toggleCompany(e.target.checked)} /> Treasure Route news and game alerts</label>
          <label className="inline"><input type="checkbox" checked={profile?.seller_messages ?? true} onChange={async (e) => {
            await supabase.from('profiles').update({ seller_messages: e.target.checked }).eq('id', profile!.id); await refreshProfile()
          }} /> Messages from Markets and booths I scan or follow</label>
          {others.length > 0 && <p className="small muted" style={{ margin: 0 }}>Senders you get messages from:</p>}
          {others.map((o) => {
            const nm = o.market_id ? dir.markets.find((m) => m.id === o.market_id)?.name : dir.storefronts.find((s) => s.id === o.storefront_id)?.name
            return <div key={o.id} className="row" style={{ justifyContent: 'space-between' }}><span className="small">{nm ?? 'A listing'}</span><button className="ghost small" onClick={() => unsubscribe(o.id)}>Turn off</button></div>
          })}
        </div>
        <div className="card">
          <h3>Delete my account</h3>
          <p className="small muted">Permanently removes your account, reviews, wallet and messages. Markets you own go back to unclaimed.</p>
          <button type="button" className="ghost" style={{ color: 'var(--coral-dark)' }} onClick={async () => {
            if (!confirm('Delete your Treasure Route account for good? This cannot be undone.')) return
            const { error } = await supabase.rpc('delete_my_account')
            if (error) { setErr(errText(error)); return }
            await supabase.auth.signOut()
          }}>Delete my account</button>
        </div>
      </aside>
    </div>
  )
}
