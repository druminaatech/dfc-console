// Documents a new customer must have before the draft can be submitted.
// Keep identical to frontend/lib/customerDocs.ts (the form shows the same slots).

/** Occupation is free text: "Salaried", "Salary", "SAL" all count. shortcut: a dropdown would be exact, switch if this misses real entries. */
export const isSalaried = (occupation) => /^\s*sal/i.test(String(occupation ?? ''));

/** @returns {{owner:string, documentType:string, label:string}[]} */
export function requiredDocs({ occupation, nominees = [], guarantors = [] }) {
  const out = [
    { owner: 'CUSTOMER', documentType: 'AADHAAR', label: 'Customer Identity Proof' },
    { owner: 'CUSTOMER', documentType: 'PAN', label: 'Customer PAN Card' },
    { owner: 'CUSTOMER', documentType: 'BANK_PROOF', label: 'Customer Bank Passbook' },
  ];
  if (isSalaried(occupation)) out.push({ owner: 'CUSTOMER', documentType: 'INCOME_PROOF', label: 'Customer Income Proof' });
  if (nominees.length) out.push({ owner: 'NOMINEE_1', documentType: 'AADHAAR', label: 'Nominee Identity Proof' });
  guarantors.slice(0, 2).forEach((_, i) =>
    out.push({ owner: `GUARANTOR_${i + 1}`, documentType: 'AADHAAR', label: `Guarantor ${i + 1} Identity Proof` }));
  return out;
}

/** uploaded: [{ category, documentType }] (deleted files must already be excluded) */
export const missingDocs = (required, uploaded) =>
  required.filter((r) => !uploaded.some((u) => (u.category || 'CUSTOMER') === r.owner && u.documentType === r.documentType));
