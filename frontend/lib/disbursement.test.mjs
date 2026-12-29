// Run: npm test (from frontend/).
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { disbursementErrors, disbursementDefaults, firstEmiWarning, needsBankDetails, referenceLabel } = await import('./disbursement.ts')

const cash = { mode: 'CASH', disbursedAt: '2026-11-10', receiverName: 'Asha', receiverBank: '', receiverAccount: '', receiverIfsc: '', disbursementRef: '' }
const bank = { ...cash, mode: 'NEFT', receiverBank: 'SBI', receiverAccount: '123456789012', receiverIfsc: 'SBIN0001234', disbursementRef: 'UTR123456' }
const TODAY = '2026-11-10'

test('cash needs only a date and a receiver name', () => {
  assert.deepEqual(disbursementErrors(cash, TODAY), {})
  assert.ok(disbursementErrors({ ...cash, receiverName: ' ' }, TODAY).receiverName)
  assert.ok(disbursementErrors({ ...cash, disbursedAt: '' }, TODAY).disbursedAt)
})

test('every other mode needs all the bank fields', () => {
  assert.deepEqual(disbursementErrors(bank, TODAY), {})
  assert.deepEqual(Object.keys(disbursementErrors({ ...cash, mode: 'UPI' }, TODAY)).sort(), ['disbursementRef', 'receiverAccount', 'receiverBank', 'receiverIfsc'])
})

test('a reference shorter than 3 characters is refused', () => {
  assert.ok(disbursementErrors({ ...bank, disbursementRef: '12' }, TODAY).disbursementRef)
})

test('the reference field is named for the payment mode', () => {
  assert.equal(referenceLabel('CHEQUE'), 'Cheque Number')
  assert.equal(referenceLabel('UPI'), 'UPI Transaction ID')
  assert.equal(referenceLabel('NEFT'), 'Transaction / UTR Number')
})

test('a wrong IFSC or account is explained', () => {
  assert.match(disbursementErrors({ ...bank, receiverIfsc: 'SBIN1234' }, TODAY).receiverIfsc, /SBIN0001234/)
  assert.ok(disbursementErrors({ ...bank, receiverAccount: '12' }, TODAY).receiverAccount)
})

test('a lower-case IFSC is fine', () => {
  assert.deepEqual(disbursementErrors({ ...bank, receiverIfsc: 'sbin0001234' }, TODAY), {})
})

test('a future date is refused', () => {
  assert.ok(disbursementErrors({ ...cash, disbursedAt: '2026-11-11' }, TODAY).disbursedAt)
})

test('only cash hides the bank fields', () => {
  assert.equal(needsBankDetails('CASH'), false)
  for (const m of ['BANK_TRANSFER', 'UPI', 'CHEQUE', 'NEFT', 'RTGS', 'IMPS']) assert.equal(needsBankDetails(m), true)
})

test('the form starts with the receiver saved on the loan, not always the customer', () => {
  const d = disbursementDefaults({ receiverName: 'Ravi', receiverBank: 'HDFC', receiverAccount: '999999', receiverIfsc: 'HDFC0000001', disbursementMode: null, customer: { name: 'Asha' } }, TODAY)
  assert.equal(d.receiverName, 'Ravi')
  assert.equal(d.receiverBank, 'HDFC')
  assert.equal(d.disbursedAt, TODAY)
})

test('the form falls back to the customer when no receiver was saved', () => {
  assert.equal(disbursementDefaults({ customer: { name: 'Asha' } }, TODAY).receiverName, 'Asha')
})

test('warns when the first EMI falls before the money is paid out', () => {
  assert.match(firstEmiWarning('2026-11-05T00:00:00.000Z', '2026-11-10'), /05\/11\/2026/)
})

test('no warning when the first EMI is on or after the payout date, or not set', () => {
  assert.equal(firstEmiWarning('2026-11-10T00:00:00.000Z', '2026-11-10'), null)
  assert.equal(firstEmiWarning('2026-12-10T00:00:00.000Z', '2026-11-10'), null)
  assert.equal(firstEmiWarning(null, '2026-11-10'), null)
})
