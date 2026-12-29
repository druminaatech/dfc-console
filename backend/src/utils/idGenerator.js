import prisma from '../config/database.js';

/**
 * Generate sequential IDs with prefix using DB count.
 * Uses a retry loop to handle race conditions.
 */
export async function generateCustomerNo() {
  const last = await prisma.customer.findFirst({
    where: { appNo: { startsWith: 'CUST-' } },
    orderBy: { appNo: 'desc' },
    select: { appNo: true },
  });
  const next = last ? parseInt(last.appNo.replace('CUST-', ''), 10) + 1 : 1;
  return `CUST-${String(next).padStart(4, '0')}`;
}

export async function generateCustomerDraftNo() {
  // Lowest unused number, so ids freed by deleted/expired drafts are handed out again.
  // Released drafts are renamed (CDFT-0003~abc) and no longer match, so they don't block reuse.
  const rows = await prisma.customerDraft.findMany({ where: { draftNo: { startsWith: 'CDFT-' } }, select: { draftNo: true } });
  const used = new Set(rows.map((r) => /^CDFT-(\d+)$/.exec(r.draftNo)?.[1]).filter(Boolean).map(Number));
  let next = 1;
  while (used.has(next)) next++;
  return `CDFT-${String(next).padStart(4, '0')}`;
}

/**
 * Next loan number, like customer numbers: LOAN-0001, LOAN-0002, ...
 * Highest LOAN-<digits> + 1, compared as numbers; older ids (LOAN-2026-000001) don't match and are left alone.
 * Pass a transaction client to read inside it.
 */
export async function generateLoanNo(db = prisma) {
  const rows = await db.loan.findMany({ where: { loanNo: { startsWith: 'LOAN-' } }, select: { loanNo: true } });
  const max = rows.reduce((m, r) => {
    const match = /^LOAN-(\d+)$/.exec(r.loanNo);
    return match ? Math.max(m, parseInt(match[1], 10)) : m;
  }, 0);
  return `LOAN-${String(max + 1).padStart(4, '0')}`;
}

const isLoanNoClash = (err) => err?.code === 'P2002' && /loan_?no/i.test(String(err.meta?.target));

/**
 * Run a loan-creating step; if someone else took the same number at the same moment, run it again
 * (it must pick its number itself, so the retry gets the next free one).
 */
export async function retryOnLoanNoClash(fn, attempts = 5) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (!isLoanNoClash(err) || i >= attempts) throw err;
    }
  }
}

export async function generateDraftNo() {
  const count = await prisma.loanDraft.count();
  return `DRAFT-${String(count + 1).padStart(6, '0')}`;
}

const RECEIPT_LOCK = 7001; // any fixed number, used only here

/**
 * The next receipt numbers. Pass the transaction that will save the payments: it holds a lock until it
 * commits, so payments saved at the same moment take their numbers one after another and can never clash.
 */
export async function generateReceiptNos(tx, howMany) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${RECEIPT_LOCK})`;
  const count = await tx.payment.count();
  return Array.from({ length: howMany }, (_, i) => `RCP-${String(count + i + 1).padStart(8, '0')}`);
}

export async function generateEmployeeCode() {
  // Highest numeric EMP#### code + 1. Compared as numbers (string order breaks past EMP9999) and
  // codes that aren't EMP followed by digits are ignored, so a stray value can't produce EMP0NaN.
  const rows = await prisma.user.findMany({
    where: { employeeCode: { startsWith: 'EMP' } },
    select: { employeeCode: true },
  });
  const max = rows.reduce((m, r) => {
    const match = /^EMP(\d+)$/.exec(r.employeeCode);
    return match ? Math.max(m, parseInt(match[1], 10)) : m;
  }, 0);
  return `EMP${String(max + 1).padStart(4, '0')}`;
}
/** Generate a secure temporary password: 12 chars, mixed case + digit + symbol */
export function generateTempPassword() {
  const upper  = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower  = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const syms   = '@#$!%';
  const all    = upper + lower + digits + syms;
  const rand   = (s) => s[Math.floor(Math.random() * s.length)];
  const base   = [rand(upper), rand(lower), rand(digits), rand(syms)];
  for (let i = 0; i < 8; i++) base.push(rand(all));
  return base.sort(() => Math.random() - 0.5).join('');
}
