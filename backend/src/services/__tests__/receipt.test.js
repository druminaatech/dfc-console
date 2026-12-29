/**
 * Receipt: short, only what the customer needs, and the PDF actually builds.
 * Run: npm test -- --testPathPattern="receipt.test"
 */
import { describe, it, expect, jest } from '@jest/globals';
import PDFDocument from 'pdfkit';

jest.unstable_mockModule('../../config/database.js', () => ({ default: {} }));
jest.unstable_mockModule('../../config/redis.js', () => ({ default: { on: jest.fn() } }));
jest.unstable_mockModule('../../config/env.js', () => ({ default: { email: { host: 'localhost', port: 25, secure: false } } }));
const { receiptContent, drawReceipt, balanceDueOf } = await import('../receipt.service.js');

const base = (over = {}) => ({
  payment: { receiptNo: 'RCP-00000012', paidAt: '2026-11-03T06:10:00Z', amount: 2150, paymentMode: 'BANK_TRANSFER', collectedByName: 'Suresh Patel', ...over.payment },
  emi: { emiNumber: 3, dueDate: '2026-11-17T00:00:00Z', lateFee: 0, penaltyFee: 0, waivedAmount: 0, ...over.emi },
  loan: { loanNo: 'LOAN-0007' },
  customer: { name: 'Ravi Kumar', appNo: 'CUST-0004', phone: '9876543210' },
  totalInstallments: 52, balanceDue: 41200, installmentsLeft: 49,
});
const labels = (c) => c.rows.map(([l]) => l);
const val = (c, label) => c.rows.find(([l]) => l === label)?.[1];

describe('receipt content', () => {
  it('has only the required lines', () => {
    const c = receiptContent(base());
    expect(labels(c)).toEqual(['Customer', 'Mobile', 'Loan ID', 'Installment', 'Amount Paid', 'Mode', 'Balance Due', 'Collected By']);
    expect(val(c, 'Customer')).toBe('Ravi Kumar (CUST-0004)');
    expect(val(c, 'Mobile')).toBe('98765 43210');
    expect(c.rows.find(([l]) => l === 'Amount Paid')).toEqual(['Amount Paid', 'Rs. 2,150.00', true]);
    expect(val(c, 'Mode')).toBe('BANK TRANSFER');
    expect(c.reversed).toBe(false);
  });

  it('counts installments from the schedule, not the tenure in months', () => {
    expect(val(receiptContent(base()), 'Installment')).toBe('3 of 52 · due 17/11/2026');
  });

  it('late fee, waiver, reference and remarks appear only when there is one', () => {
    const c = receiptContent(base({ emi: { lateFee: 30, penaltyFee: 20, waivedAmount: 10 }, payment: { transactionId: '4512AB', remarks: 'Paid at shop' } }));
    expect(val(c, 'Amount Paid')).toBe('Rs. 2,150.00 (includes late fee Rs. 50.00, waiver Rs. 10.00)');
    expect(val(c, 'Mode')).toBe('BANK TRANSFER · Ref 4512AB');
    expect(val(c, 'Remarks')).toBe('Paid at shop');
  });

  it('a reversed payment says so', () => {
    expect(receiptContent(base({ payment: { isReversed: true } })).reversed).toBe(true);
  });

  it('one installment left is singular', () => {
    expect(val(receiptContent({ ...base(), installmentsLeft: 1 }), 'Balance Due')).toMatch(/1 installment left$/);
  });

  it('dates are DD/MM/YYYY, like the loan documents', () => {
    expect(receiptContent(base()).date).toMatch(/^03\/11\/2026, /);
  });

  it('prints the date in Indian time even on a UTC server', () => {
    // 20:00 UTC on the 3rd is already the 4th in India
    expect(receiptContent(base({ payment: { paidAt: '2026-11-03T20:00:00Z' } })).date).toMatch(/^04\/11\/2026, /);
  });

  it('says which day the balance is from, so a reprint cannot be misread', () => {
    const c = receiptContent({ ...base(), printedAt: '2026-11-20T06:00:00Z' });
    expect(val(c, 'Balance Due')).toBe('Rs. 41,200.00 as on 20/11/2026 · 49 installments left');
  });

  it('the balance counts late fees and penalties and takes off part payments', () => {
    expect(balanceDueOf([{ amount: 1000, lateFee: 100, penaltyFee: 0, paidAmount: 1050 }])).toBe(50);
    expect(balanceDueOf([
      { amount: 1000, lateFee: 0, penaltyFee: 25, paidAmount: null },
      { amount: 100.1, lateFee: 0, penaltyFee: 0, paidAmount: 0.2 },
    ])).toBe(1124.9);
    expect(balanceDueOf([{ amount: 100, lateFee: 0, penaltyFee: 0, paidAmount: 150 }])).toBe(0);
  });
});

describe('receipt PDF', () => {
  const render = (content) => new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A5', margin: 0 });
    const chunks = [];
    doc.on('data', (b) => chunks.push(b));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    drawReceipt(doc, content);
    doc.end();
  });

  it.each([
    ['plain', base()],
    ['with fees, ref, remarks, reversed', base({ emi: { lateFee: 50 }, payment: { transactionId: 'X1', remarks: 'note', isReversed: true } })],
  ])('builds a single-page A5 PDF (%s)', async (_n, data) => {
    const pdf = await render(receiptContent(data));
    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF')).toBe(true);
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(1);
  });
});
