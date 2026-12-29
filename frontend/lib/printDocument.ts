import { format } from 'date-fns'

// Same letterhead as DocumentHeader in components/loan-documents/DocTemplate.tsx
export const COMPANY = 'Dada Finance & Corporation'
export const REG_NO = 'R.G. No.: GMLAHC2526000074'
export const ADDRESS = ['Shop Non W-32, Devandan Supermys, Opp. RAD Camp,', '200 Ft Ring Road, Vastral, Ahmedabad-382418.', 'Mob.: 8000957765']
export const LOGO_PATH = '/LOGO.png'

export const generatedAt = () => format(new Date(), 'dd MMM yyyy, hh:mm a')
export const recordCount = (n: number) => `${n.toLocaleString('en-IN')} record${n === 1 ? '' : 's'}`

/** Reports head their exports "Title | period | branch". */
export const splitHeading = (heading: string) => {
  const [title, ...details] = heading.split(' | ')
  return { title, details: details.join('  ·  ') }
}

const isBlank = (v: any) => v == null || v === '' || v === '—'

// One formatter so the PDF and the printout show the same table.
// Only real numbers and ₹ amounts count as numeric: phone and loan numbers are text and stay ungrouped.
export const prepareTable = (data: any[][], totals?: (number | null)[]) => {
  const rows = data.map((r, i) => [i + 1, ...r]) // serial number column
  // Same decimals down a column, so right-aligned amounts line up
  const decimals = rows[0].map((_, i) => (rows.some(r => typeof r[i] === 'number' && r[i] % 1 !== 0) ? 2 : 0))
  const num = (v: number, i: number) => v.toLocaleString('en-IN', { minimumFractionDigits: decimals[i], maximumFractionDigits: decimals[i] })
  return {
    numeric: rows[0].map((_, i) => {
      const values = rows.map(r => r[i]).filter(v => !isBlank(v))
      return values.length > 0 && values.every(v => typeof v === 'number' || /^-?₹/.test(String(v)))
    }),
    body: rows.map(r => r.map((v, i) => {
      if (isBlank(v)) return '—'
      return typeof v === 'number' ? num(v, i) : String(v)
    })),
    foot: totals && ['Total', ...totals.map((t, i) => (t == null ? '' : num(t, i + 1)))],
  }
}

// The print window shares this site's origin, so a customer name must never run as HTML there
const esc = (value: string) => value.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

const SIDE_MARGINS_MM = 20

/** How much to scale a table to fit a paper width. 16 columns were checked to fit A4 landscape at full size. */
const idealScale = (paperWidthMm: number, columns: number) =>
  (paperWidthMm - SIDE_MARGINS_MM) / (columns > 12 ? 277 : columns > 8 ? 220 : 150)
const SMALLEST_SCALE = 0.6 // below this, text is too small to read

const A4_LANDSCAPE_MM = 297

// A short table must not balloon on ordinary paper: text only grows on paper wider than A4 landscape
export const paperFitScale = (paperWidthMm: number, columns: number) => {
  const largest = Math.min(2, Math.max(1, paperWidthMm / A4_LANDSCAPE_MM))
  return Math.round(Math.min(largest, Math.max(SMALLEST_SCALE, idealScale(paperWidthMm, columns))) * 100) / 100
}

/** Too many columns for this paper: nothing is cut off, but values have to wrap, even numbers. */
export const paperTooSmall = (paperWidthMm: number, columns: number) => idealScale(paperWidthMm, columns) < SMALLEST_SCALE

const fitRules = (paperWidthMm: number, columns: number) =>
  `#print-area { zoom: ${paperFitScale(paperWidthMm, columns)}; }${paperTooSmall(paperWidthMm, columns) ? ' #print-area .num, #print-area .sno { white-space: normal; }' : ''}`

/**
 * Scales the table to whichever paper is picked in the print dialog. Print media queries follow that paper.
 * No @page size here: setting one would hide the dialog's own paper and layout lists.
 */
export function paperFitCss(columns: number) {
  // Each step ends at a common paper width, so that paper gets its exact fit
  const steps = [105, 148, 182, 210, 216, 279, 297, 356, 420]
  return steps.map((width, i) => {
    const from = i ? `(min-width: ${steps[i - 1] + 1}.01mm) and ` : ''
    return `@media print and ${from}(max-width: ${width + 1}mm) { ${fitRules(width, columns)} }`
  }).join(' ') + ` @media print and (min-width: 421.01mm) { ${fitRules(600, columns)} }`
}

interface PrintInput {
  headers: string[]
  rows: any[][]
  /** May carry its period and filters, as "Title | period | branch" */
  title: string
  totals?: (number | null)[]
  origin: string
}

/** The whole print page. The print window is blank, so the logo needs the site's address. */
export function printDocument({ headers, rows, title, totals, origin }: PrintInput) {
  const { numeric, body, foot } = prepareTable(rows, totals)
  const { title: heading, details } = splitHeading(title)
  const cls = (i: number) => (i === 0 ? ' class="sno"' : numeric[i] ? ' class="num"' : '')
  const size = headers.length > 12 ? 8.5 : headers.length > 8 ? 10 : 11
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <title>${esc(heading)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: ${size}px; line-height: 1.35; color: #1e293b; padding: 24px; }
    header { display: flex; align-items: center; gap: 10px; padding-bottom: 8px; border-bottom: 2px solid #000; }
    header img { height: 44px; width: auto; }
    .company { font-size: 18px; font-weight: 700; color: #000; line-height: 1.15; }
    .reg { font-size: 10px; font-weight: 600; margin-top: 2px; }
    .address { margin-left: auto; font-size: 10px; text-align: right; line-height: 1.4; }
    .heading { display: flex; justify-content: space-between; align-items: flex-end; gap: 24px; margin: 14px 0 10px; }
    h1 { font-size: 16px; font-weight: 700; color: #000; line-height: 1.2; }
    .details { font-size: 11px; color: #334155; margin-top: 3px; }
    .meta { font-size: 10px; color: #475569; text-align: right; white-space: nowrap; line-height: 1.4; }
    table { width: 100%; border-collapse: collapse; }
    thead { display: table-header-group; }
    tfoot { display: table-row-group; } /* grand total once, not repeated on every page */
    th { padding: 6px; text-align: left; font-weight: 600; color: #000; vertical-align: bottom; background: #f1f5f9; border-top: 1px solid #000; border-bottom: 1px solid #000; }
    td { padding: 5px 6px; border-bottom: 0.5px solid #cbd5e1; vertical-align: top; overflow-wrap: anywhere; }
    tbody tr:nth-child(even) td { background: #f8fafc; }
    tr { break-inside: avoid; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .sno { color: #64748b; text-align: right; font-variant-numeric: tabular-nums; width: 1%; white-space: nowrap; }
    tfoot th { font-weight: 700; border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; }
    @page {
      margin: 10mm 10mm 14mm;
      @bottom-left { content: "Dada Finance & Corporation | Confidential"; font-size: 9px; color: #64748b; }
      @bottom-right { content: "Page " counter(page) " of " counter(pages); font-size: 9px; color: #64748b; }
    }
    @media print { body { padding: 0; } }
  </style>
  <style>${paperFitCss(headers.length + 1)}</style>
</head>
<body>
  <div id="print-area">
  <header>
    <img src="${esc(origin)}${LOGO_PATH}" alt="" onerror="this.remove()"/>
    <div>
      <div class="company">${esc(COMPANY)}</div>
      <div class="reg">${esc(REG_NO)}</div>
    </div>
    <div class="address">${ADDRESS.map(esc).join('<br/>')}</div>
  </header>
  <div class="heading">
    <div>
      <h1>${esc(heading)}</h1>
      ${details ? `<div class="details">${esc(details)}</div>` : ''}
    </div>
    <div class="meta">${recordCount(rows.length)}<br/>Generated ${generatedAt()}</div>
  </div>
  <table>
    <thead><tr>${['S.No', ...headers].map((h, i) => `<th${cls(i)}>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${body.map(row => `<tr>${row.map((cell, i) => `<td${cls(i)}>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
    ${foot ? `<tfoot><tr>${foot.map((c, i) => `<th${i > 0 && numeric[i] ? ' class="num"' : ''}>${esc(c)}</th>`).join('')}</tr></tfoot>` : ''}
  </table>
  </div>
  <script>window.onafterprint = () => window.close(); window.onload = () => window.print();<\/script>
</body>
</html>`
}
