import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { errText, supabase } from '../lib/supabase'
import { atLeast, type Level } from '../lib/features'
import { money, shortDate } from '../lib/util'
import { Msg } from './ui'

type Vendor = { id: string; name: string; vendor_code: string | null; status: string; markdown_mode: 'none' | 'market' | 'own' }
type Space = { id: string; label: string }
type Rule = { id: string; vendor_id: string | null; after_days: number; pct_off: number; min_price_cents: number }
type Audit = { id: string; vendor_id: string; space_id: string | null; audited_at: string; result: 'pass' | 'attention' | 'fail'; checks: Record<string, boolean>; notes: string | null
  follow_up_on: string | null; vendor_response: string | null; responded_at: string | null; resolved_at: string | null; resolution: string | null }
type Item = { id: string; sku: string; title: string; vendor_id: string; price_cents: number; created_at: string }

export const CHECKS: [string, string][] = [
  ['tagged', 'Every item tagged'], ['priced', 'Prices readable'], ['clean', 'Clean and dusted'], ['in_bounds', 'Inside booth lines, aisle clear'],
  ['safe', 'Safe: cords, glass, heavy items secure'], ['stocked', 'Well stocked'], ['signage', 'Booth sign up'],
]
export const RESULT_LABEL = { pass: 'Pass', attention: 'Needs attention', fail: 'Fail' } as const
const RESULT_CLS = { pass: '', attention: 'coral', fail: 'coral' } as const
const dollars = (c: number) => money(c / 100)
const daysOld = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 864e5)
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })

/** Vendors & Booths > Audits & markdowns: walk-through checklists, the markdown schedules vendors opt into, and aging inventory. */
export default function AuditsMarkdowns({ marketId, level }: { marketId: string; level: Level }) {
  const [view, setView] = useState<'audits' | 'markdowns' | 'aging'>('audits')
  const [vendors, setVendors] = useState<Vendor[]>([])
  const [spaces, setSpaces] = useState<Space[]>([])
  const [rules, setRules] = useState<Rule[]>([])
  const [audits, setAudits] = useState<Audit[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }
  const canEdit = atLeast(level, 'edit'); const canManage = atLeast(level, 'manage')

  const load = useCallback(async () => {
    const [v, s, r, a, i] = await Promise.all([
      supabase.from('vm_vendors').select('id, name, vendor_code, status, markdown_mode').eq('market_id', marketId).in('status', ['active', 'applicant']).order('vendor_code'),
      supabase.from('vm_spaces').select('id, label').eq('market_id', marketId).order('label'),
      supabase.from('vm_markdown_rules').select('*').eq('market_id', marketId).order('after_days'),
      supabase.from('vm_audits').select('*').eq('market_id', marketId).order('audited_at', { ascending: false }).limit(500),
      supabase.from('vm_items').select('id, sku, title, vendor_id, price_cents, created_at').eq('market_id', marketId).eq('status', 'available').order('created_at').limit(2000),
    ])
    setVendors((v.data ?? []) as Vendor[]); setSpaces((s.data ?? []) as Space[]); setRules((r.data ?? []) as Rule[])
    setAudits((a.data ?? []) as Audit[]); setItems((i.data ?? []) as Item[])
  }, [marketId])
  useEffect(() => { void load() }, [load])
  const vName = (id: string) => { const v = vendors.find((x) => x.id === id); return v ? `${v.vendor_code ?? ''} ${v.name}`.trim() : '—' }
  const pctFor = (it: Item) => {
    const v = vendors.find((x) => x.id === it.vendor_id); if (!v || v.markdown_mode === 'none') return 0
    const age = daysOld(it.created_at)
    return Math.max(0, ...rules.filter((r) => (v.markdown_mode === 'own' ? r.vendor_id === v.id : r.vendor_id === null) && age >= r.after_days && it.price_cents >= r.min_price_cents).map((r) => Number(r.pct_off)))
  }

  return (
    <div className="stack">
      <div className="tabs" role="tablist" aria-label="Audits and markdowns">
        {([['audits', 'Booth audits'], ['markdowns', 'Markdown schedules'], ['aging', 'Aging inventory']] as const).map(([k, l]) =>
          <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>)}
      </div>
      <Msg text={msg} /><Msg text={err} kind="error" />
      {view === 'audits' && <Audits {...{ marketId, vendors, spaces, audits, vName, canEdit, canManage, ok, fail, load }} />}
      {view === 'markdowns' && <Markdowns {...{ marketId, vendors, rules, canEdit, canManage, ok, fail, load }} />}
      {view === 'aging' && <Aging {...{ items, vName, pctFor }} />}
    </div>
  )
}

type Ctx = { ok: (t: string) => void; fail: (e: unknown) => void; load: () => Promise<void> }

function Audits({ marketId, vendors, spaces, audits, vName, canEdit, canManage, ok, fail, load }: Ctx & { marketId: string; vendors: Vendor[]; spaces: Space[]; audits: Audit[]; vName: (id: string) => string; canEdit: boolean; canManage: boolean }) {
  const blank = { vendor_id: '', space_id: '', notes: '', follow_up_on: '', checks: Object.fromEntries(CHECKS.map(([k]) => [k, true])) as Record<string, boolean> }
  const [f, setF] = useState(blank)
  const [open, setOpen] = useState(false)
  const issues = CHECKS.filter(([k]) => !f.checks[k]).length
  const suggested: Audit['result'] = issues === 0 ? 'pass' : issues <= 2 && f.checks.safe ? 'attention' : 'fail'
  const [result, setResult] = useState<Audit['result'] | ''>('')

  async function save(e: FormEvent) {
    e.preventDefault()
    const r = result || suggested
    if (r !== 'pass' && !f.notes.trim()) { fail('Write a note telling the vendor what to fix.'); return }
    const { error } = await supabase.from('vm_audits').insert({ market_id: marketId, vendor_id: f.vendor_id, space_id: f.space_id || null, result: r, checks: f.checks,
      notes: f.notes.trim() || null, follow_up_on: r === 'pass' ? null : f.follow_up_on || null })
    if (error) { fail(error); return }
    ok(`Audit saved for ${vName(f.vendor_id)}.${r !== 'pass' ? ' The vendor sees it in their Storefront dashboard and can reply.' : ''}`)
    setF(blank); setResult(''); setOpen(false); await load()
  }
  async function resolve(a: Audit) {
    const t = prompt(`Close the follow-up for ${vName(a.vendor_id)}? What was done:`)
    if (!t) return
    const { error } = await supabase.from('vm_audits').update({ resolved_at: new Date().toISOString(), resolution: t.slice(0, 500) }).eq('id', a.id)
    if (error) fail(error); else { ok('Follow-up closed.'); await load() }
  }
  async function remove(a: Audit) {
    if (!confirm('Delete this audit? This cannot be undone.')) return
    const { error } = await supabase.from('vm_audits').delete().eq('id', a.id)
    if (error) fail(error); else { ok('Audit deleted.'); await load() }
  }

  const last = (vid: string) => audits.find((a) => a.vendor_id === vid)
  const openIssues = audits.filter((a) => a.result !== 'pass' && !a.resolved_at)
  const neverOr30 = vendors.filter((v) => { const l = last(v.id); return !l || Date.now() - new Date(l.audited_at).getTime() > 30 * 864e5 })

  return (
    <div className="stack">
      <div className="grid">
        {[['Open follow-ups', openIssues.length], ['Past due follow-ups', openIssues.filter((a) => a.follow_up_on && a.follow_up_on < today()).length],
          ['Booths not audited in 30 days', neverOr30.length], ['Audits this month', audits.filter((a) => a.audited_at.slice(0, 7) === today().slice(0, 7)).length]].map(([l, v]) =>
          <div key={l as string} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--teal)' }}>{v}</div></div>)}
      </div>
      {canEdit && !open && <div><button onClick={() => setOpen(true)} disabled={!vendors.length}>Audit a booth</button>{!vendors.length && <span className="small muted"> Add vendors first.</span>}</div>}
      {open && (
        <form className="card stack" onSubmit={save}>
          <strong>Booth audit</strong>
          <div className="form-grid">
            <label>Vendor<select required value={f.vendor_id} onChange={(e) => setF({ ...f, vendor_id: e.target.value })}><option value="">Choose…</option>
              {vendors.map((v) => <option key={v.id} value={v.id}>{vName(v.id)}{last(v.id) ? ` · last ${shortDate(last(v.id)!.audited_at)}` : ' · never audited'}</option>)}</select></label>
            <label>Space (optional)<select value={f.space_id} onChange={(e) => setF({ ...f, space_id: e.target.value })}><option value="">—</option>{spaces.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
          </div>
          <fieldset className="audit-checks"><legend>Checklist: untick anything that needs fixing</legend>
            {CHECKS.map(([k, l]) => <label key={k} className="inline"><input type="checkbox" checked={f.checks[k]} onChange={(e) => setF({ ...f, checks: { ...f.checks, [k]: e.target.checked } })} /><span>{l}</span></label>)}
          </fieldset>
          <div className="form-grid">
            <label>Result<select value={result || suggested} onChange={(e) => setResult(e.target.value as Audit['result'])}>
              {(['pass', 'attention', 'fail'] as const).map((r) => <option key={r} value={r}>{RESULT_LABEL[r]}{r === suggested ? ' (suggested)' : ''}</option>)}</select></label>
            {(result || suggested) !== 'pass' && <label>Fix by<input type="date" value={f.follow_up_on} min={today()} onChange={(e) => setF({ ...f, follow_up_on: e.target.value })} /></label>}
          </div>
          <label>Notes for the vendor<textarea rows={3} maxLength={1000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. Three items on the top shelf have no tag; the lamp cord crosses the aisle." /></label>
          <div className="row"><button type="submit">Save audit</button><button type="button" className="ghost" onClick={() => { setOpen(false); setF(blank); setResult('') }}>Cancel</button></div>
        </form>
      )}
      {openIssues.length > 0 && <h3 style={{ margin: 0 }}>Open follow-ups</h3>}
      {openIssues.map((a) => <AuditCard key={a.id} a={a} who={vName(a.vendor_id)} actions={<>
        {canEdit && <button className="secondary" onClick={() => resolve(a)}>Close follow-up</button>}
        {canManage && <button className="ghost" onClick={() => remove(a)}>Delete</button>}</>} />)}
      <h3 style={{ margin: 0 }}>Booths</h3>
      <div className="table-wrap"><table>
        <thead><tr><th>Vendor</th><th>Last audit</th><th>Result</th><th>Audits</th></tr></thead>
        <tbody>{vendors.map((v) => { const l = last(v.id); return (
          <tr key={v.id}><td>{vName(v.id)}</td><td className="small">{l ? shortDate(l.audited_at) : <span className="muted">Never</span>}</td>
            <td>{l && <span className={`pill ${RESULT_CLS[l.result]}`}>{RESULT_LABEL[l.result]}{l.result !== 'pass' && l.resolved_at ? ', fixed' : ''}</span>}</td>
            <td className="small">{audits.filter((a) => a.vendor_id === v.id).length}</td></tr>) })}</tbody>
      </table></div>
    </div>
  )
}

export function AuditCard({ a, who, actions }: { a: Audit; who: string; actions?: ReactNode }) {
  const missed = CHECKS.filter(([k]) => a.checks[k] === false).map(([, l]) => l)
  const late = !a.resolved_at && a.follow_up_on && a.follow_up_on < today()
  return (
    <div className="card stack" style={{ gap: '.35rem' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{who}</strong>
        <span className="small">{shortDate(a.audited_at)} <span className={`pill ${RESULT_CLS[a.result]}`}>{RESULT_LABEL[a.result]}</span></span>
      </div>
      {missed.length > 0 && <div className="small">To fix: {missed.join(' · ')}</div>}
      {a.notes && <div className="small" style={{ whiteSpace: 'pre-wrap' }}>{a.notes}</div>}
      {a.follow_up_on && !a.resolved_at && <div className="small" style={late ? { color: 'var(--coral-dark)', fontWeight: 600 } : undefined}>{late ? 'Past due: ' : 'Fix by '}{shortDate(a.follow_up_on)}</div>}
      {a.vendor_response && <div className="small"><strong>Vendor replied {a.responded_at ? shortDate(a.responded_at) : ''}:</strong> {a.vendor_response}</div>}
      {a.resolved_at && <div className="small muted">Closed {shortDate(a.resolved_at)}: {a.resolution}</div>}
      {actions && <div className="row">{actions}</div>}
    </div>
  )
}

export function ScheduleEditor({ rules, onAdd, onRemove, disabled }: { rules: Rule[]; onAdd: (r: { after_days: number; pct_off: number; min_price_cents: number }) => void; onRemove: (r: Rule) => void; disabled?: boolean }) {
  const [f, setF] = useState({ days: '30', pct: '10', min: '' })
  return (
    <div className="stack" style={{ gap: '.5rem' }}>
      {rules.length === 0 ? <p className="small muted" style={{ margin: 0 }}>No steps yet.</p> : (
        <table className="small"><tbody>{rules.map((r) => <tr key={r.id}><td>After <strong>{r.after_days} days</strong> on the floor</td><td><strong>{Number(r.pct_off)}% off</strong></td>
          <td>{r.min_price_cents ? `items ${dollars(r.min_price_cents)} and up` : 'all items'}</td><td>{!disabled && <button className="ghost" onClick={() => onRemove(r)}>Remove</button>}</td></tr>)}</tbody></table>)}
      {!disabled && <div className="row">
        <label className="inline">After<input type="number" min={1} max={730} value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} style={{ width: 80 }} />days,</label>
        <label className="inline"><input type="number" min={1} max={90} value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} style={{ width: 70 }} />% off</label>
        <label className="inline">for items $<input type="number" min={0} step="1" value={f.min} placeholder="0" onChange={(e) => setF({ ...f, min: e.target.value })} style={{ width: 80 }} />and up</label>
        <button type="button" className="secondary" onClick={() => onAdd({ after_days: Number(f.days), pct_off: Number(f.pct), min_price_cents: Math.round(Number(f.min || 0) * 100) })}>Add step</button>
      </div>}
    </div>
  )
}

function Markdowns({ marketId, vendors, rules, canEdit, canManage, ok, fail, load }: Ctx & { marketId: string; vendors: Vendor[]; rules: Rule[]; canEdit: boolean; canManage: boolean }) {
  const market = rules.filter((r) => r.vendor_id === null)
  async function add(vendor_id: string | null, r: { after_days: number; pct_off: number; min_price_cents: number }) {
    const { error } = await supabase.from('vm_markdown_rules').insert({ market_id: marketId, vendor_id, ...r })
    if (error) fail(error.code === '23505' ? 'There is already a step at that many days.' : error); else { ok('Step added.'); await load() }
  }
  async function remove(r: Rule) {
    const { error } = await supabase.from('vm_markdown_rules').delete().eq('id', r.id)
    if (error) fail(error); else { ok('Step removed.'); await load() }
  }
  async function mode(v: Vendor, m: string) {
    if (!confirm(`Change ${v.name}'s markdowns? Only do this when the vendor has asked you to. The change is logged.`)) return
    const { error } = await supabase.rpc('set_markdown_mode', { p_vendor_id: v.id, p_mode: m })
    if (error) fail(error); else { ok('Saved.'); await load() }
  }
  const MODE = { none: 'No markdowns', market: 'Market schedule', own: 'Their own schedule' }
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>Markdowns take money off automatically at checkout once an item has been on the floor long enough. The tag price does not change. Each vendor decides: no markdowns (the default), your Market's schedule, or a schedule of their own. Vendors can choose for themselves in their Storefront dashboard.</p>
      <div className="card stack"><strong>Your Market's schedule</strong>
        <ScheduleEditor rules={market} disabled={!canManage} onAdd={(r) => add(null, r)} onRemove={remove} />
        {!canManage && <p className="small muted" style={{ margin: 0 }}>Changing the Market schedule needs Audits & markdowns: Manage.</p>}
      </div>
      <div className="table-wrap"><table>
        <thead><tr><th>Vendor</th><th>Markdowns</th><th>Their steps</th></tr></thead>
        <tbody>{vendors.map((v) => (
          <tr key={v.id}><td>{v.vendor_code} {v.name}</td>
            <td>{canEdit ? <select aria-label={`${v.name} markdowns`} value={v.markdown_mode} onChange={(e) => mode(v, e.target.value)}>
              {Object.entries(MODE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> : MODE[v.markdown_mode]}</td>
            <td className="small">{v.markdown_mode === 'own' ? (rules.filter((r) => r.vendor_id === v.id).map((r) => `${r.after_days}d ${Number(r.pct_off)}%`).join(' · ') || 'None set yet') : v.markdown_mode === 'market' ? 'Market schedule' : '—'}</td></tr>))}</tbody>
      </table></div>
    </div>
  )
}

function Aging({ items, vName, pctFor }: { items: Item[]; vName: (id: string) => string; pctFor: (i: Item) => number }) {
  const [min, setMin] = useState(60)
  const buckets: [string, (d: number) => boolean][] = [['Under 30 days', (d) => d < 30], ['30–59 days', (d) => d >= 30 && d < 60], ['60–89 days', (d) => d >= 60 && d < 90], ['90 days or more', (d) => d >= 90]]
  const old = items.filter((i) => daysOld(i.created_at) >= min)
  return (
    <div className="stack">
      <div className="grid">{buckets.map(([l, f]) => { const g = items.filter((i) => f(daysOld(i.created_at))); return (
        <div key={l} className="card"><div className="small muted">{l}</div><div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--teal)' }}>{g.length}</div><div className="small muted">{dollars(g.reduce((t, i) => t + i.price_cents, 0))} on the floor</div></div>) })}</div>
      <label className="inline">Show items on the floor at least<input type="number" min={0} value={min} onChange={(e) => setMin(Number(e.target.value))} style={{ width: 80 }} />days</label>
      <div className="table-wrap"><table>
        <thead><tr><th>Tag</th><th>Item</th><th>Vendor</th><th>Price</th><th>Days</th><th>Markdown now</th></tr></thead>
        <tbody>{old.slice().reverse().slice(0, 300).map((i) => { const p = pctFor(i); return (
          <tr key={i.id}><td className="serial">{i.sku}</td><td>{i.title}</td><td className="small">{vName(i.vendor_id)}</td><td>{dollars(i.price_cents)}</td>
            <td>{daysOld(i.created_at)}</td><td>{p ? <span className="pill">{p}% off: {dollars(i.price_cents - Math.round(i.price_cents * p / 100))}</span> : <span className="muted small">None</span>}</td></tr>) })}</tbody>
      </table></div>
      {old.length > 300 && <p className="small muted">Showing the oldest 300 of {old.length}.</p>}
    </div>
  )
}
