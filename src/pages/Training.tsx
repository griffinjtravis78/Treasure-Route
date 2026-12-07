import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import Scorm12API from 'scorm-again/scorm12'
import Scorm2004API from 'scorm-again/scorm2004'
import CrossFrameLMS from 'scorm-again/cross-frame-lms'
import { Msg } from '../components/ui'
import { useMarketAccess } from '../lib/features'
import { STATUS_LABEL, SCORM_ORIGIN, isDone, launchUrl } from '../lib/scorm'
import { useApp } from '../lib/state'
import { errText, supabase } from '../lib/supabase'
import { shortDate } from '../lib/util'
import { guidesFor, useMyRoles, GUIDES } from '../lib/guides'
import { marked } from 'marked'

export type MyTraining = { id: string; title: string; description: string | null; required: boolean; minutes: number | null; status: string; score: number | null; completed_at: string | null; last_opened_at: string | null }

/** Trainings for the signed-in person (or the clerk on a register). Empty list when Training is off for them. */
export function useMyTrainings() {
  const { session } = useApp()
  const [list, setList] = useState<MyTraining[] | null>(null)
  const reload = useCallback(async () => {
    if (!session) { setList([]); return }
    const { data } = await supabase.rpc('my_trainings')
    setList((data ?? []) as MyTraining[])
  }, [session])
  useEffect(() => { void reload() }, [reload])
  return { list, reload }
}

/** #/training (Learn): Courses — my courses and my team's progress — and Resources — the guides for my roles. */
export default function Training() {
  const { session } = useApp()
  const { list } = useMyTrainings()
  const { list: access } = useMarketAccess()
  const roles = useMyRoles()
  const [params] = useSearchParams()
  const [tab, setTab] = useState<'courses' | 'resources'>(params.get('tab') === 'resources' ? 'resources' : 'courses')
  if (!session) return <p><Link to="/account">Sign in</Link> to see Learn.</p>
  const owned = (access ?? []).filter((a) => a.role === 'owner' && a.modules.training)
  const left = (list ?? []).filter((t) => t.required && !isDone(t.status)).length
  const guides = guidesFor(roles ?? [])
  return (
    <div className="stack">
      <h1 style={{ marginBottom: 0 }}>Learn</h1>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'courses'} className={tab === 'courses' ? 'on' : ''} onClick={() => setTab('courses')}>Courses{left > 0 ? ` (${left} required)` : ''}</button>
        <button role="tab" aria-selected={tab === 'resources'} className={tab === 'resources' ? 'on' : ''} onClick={() => setTab('resources')}>Resources</button>
      </div>
      {tab === 'resources' ? (
        roles === null ? <p className="muted">Loading…</p> : guides.length === 0 ? <p className="muted">Guides appear here for Market owners, Market teams and Storefront owners.</p> : (
          <div className="stack">{(['Quick start', 'User guide'] as const).map((k) => (
            <div key={k} className="stack" style={{ gap: '.5rem' }}>
              <h2 style={{ margin: '.5rem 0 0', fontSize: '1.15rem' }}>{k === 'Quick start' ? 'Quick start guides' : 'User guides'}</h2>
              {guides.filter((g) => g.kind === k).map((g) => (
                <Link key={g.slug} to={`/learn/guide/${g.slug}`} className="card" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
                  <strong>{g.title}</strong><div className="small muted">{g.blurb}</div></Link>))}
            </div>))}</div>)
      ) : <>
        {list === null ? <p className="muted">Loading…</p> : list.length === 0 ? <p className="muted">No courses for you right now. Treasure Route adds courses here for Market owners, Market teams and Storefront owners. See <button type="button" className="link" onClick={() => setTab('resources')}>Resources</button> for the guides.</p> : <>
          {left > 0 && <Msg kind="warn" text={`${left} required training${left === 1 ? '' : 's'} still to finish.`} />}
          <div className="stack">{list.map((t) => (
            <div key={t.id} className="card row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ flex: '1 1 260px' }}>
                <strong>{t.title}</strong> {t.required && <span className="pill coral">Required</span>}
                {t.description && <p className="small" style={{ margin: '.2rem 0' }}>{t.description}</p>}
                <div className="small muted">{t.minutes ? `About ${t.minutes} minutes · ` : ''}{STATUS_LABEL[t.status] ?? t.status}
                  {t.completed_at ? ` on ${shortDate(t.completed_at)}` : ''}{t.score != null ? ` · score ${t.score}` : ''}</div>
              </div>
              <Link className={`btn ${isDone(t.status) ? 'secondary' : ''}`} to={`/training/${t.id}`}>{isDone(t.status) ? 'Review' : t.status === 'not attempted' ? 'Start' : 'Continue'}</Link>
            </div>))}</div>
        </>}
        {owned.map((a) => <TeamProgress key={a.market_id} marketId={a.market_id} name={a.name} />)}
      </>}
    </div>
  )
}

/** #/learn/guide/:slug — one guide, shown to the roles it is for. */
export function GuideView() {
  const { slug } = useParams()
  const roles = useMyRoles()
  const g = GUIDES.find((x) => x.slug === slug)
  if (roles === null) return <p className="muted">Loading…</p>
  if (!g || !guidesFor(roles).some((x) => x.slug === g.slug)) return <div className="stack"><p>This guide isn't available to you.</p><Link to="/learn">Back to Learn</Link></div>
  return (
    <div className="stack">
      <div className="row no-print" style={{ justifyContent: 'space-between' }}>
        <Link to="/learn?tab=resources">← Resources</Link>
        <button className="secondary" onClick={() => window.print()} title="Choose Save as PDF in the print dialog">Print / PDF</button>
      </div>
      <article className="card guide" dangerouslySetInnerHTML={{ __html: marked.parse(g.body, { async: false }) as string }} />
    </div>
  )
}

type TeamRow = { staff_id: string; name: string; title: string | null; trainings: { training_id: string; title: string; required: boolean; status: string; completed_at: string | null }[] }
function TeamProgress({ marketId, name }: { marketId: string; name: string }) {
  const [rows, setRows] = useState<TeamRow[] | null>(null)
  useEffect(() => { supabase.rpc('market_training_report', { p_market_id: marketId }).then(({ data }) => setRows((data ?? []) as TeamRow[])) }, [marketId])
  if (!rows?.length || !rows[0].trainings.length) return null
  const cols = rows[0].trainings
  return (
    <div className="card stack">
      <strong>{name}: team training</strong>
      <div className="table-wrap"><table>
        <thead><tr><th>Team member</th>{cols.map((c) => <th key={c.training_id}>{c.title}{c.required && ' *'}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.staff_id}><td>{r.name}{r.title && <div className="small muted">{r.title}</div>}</td>
          {r.trainings.map((t) => <td key={t.training_id} className="small">{isDone(t.status) ? <span className="pill">{STATUS_LABEL[t.status]}</span> : STATUS_LABEL[t.status] ?? t.status}</td>)}</tr>)}</tbody>
      </table></div>
      <p className="small muted" style={{ margin: 0 }}>* Required. Clerks take trainings on the register after signing in with their PIN, or on their own login.</p>
    </div>
  )
}

type Opened = { id: string; title: string; scorm_version: '1.2' | '2004'; launch_path: string; status: string; cmi: Record<string, unknown> | null; preview: boolean }
type Api = { on: (e: string, cb: (...a: unknown[]) => void) => void; loadFromJSON: (j: object) => void; cmi: Record<string, any> } // eslint-disable-line @typescript-eslint/no-explicit-any

/** #/training/:id — plays a SCORM course in a frame and saves progress as the course reports it. */
export function TrainingPlayer() {
  const { id } = useParams()
  const { session, profile } = useApp()
  const [t, setT] = useState<Opened | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const apiRef = useRef<Api | null>(null)
  const lastSave = useRef(Date.now())

  const save = useCallback(async () => {
    const api = apiRef.current; if (!api || !t) return
    const c = api.cmi
    let status: string; let score: number | null; let resume: object
    if (t.scorm_version === '1.2') {
      status = c.core?.lesson_status || 'incomplete'
      score = c.core?.score?.raw !== '' && c.core?.score?.raw != null ? Number(c.core.score.raw) : null
      resume = { core: { lesson_location: c.core?.lesson_location ?? '', lesson_status: status, score: { raw: c.core?.score?.raw ?? '' } }, suspend_data: c.suspend_data ?? '' }
    } else {
      status = c.success_status === 'passed' || c.success_status === 'failed' ? c.success_status : (c.completion_status && c.completion_status !== 'unknown' ? c.completion_status : 'incomplete')
      const raw = c.score?.raw; const scaled = c.score?.scaled
      score = raw !== '' && raw != null ? Number(raw) : scaled !== '' && scaled != null ? Math.round(Number(scaled) * 100) : null
      resume = { location: c.location ?? '', suspend_data: c.suspend_data ?? '', completion_status: c.completion_status ?? 'unknown', success_status: c.success_status ?? 'unknown', score: { raw: raw ?? '', scaled: scaled ?? '' } }
    }
    const secs = Math.round((Date.now() - lastSave.current) / 1000); lastSave.current = Date.now()
    if (Number.isNaN(score as number)) score = null
    const { data, error } = await supabase.rpc('training_save', { p_training_id: t.id, p_cmi: resume, p_status: status, p_score: score, p_session_seconds: secs })
    if (error) setErr(errText(error))
    else setSaved((data as { completed: boolean }).completed ? 'Complete. Your progress is saved.' : 'Progress saved.')
  }, [t])

  useEffect(() => {
    if (!session || !id) return
    supabase.rpc('training_open', { p_training_id: id }).then(({ data, error }) => { if (error) setErr(errText(error)); else setT(data as Opened) })
  }, [session, id])

  useEffect(() => {
    if (!t) return
    const learnerName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || profile?.email || 'Learner'
    const opts = { autocommit: true, autocommitSeconds: 30, logLevel: 5 }
    const api = (t.scorm_version === '1.2' ? new Scorm12API(opts) : new Scorm2004API(opts)) as unknown as Api
    const prior = (t.cmi ?? {}) as Record<string, unknown>
    const resuming = t.status !== 'not attempted' && !!t.cmi
    if (t.scorm_version === '1.2') api.loadFromJSON({ ...prior, core: { ...((prior.core as object) ?? {}), student_id: session!.user.id, student_name: learnerName, entry: resuming ? 'resume' : 'ab-initio' } })
    else api.loadFromJSON({ ...prior, learner_id: session!.user.id, learner_name: learnerName, entry: resuming ? 'resume' : 'ab-initio' })
    apiRef.current = api
    const events = t.scorm_version === '1.2' ? ['LMSCommit', 'LMSFinish'] : ['Commit', 'Terminate']
    // A course often commits several times in a row: save once it settles.
    let pending: ReturnType<typeof setTimeout> | undefined
    const soon = () => { clearTimeout(pending); pending = setTimeout(() => { void save() }, 1200) }
    events.forEach((e) => api.on(e, soon))
    new CrossFrameLMS(api as never, SCORM_ORIGIN)
    const timer = setInterval(() => { void save() }, 60_000)
    const leave = () => { void save() }
    window.addEventListener('pagehide', leave)
    return () => { clearInterval(timer); clearTimeout(pending); window.removeEventListener('pagehide', leave); void save(); apiRef.current = null }
  }, [t, save, session, profile])

  if (!session) return <p><Link to="/account">Sign in</Link> to take this training.</p>
  if (err && !t) return <div className="stack"><Msg kind="error" text={err} /><Link to="/learn">Back to Learn</Link></div>
  if (!t) return <p className="muted">Opening the course…</p>
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <h1 style={{ margin: 0, fontSize: '1.4rem' }}>{t.title}{t.preview && <span className="pill muted">Admin preview</span>}</h1>
        <div className="row small"><span className="muted" aria-live="polite">{saved}</span><Link to="/learn" onClick={() => { void save() }}>Done for now</Link></div>
      </div>
      <Msg kind="error" text={err} />
      <iframe title={t.title} src={launchUrl(t.id, t.launch_path)} allow="fullscreen; autoplay"
        style={{ width: '100%', height: '78vh', border: '1px solid var(--line)', borderRadius: 12, background: '#fff' }} />
      <p className="small muted" style={{ margin: 0 }}>Your place is saved as you go. If the course does not load, check your connection, then reopen it.</p>
    </div>
  )
}
