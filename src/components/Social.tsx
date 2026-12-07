import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { errText, supabase } from '../lib/supabase'
import { useApp } from '../lib/state'
import { uploadAdImage } from '../lib/upload'
import { Msg } from './ui'

/** Social media, phase 1: write once, preview per network, schedule on a calendar, post with "Copy and open",
 *  and (for Markets) approve posts vendors submit. Direct posting through each network's API comes later. */

export type Network = 'facebook' | 'instagram' | 'google' | 'pinterest' | 'tiktok'
export const NETWORKS: { key: Network; label: string; limit: number; needsPhoto?: boolean; open: string; note: string }[] = [
  { key: 'facebook', label: 'Facebook', limit: 5000, open: 'https://www.facebook.com/', note: 'Post on your Page, not a personal profile.' },
  { key: 'instagram', label: 'Instagram', limit: 2200, needsPhoto: true, open: 'https://www.instagram.com/', note: 'Needs a photo. Links in captions are not clickable; say "link in bio".' },
  { key: 'google', label: 'Google Business', limit: 1500, open: 'https://business.google.com/', note: 'Shows on your Google listing and in Maps.' },
  { key: 'pinterest', label: 'Pinterest', limit: 500, needsPhoto: true, open: 'https://www.pinterest.com/pin-builder/', note: 'Needs a photo. Great for vintage finds and room ideas.' },
  { key: 'tiktok', label: 'TikTok', limit: 2200, needsPhoto: true, open: 'https://www.tiktok.com/upload', note: 'Best with a short video or photo carousel.' },
]
const NET = Object.fromEntries(NETWORKS.map((n) => [n.key, n])) as Record<Network, (typeof NETWORKS)[number]>

type Post = { id: string; market_id: string; storefront_id: string | null; scope: 'market' | 'storefront'; body: string; link_url: string | null; images: string[]
  template: string | null; networks: Network[]; scheduled_for: string | null; status: 'draft' | 'scheduled' | 'posted'; posted: Record<string, string>
  share_status: 'submitted' | 'approved' | 'declined' | null; share_note: string | null; created_at: string; updated_at: string }
type Draft = { id: string | null; body: string; link: string; images: string[]; template: string; networks: Network[]; when: string }
type Product = { id: string; title: string; price: number | null; photo_url: string | null; description: string | null }
type Booth = { id: string; name: string; booth_number: string | null }

export type SocialProps = {
  scope: 'market' | 'storefront'
  /** The Market id or the Storefront id. */
  ownerId: string
  marketId: string
  ownerName: string
  city?: string
  boothNumber?: string | null
  marketName?: string
  /** Market team: edit can write and schedule, manage can also approve vendor posts. Storefront owners always edit their own. */
  level?: 'view' | 'edit' | 'manage'
  tab: string
  /** Switch the dashboard tab (so_compose, so_calendar, so_vendors). */
  onTab?: (t: string) => void
}

const blank = (nets: Network[]): Draft => ({ id: null, body: '', link: '', images: [], template: '', networks: nets, when: '' })
const pageLink = (scope: string, id: string) => `${window.location.origin}${window.location.pathname}#/${scope === 'market' ? 'market' : 'storefront'}/${id}`
const tag = (s: string) => '#' + s.replace(/[^A-Za-z0-9]/g, '')
const localInput = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }
const fmtWhen = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const money = (n: number | null) => (n == null ? '' : `$${Number(n).toFixed(Number(n) % 1 ? 2 : 0)}`)

/** Next weekday at a time, as a datetime-local value. dow: 0 Sunday … 6 Saturday. */
function nextAt(dow: number, h: number, m = 0) {
  const d = new Date(); d.setHours(h, m, 0, 0)
  let add = (dow - d.getDay() + 7) % 7
  if (add === 0 && d.getTime() < Date.now()) add = 7
  d.setDate(d.getDate() + add)
  return localInput(d.toISOString())
}

export default function Social(p: SocialProps) {
  const { session } = useApp()
  const canEdit = p.scope === 'storefront' || p.level === 'edit' || p.level === 'manage'
  const canApprove = p.scope === 'market' && p.level === 'manage'
  const [posts, setPosts] = useState<Post[]>([])
  const [subs, setSubs] = useState<(Post & { sf?: string })[]>([])
  const [d, setD] = useState<Draft>(blank(['facebook', 'instagram']))
  const [products, setProducts] = useState<Product[]>([])
  const [booths, setBooths] = useState<Booth[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const view: 'compose' | 'calendar' | 'vendors' = p.tab === 'so_calendar' ? 'calendar' : p.tab === 'so_vendors' ? 'vendors' : 'compose'
  const setView = (v: 'compose' | 'calendar' | 'vendors') => p.onTab?.(v === 'calendar' ? 'so_calendar' : v === 'vendors' ? 'so_vendors' : 'so_compose')

  const load = useCallback(async () => {
    let q = supabase.from('social_posts').select('*').eq('scope', p.scope).order('scheduled_for', { ascending: true, nullsFirst: true }).order('updated_at', { ascending: false }).limit(500)
    q = p.scope === 'market' ? q.eq('market_id', p.ownerId) : q.eq('storefront_id', p.ownerId)
    const { data } = await q
    setPosts((data ?? []) as Post[])
    if (p.scope === 'market') {
      const [s, b] = await Promise.all([
        supabase.from('social_posts').select('*').eq('scope', 'storefront').eq('market_id', p.ownerId).not('share_status', 'is', null).order('updated_at', { ascending: false }).limit(200),
        supabase.from('storefronts').select('id, name, booth_number').eq('market_id', p.ownerId).eq('status', 'active').order('name'),
      ])
      const bl = (b.data ?? []) as Booth[]
      setBooths(bl)
      setSubs(((s.data ?? []) as Post[]).map((x) => ({ ...x, sf: bl.find((y) => y.id === x.storefront_id)?.name })))
    } else {
      const { data: pr } = await supabase.from('products').select('id, title, price, photo_url, description').eq('storefront_id', p.ownerId).order('created_at', { ascending: false })
      setProducts((pr ?? []) as Product[])
    }
  }, [p.scope, p.ownerId])
  useEffect(() => { void load() }, [load])

  const ok = (t: string) => { setErr(null); setMsg(t) }
  const fail = (e: unknown) => { setMsg(null); setErr(errText(e)) }

  const link = pageLink(p.scope, p.ownerId)
  const tags = useMemo(() => [tag(p.city ?? ''), '#FleaMarket', '#ThriftFinds', '#Vintage', ...(/route\s*66/i.test(p.marketName ?? p.ownerName) ? ['#Route66'] : [])].filter((t) => t.length > 1), [p.city, p.marketName, p.ownerName])

  // ---------- templates ----------
  const where = p.scope === 'market' ? p.ownerName : `${p.ownerName}${p.boothNumber ? `, Booth ${p.boothNumber}` : ''} at ${p.marketName ?? 'the Market'}`
  const TEMPLATES: { key: string; label: string; body: () => string; when?: () => string }[] = p.scope === 'market' ? [
    { key: 'weekend', label: 'Open this weekend', body: () => `We're open this weekend! 🛍️ Fresh finds in every booth at ${p.ownerName}. Plan your route and come treasure hunting.\n\n${tags.join(' ')}`, when: () => nextAt(5, 8) },
    { key: 'bingo', label: 'Booth Bingo Saturday', body: () => `🎲 Booth Bingo is on this Saturday at ${p.ownerName}! Grab a card in the Treasure Route app, scan the QR code at each booth, and play for a prize. Free to play.\n\n${tags.join(' ')} #BoothBingo`, when: () => nextAt(4, 18, 30) },
    { key: 'spotlight', label: 'Booth spotlight', body: () => `✨ Booth spotlight: [booth name], Booth [number]. [What they sell and one standout find.] Stop by this weekend!\n\n${tags.join(' ')}` },
    { key: 'event', label: 'Weekend event', body: () => `📣 [Event name] at ${p.ownerName} on [day]! [Food, music, sidewalk sale or theme.] Doors open at [time].\n\n${tags.join(' ')}` },
    { key: 'markdown', label: 'Markdown weekend', body: () => `🏷️ Markdown weekend at ${p.ownerName}: price cuts across the floor, [dates]. Early birds get the best picks!\n\n${tags.join(' ')}` },
    { key: 'welcome', label: 'New vendor welcome', body: () => `👋 Welcome our newest vendor, [booth name], to ${p.ownerName}! Find them in Booth [number] with [what they sell].\n\n${tags.join(' ')}` },
    { key: 'hours', label: 'Holiday hours', body: () => `🗓️ Holiday hours at ${p.ownerName}: [days and times]. Thanks for shopping local!\n\n${tags.join(' ')}` },
  ] : [
    { key: 'fresh_pick', label: 'Fresh Pick', body: () => `🆕 Fresh Pick at ${where}: [item] for [price]. Come see it before it's gone!\n\n${tags.join(' ')} #FreshPick` },
    { key: 'restock', label: 'Just restocked', body: () => `Just restocked ${p.ownerName} with [number] fresh finds! 📸 Here's a peek. Find us in ${where.replace(`${p.ownerName}, `, '')} this weekend.\n\n${tags.join(' ')}`, when: () => nextAt(4, 18, 30) },
    { key: 'deal', label: 'Booth deal', body: () => `💥 This weekend only at ${where}: [deal]. Show this post at checkout.\n\n${tags.join(' ')}` },
    { key: 'weekend', label: 'See you Saturday', body: () => `See you Saturday at ${where}! [What's new this week.] 🛍️\n\n${tags.join(' ')}`, when: () => nextAt(5, 8) },
  ]

  function applyTemplate(t: (typeof TEMPLATES)[number]) {
    setD({ ...d, id: d.id, template: t.key, body: t.body(), link: d.link || link, when: d.when || (t.when?.() ?? '') }); setMsg(null); setErr(null)
  }
  function freshPick(pr: Product) {
    setD({ ...blank(d.networks), template: 'fresh_pick', images: pr.photo_url ? [pr.photo_url] : [], link,
      body: `🆕 Fresh Pick at ${where}: ${pr.title}${pr.price != null ? ` for ${money(pr.price)}` : ''}.${pr.description ? ` ${pr.description.trim().replace(/([^.!?])$/, '$1.')}` : ''} Come see it before it's gone!\n\n${tags.join(' ')} #FreshPick` })
    setView('compose'); ok('Fresh Pick ready. Check the wording, choose networks and a time, then save.')
  }
  function spotlight(b: Booth) {
    setD({ ...blank(d.networks), template: 'spotlight', link: pageLink('storefront', b.id),
      body: `✨ Booth spotlight: ${b.name}${b.booth_number ? `, Booth ${b.booth_number}` : ''}! Stop by this weekend at ${p.ownerName} and see what's new.\n\n${tags.join(' ')}` })
    setView('compose')
  }

  async function addPhoto(file: File | undefined) {
    if (!file || !session) return
    if (d.images.length >= 4) { setErr('Up to 4 photos per post.'); return }
    setBusy(true)
    try { const url = await uploadAdImage(file, session.user.id); setD((x) => ({ ...x, images: [...x.images, url] })) } catch (e) { fail(e) } finally { setBusy(false) }
  }

  async function save(schedule: boolean) {
    if (!d.body.trim()) { setErr('Write the post first.'); return }
    if (!d.networks.length) { setErr('Choose at least one network.'); return }
    if (schedule && !d.when) { setErr('Choose a date and time, or save it as a draft.'); return }
    setBusy(true)
    const { data, error } = await supabase.rpc('social_save', { p_id: d.id, p_scope: p.scope, p_owner_id: p.ownerId, p_body: d.body, p_link: d.link || null,
      p_images: d.images, p_template: d.template || null, p_networks: d.networks, p_scheduled_for: schedule && d.when ? new Date(d.when).toISOString() : null })
    setBusy(false)
    if (error) { fail(error); return }
    ok(schedule ? `Scheduled for ${fmtWhen(new Date(d.when).toISOString())}. It shows on your calendar and on Today when it's time to post.` : 'Saved as a draft.')
    setD({ ...blank(d.networks), id: null }); void data; await load()
  }

  function edit(x: Post) {
    setD({ id: x.id, body: x.body, link: x.link_url ?? '', images: x.images, template: x.template ?? '', networks: x.networks, when: localInput(x.scheduled_for) })
    setView('compose'); setMsg(null); setErr(null); window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  async function del(x: Post) {
    if (!confirm('Delete this post?')) return
    const { error } = await supabase.rpc('social_delete', { p_id: x.id })
    if (error) fail(error); else { ok('Deleted.'); if (d.id === x.id) setD(blank(d.networks)); await load() }
  }
  async function mark(x: Post, n: Network, on: boolean) {
    const { error } = await supabase.rpc('social_mark_posted', { p_id: x.id, p_network: n, p_posted: on })
    if (error) fail(error); else await load()
  }
  async function submit(x: Post) {
    const { error } = await supabase.rpc('social_submit', { p_id: x.id })
    if (error) fail(error); else { ok(`Sent to ${p.marketName ?? 'your Market'} for their page. You'll see here when they approve it.`); await load() }
  }
  async function review(x: Post, approve: boolean) {
    const note = approve ? '' : prompt('Why not? The vendor sees this note.', '') ?? null
    if (note === null) return
    const { error } = await supabase.rpc('social_review', { p_id: x.id, p_approve: approve, p_note: note })
    if (error) fail(error); else { ok(approve ? 'Approved. It\'s now a draft on your calendar; schedule it when you like.' : 'Declined. The vendor can edit and send it again.'); await load() }
  }

  const due = posts.filter((x) => x.status === 'scheduled' && x.scheduled_for && new Date(x.scheduled_for).getTime() < Date.now() + 2 * 36e5)

  return (
    <div className="stack">
      <Msg text={msg} /><Msg text={err} kind="error" />
      {due.length > 0 && view !== 'compose' && <div className="card stack" style={{ borderColor: 'var(--coral)' }}>
        <strong>Time to post</strong>
        {due.map((x) => <PostCard key={x.id} x={x} canEdit={canEdit} onEdit={edit} onDelete={del} onMark={mark} compact />)}
      </div>}

      {view === 'compose' && (canEdit ? <div className="stack">
        <div className="card stack">
          <strong>Start from a template</strong>
          <div className="row" style={{ gap: '.4rem', flexWrap: 'wrap' }}>{TEMPLATES.map((t) => <button key={t.key} type="button" className={d.template === t.key ? '' : 'secondary'} onClick={() => applyTemplate(t)}>{t.label}</button>)}</div>
          {p.scope === 'storefront' && products.length > 0 && <>
            <strong style={{ marginTop: '.4rem' }}>Fresh Pick: turn an item into a post</strong>
            <div className="row" style={{ gap: '.5rem', flexWrap: 'wrap' }}>{products.slice(0, 12).map((pr) => (
              <button key={pr.id} type="button" className="secondary" onClick={() => freshPick(pr)} style={{ display: 'flex', alignItems: 'center', gap: '.4rem', padding: '.3rem .6rem' }}>
                {pr.photo_url && <img src={pr.photo_url} alt="" style={{ width: 32, height: 32, objectFit: 'cover', borderRadius: 6 }} />}<span className="small">{pr.title}{pr.price != null ? ` · ${money(pr.price)}` : ''}</span></button>))}</div></>}
          {p.scope === 'market' && booths.length > 0 && <>
            <strong style={{ marginTop: '.4rem' }}>Booth spotlight</strong>
            <select aria-label="Spotlight a booth" value="" onChange={(e) => { const b = booths.find((x) => x.id === e.target.value); if (b) spotlight(b) }}>
              <option value="">Choose a booth to spotlight…</option>{booths.map((b) => <option key={b.id} value={b.id}>{b.name}{b.booth_number ? ` (Booth ${b.booth_number})` : ''}</option>)}</select></>}
        </div>

        <div className="card stack">
          <label>Post<textarea rows={7} value={d.body} maxLength={3000} onChange={(e) => setD({ ...d, body: e.target.value })} placeholder="What's new? Tip: start with what they'll see, end with where and when." /></label>
          <div className="row small" style={{ gap: '.4rem', flexWrap: 'wrap' }}><span className="muted">Add:</span>
            {tags.map((t) => <button key={t} type="button" className="ghost small" onClick={() => setD({ ...d, body: d.body.includes(t) ? d.body : `${d.body.trimEnd()} ${t}` })}>{t}</button>)}</div>
          <label>Link<input value={d.link} onChange={(e) => setD({ ...d, link: e.target.value })} placeholder={link} /></label>
          {!d.link && <button type="button" className="link small" style={{ alignSelf: 'flex-start' }} onClick={() => setD({ ...d, link })}>Use my Treasure Route page</button>}
          <div className="stack" style={{ gap: '.4rem' }}>
            <span>Photos ({d.images.length}/4)</span>
            <div className="row" style={{ gap: '.5rem', flexWrap: 'wrap' }}>
              {d.images.map((u) => <span key={u} style={{ position: 'relative' }}><img src={u} alt="" style={{ width: 90, height: 90, objectFit: 'cover', borderRadius: 8 }} />
                <button type="button" className="ghost small" aria-label="Remove photo" style={{ position: 'absolute', top: 2, right: 2, padding: '0 .35rem' }} onClick={() => setD({ ...d, images: d.images.filter((x) => x !== u) })}>✕</button></span>)}
              {d.images.length < 4 && <label className="secondary" style={{ display: 'inline-flex', alignItems: 'center', padding: '.5rem .8rem', border: '1px dashed var(--line)', borderRadius: 8, cursor: 'pointer' }}>
                {busy ? 'Uploading…' : '+ Add photo'}<input type="file" accept="image/jpeg,image/png,image/webp" style={{ display: 'none' }} onChange={(e) => { void addPhoto(e.target.files?.[0]); e.target.value = '' }} /></label>}
            </div>
          </div>
          <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: '.3rem' }}>
            <legend>Post to</legend>
            <div className="row" style={{ gap: '.8rem', flexWrap: 'wrap' }}>{NETWORKS.map((n) => (
              <label key={n.key} className="radio-line"><input type="checkbox" checked={d.networks.includes(n.key)} onChange={() => setD({ ...d, networks: d.networks.includes(n.key) ? d.networks.filter((x) => x !== n.key) : [...d.networks, n.key] })} /> {n.label}</label>))}</div>
          </fieldset>
          <label>When<input type="datetime-local" value={d.when} onChange={(e) => setD({ ...d, when: e.target.value })} /></label>
          <div className="row small" style={{ gap: '.4rem', flexWrap: 'wrap' }}><span className="muted">Good times:</span>
            <button type="button" className="ghost small" onClick={() => setD({ ...d, when: nextAt(4, 18, 30) })}>Thu 6:30 PM</button>
            <button type="button" className="ghost small" onClick={() => setD({ ...d, when: nextAt(5, 8) })}>Fri 8:00 AM</button>
            <button type="button" className="ghost small" onClick={() => setD({ ...d, when: nextAt(6, 7) })}>Sat 7:00 AM</button></div>
          <div className="row" style={{ gap: '.5rem', flexWrap: 'wrap' }}>
            <button disabled={busy} onClick={() => save(true)}>Schedule</button>
            <button disabled={busy} className="secondary" onClick={() => save(false)}>Save draft</button>
            {d.id && <button className="ghost" onClick={() => setD(blank(d.networks))}>Start a new post</button>}
          </div>
        </div>

        {d.body.trim() && <div className="stack">
          <h3 style={{ margin: 0 }}>Preview and post</h3>
          <p className="small muted" style={{ margin: 0 }}>Treasure Route can't post for you yet. <strong>Copy and open</strong> copies the text (and saves the photo on a computer), then opens the network so you can paste it. On a phone, <strong>Share</strong> sends the photo and text straight to the app.</p>
          <div style={{ display: 'grid', gap: '.8rem', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
            {d.networks.map((n) => <Preview key={n} net={n} body={d.body} link={d.link} images={d.images} name={p.ownerName} />)}
          </div>
        </div>}
      </div> : <p className="muted">You can see the Social calendar. Ask the owner for Social: Edit to write posts.</p>)}

      {view === 'calendar' && <Calendar posts={posts} canEdit={canEdit} onEdit={edit} onDelete={del} onMark={mark} onSubmit={p.scope === 'storefront' ? submit : undefined} />}

      {view === 'vendors' && p.scope === 'market' && <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>Vendors send posts for your page from their Storefront. Approving one adds it to your calendar as a draft with the booth's name in front, so you can edit and schedule it.</p>
        {subs.length === 0 ? <p className="muted">No vendor posts yet. Tell your vendors about Social → Send to Market in My Storefront.</p> : subs.map((x) => (
          <div key={x.id} className="card stack" style={{ gap: '.4rem' }}>
            <div className="row" style={{ justifyContent: 'space-between' }}><strong>{x.sf ?? 'A vendor'}</strong>
              <span className={`pill ${x.share_status === 'submitted' ? 'coral' : x.share_status === 'declined' ? 'grey' : ''}`}>{x.share_status === 'submitted' ? 'Waiting for you' : x.share_status === 'approved' ? 'Approved' : 'Declined'}</span></div>
            {x.images[0] && <img src={x.images[0]} alt="" style={{ maxWidth: 220, borderRadius: 8 }} />}
            <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{x.body}</p>
            {x.share_note && <p className="small muted" style={{ margin: 0 }}>Note: {x.share_note}</p>}
            {x.share_status === 'submitted' && (canApprove ? <div className="row" style={{ gap: '.5rem' }}>
              <button onClick={() => review(x, true)}>Approve</button><button className="secondary" onClick={() => review(x, false)}>Decline</button></div>
              : <p className="small muted" style={{ margin: 0 }}>Approving vendor posts needs Social: Manage.</p>)}
          </div>))}
      </div>}
    </div>
  )
}

function Preview({ net, body, link, images, name }: { net: Network; body: string; link: string; images: string[]; name: string }) {
  const n = NET[net]
  const text = net === 'instagram' || net === 'tiktok' ? body + (link ? '\n\nLink in bio.' : '') : body + (link && !body.includes(link) ? `\n\n${link}` : '')
  const over = text.length > n.limit
  const [note, setNote] = useState<string | null>(null)
  async function copyOpen() {
    try { await navigator.clipboard.writeText(text) } catch { /* clipboard blocked: the text is shown to copy by hand */ }
    if (images[0] && !/Mobi|Android/i.test(navigator.userAgent)) await download(images[0]).catch(() => undefined)
    const url = net === 'pinterest' && images[0] ? `https://www.pinterest.com/pin-builder/?url=${encodeURIComponent(link || '')}&media=${encodeURIComponent(images[0])}&description=${encodeURIComponent(text.slice(0, 500))}` : n.open
    window.open(url, '_blank', 'noopener')
    setNote(images[0] ? 'Text copied and photo saved. Paste the text and add the photo.' : 'Text copied. Paste it into your post.')
  }
  async function share() {
    try {
      const files = await Promise.all(images.slice(0, 4).map(async (u, i) => new File([await (await fetch(u)).blob()], `post-${i + 1}.jpg`, { type: 'image/jpeg' })))
      const data: ShareData = files.length && navigator.canShare?.({ files }) ? { files, text } : { text }
      await navigator.share(data)
    } catch (e) { if ((e as Error).name !== 'AbortError') setNote('Sharing did not work on this device. Use Copy and open.') }
  }
  return (
    <div className="card stack" style={{ gap: '.4rem' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><strong>{n.label}</strong><span className={`small ${over ? 'pill coral' : 'muted'}`}>{text.length}/{n.limit}</span></div>
      <div style={{ border: '1px solid var(--line)', borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
        <div className="small" style={{ padding: '.4rem .6rem', fontWeight: 600 }}>{name}</div>
        {images[0] ? <img src={images[0]} alt="" style={{ width: '100%', aspectRatio: net === 'pinterest' ? '2/3' : net === 'instagram' || net === 'tiktok' ? '1/1' : '16/9', objectFit: 'cover', display: 'block' }} />
          : n.needsPhoto ? <div className="small" style={{ padding: '1.5rem .6rem', textAlign: 'center', background: 'var(--coral-soft)', color: 'var(--coral-dark)' }}>{n.label} needs a photo</div> : null}
        <div className="small" style={{ padding: '.5rem .6rem', whiteSpace: 'pre-wrap', maxHeight: 160, overflow: 'auto' }}>{text}</div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>{over ? `Too long for ${n.label}: trim ${text.length - n.limit} characters.` : n.note}</p>
      <div className="row" style={{ gap: '.4rem', flexWrap: 'wrap' }}>
        <button type="button" onClick={copyOpen}>Copy and open {n.label}</button>
        {'share' in navigator && <button type="button" className="secondary" onClick={share}>Share</button>}
      </div>
      {note && <p className="small" style={{ margin: 0 }}>{note}</p>}
    </div>
  )
}

async function download(url: string) {
  const blob = await (await fetch(url)).blob()
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'treasure-route-post.jpg'; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

type CardActions = { canEdit: boolean; onEdit: (x: Post) => void; onDelete: (x: Post) => void; onMark: (x: Post, n: Network, on: boolean) => void; onSubmit?: (x: Post) => void }

function PostCard({ x, canEdit, onEdit, onDelete, onMark, onSubmit, compact }: CardActions & { x: Post; compact?: boolean }) {
  return (
    <div className="card stack" style={{ gap: '.35rem', padding: compact ? '.6rem' : undefined }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: '.5rem', flexWrap: 'wrap' }}>
        <span className="small"><strong>{x.scheduled_for ? fmtWhen(x.scheduled_for) : 'Draft'}</strong></span>
        <span className="row" style={{ gap: '.3rem' }}>
          <span className={`pill ${x.status === 'posted' ? '' : x.status === 'scheduled' ? 'coral' : 'grey'}`}>{x.status === 'posted' ? 'Posted' : x.status === 'scheduled' ? 'Scheduled' : 'Draft'}</span>
          {x.share_status && <span className="pill grey">{x.share_status === 'submitted' ? 'Sent to Market' : x.share_status === 'approved' ? 'Market approved' : 'Market declined'}</span>}</span>
      </div>
      <div className="row" style={{ gap: '.6rem', alignItems: 'flex-start' }}>
        {x.images[0] && <img src={x.images[0]} alt="" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8 }} />}
        <p className="small" style={{ margin: 0, whiteSpace: 'pre-wrap', flex: 1 }}>{x.body.length > 220 ? x.body.slice(0, 220) + '…' : x.body}</p>
      </div>
      {x.share_note && <p className="small muted" style={{ margin: 0 }}>Market's note: {x.share_note}</p>}
      <div className="row small" style={{ gap: '.6rem', flexWrap: 'wrap' }}>{x.networks.map((n) => (
        <label key={n} className="radio-line"><input type="checkbox" disabled={!canEdit} checked={!!x.posted[n]} onChange={(e) => onMark(x, n, e.target.checked)} /> Posted on {NET[n].label}</label>))}</div>
      {canEdit && <div className="row" style={{ gap: '.4rem', flexWrap: 'wrap' }}>
        <button className="secondary" onClick={() => onEdit(x)}>Open</button>
        {onSubmit && x.share_status !== 'submitted' && x.share_status !== 'approved' && <button className="secondary" onClick={() => onSubmit(x)}>Send to Market</button>}
        <button className="ghost" onClick={() => onDelete(x)}>Delete</button></div>}
    </div>
  )
}

function Calendar({ posts, ...a }: CardActions & { posts: Post[] }) {
  const [month, setMonth] = useState(() => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d })
  const [pick, setPick] = useState<string | null>(null)
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
  const byDay = useMemo(() => {
    const m: Record<string, Post[]> = {}
    posts.filter((x) => x.scheduled_for).forEach((x) => { const k = key(new Date(x.scheduled_for!)); (m[k] ??= []).push(x) })
    return m
  }, [posts])
  const start = new Date(month); start.setDate(1 - start.getDay())
  const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d })
  const drafts = posts.filter((x) => !x.scheduled_for)
  const upcoming = posts.filter((x) => x.scheduled_for && x.status !== 'posted' && new Date(x.scheduled_for).getTime() >= Date.now() - 864e5)
  const shown: Post[] = pick ? byDay[pick] ?? [] : upcoming
  const today = key(new Date())
  const label = (x: Post): ReactNode => <span key={x.id} title={x.body} style={{ display: 'block', fontSize: '.7rem', lineHeight: 1.25, background: x.status === 'posted' ? 'var(--teal-soft)' : 'var(--coral-soft)', borderRadius: 4, padding: '0 3px', marginTop: 2, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
    {new Date(x.scheduled_for!).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} {x.body.replace(/\s+/g, ' ').slice(0, 30)}</span>
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <button className="ghost" aria-label="Previous month" onClick={() => { const d = new Date(month); d.setMonth(d.getMonth() - 1); setMonth(d); setPick(null) }}>‹</button>
        <strong>{month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</strong>
        <button className="ghost" aria-label="Next month" onClick={() => { const d = new Date(month); d.setMonth(d.getMonth() + 1); setMonth(d); setPick(null) }}>›</button>
      </div>
      <div role="grid" aria-label="Post calendar" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 2 }}>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => <div key={w} className="small muted" style={{ textAlign: 'center' }}>{w}</div>)}
        {days.map((d) => { const k = key(d); const list = byDay[k] ?? []; return (
          <button key={k} type="button" onClick={() => setPick(pick === k ? null : k)} aria-label={`${d.toDateString()}: ${list.length} post${list.length === 1 ? '' : 's'}`}
            style={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', minHeight: 72, padding: 3, borderRadius: 6, border: `1px solid ${pick === k ? 'var(--teal)' : 'var(--line)'}`,
              background: d.getMonth() === month.getMonth() ? '#fff' : '#f4f6f6', opacity: d.getMonth() === month.getMonth() ? 1 : .6, overflow: 'hidden' }}>
            <span className="small" style={{ fontWeight: k === today ? 700 : 400, color: k === today ? 'var(--coral-dark)' : undefined }}>{d.getDate()}</span>
            {list.slice(0, 3).map(label)}{list.length > 3 && <span className="small muted">+{list.length - 3} more</span>}
          </button>) })}
      </div>
      <h3 style={{ margin: '.5rem 0 0' }}>{pick ? new Date(byDay[pick]?.[0]?.scheduled_for ?? Date.now()).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : 'Coming up'}</h3>
      {shown.length === 0 ? <p className="muted">{pick ? 'Nothing that day.' : 'Nothing scheduled. Create a post and pick a time.'}</p> : shown.map((x) => <PostCard key={x.id} x={x} {...a} />)}
      {drafts.length > 0 && <><h3 style={{ margin: '.5rem 0 0' }}>Drafts</h3>{drafts.map((x) => <PostCard key={x.id} x={x} {...a} />)}</>}
    </div>
  )
}
