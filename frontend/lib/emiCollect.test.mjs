// Run: npm test (from frontend/).
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { amountLeft, notesTotal, collectErrors, cleanAmount, cleanCount, balanceAfter } = await import('./emiCollect.ts')

const form = (over) => ({ paidAmount: '1000', paymentMode: 'CASH', transactionId: '', ...over })

test('what is left counts fees and part payments, and is zero once settled', () => {
  assert.equal(amountLeft({ status: 'PARTIAL', amount: 1000, lateFee: 100, penaltyFee: 50, paidAmount: 400 }), 750)
  assert.equal(amountLeft({ status: 'PAID', amount: 1000, paidAmount: 1000 }), 0)
  assert.equal(amountLeft({ status: 'PARTIAL', amount: 1237.13, paidAmount: 1137.13 }), 100)
})

test('the amount must be above zero and no more than what is left', () => {
  assert.ok(collectErrors(form({ paidAmount: '' }), {}, 1000).paidAmount)
  assert.ok(collectErrors(form({ paidAmount: '0' }), {}, 1000).paidAmount)
  assert.match(collectErrors(form({ paidAmount: '1000.01' }), {}, 1000).paidAmount, /left/)
  assert.deepEqual(collectErrors(form(), {}, 1000), {})
})

test('transfers need a transaction ID, on that field', () => {
  for (const paymentMode of ['UPI', 'PAYTM', 'BANK_TRANSFER', 'NEFT', 'RTGS', 'IMPS']) {
    assert.match(collectErrors(form({ paymentMode }), {}, 1000).transactionId, /Transaction/)
    assert.deepEqual(collectErrors(form({ paymentMode, transactionId: 'UTR1' }), {}, 1000), {})
  }
})

test('cheques and DDs name each missing field, so all can be shown at once', () => {
  const details = { chequeNo: '00123', chequeDate: '2026-11-05', bankName: 'SBI' }
  assert.deepEqual(collectErrors(form({ paymentMode: 'CHEQUE' }), details, 1000), {})
  assert.match(collectErrors(form({ paymentMode: 'DD' }), { ...details, bankName: ' ' }, 1000).bankName, /Bank/)
  assert.deepEqual(Object.keys(collectErrors(form({ paymentMode: 'CHEQUE' }), {}, 1000)), ['chequeNo', 'chequeDate', 'bankName'])
})

test('cash notes are optional, but must match the amount to within a rupee', () => {
  assert.equal(notesTotal({ note500: '2', coins: '5' }), 1005)
  assert.deepEqual(collectErrors(form(), {}, 1000), {})
  assert.match(collectErrors(form(), { note500: '1' }, 1000).notes, /Notes/)
  assert.deepEqual(collectErrors(form(), { note500: '2' }, 1000), {})
  assert.deepEqual(collectErrors(form({ paidAmount: '1000.75' }), { note500: '2' }, 1000.75), {})
})

test('the amount box keeps only a money value', () => {
  assert.equal(cleanAmount('1,234.567'), '1234.56')
  assert.equal(cleanAmount('1e5'), '15')
  assert.equal(cleanAmount('-50'), '50')
  assert.equal(cleanAmount('1.2.3'), '1.2')
  assert.equal(cleanAmount('12.'), '12.')
  assert.equal(cleanAmount(''), '')
})

test('a note count keeps only whole numbers, which the API requires', () => {
  assert.equal(cleanCount('1.5'), '15')
  assert.equal(cleanCount('-2'), '2')
  assert.equal(cleanCount('007'), '007')
})

test('the balance after a payment has no decimal drift and never goes below zero', () => {
  assert.equal(balanceAfter(1237.13, 1037.02), 200.11)
  assert.equal(balanceAfter(100, 100), 0)
  assert.equal(balanceAfter(100, 150), 0)
})
