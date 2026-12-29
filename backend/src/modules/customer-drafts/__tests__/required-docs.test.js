/**
 * Which documents a new customer must upload. Run: npm test -- --testPathPattern="required-docs"
 */
import { describe, it, expect } from '@jest/globals';
import { isSalaried, requiredDocs, missingDocs } from '../required-docs.js';

const labels = (r) => r.map((x) => x.label);
const one = [{ name: 'Ravi' }];
const two = [{ name: 'A' }, { name: 'B' }];

describe('isSalaried', () => {
  it.each(['Salaried', 'salary', 'SAL', '  sal job'])('%p is salaried', (o) => expect(isSalaried(o)).toBe(true));
  it.each(['Business', 'Self employed', '', null, undefined, 'labor'])('%p is not', (o) => expect(isSalaried(o)).toBe(false));
});

describe('requiredDocs', () => {
  it('non-salaried: identity, PAN, passbook, nominee ID and both guarantor IDs (no income proof)', () => {
    const r = requiredDocs({ occupation: 'Business', nominees: one, guarantors: two });
    expect(labels(r)).toEqual([
      'Customer Identity Proof', 'Customer PAN Card', 'Customer Bank Passbook',
      'Nominee Identity Proof', 'Guarantor 1 Identity Proof', 'Guarantor 2 Identity Proof',
    ]);
  });

  it('salaried adds the income proof', () => {
    const r = requiredDocs({ occupation: 'Salaried', nominees: one, guarantors: two });
    expect(labels(r)).toContain('Customer Income Proof');
    expect(r).toHaveLength(7);
  });

  it('never asks for photo, address proof, bank statement or guarantor bank proof', () => {
    const types = requiredDocs({ occupation: 'Salaried', nominees: one, guarantors: two }).map((x) => x.documentType);
    expect(types).not.toEqual(expect.arrayContaining(['PHOTO']));
    expect(types).not.toContain('ADDRESS_PROOF');
    expect(types).not.toContain('BANK_STATEMENT');
    expect(requiredDocs({ occupation: '', nominees: one, guarantors: two }).filter((x) => x.owner.startsWith('GUARANTOR') && x.documentType === 'BANK_PROOF')).toHaveLength(0);
  });
});

describe('missingDocs', () => {
  const req = requiredDocs({ occupation: 'Business', nominees: one, guarantors: two });
  const all = [
    { category: 'CUSTOMER', documentType: 'AADHAAR' }, { category: 'CUSTOMER', documentType: 'PAN' }, { category: 'CUSTOMER', documentType: 'BANK_PROOF' },
    { category: 'NOMINEE_1', documentType: 'AADHAAR' }, { category: 'GUARANTOR_1', documentType: 'AADHAAR' }, { category: 'GUARANTOR_2', documentType: 'AADHAAR' },
  ];

  it('nothing missing when everything is uploaded', () => expect(missingDocs(req, all)).toEqual([]));

  it('names exactly what is missing', () => {
    const out = missingDocs(req, all.filter((d) => d.category !== 'GUARANTOR_2' && d.documentType !== 'PAN'));
    expect(labels(out)).toEqual(['Customer PAN Card', 'Guarantor 2 Identity Proof']);
  });

  it('an identity proof uploaded for the wrong person does not count', () => {
    const out = missingDocs(req, all.map((d) => (d.category === 'GUARANTOR_2' ? { ...d, category: 'GUARANTOR_1' } : d)));
    expect(labels(out)).toEqual(['Guarantor 2 Identity Proof']);
  });

  it('an upload with no owner counts for the customer (older uploads)', () => {
    const out = missingDocs(req, all.map((d) => (d.category === 'CUSTOMER' ? { ...d, category: null } : d)));
    expect(out).toEqual([]);
  });

  it('extra files and the old document types change nothing', () => {
    expect(missingDocs(req, [...all, { category: 'CUSTOMER', documentType: 'PHOTO' }, { category: 'CUSTOMER', documentType: 'BANK_STATEMENT' }])).toEqual([]);
  });
});
