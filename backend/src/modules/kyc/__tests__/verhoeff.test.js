import { verhoeffValidate, validateAadhaarOrVid } from '../../../utils/verhoeff.js';

describe('verhoeffValidate', () => {
  // Sandbox test numbers (fictional)
  test('accepts valid sandbox Aadhaar 999999990019', () => {
    expect(verhoeffValidate('999999990019')).toBe(true);
  });

  test('rejects 12-digit number with bad checksum', () => {
    expect(verhoeffValidate('123456789012')).toBe(false);
  });

  test('rejects non-12-digit input', () => {
    expect(verhoeffValidate('12345')).toBe(false);
    expect(verhoeffValidate('1234567890123')).toBe(false);
  });

  test('rejects empty string', () => {
    expect(verhoeffValidate('')).toBe(false);
  });
});

describe('validateAadhaarOrVid', () => {
  test('valid sandbox Aadhaar returns valid=true, type=aadhaar', () => {
    const result = validateAadhaarOrVid('999999990019');
    expect(result.valid).toBe(true);
    expect(result.type).toBe('aadhaar');
    expect(result.error).toBeNull();
  });

  test('invalid checksum returns valid=false with error', () => {
    const result = validateAadhaarOrVid('123456789012');
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/checksum/i);
  });

  test('16-digit VID starting with 9 is valid', () => {
    const result = validateAadhaarOrVid('9876543210123456');
    expect(result.valid).toBe(true);
    expect(result.type).toBe('vid');
  });

  test('16-digit VID not starting with 9 is invalid', () => {
    const result = validateAadhaarOrVid('1234567890123456');
    expect(result.valid).toBe(false);
  });

  test('wrong length returns descriptive error', () => {
    const result = validateAadhaarOrVid('12345');
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/12-digit/i);
  });
});
