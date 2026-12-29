// Document slots shared by the customer creation form (Step 4) and the customer details page,
// so a file uploaded at creation always lands under the same label when it is shown later.
// Keep identical to backend/src/modules/customer-drafts/required-docs.js (the server enforces the same rule).
export interface DocDef {
  id: string
  label: string
  /** What the staff member sees on the slot and on the uploaded file, e.g. "Voter ID" */
  typeLabel: string
  /** must match the backend ALLOWED_DOC_TYPES enum */
  documentType: string
  /** must match the backend ALLOWED_OWNERS enum */
  entityOwner: string
  required: boolean
}

/** Occupation is free text: "Salaried", "Salary", "SAL" all count. */
export const isSalaried = (occupation?: string | null) => /^\s*sal/i.test(occupation ?? '')

/** Identity, PAN and bank passbook always; income proof only for a salaried customer. */
export const customerDocDefs = (salaried: boolean): DocDef[] => [
  { id: 'cust_identity', label: 'Identity Proof (Aadhaar / Passport / Voter ID)', typeLabel: 'Identity Proof', documentType: 'AADHAAR', entityOwner: 'CUSTOMER', required: true },
  { id: 'cust_pan', label: 'PAN Card', typeLabel: 'PAN Card', documentType: 'PAN', entityOwner: 'CUSTOMER', required: true },
  { id: 'cust_passbook', label: 'Bank Passbook', typeLabel: 'Bank Passbook', documentType: 'BANK_PROOF', entityOwner: 'CUSTOMER', required: true },
  ...(salaried
    ? [{ id: 'cust_income', label: 'Income Proof (Salary Slip / ITR)', typeLabel: 'Income Proof', documentType: 'INCOME_PROOF', entityOwner: 'CUSTOMER', required: true }]
    : []),
]

export interface Slot { documentType: string; label: string; required: boolean }

/** The documents asked per owner: the customer's set, plus one identity proof for the nominee and for each guarantor */
export function expectedSlots(owner: string, salaried = false): Slot[] {
  if (owner === 'CUSTOMER') return customerDocDefs(salaried).map(d => ({ documentType: d.documentType, label: d.label, required: d.required }))
  return [{ documentType: 'AADHAAR', label: 'Identity Proof', required: true }]
}
