import { XMLParser } from 'fast-xml-parser';
import AppError from '../../utils/appError.js';

// ── Parser config — keep all values as strings (pincode, uid must not become numbers) ──
const parser = new XMLParser({
  ignoreAttributes:     false,
  attributeNamePrefix:  '',
  parseAttributeValue:  false,
  parseTagValue:        false,
  trimValues:           true,
});

/**
 * Strip any leading non-XML text a browser may prepend
 * (e.g. "This XML file does not appear to have any style information…")
 * before the first real tag.
 */
function stripLeadingGarbage(raw) {
  const idx = raw.search(/<Certificate[\s>/]/);
  if (idx === -1) throw new AppError('XML does not contain a <Certificate> root element', 400);
  return raw.slice(idx);
}

/** Repeated tags/attributes parse to arrays or objects; only plain strings are acceptable. */
function str(v, label) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string') throw new AppError(`${label} must be a single text value`, 400);
  return v;
}

/**
 * Convert DD-MM-YYYY → YYYY-MM-DD.
 * Returns null if the input is missing or unparseable.
 */
function convertDob(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(raw);
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  const d = new Date(`${yyyy}-${mm}-${dd}T00:00:00Z`);
  // Reject impossible dates (31-02), roll-overs and future DOBs
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== `${yyyy}-${mm}-${dd}` || d > new Date()) return null;
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Parse an Aadhaar offline e-KYC XML buffer.
 *
 * Returns:
 *   { referenceId, status, timestamp, maskedUid,
 *     name, dob, gender, address, photoBase64 }
 *
 * Throws AppError(400) on any structural or data problem.
 * Never logs personal data.
 */
export function parseAadhaarXml(xmlBuffer) {
  let raw;
  try {
    raw = xmlBuffer.toString('utf8');
  } catch {
    throw new AppError('Could not decode uploaded file as UTF-8 text', 400);
  }

  const cleaned = stripLeadingGarbage(raw);

  let doc;
  try {
    doc = parser.parse(cleaned);
  } catch {
    throw new AppError('Uploaded file is not valid XML', 400);
  }

  // ── Navigate the tree ──────────────────────────────────────────────────────
  const cert     = doc?.Certificate;
  const certData = cert?.CertificateData;
  const kycRes   = certData?.KycRes;

  if (!kycRes) throw new AppError('XML is missing required KycRes element', 400);

  const ret = str(kycRes?.ret, 'ret');
  const ts  = str(kycRes?.ts, 'ts');
  const txn = str(kycRes?.txn, 'txn');

  if (!ret || !ts || !txn) {
    throw new AppError('KycRes is missing required attributes (ret, ts, txn)', 400);
  }
  if (Number.isNaN(new Date(ts).getTime())) throw new AppError('KycRes ts is not a valid timestamp', 400);

  if (ret !== 'Y') {
    throw new AppError(`KYC response status is not successful (ret="${ret}")`, 400);
  }

  const uidData = kycRes?.UidData;
  if (!uidData) throw new AppError('XML is missing UidData element', 400);

  const maskedUid = str(uidData?.uid, 'uid');
  if (!maskedUid) throw new AppError('UidData is missing uid attribute', 400);

  const poi = uidData?.Poi;
  if (!poi || typeof poi !== 'object' || Array.isArray(poi)) {
    throw new AppError('XML is missing a single Poi (proof of identity) element', 400);
  }

  const name   = str(poi.name, 'name');
  const dobRaw = str(poi.dob, 'dob');
  const gender = str(poi.gender, 'gender');

  if (!name)   throw new AppError('Poi is missing name attribute', 400);
  if (!dobRaw) throw new AppError('Poi is missing dob attribute', 400);
  if (!gender) throw new AppError('Poi is missing gender attribute', 400);

  const dob = convertDob(dobRaw);
  if (!dob) throw new AppError(`Poi dob "${dobRaw}" is not in expected DD-MM-YYYY format`, 400);

  const poa = uidData?.Poa;
  if (!poa || typeof poa !== 'object' || Array.isArray(poa)) {
    throw new AppError('XML is missing a single Poa (proof of address) element', 400);
  }

  const address = {
    house:       str(poa.house, 'house'),
    street:      str(poa.street, 'street'),
    landmark:    str(poa.lm, 'lm'),
    postOffice:  str(poa.po, 'po'),
    vtc:         str(poa.vtc, 'vtc'),
    subDistrict: str(poa.subdist, 'subdist'),
    district:    str(poa.dist, 'dist'),
    state:       str(poa.state, 'state'),
    pincode:     str(poa.pc, 'pc'),   // kept as string — never coerce to number
    country:     str(poa.country, 'country'),
  };

  // ── Photo — optional, never inlined in JSON responses ─────────────────────
  const pht = uidData?.Pht;
  // A repeated Pht parses to an array; reject rather than silently dropping the photo
  if (pht !== undefined && typeof pht !== 'string') throw new AppError('Pht must be a single text value', 400);
  const photoBase64 = pht ? pht.trim() : null;

  return {
    referenceId:  txn,
    status:       ret,
    timestamp:    ts,
    maskedUid,
    name,
    dob,
    gender,
    address,
    photoBase64,  // caller stores this separately; never sent in JSON responses
  };
}
