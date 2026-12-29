/** What a file REALLY is, from its first bytes (a renamed .exe or a wrong Content-Type cannot pass). */
export function sniffMime(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return 'application/pdf';
  return null;
}

export const EXT_FOR_MIME = { 'image/jpeg': '.jpg', 'image/png': '.png', 'application/pdf': '.pdf' };

/** A single uploaded document may be at most this big (exactly 5 MB is accepted, one byte more is not). */
export const MAX_LOAN_FILE_BYTES = 5 * 1024 * 1024;
