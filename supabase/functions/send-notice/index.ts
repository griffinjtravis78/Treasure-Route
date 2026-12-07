// Sends Treasure Route notice emails through Resend: help desk notices from help@ and invoices from info@mytreasureroute.com.
// Needs one secret on the function: RESEND_API_KEY. Until it is set, calls succeed with { sent: false, reason: 'not_configured' }
// so the app keeps working; the in-app inbox and help desk still show everything.
// The caller must be signed in. Each notice checks that the caller is allowed to trigger it.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

const SITE = 'https://mytreasureroute.com'
const HELP_FROM = 'Treasure Route Help <help@mytreasureroute.com>'
const BILLING_FROM = 'Treasure Route Billing <info@mytreasureroute.com>'
const TEAM_INBOX = 'help@mytreasureroute.com'
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

function page(title: string, lines: string[], button?: { label: string; url: string }) {
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1F2A30">
  <div style="background:#0F5E5A;color:#fff;padding:16px 20px;border-radius:12px 12px 0 0;font-size:20px;font-weight:bold">Treasure Route</div>
  <div style="border:1px solid #DCE3E2;border-top:0;padding:20px;border-radius:0 0 12px 12px">
  <h2 style="color:#0F5E5A;margin:0 0 12px">${esc(title)}</h2>
  ${lines.map((l) => `<p style="margin:0 0 12px;line-height:1.5">${l}</p>`).join('')}
  ${button ? `<p><a href="${button.url}" style="background:#E8573F;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">${esc(button.label)}</a></p>` : ''}
  <p style="color:#56636C;font-size:12px;margin-top:20px">Treasure Route, a division of Simmons &amp; Griffin Ventures · mytreasureroute.com</p></div></div>`
}

async function send(from: string, to: string, subject: string, html: string) {
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key) return { sent: false, reason: 'not_configured' }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, html, reply_to: from.match(/<(.+)>/)?.[1] }),
  })
  if (!r.ok) return { sent: false, reason: `resend_${r.status}`, detail: (await r.text()).slice(0, 300) }
  return { sent: true }
}

async function ownerEmail(type: string, id: string): Promise<string | null> {
  const table = type === 'market' ? 'markets' : 'storefronts'
  const { data } = await db.from(table).select('owner_id').eq('id', id).maybeSingle()
  if (!data?.owner_id) return null
  const { data: p } = await db.from('profiles').select('email').eq('id', data.owner_id).maybeSingle()
  return p?.email ?? null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '')
  const { data: auth } = await db.auth.getUser(token)
  const user = auth?.user
  if (!user) return json({ error: 'Please sign in' }, 401)
  const { data: me } = await db.from('profiles').select('is_admin').eq('id', user.id).maybeSingle()
  const isAdmin = !!me?.is_admin
  let body: { kind?: string; id?: string }
  try { body = await req.json() } catch { return json({ error: 'Bad request' }, 400) }

  if (body.kind === 'ticket_reply' || body.kind === 'ticket_new') {
    const { data: t } = await db.from('tickets').select('id, ticket_number, subject, account_type, market_id, storefront_id, opened_by').eq('id', body.id ?? '').maybeSingle()
    if (!t) return json({ error: 'Ticket not found' }, 404)
    const acctId = t.account_type === 'market' ? t.market_id : t.storefront_id
    const dash = `${SITE}/#/owner/${t.account_type === 'market' ? 'market' : 'storefront'}`
    if (body.kind === 'ticket_reply') {
      if (!isAdmin) return json({ error: 'Admins only' }, 403)
      const to = await ownerEmail(t.account_type, acctId)
      if (!to) return json({ sent: false, reason: 'no_owner_email' })
      return json(await send(HELP_FROM, to, `Re: ${t.subject} [${t.ticket_number}]`, page('We replied to your help request',
        [`Treasure Route answered ticket <strong>${esc(t.ticket_number)}</strong>: “${esc(t.subject)}”.`, 'Open your dashboard and choose Help to read the reply and answer.'],
        { label: 'Read the reply', url: dash })))
    }
    if (t.opened_by !== user.id && !isAdmin) return json({ error: 'Not your ticket' }, 403)
    return json(await send(HELP_FROM, TEAM_INBOX, `New help request ${t.ticket_number}: ${t.subject}`, page('New help request',
      [`<strong>${esc(t.ticket_number)}</strong> (${esc(t.account_type)}): “${esc(t.subject)}”.`, 'Reply within 1 business day from the Admin help desk.'],
      { label: 'Open the help desk', url: `${SITE}/#/admin` })))
  }

  if (body.kind === 'invoice') {
    if (!isAdmin) return json({ error: 'Admins only' }, 403)
    const { data: inv } = await db.from('invoices').select('id, invoice_number, total_cents, due_on, account_id').eq('invoice_number', body.id ?? '').maybeSingle()
    if (!inv) return json({ error: 'Invoice not found' }, 404)
    const { data: acct } = await db.from('billing_accounts').select('name, email').eq('id', inv.account_id).maybeSingle()
    if (!acct?.email) return json({ sent: false, reason: 'no_account_email' })
    const amount = (inv.total_cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
    const due = new Date(inv.due_on + 'T12:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    return json(await send(BILLING_FROM, acct.email, `Treasure Route invoice ${inv.invoice_number}: ${amount} due ${due}`, page(`Invoice ${inv.invoice_number}`,
      [`Hello ${esc(acct.name ?? '')},`, `Your Treasure Route invoice for <strong>${amount}</strong> is due <strong>${due}</strong>.`, 'Questions about this invoice? Just reply to this email.'],
      { label: 'View invoice', url: `${SITE}/#/invoice/${inv.id}` })))
  }
  // A Market owner added someone to their team by email: invite them to sign in (or sign up) with that address.
  if (body.kind === 'team_invite') {
    const { data: s } = await db.from('market_staff').select('id, email, name, title, market_id, user_id').eq('id', body.id ?? '').maybeSingle()
    if (!s) return json({ error: 'Team member not found' }, 404)
    const { data: m } = await db.from('markets').select('name, city, owner_id').eq('id', s.market_id).maybeSingle()
    if (!m || (m.owner_id !== user.id && !isAdmin)) return json({ error: 'Only the Market owner can send invitations' }, 403)
    if (!s.email) return json({ sent: false, reason: 'no_email' })
    const { data: o } = await db.from('profiles').select('first_name, last_name').eq('id', m.owner_id).maybeSingle()
    const who = [o?.first_name, o?.last_name].filter(Boolean).join(' ') || 'The owner'
    return json(await send(HELP_FROM, s.email, `${m.name} added you to their team on Treasure Route`, page(`You're on the ${m.name} team`,
      [`Hello ${esc(s.name ?? '')},`.replace(' ,', ','),
       `${esc(who)} added you to the team at <strong>${esc(m.name)}</strong>${m.city ? ` in ${esc(m.city)}` : ''}${s.title ? ` as <strong>${esc(s.title)}</strong>` : ''}.`,
       `Sign in to Treasure Route with <strong>${esc(s.email)}</strong>. New to Treasure Route? Create a free account with that same email and confirm it. Then open <strong>My Market</strong> to find ${esc(m.name)} and the tools the owner gave you.`,
       'Not expecting this? You can ignore this email.'],
      { label: 'Sign in to Treasure Route', url: `${SITE}/#/account` })))
  }

  return json({ error: 'Unknown notice' }, 400)
})
