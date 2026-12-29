// Unit tests for parseAadhaarXml
// All data is synthetic — no real Aadhaar numbers, names, or addresses.

import { parseAadhaarXml } from '../aadhaarXmlParser.service.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Build a minimal valid XML buffer from overridable parts. */
function buildXml({
  ret      = 'Y',
  ts       = '2024-01-15T10:30:00',
  txn      = 'UKC:TEST:0000000000001',
  uid      = 'XXXX-XXXX-1234',
  name     = 'Test Person',
  dob      = '15-01-1990',
  gender   = 'M',
  house    = '42',
  street   = 'Test Street',
  lm       = 'Near Test Landmark',
  po       = 'Test PO',
  vtc      = 'Test VTC',
  subdist  = 'Test Subdist',
  dist     = 'Test District',
  state    = 'Test State',
  pc       = '110001',
  country  = 'India',
  photo    = 'AAAA',           // dummy base64
  includePhoto = true,
} = {}) {
  const phtTag = includePhoto ? `<Pht>${photo}</Pht>` : '';
  return Buffer.from(`<Certificate>
  <CertificateData>
    <KycRes code="00" ret="${ret}" ts="${ts}" ttl="0" txn="${txn}">
      <UidData tkn="" uid="${uid}">
        <Poi dob="${dob}" gender="${gender}" name="${name}"/>
        <Poa country="${country}" house="${house}" street="${street}" lm="${lm}"
             po="${po}" vtc="${vtc}" subdist="${subdist}" dist="${dist}"
             state="${state}" pc="${pc}"/>
        <LData/>
        ${phtTag}
      </UidData>
    </KycRes>
  </CertificateData>
  <Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo/></Signature>
</Certificate>`, 'utf8');
}

// ── Happy path ────────────────────────────────────────────────────────────────

describe('parseAadhaarXml — happy path', () => {
  it('returns the correct shape for a valid XML', () => {
    const result = parseAadhaarXml(buildXml());

    expect(result.referenceId).toBe('UKC:TEST:0000000000001');
    expect(result.status).toBe('Y');
    expect(result.timestamp).toBe('2024-01-15T10:30:00');
    expect(result.maskedUid).toBe('XXXX-XXXX-1234');
    expect(result.name).toBe('Test Person');
    expect(result.dob).toBe('1990-01-15');
    expect(result.gender).toBe('M');
    expect(result.photoBase64).toBe('AAAA');
  });

  it('maps address fields correctly', () => {
    const { address } = parseAadhaarXml(buildXml());

    expect(address.house).toBe('42');
    expect(address.street).toBe('Test Street');
    expect(address.landmark).toBe('Near Test Landmark');
    expect(address.postOffice).toBe('Test PO');
    expect(address.vtc).toBe('Test VTC');
    expect(address.subDistrict).toBe('Test Subdist');
    expect(address.district).toBe('Test District');
    expect(address.state).toBe('Test State');
    expect(address.pincode).toBe('110001');   // must remain a string
    expect(address.country).toBe('India');
  });

  it('keeps pincode as a string (not a number)', () => {
    const { address } = parseAadhaarXml(buildXml({ pc: '011001' }));
    expect(typeof address.pincode).toBe('string');
    expect(address.pincode).toBe('011001');
  });

  it('keeps maskedUid as a string', () => {
    const { maskedUid } = parseAadhaarXml(buildXml());
    expect(typeof maskedUid).toBe('string');
  });

  it('converts dob from DD-MM-YYYY to YYYY-MM-DD', () => {
    const { dob } = parseAadhaarXml(buildXml({ dob: '05-03-1985' }));
    expect(dob).toBe('1985-03-05');
  });

  it('returns null photoBase64 when Pht element is absent', () => {
    const { photoBase64 } = parseAadhaarXml(buildXml({ includePhoto: false }));
    expect(photoBase64).toBeNull();
  });

  it('strips leading browser garbage before the <Certificate tag', () => {
    const garbage = 'This XML file does not appear to have any style information associated with it. The document tree is shown below.\n';
    const clean   = buildXml().toString('utf8');
    const mixed   = Buffer.from(garbage + clean, 'utf8');
    const result  = parseAadhaarXml(mixed);
    expect(result.referenceId).toBe('UKC:TEST:0000000000001');
  });
});

// ── Rejection cases ───────────────────────────────────────────────────────────

describe('parseAadhaarXml — rejection cases', () => {
  it('throws 400 when ret is not Y', () => {
    expect(() => parseAadhaarXml(buildXml({ ret: 'N' })))
      .toThrow(expect.objectContaining({ statusCode: 400, message: expect.stringContaining('ret=') }));
  });

  it('throws 400 when the buffer contains no <Certificate tag', () => {
    expect(() => parseAadhaarXml(Buffer.from('<NotACertificate/>', 'utf8')))
      .toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('throws 400 for completely malformed XML', () => {
    expect(() => parseAadhaarXml(Buffer.from('not xml at all <<<', 'utf8')))
      .toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('throws 400 when KycRes element is missing', () => {
    const xml = Buffer.from(`<Certificate><CertificateData></CertificateData></Certificate>`, 'utf8');
    expect(() => parseAadhaarXml(xml)).toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('throws 400 when Poi element is missing', () => {
    const xml = Buffer.from(`<Certificate><CertificateData>
      <KycRes ret="Y" ts="2024-01-01" txn="UKC:X">
        <UidData uid="XXXX-1234"></UidData>
      </KycRes>
    </CertificateData></Certificate>`, 'utf8');
    expect(() => parseAadhaarXml(xml)).toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('throws 400 when Poa element is missing', () => {
    const xml = Buffer.from(`<Certificate><CertificateData>
      <KycRes ret="Y" ts="2024-01-01" txn="UKC:X">
        <UidData uid="XXXX-1234">
          <Poi name="Test" dob="01-01-1990" gender="M"/>
        </UidData>
      </KycRes>
    </CertificateData></Certificate>`, 'utf8');
    expect(() => parseAadhaarXml(xml)).toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('throws 400 when dob format is wrong', () => {
    expect(() => parseAadhaarXml(buildXml({ dob: '1990-01-15' })))
      .toThrow(expect.objectContaining({ statusCode: 400, message: expect.stringContaining('DD-MM-YYYY') }));
  });

  it('throws 400 when name is missing', () => {
    expect(() => parseAadhaarXml(buildXml({ name: '' })))
      .toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('throws 400 when uid attribute is missing', () => {
    const xml = Buffer.from(`<Certificate><CertificateData>
      <KycRes ret="Y" ts="2024-01-01" txn="UKC:X">
        <UidData>
          <Poi name="Test" dob="01-01-1990" gender="M"/>
          <Poa house="1" street="S" lm="" po="" vtc="" subdist="" dist="" state="" pc="110001" country="India"/>
        </UidData>
      </KycRes>
    </CertificateData></Certificate>`, 'utf8');
    expect(() => parseAadhaarXml(xml)).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});
