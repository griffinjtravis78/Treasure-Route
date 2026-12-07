/** Booth rental agreement documents: fill-in fields, the Treasure Route standard template, and a safe renderer. */

export const FIELDS: [string, string][] = [
  ['market_name', 'Market name'], ['market_address', 'Market address'], ['vendor_name', 'Vendor name'], ['vendor_business', 'Vendor business'],
  ['space', 'Booth or space'], ['start_date', 'Start date'], ['end_date', 'End date'], ['rent', 'Monthly rent'], ['due_day', 'Rent due day'],
  ['deposit', 'Deposit'], ['commission', 'Commission'], ['late_fee', 'Late fee'], ['terms', 'Extra terms'], ['today', "Today's date"],
]

export const STANDARD_TITLE = 'Booth Rental Agreement'

export const STANDARD_TEMPLATE = `# Booth Rental Agreement

This Booth Rental Agreement is made on {{today}} between **{{market_name}}**, {{market_address}} (the "Market"), and **{{vendor_name}}**, doing business as {{vendor_business}} (the "Vendor").

## 1. Space
The Market rents to the Vendor the space known as **{{space}}** for displaying and selling the Vendor's merchandise.

## 2. Term
This agreement starts on **{{start_date}}** and runs **{{end_date}}**. Either party may end a month-to-month agreement with 30 days' written notice.

## 3. Rent and fees
- Monthly rent: **{{rent}}**, due on day **{{due_day}}** of each month.
- Security deposit: **{{deposit}}**, returned within 30 days after the Vendor leaves, less any unpaid rent, fees or damage.
- Late fee: **{{late_fee}}** if rent is not paid within 5 days of the due date.

## 4. Sales and commission
- The Market rings up the Vendor's tagged items at its checkout and keeps a commission of **{{commission}}** of each sale.
- The Market settles the Vendor's sales on a regular schedule. The Vendor's share is credited to the Vendor's account and applied against rent and fees, and any balance is paid to the Vendor.
- The Vendor can see sales, settlements and their account in Treasure Route at any time.

## 5. The Vendor agrees to
- Tag every item with a Treasure Route tag before it goes on the floor.
- Keep the space stocked, clean, safe and within its boundaries.
- Sell only items the Vendor owns or is authorized to sell, and nothing illegal, recalled, counterfeit or prohibited by Market rules.
- Hold any sales tax permit and licenses the Vendor's sales require.
- Follow the Market's posted rules and hours.

## 6. The Market agrees to
- Provide the space, shared checkout and customer areas during posted hours.
- Report sales accurately and settle the Vendor's share on schedule.
- Give at least 30 days' notice of any change in rent or terms.

## 7. Risk and insurance
The Vendor's merchandise is at the Vendor's own risk. The Market is not responsible for loss, theft or damage except where caused by the Market's own negligence. The Market recommends that the Vendor carry insurance on their merchandise.

## 8. Leaving the space
When this agreement ends, the Vendor removes all merchandise and fixtures within 7 days and leaves the space clean. Items left after that may be treated as abandoned under Missouri law.

## 9. Additional terms
{{terms}}

## 10. Electronic signatures
The parties agree to sign this agreement electronically. An electronic signature has the same effect as a handwritten one, and each party may print or save a copy.`

export type FillData = Record<string, string>

export function fill(body: string, data: FillData) {
  return body.replace(/\{\{([a-z_]+)\}\}/g, (m, k: string) => (data[k] != null && data[k] !== '' ? data[k] : m))
}
export const unfilled = (body: string) => [...new Set([...body.matchAll(/\{\{([a-z_]+)\}\}/g)].map((m) => m[1]))]

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\{\{([a-z_]+)\}\}/g, '<mark>{{$1}}</mark>')

/** Turns agreement text into HTML: "# " title, "## " heading, "- " bullets, **bold**, blank lines between paragraphs. Escapes everything else. */
export function renderAgreement(body: string) {
  const out: string[] = []; let list = false
  for (const raw of body.split('\n')) {
    const line = raw.trimEnd()
    const li = /^\s*[-•]\s+/.test(line)
    if (!li && list) { out.push('</ul>'); list = false }
    if (!line.trim()) continue
    if (line.startsWith('# ')) out.push(`<h2>${inline(line.slice(2))}</h2>`)
    else if (line.startsWith('## ')) out.push(`<h3>${inline(line.slice(3))}</h3>`)
    else if (li) { if (!list) { out.push('<ul>'); list = true } out.push(`<li>${inline(line.replace(/^\s*[-•]\s+/, ''))}</li>`) }
    else out.push(`<p>${inline(line)}</p>`)
  }
  if (list) out.push('</ul>')
  return out.join('')
}

export const DOC_STATUS: Record<string, { label: string; cls: string }> = {
  sent: { label: 'Waiting for vendor', cls: 'coral' }, vendor_signed: { label: 'Vendor signed: countersign', cls: 'coral' },
  signed: { label: 'Fully signed', cls: '' }, void: { label: 'Withdrawn', cls: 'grey' },
}

export type AgreementDoc = { id: string; agreement_id: string; market_id: string; vendor_id: string; version: number; title: string; body: string; body_sha256: string
  status: 'sent' | 'vendor_signed' | 'signed' | 'void'; sent_at: string; vendor_signer_name: string | null; vendor_signed_at: string | null; vendor_ip?: string | null
  vendor_device?: string | null; owner_signer_name: string | null; owner_signed_at: string | null; owner_ip?: string | null; owner_device?: string | null
  voided_at: string | null; void_reason: string | null }

export const device = () => (typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : '')
