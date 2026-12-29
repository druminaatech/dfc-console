// Run: npm test (from frontend/). Uses only Node's built-in test runner.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Next.js resolves "@/", leaves off ".ts" and imports JSON without attributes; Node needs all three spelled out
const root = new URL('../', import.meta.url).href
registerHooks({
  resolve: (specifier, context, next) => {
    let s = specifier
    if (s.startsWith('@/')) s = root + s.slice(2) + (/\.\w+$/.test(s) ? '' : '.ts')
    else if (/^\.\.?\/[^.]+$/.test(s)) s = `${s}.ts`
    const r = next(s, context)
    return r.url.endsWith('.json') ? { ...r, format: 'json', importAttributes: { type: 'json' } } : r
  },
})
const { rupeesInWords, ageOn, agreementDataFromLoan, buildAgreement } = await import('./loanAgreement.ts')

test('amounts in words', () => {
  assert.equal(rupeesInWords(100000), 'One Lakh')
  assert.equal(rupeesInWords(1250.5), 'One Thousand Two Hundred Fifty and Fifty Paise')
  assert.equal(rupeesInWords(99.999), 'One Hundred') // used to print "Ninety Nine and undefined Paise"
})

test('age is counted on the agreement date', () => {
  assert.equal(ageOn('1990-05-12', '2026-05-11'), 35)
  assert.equal(ageOn('1990-05-12', '2026-05-12'), 36)
  assert.equal(ageOn(null, '2026-05-12'), undefined)
})

const loan = {
  loanNo: 'L1', loanDate: '2026-12-29', amount: 50000, interestRate: 24, tenure: 12, interestType: 'FLAT', repaymentInterval: 'MONTHLY',
  emiStartDate: '2027-01-29', processingFee: 500,
  customer: { name: 'Asha', gender: 'FEMALE', fatherName: 'Ramesh', dob: '1990-05-12', age: 30, address: 'Ahmedabad', pan: 'ABCDE1234F', phone: '9876543210' },
}

test('the borrower clause prints the age on the agreement date, not the age saved when the customer was added', () => {
  const text = buildAgreement('en', agreementDataFromLoan(loan)).filter(i => i.text).map(i => i.text).join('\n')
  assert.match(text, /THE BORROWER: Asha, daughter of Ramesh, aged 36 years, residing at Ahmedabad, PAN ABCDE1234F/)
})

test('Schedule A carries the loan figures', () => {
  const rows = Object.fromEntries(buildAgreement('en', agreementDataFromLoan(loan)).find(i => i.k === 'schedule').rows)
  assert.equal(rows['Principal amount'], 'Rs. 50,000 (Rupees Fifty Thousand only)')
  assert.equal(rows['Interest rate'], '24% per annum, flat rate, fixed')
  assert.equal(rows['EMI and due date'], 'Rs. 5,166.67 on the 29th of each month')
  assert.equal(rows['First and last EMI date'], '29/01/2027 and 29/12/2027')
  assert.equal(rows['Total amount payable'], 'Rs. 62,500 (principal, interest and fees)')
})

const scheduleA = (charges, lang = 'en') =>
  Object.fromEntries(buildAgreement(lang, agreementDataFromLoan(loan, charges)).find(i => i.k === 'schedule').rows)

test('Schedule A prints the late fee and foreclosure charge from Settings, as the app charges them', () => {
  const fixed = scheduleA({ lateFee: { type: 'FIXED', value: 100, graceDays: 3 }, foreclosurePercent: 2 })
  assert.equal(fixed['Penal charge'], 'Rs. 100 once per overdue installment, if still unpaid 3 days after the due date')
  assert.equal(fixed['Prepayment charge'], '2% of the principal outstanding (nil where law prohibits)')
  const pct = scheduleA({ lateFee: { type: 'PERCENTAGE', value: 2, graceDays: 0 }, foreclosurePercent: 0 })
  assert.equal(pct['Penal charge'], '2% of the overdue installment, once per overdue installment, if not paid by the due date')
  assert.equal(pct['Prepayment charge'], 'Nil')
})

test('no late fee prints None; charges that could not be loaded stay blank for hand filling', () => {
  assert.equal(scheduleA({ lateFee: null, foreclosurePercent: 0 })['Penal charge'], 'None')
  assert.match(scheduleA(null)['Penal charge'], /^_+ on overdue amount only$/)
})

test('the Gujarati agreement prints the same charges', () => {
  const gu = buildAgreement('gu', agreementDataFromLoan(loan, { lateFee: { type: 'FIXED', value: 100, graceDays: 3 }, foreclosurePercent: 2 }))
    .find(i => i.k === 'schedule').rows.map(r => r[1]).join('\n')
  assert.match(gu, /રૂ\. 100/)
  assert.match(gu, /બાકી મૂળ રકમના 2%/)
})
