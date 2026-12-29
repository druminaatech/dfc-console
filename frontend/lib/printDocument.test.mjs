// Run: npm test (from frontend/).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Next.js imports leave off ".ts"; Node needs it
registerHooks({
  resolve: (specifier, context, next) => next(/^\.\.?\/[^.]+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
})
const { printDocument, splitHeading, paperFitCss, paperFitScale, paperTooSmall } = await import('./printDocument.ts')

test('the page sets no paper size, so the print dialog keeps its paper and layout lists', () => {
  const html = printDocument({ headers: ['A'], rows: [['x']], title: 'T', origin: 'http://x' })
  assert.doesNotMatch(html, /@page \{[^}]*\ssize:/)
  assert.match(html, /@media print and \(max-width: 106mm\) \{ #print-area \{ zoom: /)
})

test('Print goes straight to the print dialog, with no extra controls', () => {
  const html = printDocument({ headers: ['A'], rows: [['x']], title: 'T', origin: 'http://x' })
  assert.match(html, /window\.onload = \(\) => window\.print\(\)/)
  assert.match(html, /window\.onafterprint = \(\) => window\.close\(\)/)
  assert.doesNotMatch(html, /<select|do-print|class="controls"/)
})

test('the table scales to the paper: a wide table shrinks more, but never below readable', () => {
  assert.equal(paperFitScale(297, 16), 1) // the size the layout was checked at
  assert.ok(paperFitScale(420, 16) > 1)
  assert.ok(paperFitScale(210, 16) < 1)
  assert.equal(paperFitScale(105, 16), 0.6)
  assert.equal(paperFitScale(210, 5), 1) // a small table has no need to shrink on A4 portrait
  assert.equal(paperFitScale(297, 5), 1) // nor to balloon on A4 landscape
})

test('when a paper is too small, numbers may wrap, so nothing is ever cut off', () => {
  assert.equal(paperTooSmall(105, 16), true)
  assert.equal(paperTooSmall(210, 16), false)
  const css = paperFitCss(16)
  assert.match(css, /max-width: 106mm\) \{ #print-area \{ zoom: 0\.6; \} #print-area \.num, #print-area \.sno \{ white-space: normal; \}/)
  assert.doesNotMatch(css.match(/\(max-width: 298mm\) \{[^}]*\}[^@]*/)[0], /white-space/)
})

const doc = (over = {}) => printDocument({
  headers: ['Customer', 'Amount'], rows: [['Asha', 1000.5], ['Ravi', 500]], title: 'Income', totals: [null, 1500.5], origin: 'http://x', ...over,
})

test('a heading splits into the title and what it covers', () => {
  assert.deepEqual(splitHeading('Income | 01 May 2026 to 05 Nov 2026 | Vastral'), { title: 'Income', details: '01 May 2026 to 05 Nov 2026  ·  Vastral' })
  assert.deepEqual(splitHeading('Customers'), { title: 'Customers', details: '' })
})

test('the printout says what the report covers, how many records and when', () => {
  const html = doc({ title: 'Income | 03 Nov 2026 | Vastral' })
  assert.match(html, /<h1>Income<\/h1>/)
  assert.match(html, /03 Nov 2026  ·  Vastral/)
  assert.match(html, /2 records/)
  assert.match(html, /Generated /)
})

test('every row and the grand total are printed, with amounts lined up', () => {
  const html = doc()
  assert.match(html, /<td class="num">1,000.50<\/td>/)
  assert.match(html, /<td class="num">500.00<\/td>/)
  assert.match(html, /<tfoot><tr>.*Total.*1,500.50.*<\/tr><\/tfoot>/s)
})

test('no totals row when nothing can be added up', () => {
  assert.doesNotMatch(doc({ totals: undefined }), /<tfoot>/)
})

test('a customer name can never run as code in the print window', () => {
  const html = doc({ rows: [['<img src=x onerror=alert(1)>', 1]], title: '<script>x</script>' })
  assert.doesNotMatch(html, /<img src=x/)
  assert.doesNotMatch(html, /<script>x/)
})

test('wide tables use smaller type, so they fit the page', () => {
  const wide = Array.from({ length: 16 }, (_, i) => `C${i}`)
  assert.match(doc({ headers: wide, rows: [wide], totals: undefined }), /font-size: 8\.5px/)
  assert.match(doc(), /font-size: 11px/)
})
