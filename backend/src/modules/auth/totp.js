import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import AppError from '../../utils/appError.js';

// RFC 6238 TOTP (SHA-1, 6 digits, 30 s) with Node crypto, so no extra library is needed.
const STEP_SECONDS = 30;
const DIGITS = 6;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const base32Encode = (buf) => {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
};

export const base32Decode = (str) => {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of str.replace(/=+$/, '').toUpperCase()) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error('Invalid base32');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
};

export const generateSecret = () => base32Encode(randomBytes(20));

export const codeAt = (secret, step) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = h[h.length - 1] & 15;
  const bin = (h.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(bin).padStart(DIGITS, '0');
};

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

/**
 * Returns the matched time step, or null. Accepts one step of clock drift either way,
 * and only steps after `lastUsedStep`, so a code can never be used twice.
 */
export const verifyTotp = (secret, code, lastUsedStep = null, now = Date.now()) => {
  if (!/^\d{6}$/.test(String(code ?? ''))) return null;
  const step = currentStep(now);
  for (const s of [step - 1, step, step + 1]) {
    if (lastUsedStep !== null && s <= Number(lastUsedStep)) continue;
    const a = Buffer.from(codeAt(secret, s));
    if (timingSafeEqual(a, Buffer.from(String(code)))) return s;
  }
  return null;
};

export const otpauthUri = (secret, accountName, issuer = 'Dada Finance') =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${accountName}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;

// ── Secret encryption: strict, never falls back to plaintext ─────────────────
const encKey = () => {
  const raw = process.env.TOTP_ENC_KEY || '';
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) throw new AppError('Two-factor authentication is not configured on the server', 503);
  return Buffer.from(raw, 'hex');
};

export const encryptSecret = (secret) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encKey(), iv);
  const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return `v1:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${data.toString('hex')}`;
};

export const decryptSecret = (stored) => {
  const [version, iv, tag, data] = String(stored).split(':');
  if (version !== 'v1') throw new Error('Unknown TOTP secret format');
  const d = createDecipheriv('aes-256-gcm', encKey(), Buffer.from(iv, 'hex'));
  d.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([d.update(Buffer.from(data, 'hex')), d.final()]).toString('utf8');
};

// ── Recovery codes ───────────────────────────────────────────────────────────
export const RECOVERY_CODE_COUNT = 10;

/** 'abcde-fghij': 50 random bits from the base32 alphabet. */
export const generateRecoveryCodes = () =>
  Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const s = base32Encode(randomBytes(7)).slice(0, 10).toLowerCase();
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });

// Keyed hash: a leaked table alone cannot be brute-forced without TOTP_ENC_KEY.
export const hashRecoveryCode = (code) =>
  createHmac('sha256', encKey()).update(String(code).trim().toLowerCase().replace(/[^a-z2-7]/g, '')).digest('hex');
