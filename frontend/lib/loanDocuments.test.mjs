// Run: npm test (from frontend/). Uses only Node's built-in test runner.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Next.js imports leave off ".ts"; Node needs it
registerHooks({
  resolve: (specifier, context, next) => next(/^\.\.?\/[^.]+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
})
const { documentAmounts, goldDetails, repaymentRows, documentEditPayload } = await import('./loanDocuments.ts')

const reducing = { amount: 100000, interestRate: 12, tenure: 12, interestType: 'REDUCING', repaymentInterval: 'MONTHLY', emiAmount: 8884.88, totalAmount: 106618.56, processingFee: 1000, extraCharges: 500 }

test('interest and total come from the saved loan, not a flat formula', () => {
  const a = documentAmounts(reducing)
  assert.equal(a.interest, 6618.56) // the flat formula would print 12,000
  assert.equal(a.totalPayable, 108118.56)
})

test('a weekly loan counts its real installments', () => {
  const a = documentAmounts({ ...reducing, repaymentInterval: 'DAYS_7', emiSchedules: Array(52).fill({}) })
  assert.equal(a.installments, 52)
})

test('before disbursement, installments are worked out from the interval', () => {
  assert.equal(documentAmounts(reducing).installments, 12)
  assert.ok(documentAmounts({ ...reducing, repaymentInterval: 'DAYS_7' }).installments > 50)
})

test('the amount paid out is the loan minus fees deducted at disbursement', () => {
  assert.equal(documentAmounts(reducing).netPaid, 98500)
})

test('a saved net disbursement wins over the calculation', () => {
  assert.equal(documentAmounts({ ...reducing, netDisbursement: 99000 }).netPaid, 99000)
})

test('gold details read the names the loan form saves', () => {
  const g = goldDetails({ securityData: { goldDescription: 'Chain', netWeightGrams: '20.5', grossWeightGrams: '22', purityKarat: '22K', itemCount: '3' } })
  assert.deepEqual(g, { item: 'Chain', netWeight: '20.5', grossWeight: '22', purity: '22K', pieces: '3' })
})

test('gold details still read older records saved by the edit form', () => {
  const g = goldDetails({ securityData: { itemName: 'Ring', weight: '5', pieces: '1' } })
  assert.equal(g.item, 'Ring')
  assert.equal(g.netWeight, '5')
  assert.equal(g.pieces, '1')
})

test('gold details fall back to the description and never invent a piece count', () => {
  const g = goldDetails({ securityDesc: 'Bangles', securityData: {} })
  assert.equal(g.item, 'Bangles')
  assert.equal(g.pieces, undefined)
})

const saved = [
  { emiNumber: 1, dueDate: '2026-01-05T00:00:00.000Z', amount: 8884.88, principal: 7884.88, interest: 1000, balance: 92115.12 },
  { emiNumber: 2, dueDate: '2026-02-05T00:00:00.000Z', amount: 7963.73, principal: 7963.73, interest: 0, balance: 84151.39 },
]

test('a running loan prints its saved schedule', () => {
  assert.equal(repaymentRows({ ...reducing, emiSchedules: saved })[1].emi, 7963.73)
})

test('a foreclosed loan prints the original schedule that was signed, not the rewritten one', () => {
  const rows = repaymentRows({ ...reducing, foreclosedAt: '2026-03-01', emiSchedules: saved })
  assert.equal(rows.length, 12)
  assert.equal(rows[1].emi, 8884.88)
  assert.ok(rows[1].interest > 0)
  assert.equal(rows[0].due.toISOString().slice(0, 10), '2026-01-05')
})

const form = { notes: 'x', receiverName: '', receiverMobile: '', receiverBank: 'SBI', receiverAccount: '', receiverIfsc: '', securityDesc: 'd', securityValue: '', goldDescription: 'Chain', netWeightGrams: '20', itemCount: '2' }

test('editing keeps every other collateral detail', () => {
  const p = documentEditPayload(form, { loanCategory: 'GOLD', securityData: { appraiserName: 'Ravi', purityKarat: '22K', goldDescription: 'Old' } })
  assert.deepEqual(p.securityData, { appraiserName: 'Ravi', purityKarat: '22K', goldDescription: 'Chain', netWeightGrams: '20', itemCount: '2' })
})

test('editing a vehicle loan never touches its vehicle details', () => {
  const p = documentEditPayload(form, { loanCategory: 'VEHICLE', securityData: { chassisNo: 'C1', engineNo: 'E1' } })
  assert.deepEqual(p.securityData, { chassisNo: 'C1', engineNo: 'E1' })
})

test('a blank receiver name or mobile is left out, so the save does not fail validation', () => {
  const p = documentEditPayload(form, { loanCategory: 'GOLD', securityData: {} })
  assert.equal('receiverName' in p, false)
  assert.equal('receiverMobile' in p, false)
  assert.equal(p.receiverBank, 'SBI')
})

test('numbers saved in the record become text, which the API requires', () => {
  const p = documentEditPayload({ ...form, itemCount: 3 }, { loanCategory: 'GOLD', securityData: { old: 7 } })
  assert.equal(p.securityData.itemCount, '3')
  assert.equal(p.securityData.old, '7')
})

test('security cheques are saved with the collateral details, and a cleared cheque is emptied', () => {
  const p = documentEditPayload({ ...form, cheque1No: ' 000123 ', cheque2No: '', cheque3No: '', chequeBank: 'SBI 1234' },
    { loanCategory: 'PERSONAL', securityData: { cheque2No: '000124' } })
  assert.deepEqual(p.securityData, { cheque1No: '000123', cheque2No: '', chequeBank: 'SBI 1234' })
})
