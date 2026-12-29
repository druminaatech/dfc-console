import { describe, it, expect, afterEach } from '@jest/globals';
import { encrypt, decrypt } from '../encryption.js';

const saved = process.env.ENCRYPTION_KEY;
afterEach(() => { process.env.ENCRYPTION_KEY = saved; });

describe('encryption', () => {
  it('round-trips with a key and never returns the plain text', () => {
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
    const enc = encrypt('123412341234');
    expect(enc).not.toContain('123412341234');
    expect(decrypt(enc)).toBe('123412341234');
  });

  it('refuses to store data when no key is set, instead of saving plain text', () => {
    process.env.ENCRYPTION_KEY = '';
    expect(() => encrypt('123412341234')).toThrow(/ENCRYPTION_KEY/);
  });

  it('still reads old plain-text values', () => {
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
    expect(decrypt('50100123456789')).toBe('50100123456789');
  });
});
