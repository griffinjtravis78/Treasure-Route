import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { errText, supabase } from '../lib/supabase'
import { AUDIENCES, STATUS_LABEL, audienceLabel, deletePackageFiles, readPackage, uploadPackage, type Audience, type Package } from '../lib/scorm'
import { shortDate } from '../lib/util'
import { csv } from './OwnerTools'
import { Msg } from './ui'

type Training = { id: string; title: string; description: string | null; scorm_version: string; launch_path: string; file_count: number; size_bytes: number
  audiences: Audience[]; required: boolean; minutes: number | null; status: 'draft' | 'published' | 'archived'; created_at: string; updated_at: string }
type ReportRow = { name: string; email: string | null; via: string; market: string | null; status: string; score: number | null; minutes: number; opens: number; last_opened_at: string; completed_at: string | null }
type Form = { id: string | null; title: string; description: string; audiences: Audience[]; required: boolean; minutes: string }
const blank: Form = { id: null, title: '', description: '', audiences: [], required: false, minutes: '' }
const mb = (n: number) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`

/** Admin → Training: upload SCORM courses, choose who takes them, publish, and see who has finished. */
export default function TrainingAdmin() {
  const [list, setList] = useState<Training[]>([])
  const [counts, setCounts] = useState<Record<string, { done: number; started: number }>>({})
  const [f, setF] = useState<Form>(blank)
  const [pkg, setPkg] = useState<Package | null>(null)
  const [fileName, setFileName] = useState('')
  const [progress, setProgress] = useState<string | null>(null)
  const [report, setReport] = useState<{ t: Training; rows: ReportRow[] } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [t, p] = await Promise.all([
      supabase.from('tr_trainings').select('*').order('status').order('sort').order('title'),
      supabase.from('tr_training_progress').select('training_id, status'),
    ])
    setList((t.data ?? []) as Training[])
    const c: Record<string, { done: number; started: number }> = {}
    for (const r of (p.data ?? []) as { training_id: string; status: string }[]) {
      c[r.training_id] ??= { done: 0, started: 0 }
      c[r.training_id].started++; if (r.status === 'completed' || r.status === 'passed') c[r.training_id].done++
    }
    setCounts(c)
  }, [])
  useEffect(() => { void load() }, [load])

  async function pick(file: File | undefined) {
    setErr(null); setPkg(null); setFileName('')
    if (!file) return
    if (file.size > 500 * 1048576) { setErr('That zip is over 500 MB. Compress the videos or split the course.'); return }
    try {
      const p = readPackage(new Uint8Array(await file.arrayBuffer()))
      const big = p.files.find((x) => x.data.length > 100 * 1048576)
      if (big) { setErr(`${big.path} is over 100 MB, the most one file can be. Compress it and export again.`); return }
      setPkg(p); setFileName(file.name)
      if (!f.title && p.title) setF((x) => ({ ...x, title: p.title!.slice(0, 120) }))
    } catch (e) { setErr(errText(e)) }
  }

  async function save(e: FormEvent) {
    e.preventDefault(); setErr(null); setMsg(null)
    if (!f.audiences.length) { setErr('Choose at least one group who can take this training.'); return }
    if (!f.id && !pkg) { setErr('Choose the SCORM zip to upload.'); return }
    const minutes = f.minutes ? Math.round(Number(f.minutes)) : null
    const { data: id, error } = await supabase.rpc('admin_training_save', { p_id: f.id, p_title: f.title, p_description: f.description, p_version: pkg?.version ?? null,
      p_launch: pkg?.launch ?? null, p_audiences: f.audiences, p_required: f.required, p_minutes: minutes, p_file_count: f.id ? null : 0, p_size: f.id ? null : 0 })
    if (error) { setErr(errText(error)); return }
    if (pkg) {
      try {
        setProgress('Uploading…')
        await uploadPackage(id as string, pkg, (d, t) => setProgress(`Uploading ${d} of ${t} files…`))
        const { error: e2 } = await supabase.rpc('admin_training_save', { p_id: id, p_title: f.title, p_description: f.description, p_version: pkg.version, p_launch: pkg.launch,
          p_audiences: f.audiences, p_required: f.required, p_minutes: minutes, p_file_count: pkg.files.length, p_size: pkg.size })
        if (e2) throw e2
      } catch (x) { setProgress(null); setErr(errText(x)); await load(); return }
      setProgress(null)
    }
    setMsg(f.id ? 'Training saved.' : 'Uploaded as a draft. Preview it, then publish it so learners can see it.')
    setF(blank); setPkg(null); setFileName(''); await load()
  }

  async function status(t: Training, s: Training['status']) {
    const { error } = await supabase.rpc('admin_training_status', { p_id: t.id, p_status: s })
    if (error) setErr(errText(error)); else { setMsg(s === 'published' ? `“${t.title}” is live for ${t.audiences.map(audienceLabel).join(', ')}.` : s === 'archived' ? 'Archived: learners no longer see it; their records are kept.' : 'Back to draft.'); await load() }
  }
  async function remove(t: Training) {
    if (!confirm(`Delete “${t.title}”, its files and every learner's progress? This cannot be undone. To hide it but keep records, archive it instead.`)) return
    setProgress('Deleting files…')
    try { await deletePackageFiles(t.id) } catch { /* the record goes either way */ }
    const { error } = await supabase.rpc('admin_training_delete', { p_id: t.id })
    setProgress(null)
    if (error) setErr(errText(error)); else { setMsg('Deleted.'); await load() }
  }
  async function showReport(t: Training) {
    const { data, error } = await supabase.rpc('admin_training_report', { p_id: t.id })
    if (error) setErr(errText(error)); else setReport({ t, rows: (data ?? []) as ReportRow[] })
  }
  const toggleAud = (a: Audience) => setF((x) => ({ ...x, audiences: x.audiences.includes(a) ? x.audiences.filter((y) => y !== a) : [...x.audiences, a] }))
  const all = f.audiences.length === AUDIENCES.length

  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>Upload SCORM 1.2 or 2004 courses and choose who takes them. Learners find them under <strong>Training</strong> once the Training module is on for their Market (Provisioning). Completions are tracked per person, including clerks on a register.</p>
      <Msg text={msg} /><Msg text={err} kind="error" />

      <form className="card stack" onSubmit={save}>
        <strong>{f.id ? 'Edit training' : 'Add a training'}</strong>
        <label>{f.id ? 'Replace the course files (optional)' : 'SCORM package (.zip)'}
          <input type="file" accept=".zip,application/zip" onChange={(e) => pick(e.target.files?.[0])} /></label>
        {pkg && <p className="small" style={{ margin: 0 }}>{fileName}: SCORM {pkg.version}, {pkg.files.length} files, {mb(pkg.size)}. Opens at <code>{pkg.launch}</code>.</p>}
        <div className="form-grid">
          <label>Title<input required maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label>About how long (minutes)<input type="number" min={1} max={600} value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></label>
          <label className="span2">Description (optional)<textarea maxLength={1000} rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        </div>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="small"><strong>Who can take it</strong></legend>
          {AUDIENCES.map((a) => <label key={a.key} className="radio-line"><input type="checkbox" checked={f.audiences.includes(a.key)} onChange={() => toggleAud(a.key)} /> {a.label}</label>)}
          <button type="button" className="link small" onClick={() => setF({ ...f, audiences: all ? [] : AUDIENCES.map((a) => a.key) })}>{all ? 'Clear all' : 'All three'}</button>
        </fieldset>
        <label className="radio-line"><input type="checkbox" checked={f.required} onChange={(e) => setF({ ...f, required: e.target.checked })} /> Required (listed first and flagged until done)</label>
        <div className="row">
          <button type="submit" disabled={!!progress}>{progress ?? (f.id ? 'Save changes' : 'Upload as draft')}</button>
          {f.id && <button type="button" className="ghost" onClick={() => { setF(blank); setPkg(null); setFileName('') }}>Cancel</button>}
        </div>
      </form>

      {list.length === 0 ? <p className="muted">No trainings yet.</p> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Training</th><th>Who</th><th>Status</th><th>Done</th><th></th></tr></thead>
          <tbody>{list.map((t) => (
            <tr key={t.id}>
              <td><strong>{t.title}</strong>{t.required && <span className="pill coral">Required</span>}
                <div className="small muted">SCORM {t.scorm_version} · {t.file_count} files · {mb(t.size_bytes)}{t.minutes ? ` · ~${t.minutes} min` : ''} · updated {shortDate(t.updated_at)}</div></td>
              <td className="small">{t.audiences.map(audienceLabel).join(', ') || <span className="muted">Nobody yet</span>}</td>
              <td><span className={`pill ${t.status === 'published' ? '' : 'muted'}`}>{t.status === 'published' ? 'Live' : t.status === 'draft' ? 'Draft' : 'Archived'}</span></td>
              <td className="small">{counts[t.id] ? `${counts[t.id].done} done · ${counts[t.id].started} started` : '—'}</td>
              <td className="row" style={{ flexWrap: 'wrap', gap: '.3rem' }}>
                <Link className="btn secondary" to={`/training/${t.id}`}>Preview</Link>
                {t.status !== 'published' ? <button onClick={() => status(t, 'published')}>Publish</button> : <button className="secondary" onClick={() => status(t, 'archived')}>Archive</button>}
                {t.status === 'archived' && <button className="ghost" onClick={() => status(t, 'draft')}>To draft</button>}
                <button className="ghost" onClick={() => { setF({ id: t.id, title: t.title, description: t.description ?? '', audiences: t.audiences, required: t.required, minutes: t.minutes ? String(t.minutes) : '' }); setPkg(null); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Edit</button>
                <button className="ghost" onClick={() => showReport(t)}>Results</button>
                <button className="ghost" onClick={() => remove(t)}>Delete</button>
              </td>
            </tr>))}</tbody>
        </table></div>
      )}

      {report && (
        <div className="card stack">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>Results: {report.t.title}</strong>
            <div className="row">
              <button className="secondary" disabled={!report.rows.length} onClick={() => csv(`${report.t.title} results.csv`, [['Name', 'Email', 'Signed in by', 'Market', 'Status', 'Score', 'Minutes', 'Times opened', 'Last opened', 'Completed'],
                ...report.rows.map((r) => [r.name, r.email, r.via, r.market, STATUS_LABEL[r.status] ?? r.status, r.score, r.minutes, r.opens, r.last_opened_at.slice(0, 10), r.completed_at?.slice(0, 10) ?? ''])])}>CSV</button>
              <button className="ghost" onClick={() => setReport(null)}>Close</button></div>
          </div>
          {report.rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nobody has opened it yet.</p> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Learner</th><th>Market</th><th>Status</th><th className="n">Score</th><th className="n">Minutes</th><th>Last opened</th></tr></thead>
              <tbody>{report.rows.map((r, i) => <tr key={i}><td>{r.name}<div className="small muted">{r.email ?? ''}{r.via === 'register' ? ' · on a register' : ''}</div></td>
                <td className="small">{r.market ?? '—'}</td><td>{STATUS_LABEL[r.status] ?? r.status}{r.completed_at && <div className="small muted">{shortDate(r.completed_at)}</div>}</td>
                <td className="n">{r.score ?? ''}</td><td className="n">{r.minutes}</td><td className="small">{shortDate(r.last_opened_at)}</td></tr>)}</tbody>
            </table></div>)}
        </div>
      )}
      <p className="small muted" style={{ margin: 0 }}>Course files are stored in a public folder with an unguessable address, so don't put private information inside a course.</p>
    </div>
  )
}
