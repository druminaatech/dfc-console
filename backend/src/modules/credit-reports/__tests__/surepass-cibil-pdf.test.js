/** CIBIL PDF: how each Surepass answer is read, and that only a real PDF is accepted. Surepass is never called. */
import { describe, it, expect, jest, afterEach } from '@jest/globals';

const surepassRequest = jest.fn();
class SurepassError extends Error { constructor(kind) { super(kind); this.kind = kind; } }
jest.unstable_mockModule('../../../config/env.js', () => ({ default: { surepass: { apiUrl: 'https://sandbox.surepass.app', token: 't' } } }));
jest.unstable_mockModule('../../../utils/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));
jest.unstable_mockModule('../../../services/surepass.client.js', () => ({ surepassRequest, SurepassError }));

const { fetchCibilReportPdf, downloadReportPdf, parseScore, cibilReady } = await import('../surepass-cibil-pdf.js');

const INPUT = { name: 'Vishal Rathore', pan: 'EKRPR1234F', mobile: '9988776655', gender: 'male' };
const answer = (status, body) => surepassRequest.mockResolvedValueOnce({ res: { status, ok: status < 300 }, body });
const realFetch = global.fetch;
afterEach(() => { global.fetch = realFetch; });

describe('fetchCibilReportPdf', () => {
  it('sends consent Y and reads score, client id and link on success', async () => {
    answer(200, { success: true, status_code: 200, data: { client_id: 'c1', credit_score: '802', credit_report_link: 'https://x.s3.amazonaws.com/r.pdf' } });
    const r = await fetchCibilReportPdf({ ...INPUT, userEmail: 'a@b.in' });
    expect(surepassRequest.mock.calls[0][1].body).toEqual({ ...INPUT, consent: 'Y', user_email: 'a@b.in' });
    expect(r).toMatchObject({ outcome: 'SUCCESS', score: 802, clientId: 'c1', link: 'https://x.s3.amazonaws.com/r.pdf' });
  });

  it('treats 422 as not found even when the body still carries a score', async () => {
    answer(422, { success: false, status_code: 422, data: { credit_score: '802' } });
    expect(await fetchCibilReportPdf(INPUT)).toEqual({ outcome: 'NOT_FOUND' });
  });

  it('rejects success:false on HTTP 200, and maps 401, 500 and timeouts', async () => {
    answer(200, { success: false, status_code: 200, data: {} });
    expect((await fetchCibilReportPdf(INPUT)).outcome).toBe('REJECTED');
    answer(401, { success: false, status_code: 401 });
    expect((await fetchCibilReportPdf(INPUT)).outcome).toBe('UNAUTHORIZED');
    answer(403, { success: false, status_code: 403, message_code: 'balance_exhausted', message: 'API Balance Exhausted. Please recharge.' });
    expect((await fetchCibilReportPdf(INPUT)).outcome).toBe('NO_BALANCE');
    answer(500, null);
    expect((await fetchCibilReportPdf(INPUT)).outcome).toBe('UNAVAILABLE');
    surepassRequest.mockRejectedValueOnce(new SurepassError('TIMEOUT'));
    expect((await fetchCibilReportPdf(INPUT)).outcome).toBe('TIMEOUT');
  });

  it('accepts only whole scores from 300 to 900', () => {
    expect([parseScore('300'), parseScore('900'), parseScore('299'), parseScore('-1'), parseScore(802)]).toEqual([300, 900, null, null, null]);
    expect(cibilReady()).toBe(true);
  });
});

describe('downloadReportPdf', () => {
  const pdf = Buffer.from('%PDF-1.4 test');
  it('returns the bytes of a real PDF', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => pdf });
    expect(await downloadReportPdf({ link: 'https://x/r.pdf' })).toEqual(pdf);
  });
  it('returns null for a non-PDF, a failed download or a non-https link', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => Buffer.from('<html>') });
    expect(await downloadReportPdf({ link: 'https://x/r.pdf' })).toBeNull();
    global.fetch = jest.fn().mockResolvedValue({ ok: false });
    expect(await downloadReportPdf({ link: 'https://x/r.pdf' })).toBeNull();
    expect(await downloadReportPdf({ link: 'http://169.254.169.254/' })).toBeNull();
  });
  it('uses base64 content when Surepass sends it', async () => {
    expect(await downloadReportPdf({ base64: pdf.toString('base64') })).toEqual(pdf);
  });
});
