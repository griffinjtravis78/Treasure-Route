import { useCallback, useEffect, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { AuditCard, ScheduleEditor } from './AuditsMarkdowns'
import { Msg } from './ui'

type Rule = { id: string; vendor_id: string | null; after_days: number; pct_off: number; min_price_cents: number }
type Audit = Parameters<typeof AuditCard>[0]['a']

/** The vendor's side of audits and markdowns: choose a markdown schedule and answer booth audits. */
export default function VendorBooth({ marketId, marketName, vendorId, mode: initial }: { marketId: string; marketName?: string; vendorId: string; mode: 'none' | 'market' | 'own' }) {
  const [mode, setMode] = useState(initial)
  const [rules, setRules] = useState<Rule[]>([])
  const [audits, setAudits] = useState<Audit[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }
  const load = useCallback(async () => {
    const [r, a] = await Promise.all([
      supabase.from('vm_markdown_rules').select('*').eq('market_id', marketId).order('after_days'),
      supabase.from('vm_audits').select('*').eq('vendor_id', vendorId).order('audited_at', { ascending: false }).limit(50),
    ])
    setRules((r.data ?? []) as Rule[]); setAudits((a.data ?? []) as Audit[])
  }, [marketId, vendorId])
  useEffect(() => { void load() }, [load])

  async function choose(m: typeof mode) {
    const { error } = await supabase.rpc('set_markdown_mode', { p_vendor_id: vendorId, p_mode: m })
    if (error) fail(error); else { setMode(m); ok(m === 'none' ? 'Markdowns are off. Your items always ring at the tag price.' : 'Saved. Markdowns apply at checkout starting now.') }
  }
  async function add(r: { after_days: number; pct_off: number; min_price_cents: number }) {
    const { error } = await supabase.from('vm_markdown_rules').insert({ market_id: marketId, vendor_id: vendorId, ...r })
    if (error) fail(error.code === '23505' ? 'You already have a step at that many days.' : error); else { ok('Step added.'); await load() }
  }
  async function remove(r: Rule) {
    const { error } = await supabase.from('vm_markdown_rules').delete().eq('id', r.id)
    if (error) fail(error); else await load()
  }
  async function reply(a: Audit) {
    const t = prompt(`Reply to ${marketName ?? 'the Market'} about this audit:`, a.vendor_response ?? '')
    if (!t) return
    const { error } = await supabase.rpc('vendor_respond_audit', { p_audit_id: a.id, p_text: t })
    if (error) fail(error); else { ok('Reply sent.'); await load() }
  }
  const market = rules.filter((r) => r.vendor_id === null)
  const own = rules.filter((r) => r.vendor_id === vendorId)

  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      <div className="card stack">
        <h3 style={{ margin: 0 }}>Markdowns</h3>
        <p className="small muted" style={{ margin: 0 }}>Choose whether your tagged items get cheaper the longer they sit. Markdowns come off at {marketName ?? 'the Market'}'s counter automatically; your tags keep their price. Your sale credit is the marked-down price.</p>
        {([['none', 'No markdowns', 'Items always sell at the tag price.'], ['market', `${marketName ?? 'The Market'}'s schedule`, market.length ? market.map((r) => `${r.after_days} days: ${Number(r.pct_off)}% off`).join(' · ') : 'The Market has not set one yet.'],
          ['own', 'My own schedule', 'Set your own steps below.']] as const).map(([k, l, d]) => (
          <label key={k} className="inline"><input type="radio" name="md" checked={mode === k} onChange={() => choose(k)} /><span><strong>{l}</strong><br /><span className="small muted">{d}</span></span></label>))}
        {mode === 'own' && <ScheduleEditor rules={own} onAdd={add} onRemove={remove} />}
      </div>
      <div className="stack">
        <h3 style={{ margin: 0 }}>Booth audits</h3>
        {audits.length === 0 ? <p className="muted">No audits yet. {marketName ?? 'Your Market'} walks booths to check tags, prices, safety and tidiness.</p>
          : audits.map((a) => <AuditCard key={a.id} a={a} who="Your booth" actions={!a.resolved_at && a.result !== 'pass' ? <button className="secondary" onClick={() => reply(a)}>{a.vendor_response ? 'Edit reply' : 'Reply'}</button> : undefined} />)}
      </div>
    </div>
  )
}
