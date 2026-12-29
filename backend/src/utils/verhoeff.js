/**
 * Verhoeff checksum algorithm for Aadhaar number validation.
 * Reference: https://en.wikipedia.org/wiki/Verhoeff_algorithm
 */

const D = [
  [0,1,2,3,4,5,6,7,8,9],
  [1,2,3,4,0,6,7,8,9,5],
  [2,3,4,0,1,7,8,9,5,6],
  [3,4,0,1,2,8,9,5,6,7],
  [4,0,1,2,3,9,5,6,7,8],
  [5,9,8,7,6,0,4,3,2,1],
  [6,5,9,8,7,1,0,4,3,2],
  [7,6,5,9,8,2,1,0,4,3],
  [8,7,6,5,9,3,2,1,0,4],
  [9,8,7,6,5,4,3,2,1,0],
];

const P = [
  [0,1,2,3,4,5,6,7,8,9],
  [1,5,7,6,2,8,3,0,9,4],
  [5,8,0,3,7,9,6,1,4,2],
  [8,9,1,6,0,4,3,5,2,7],
  [9,4,5,3,1,2,6,8,7,0],
  [4,2,8,6,5,7,3,9,0,1],
  [2,7,9,3,8,0,6,4,1,5],
  [7,0,4,6,9,1,3,2,5,8],
];


/**
 * Validate Aadhaar number using Verhoeff checksum.
 * @param {string} aadhaar — 12-digit string
 * @returns {boolean}
 */
export function verhoeffValidate(aadhaar) {
  const digits = String(aadhaar).replace(/\D/g, '');
  if (digits.length !== 12) return false;

  let c = 0;
  const arr = digits.split('').reverse().map(Number);
  for (let i = 0; i < arr.length; i++) {
    c = D[c][P[i % 8][arr[i]]];
  }
  return c === 0;
}

/**
 * Validate Aadhaar or Virtual ID format.
 * @param {string} value
 * @returns {{ valid: boolean, type: 'aadhaar'|'vid'|null, error: string|null }}
 */
export function validateAadhaarOrVid(value) {
  const clean = String(value || '').replace(/\D/g, '');

  if (clean.length === 12) {
    if (!verhoeffValidate(clean)) {
      return { valid: false, type: null, error: 'Invalid Aadhaar number (checksum failed)' };
    }
    return { valid: true, type: 'aadhaar', error: null };
  }

  if (clean.length === 16) {
    // VID: 16 digits, first digit must be 9
    if (!clean.startsWith('9')) {
      return { valid: false, type: null, error: 'Invalid Virtual ID format' };
    }
    return { valid: true, type: 'vid', error: null };
  }

  return { valid: false, type: null, error: 'Enter a 12-digit Aadhaar number or 16-digit Virtual ID' };
}
