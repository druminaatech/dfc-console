// Run: npm test (from frontend/).
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { datePresets, csvSafe, firstOfMonthBefore, reportHeading } = await import('./reportHelpers.ts')

const byLabel = (now) => Object.fromEntries(datePresets(now).map(p => [p.label, [p.from, p.to]]))

test('date shortcuts cover today, this month, last month and the financial year', () => {
  const p = byLabel(new Date(2026, 10, 5))
  assert.deepEqual(p['Today'], ['2026-11-05', '2026-11-05'])
  assert.deepEqual(p['This month'], ['2026-11-01', '2026-11-05'])
  assert.deepEqual(p['Last month'], ['2026-10-01', '2026-10-31'])
  assert.deepEqual(p['This financial year'], ['2026-04-01', '2026-11-05'])
})

test('the financial year starts in the previous calendar year before April', () => {
  assert.deepEqual(byLabel(new Date(2027, 2, 31))['This financial year'], ['2026-04-01', '2027-03-31'])
  assert.deepEqual(byLabel(new Date(2027, 3, 1))['This financial year'], ['2027-04-01', '2027-04-01'])
})

test('last month works across a new year and a short month', () => {
  assert.deepEqual(byLabel(new Date(2027, 0, 15))['Last month'], ['2026-12-01', '2026-12-31'])
  assert.deepEqual(byLabel(new Date(2027, 2, 31))['Last month'], ['2027-02-01', '2027-02-28'])
})

test('a default range starts on the 1st, so the first month is a whole month', () => {
  assert.equal(firstOfMonthBefore(new Date(2026, 10, 5), 180), '2026-05-01')
})

test('csv text that a spreadsheet would run as a formula is made harmless', () => {
  assert.equal(csvSafe('=HYPERLINK("http://x")'), `'=HYPERLINK("http://x")`)
  for (const v of ['+91 98765', '-5+5', '@SUM(A1)', '\t=1', '\r=1']) assert.equal(csvSafe(v), `'${v}`)
  assert.equal(csvSafe('Ravi Kumar'), 'Ravi Kumar')
})

test('real numbers stay numbers in a csv', () => {
  assert.equal(csvSafe(-500.5), -500.5)
  assert.equal(csvSafe(1000), 1000)
  assert.equal(csvSafe(null), null)
})

test('a printed report says which period and branch it covers', () => {
  assert.equal(reportHeading('Income', { from: '2026-05-01', to: '2026-11-05', branch: 'Vastral' }), 'Income | 01 May 2026 to 05 Nov 2026 | Vastral')
  assert.equal(reportHeading('Cash', { date: '2026-11-03', branch: 'All branches' }), 'Cash | 03 Nov 2026 | All branches')
  assert.equal(reportHeading('History', { from: '', to: '', showsDates: true }), 'History | All dates')
  assert.equal(reportHeading('Dues', { from: '2026-05-01', to: '' }), 'Dues | From 01 May 2026')
  assert.equal(reportHeading('Dues', {}), 'Dues')
})
