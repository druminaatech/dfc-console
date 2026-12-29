// One list for every identity-proof dropdown (stored as nominee/guarantor `idProofType`)
export const ID_PROOF_OPTIONS = ['Aadhaar Card', 'PAN Card', 'Voter ID', 'Passport', 'Driving Licence', 'Ration Card', 'Other']
  .map(v => ({ value: v, label: v }))

// Only the proofs with a fixed public format are checked; the rest just need a value
const ID_PATTERNS: Record<string, [RegExp, string]> = {
  'Aadhaar Card': [/^\d{12}$/, 'Aadhaar number must be 12 digits'],
  'PAN Card': [/^[A-Z]{5}\d{4}[A-Z]$/, 'Enter a valid PAN, e.g. ABCDE1234F'],
}

export const idNumberError = (type: string | undefined, value: string | undefined): string | undefined => {
  const rule = type ? ID_PATTERNS[type] : undefined
  return rule && value && !rule[0].test(value) ? rule[1] : undefined
}
