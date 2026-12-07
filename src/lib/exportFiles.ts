// File exports with no extra libraries: real Excel workbooks (.xlsx) and print-ready pages
// the browser saves as PDF ("Save as PDF" in the print dialog).

export type Fmt = 'text' | 'money' | 'hours' | 'int' | 'date'
export type Cell = string | number | null | undefined
export type SheetSpec = { name: string; rows: Cell[][]; fmt?: Fmt[]; widths?: number[]; totalsRow?: boolean }

const enc = new TextEncoder()
const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string))
  // Characters Excel refuses inside XML.
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')

let crcTable: Uint32Array | null = null
function crc32(b: Uint8Array) {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0 }
  }
  let c = 0xffffffff
  for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** A plain (stored, uncompressed) zip: all an .xlsx needs. */
function zip(files: { name: string; data: string }[]): Blob {
  const parts: Uint8Array[] = []; const central: Uint8Array[] = []; let offset = 0
  for (const f of files) {
    const name = enc.encode(f.name); const data = enc.encode(f.data); const crc = crc32(data)
    const head = new DataView(new ArrayBuffer(30))
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x0800, true); head.setUint16(8, 0, true)
    head.setUint16(10, 0, true); head.setUint16(12, 0x21, true); head.setUint32(14, crc, true)
    head.setUint32(18, data.length, true); head.setUint32(22, data.length, true); head.setUint16(26, name.length, true); head.setUint16(28, 0, true)
    const cen = new DataView(new ArrayBuffer(46))
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true); cen.setUint16(10, 0, true)
    cen.setUint16(12, 0, true); cen.setUint16(14, 0x21, true); cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true)
    cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true)
    parts.push(new Uint8Array(head.buffer), name, data)
    central.push(new Uint8Array(cen.buffer), name)
    offset += 30 + name.length + data.length
  }
  const cenSize = central.reduce((t, c) => t + c.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true)
  end.setUint32(12, cenSize, true); end.setUint32(16, offset, true)
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

function col(i: number) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26) } return s }
// Style ids in styles.xml below: 0 normal, 1 bold header, 2 money, 3 hours (0.00), 4 whole number, 5 bold money, 6 bold hours
const STYLE: Record<Fmt, number> = { text: 0, money: 2, hours: 3, int: 4, date: 0 }

function sheetXml(s: SheetSpec) {
  const last = s.rows.length - 1
  const rows = s.rows.map((r, ri) => {
    const bold = ri === 0 || (s.totalsRow && ri === last)
    const cells = r.map((v, ci) => {
      if (v == null || v === '') return ''
      const ref = `${col(ci)}${ri + 1}`; const f = s.fmt?.[ci] ?? 'text'
      if (typeof v === 'number' && ri > 0) {
        const st = bold ? (f === 'money' ? 5 : f === 'hours' ? 6 : 1) : STYLE[f]
        return `<c r="${ref}" s="${st}"><v>${Number.isFinite(v) ? v : 0}</v></c>`
      }
      return `<c r="${ref}" t="inlineStr"${bold ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`
    }).join('')
    return `<row r="${ri + 1}">${cells}</row>`
  }).join('')
  const widths = s.rows[0]?.map((_, ci) => s.widths?.[ci] ?? Math.min(48, Math.max(10, ...s.rows.map((r) => String(r[ci] ?? '').length + 2))))
  const cols = widths?.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${rows}</sheetData></worksheet>`
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="0.00"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

/** Download an Excel workbook. The first row of each sheet is the header. */
export function xlsx(fileName: string, sheets: SheetSpec[]) {
  const names = sheets.map((s, i) => (s.name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || `Sheet${i + 1}`))
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ]
  download(fileName, zip(files))
}

export function download(fileName: string, blob: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = fileName; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export type PrintTable = { heading?: string; rows: Cell[][]; fmt?: Fmt[]; totalsRow?: boolean }
const fmtCell = (v: Cell, f: Fmt = 'text') => v == null || v === '' ? '' : typeof v !== 'number' ? String(v)
  : f === 'money' ? v.toLocaleString('en-US', { style: 'currency', currency: 'USD' }) : f === 'hours' ? v.toFixed(2) : String(v)

/**
 * Open the browser's print dialog on a clean report page; people choose "Save as PDF" to get a PDF.
 * Uses a hidden frame, so pop-up blockers don't get in the way.
 */
export function printReport(opts: { title: string; subtitle?: string; tables: PrintTable[]; footer?: string; signatures?: string[]; landscape?: boolean }) {
  const t = (p: PrintTable) => {
    const [head, ...body] = p.rows; const last = body.length - 1
    const right = (ci: number) => ['money', 'hours', 'int'].includes(p.fmt?.[ci] ?? 'text')
    return `${p.heading ? `<h2>${esc(p.heading)}</h2>` : ''}<table><thead><tr>${(head ?? []).map((h, ci) => `<th${right(ci) ? ' class="n"' : ''}>${esc(String(h ?? ''))}</th>`).join('')}</tr></thead><tbody>${
      body.map((r, ri) => `<tr${p.totalsRow && ri === last ? ' class="tot"' : ''}>${r.map((v, ci) => `<td${right(ci) ? ' class="n"' : ''}>${esc(fmtCell(v, p.fmt?.[ci]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`
  }
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(opts.title)}</title><style>
@page { size: letter ${opts.landscape ? 'landscape' : 'portrait'}; margin: 0.6in; }
body { font: 11pt/1.35 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #111; margin: 0; }
h1 { font-size: 16pt; margin: 0 0 2pt; } h2 { font-size: 12pt; margin: 16pt 0 4pt; } .sub { color: #444; margin: 0 0 10pt; }
table { width: 100%; border-collapse: collapse; page-break-inside: auto; } tr { page-break-inside: avoid; }
th, td { border-bottom: 1px solid #ccc; padding: 4pt 6pt; text-align: left; vertical-align: top; } th { border-bottom: 2px solid #111; font-size: 10pt; }
thead { display: table-header-group; } .n { text-align: right; font-variant-numeric: tabular-nums; } .tot td { font-weight: 700; border-top: 2px solid #111; }
.foot { margin-top: 14pt; font-size: 9pt; color: #444; } .sig { display: flex; gap: 24pt; margin-top: 28pt; } .sig div { flex: 1; border-top: 1px solid #111; padding-top: 3pt; font-size: 9pt; }
</style></head><body><h1>${esc(opts.title)}</h1>${opts.subtitle ? `<p class="sub">${esc(opts.subtitle)}</p>` : ''}${opts.tables.map(t).join('')}${
    opts.footer ? `<p class="foot">${esc(opts.footer)}</p>` : ''}${opts.signatures?.length ? `<div class="sig">${opts.signatures.map((s) => `<div>${esc(s)}</div>`).join('')}</div>` : ''}</body></html>`
  const f = document.createElement('iframe')
  f.setAttribute('aria-hidden', 'true'); f.title = opts.title
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(f)
  const w = f.contentWindow!; w.document.open(); w.document.write(html); w.document.close()
  setTimeout(() => { w.focus(); w.print(); setTimeout(() => f.remove(), 60_000) }, 250)
}
