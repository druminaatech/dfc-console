/**
 * TOTP (RFC 6238), secret encryption, recovery codes and the IP/device helpers.
 */
import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import {
  base32Decode, base32Encode, codeAt, currentStep, decryptSecret, encryptSecret, generateRecoveryCodes,
  hashRecoveryCode, verifyTotp,
} from '../totp.js';
import { describeDevice, ipPrefix, maskIp } from '../device.js';

// RFC 6238 appendix B test key (ASCII "12345678901234567890")
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));
const KEY = 'a'.repeat(64);
let savedKey;
beforeAll(() => { savedKey = process.env.TOTP_ENC_KEY; process.env.TOTP_ENC_KEY = KEY; });
afterAll(() => { process.env.TOTP_ENC_KEY = savedKey; });

describe('TOTP', () => {
  it('matches the RFC 6238 SHA-1 test vectors (last 6 digits)', () => {
    expect(codeAt(RFC_SECRET, currentStep(59_000))).toBe('287082');
    expect(codeAt(RFC_SECRET, currentStep(1_111_111_109_000))).toBe('081804');
    expect(codeAt(RFC_SECRET, currentStep(2_000_000_000_000))).toBe('279037');
  });

  it('round-trips base32', () => {
    expect(base32Decode(RFC_SECRET).toString()).toBe('12345678901234567890');
  });

  it('accepts the current code and one step of drift, returning the step', () => {
    const now = 1_700_000_000_000;
    const step = currentStep(now);
    expect(verifyTotp(RFC_SECRET, codeAt(RFC_SECRET, step), null, now)).toBe(step);
    expect(verifyTotp(RFC_SECRET, codeAt(RFC_SECRET, step - 1), null, now)).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, codeAt(RFC_SECRET, step - 2), null, now)).toBeNull();
  });

  it('rejects a code from a time step that was already used', () => {
    const now = 1_700_000_000_000;
    const step = currentStep(now);
    const code = codeAt(RFC_SECRET, step);
    expect(verifyTotp(RFC_SECRET, code, step, now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, code, BigInt(step), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, code, step - 1, now)).toBe(step);
  });

  it('rejects malformed codes', () => {
    expect(verifyTotp(RFC_SECRET, '12345')).toBeNull();
    expect(verifyTotp(RFC_SECRET, 'abcdef')).toBeNull();
    expect(verifyTotp(RFC_SECRET, undefined)).toBeNull();
  });
});

describe('secret encryption', () => {
  it('round-trips and never stores the secret in readable form', () => {
    const stored = encryptSecret(RFC_SECRET);
    expect(stored).not.toContain(RFC_SECRET);
    expect(decryptSecret(stored)).toBe(RFC_SECRET);
  });

  it('refuses to work without a valid TOTP_ENC_KEY instead of storing plaintext', () => {
    process.env.TOTP_ENC_KEY = 'short';
    expect(() => encryptSecret(RFC_SECRET)).toThrow(/not configured/);
    process.env.TOTP_ENC_KEY = KEY;
  });

  it('detects tampering', () => {
    const stored = encryptSecret(RFC_SECRET);
    const parts = stored.split(':');
    parts[3] = parts[3].replace(/^./, (c) => (c === '0' ? '1' : '0'));
    expect(() => decryptSecret(parts.join(':'))).toThrow();
  });
});

describe('recovery codes', () => {
  it('creates 10 distinct codes in xxxxx-xxxxx form', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
  });

  it('hashes regardless of case, spaces or the dash', () => {
    expect(hashRecoveryCode('abcde-fghij')).toBe(hashRecoveryCode(' ABCDEFGHIJ '));
    expect(hashRecoveryCode('abcde-fghij')).not.toBe(hashRecoveryCode('abcde-fghik'));
  });
});

describe('device and IP helpers', () => {
  it('masks IPv4 and IPv6, including IPv4-mapped addresses', () => {
    expect(maskIp('103.21.4.9')).toBe('103.21.x.x');
    expect(maskIp('::ffff:103.21.4.9')).toBe('103.21.x.x');
    expect(maskIp('2405:201:abcd:1::5')).toBe('2405:201:x:x');
    expect(maskIp(null)).toBeNull();
  });

  it('groups addresses by /24 network', () => {
    expect(ipPrefix('10.1.2.3')).toBe(ipPrefix('::ffff:10.1.2.250'));
    expect(ipPrefix('10.1.2.3')).not.toBe(ipPrefix('10.1.3.3'));
  });

  it('labels common browsers', () => {
    const edge = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0';
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
    expect(describeDevice(edge)).toEqual({ label: 'Edge on Windows', kind: 'desktop' });
    expect(describeDevice(iphone)).toEqual({ label: 'Safari on iOS', kind: 'phone' });
    expect(describeDevice('').label).toBe('Unknown device');
  });
});
