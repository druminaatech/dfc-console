// IFSC format is the same for every bank: 4 letters (bank code), a zero, then 6 letters or digits.
// It is not tied to any one bank; the server applies the same pattern.
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/
export const IFSC_HINT = 'IFSC is 11 characters: 4 letters, a zero, then 6 letters or digits (e.g. HDFC0001234)'
