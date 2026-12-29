// Fills the formal Loan Agreement template (English / Gujarati) with one loan's details.
// The legal text lives in components/loan-documents/loanAgreement.json (from the signed-off .docx);
// only the [bracketed] blanks are replaced here. Block numbers below refer to that file.
import raw from '@/components/loan-documents/loanAgreement.json'
import { LENDER } from '@/config/lenderProfile'
import { calcApr, calcLoan, addInterval, installmentCount, INTERVALS, type ScheduleRow, type Interval } from './loanCalc'
import { repaymentRows } from './loanDocuments'

export type AgreementLang = 'en' | 'gu'
export const AGREEMENT_VERSION = '2026-11-v1'
const BLANK = '________'

export interface AgreementData {
  loanNo?: string
  date?: Date | string | null
  customer: { name?: string; fatherName?: string; spouseName?: string; gender?: string; age?: number | string; address?: string; pan?: string; phone?: string }
  guarantor?: { name?: string; idProofType?: string; identificationNo?: string } | null
  purpose?: string
  amount: number
  rate: number
  months: number
  interestType: string
  emi: number
  /** principal + interest, without the processing fee */
  total: number
  /** File Charges (the processing fee) */
  processingFee: number
  extraCharges?: number
  repaymentInterval?: Interval
  firstDue?: Date | string | null
  security?: string
  disbursementAccount?: string
  schedule: ScheduleRow[]
  /** Settings → Loan Rules, from the server. Missing (not loaded) prints blanks to fill by hand. */
  charges?: LoanCharges | null
}

export interface LoanCharges {
  /** null: no late fee is charged */
  lateFee: { type: 'FIXED' | 'PERCENTAGE'; value: number; graceDays: number } | null
  foreclosurePercent: number | null
}

/** Schedule A rows 10 (penal charge) and 12 (prepayment), worded as the app applies them: once per overdue installment. */
function chargeTexts(gu: boolean, c: LoanCharges | null | undefined) {
  if (!c) return { penal: undefined, prepay: undefined }
  const f = c.lateFee
  // Same rule as Settings → Loan Rules: charged only when still unpaid once the grace period is over
  const after = !f ? '' : f.graceDays
    ? (gu ? `, નિયત તારીખના ${f.graceDays} દિવસ પછી પણ બાકી હોય તો` : `, if still unpaid ${f.graceDays} days after the due date`)
    : (gu ? ', નિયત તારીખ સુધી ન ચૂકવાય તો' : ', if not paid by the due date')
  const penal = !f ? (gu ? 'નથી' : 'None')
    : f.type === 'FIXED'
      ? (gu ? `દરેક બાકી હપ્તા પર એક વખત રૂ. ${num(f.value)}${after}` : `Rs. ${num(f.value)} once per overdue installment${after}`)
      : (gu ? `બાકી હપ્તાની રકમના ${f.value}%, દરેક બાકી હપ્તા પર એક વખત${after}` : `${f.value}% of the overdue installment, once per overdue installment${after}`)
  const pct = c.foreclosurePercent
  const prepay = pct == null ? undefined
    : pct === 0 ? (gu ? 'શૂન્ય' : 'Nil')
    : (gu ? `બાકી મૂળ રકમના ${pct}% (કાયદો પ્રતિબંધિત કરે ત્યાં શૂન્ય)` : `${pct}% of the principal outstanding (nil where law prohibits)`)
  return { penal, prepay }
}

export type AgreementItem =
  | { k: 'title' | 'subhead' | 'heading' | 'clause' | 'para' | 'witness' | 'scheduleTitle'; text: string }
  | { k: 'sign' | 'schedule'; rows: string[][] }
  | { k: 'repayment'; labels: string[]; rows: ScheduleRow[]; monthWord: string }

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
const below100 = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`)
const below1000 = (n: number) => `${n >= 100 ? ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' : '') : ''}${below100(n % 100)}`

/** Indian-system amount in English words (used in both languages: figures and words must always agree). */
export function rupeesInWords(amount: number): string {
  // From whole paise, so 99.999 becomes 100 rupees, not "99 and (100) Paise"
  const totalPaise = Math.round(amount * 100)
  const rupees = Math.floor(totalPaise / 100)
  const paise = totalPaise % 100
  const parts: string[] = []
  const crore = Math.floor(rupees / 1e7), lakh = Math.floor((rupees % 1e7) / 1e5), thousand = Math.floor((rupees % 1e5) / 1e3), rest = rupees % 1e3
  if (crore) parts.push(`${below1000(crore)} Crore`)
  if (lakh) parts.push(`${below100(lakh)} Lakh`)
  if (thousand) parts.push(`${below100(thousand)} Thousand`)
  if (rest) parts.push(below1000(rest))
  let out = parts.join(' ') || 'Zero'
  if (paise) out += ` and ${below100(paise)} Paise`
  return out
}

const num = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n)
const dmy = (d: Date | string) => new Date(d).toLocaleDateString('en-GB')
const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4] ?? 'th'}`
const TOKEN = /\[[^\]]*\]/g
const DIGITS = /^\[[0-9૦-૯]+\]$/

/** Replace the non-numeric [blanks] of a block, in order; numeric ones like [30] are defaults and stay. */
function fillInOrder(text: string, values: (string | undefined)[]) {
  let i = 0
  return text.replace(TOKEN, tok => (DIGITS.test(tok) ? tok : values[i++] || BLANK))
}
const finish = (text: string) => text.replace(TOKEN, tok => (DIGITS.test(tok) ? tok.slice(1, -1) : BLANK))

export function buildAgreement(lang: AgreementLang, d: AgreementData): AgreementItem[] {
  const gu = lang === 'gu'
  const pick = (o: { en: string; gu: string }) => o[lang]
  const flat = d.interestType === 'FLAT'
  const c = d.customer
  const money = (n: number) => num(n)
  const firstDue = d.firstDue ? new Date(d.firstDue) : null
  const interval: Interval = d.repaymentInterval ?? 'MONTHLY'
  const extra = d.extraCharges ?? 0
  // last installment: from the real schedule when there is one, else counted from the first date (month-end safe)
  const lastDue = d.schedule.at(-1)?.due ?? (firstDue ? addInterval(firstDue, installmentCount(d.months, interval) - 1, interval) : null)
  const apr = calcApr(d.amount, d.processingFee + extra, d.emi, d.months, interval)
  const every = INTERVALS[interval].days

  const female = /^f/i.test(c.gender || '')
  const male = /^m/i.test(c.gender || '')
  const relation = male ? (gu ? 'પુત્ર' : 'son') : female ? (c.spouseName ? (gu ? 'પત્ની' : 'wife') : (gu ? 'પુત્રી' : 'daughter')) : ''
  const relName = female && c.spouseName ? c.spouseName : c.fatherName

  const seqFor: Record<number, (string | undefined)[]> = {
    1: [d.date ? dmy(d.date) : dmy(new Date())],
    2: [pick(LENDER.constitution), pick(LENDER.address), pick(LENDER.signatory), pick(LENDER.designation)],
    3: [c.name, relation, relName, c.age ? String(c.age) : '', c.address, c.pan, c.phone],
    4: [d.guarantor?.name, d.guarantor?.idProofType, d.guarantor?.identificationNo],
    6: [pick(LENDER.licence)],
    56: [pick(LENDER.grievance)],
    69: [gu ? 'ગુજરાતી' : 'English'],
  }

  const inWords = `${rupeesInWords(d.amount)}`
  const day = firstDue ? firstDue.getDate() : 0
  const rate = `${d.rate}`
  const none = gu ? 'નથી' : 'None'
  const { penal, prepay } = chargeTexts(gu, d.charges)
  // value column of Schedule A, by row number; rows not listed fall back to the template text
  const schedValues: Record<number, string> = gu ? {
    1: d.loanNo || 'બનાવ્યા પછી ફાળવવામાં આવશે',
    2: d.purpose || '',
    3: `રૂ. ${money(d.amount)} (અંકે રૂપિયા ${inWords} પૂરા)`,
    4: `વાર્ષિક ${rate}%, ${flat ? 'ફ્લેટ દર' : 'ઘટતી સિલક'}, નિશ્ચિત`,
    5: apr ? `${apr}% (તમામ ફી સહિત)` : '',
    6: `${d.months} મહિના`,
    7: every ? `રૂ. ${money(d.emi)}, દર ${every} દિવસે` : `રૂ. ${money(d.emi)}, દર મહિનાની ${day || BLANK} તારીખે`,
    8: firstDue && lastDue ? `${dmy(firstDue)} અને ${dmy(lastDue)}` : `${BLANK} અને ${BLANK}`,
    9: `ફાઇલ ચાર્જ રૂ. ${money(d.processingFee)} + વધારાના ચાર્જ રૂ. ${money(extra)} + GST`,
    10: penal ?? `ફક્ત બાકી રકમ પર ${BLANK}`,
    11: `રૂ. ${LENDER.chequeBounceCharge || BLANK} પ્રતિ વખત`,
    12: prepay ?? `બાકી મૂળ રકમના ${BLANK}% (કાયદો પ્રતિબંધિત કરે ત્યાં શૂન્ય)`,
    14: d.security || none,
    16: d.disbursementAccount || '',
    17: `રૂ. ${money(d.total + d.processingFee + extra)} (મૂળ રકમ, વ્યાજ અને ફી)`,
    19: `ધિરાણકર્તા: ${pick(LENDER.address) || BLANK}. ઋણ લેનાર: ${c.address || BLANK}`,
  } : {
    1: d.loanNo || 'Assigned on creation',
    2: d.purpose || '',
    3: `Rs. ${money(d.amount)} (Rupees ${inWords} only)`,
    4: `${rate}% per annum, ${flat ? 'flat rate' : 'reducing balance'}, fixed`,
    5: apr ? `${apr}% (inclusive of all fees)` : '',
    6: `${d.months} months`,
    7: every ? `Rs. ${money(d.emi)} every ${every} days` : `Rs. ${money(d.emi)} on the ${day ? ordinal(day) : BLANK} of each month`,
    8: firstDue && lastDue ? `${dmy(firstDue)} and ${dmy(lastDue)}` : `${BLANK} and ${BLANK}`,
    9: `File charges Rs. ${money(d.processingFee)} + extra charges Rs. ${money(extra)} plus GST`,
    10: penal ?? `${BLANK} on overdue amount only`,
    11: `Rs. ${LENDER.chequeBounceCharge || BLANK} per instance`,
    12: prepay ?? `${BLANK}% of the principal outstanding (nil where law prohibits)`,
    14: d.security || none,
    16: d.disbursementAccount || '',
    17: `Rs. ${money(d.total + d.processingFee + extra)} (principal, interest and fees)`,
    19: `Lender: ${pick(LENDER.address) || BLANK}. Borrower: ${c.address || BLANK}`,
  }

  const items: AgreementItem[] = []
  ;(raw as any)[lang].forEach((b: any, i: number) => {
    if (b.t === 'table') {
      if (i === 72) {
        const rows = b.rows.map((r: string[]) => [...r])
        rows[2] = [rows[2][0], pick(LENDER.signatory) || BLANK, c.name || BLANK, d.guarantor?.name || BLANK]
        items.push({ k: 'sign', rows })
      } else if (i === 75) {
        items.push({ k: 'schedule', rows: b.rows.map((r: string[], n: number) => [r[0], n > 0 && schedValues[n] ? schedValues[n] : finish(fillInOrder(r[1], []))]) })
      }
      return
    }
    let text: string = b.text
    if (i === 19 && flat) {
      text = gu
        ? '3.1  વિતરણની તારીખથી, અનુસૂચિ-અ માં દર્શાવેલ ફ્લેટ દરે, સમગ્ર મુદત માટે મૂળ રકમ પર વ્યાજ ગણાશે.'
        : '3.1  Interest shall be calculated at the flat rate stated in Schedule A on the original principal for the full tenure, from the date of disbursement.'
    }
    text = finish(fillInOrder(text, seqFor[i] ?? []))
    const kind: AgreementItem['k'] =
      i === 0 ? 'title' : i === 74 ? 'scheduleTitle' : i === 73 ? 'witness'
      : b.bold && /^\d+\.\s/.test(text) ? 'heading' : /^\d+\.\d+/.test(text) ? 'clause' : b.bold ? 'subhead' : 'para'
    items.push({ k: kind, text } as AgreementItem)
  })

  if (d.schedule.length) {
    items.push({ k: 'scheduleTitle', text: gu ? 'અનુસૂચિ-બ: હપ્તા સૂચિ' : 'SCHEDULE B: REPAYMENT SCHEDULE' })
    items.push({
      k: 'repayment', rows: d.schedule, monthWord: gu ? (every ? 'હપ્તો' : 'મહિનો') : (every ? 'Installment' : 'Month'),
      labels: gu ? ['ક્રમ', 'નિયત તારીખ', 'EMI', 'મૂળ રકમ', 'વ્યાજ', 'બાકી રકમ'] : ['#', 'Due date', 'EMI', 'Principal', 'Interest', 'Balance'],
    })
  }
  return items
}

/** Age in whole years on a date, or undefined without a valid date of birth. */
export function ageOn(dob?: string | Date | null, on?: string | Date | null): number | undefined {
  const b = dob ? new Date(dob) : null
  const d = on ? new Date(on) : new Date()
  if (!b || isNaN(+b) || isNaN(+d)) return undefined
  const beforeBirthday = d.getUTCMonth() < b.getUTCMonth() || (d.getUTCMonth() === b.getUTCMonth() && d.getUTCDate() < b.getUTCDate())
  return d.getUTCFullYear() - b.getUTCFullYear() - (beforeBirthday ? 1 : 0)
}

/** Agreement data from a saved loan (as returned by GET /loans/:id) for the Loan Documents screen. */
export function agreementDataFromLoan(loan: any, charges?: LoanCharges | null): AgreementData {
  const type = loan?.interestType === 'REDUCING' ? 'REDUCING' : 'FLAT'
  const amount = Number(loan?.amount) || 0, rate = Number(loan?.interestRate) || 0, months = Number(loan?.tenure) || 0
  const interval: Interval = ['DAYS_7', 'DAYS_15'].includes(loan?.repaymentInterval) ? loan.repaymentInterval : 'MONTHLY'
  const calc = calcLoan(amount, rate, months, type, interval)
  const firstDue = loan?.emiStartDate ?? loan?.emiSchedules?.[0]?.dueDate ?? null
  const schedule = repaymentRows(loan)
  const g = (loan?.guarantors?.length ? loan.guarantors : loan?.customer?.guarantors)?.[0]
  const date = loan?.loanDate ?? loan?.disbursedAt ?? loan?.createdAt
  return {
    loanNo: loan?.loanNo,
    date,
    // The saved age is from when the customer was added: a renewal years later must print the age on the agreement date
    customer: { ...(loan?.customer ?? {}), age: ageOn(loan?.customer?.dob, date) ?? loan?.customer?.age },
    guarantor: g ? { name: g.name, idProofType: g.idProofType, identificationNo: g.identificationNo } : null,
    purpose: loan?.purpose || undefined,
    amount, rate, months, interestType: type,
    emi: Number(loan?.emiAmount) || calc?.emi || 0,
    total: Number(loan?.totalAmount) || calc?.total || 0,
    processingFee: Number(loan?.processingFee) || 0,
    extraCharges: Number(loan?.extraCharges) || 0,
    repaymentInterval: interval,
    firstDue,
    security: [loan?.securityType, loan?.securityDesc].filter(Boolean).join(' – ') || undefined,
    disbursementAccount: loan?.receiverBank ? [loan.receiverBank, loan.receiverAccount, loan.receiverIfsc].filter(Boolean).join(', ') : undefined,
    schedule,
    charges,
  }
}
