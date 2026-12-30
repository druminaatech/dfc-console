'use client'
import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { t, tr, trArr, Lang } from './translations'
import { GU_FONT } from '@/lib/fonts'
import { LoanAgreement } from './LoanAgreement'
import { agreementDataFromLoan } from '@/lib/loanAgreement'
import { documentAmounts, goldDetails, isGoldLoan } from '@/lib/loanDocuments'

interface DocTemplateProps {
  loanData: any
  docType: string
  lang: Lang
  docNo: string
  userName: string
  /** Height in mm (at the 210 mm design width, inside the page padding) to stretch to, so the foot of the document sits at the foot of the sheet */
  fillMm?: number
}

export const fmtCurrency = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n ?? 0)

export const fmtDateStr = (d: string | null | undefined) => {
  if (!d) return '—'
  try { return format(parseISO(d), 'dd/MM/yyyy') } catch { return d }
}

export const fmtAccNo = (acc: string | null | undefined) => {
  if (!acc) return '—'
  const str = String(acc).trim()
  if (str.includes(':')) return '—'
  return str
}

// ── Reusable Component: Watermark ─────────────────────────────────────────────
export function Watermark({ isDraft, isCancelled, isGuFont }: { isDraft?: boolean; isCancelled?: boolean; isGuFont?: boolean }) {
  return (
    <>
      <div
        className="doc-watermark [position:absolute] [top:50%] [left:50%] [transform:translate(-50%,_-50%)_rotate(-35deg)] [font-size:48px] [font-weight:900] [color:rgba(0,_0,_0,_0.04)] [white-space:nowrap] [pointer-events:none] [z-index:0] [user-select:none] [font-family:Segoe_UI,_Arial,_sans-serif] [-webkit-print-color-adjust:exact] [print-color-adjust:exact]"
      >
        DADA FINANCE &amp; CORPORATION
      </div>
      {(isDraft || isCancelled) && (
        <div
          className="doc-watermark [position:absolute] [top:40%] [left:50%] [transform:translate(-50%,_-50%)_rotate(-35deg)] [font-size:72px] [font-weight:900] [color:rgba(220,_38,_38,_0.12)] [pointer-events:none] [user-select:none] [white-space:nowrap] [z-index:0] [-webkit-print-color-adjust:exact] [print-color-adjust:exact]" style={{ fontFamily: isGuFont ? GU_FONT : 'Arial, sans-serif' }}
        >
          {isDraft ? 'DRAFT / પ્રારૂપ' : 'CANCELLED / રદ'}
        </div>
      )}
    </>
  )
}

// ── Reusable Component: PartyPhoto (Passport Size Photo Frame) ─────────────────
const PHOTO_BOX = '[width:104px] [height:132px] [box-sizing:border-box] [display:block] [margin:0_auto]'

/** The person's photo, or an empty frame to paste one into. `url` is the short-lived link the server sends. */
export function PartyPhoto({ url, name, lang }: { url?: string | null; name?: string; lang: Lang }) {
  const [failed, setFailed] = useState(false)
  if (url && !failed) {
    return (
      <img src={url} alt={name ? `Photo of ${name}` : 'Photo'} onError={() => setFailed(true)}
        className={`${PHOTO_BOX} [object-fit:cover] [border:1px_solid_#000] [background:#fff] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]`} />
    )
  }
  return (
    <div className={`${PHOTO_BOX} [border:1px_dashed_#6b7280] [display:flex] [align-items:center] [justify-content:center] [padding:8px] [text-align:center] [font-size:9px] [line-height:1.35] [color:#6b7280]`}>
      {tr('affixPhoto', lang)}
    </div>
  )
}

// ── Reusable Component: PartyBox (the person's key details beside their photo) ─
export function PartyBox({ title, rows, photoUrl, name, lang, isGuFont }: {
  title: string
  rows: Array<{ label: string; value?: string | number | null }>
  photoUrl?: string | null
  name?: string
  lang: Lang
  isGuFont?: boolean
}) {
  const guStyle = isGuFont ? { fontFamily: GU_FONT } : {}
  return (
    <div className="[border:1px_solid_#000] [margin-bottom:14px] [break-inside:avoid] [position:relative] [z-index:1]" style={guStyle}>
      <div className="[background:#111] [color:#fff] [font-size:10.5px] [font-weight:700] [letter-spacing:0.8px] [text-transform:uppercase] [padding:4px_10px] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
        {title}
      </div>
      <div className="[display:flex] [gap:14px] [padding:10px] [align-items:flex-start]">
        <table className="[flex:1] [border-collapse:collapse] [font-size:11.5px]">
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="[padding:3px_8px_3px_0] [font-weight:700] [width:38%] [vertical-align:top] [color:#111]">{r.label}</td>
                <td className="[padding:3px_0] [vertical-align:top] [color:#0f172a] [border-bottom:1px_dotted_#9ca3af]">{r.value || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="[flex-shrink:0] [text-align:center]">
          <PartyPhoto url={photoUrl} name={name} lang={lang} />
          <div className="[font-size:8.5px] [color:#4b5563] [margin-top:3px]">{tr('signAcrossPhoto', lang)}</div>
        </div>
      </div>
    </div>
  )
}

// ── Reusable Component: PartiesPage (everyone's photo and signature, for the agreement) ─
export function PartiesPage({ parties, lang, isGuFont }: {
  parties: Array<{ role: string; name?: string; photoUrl?: string | null }>
  lang: Lang
  isGuFont?: boolean
}) {
  const guStyle = isGuFont ? { fontFamily: GU_FONT } : {}
  return (
    <div className="[break-before:page] [position:relative] [z-index:1]" style={guStyle}>
      <div className="[text-align:center] [font-size:15px] [font-weight:800] [letter-spacing:1px] [padding:6px] [border-top:1px_solid_#000] [border-bottom:1px_solid_#000] [background:#f3f4f6] [margin-bottom:16px] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
        {tr('partiesPhotos', lang)}
      </div>
      <div className="[display:grid] [grid-template-columns:repeat(3,1fr)] [gap:14px]">
        {parties.map((p, i) => (
          <div key={i} className="[border:1px_solid_#000] [padding:10px_8px] [text-align:center] [break-inside:avoid]">
            <div className="[font-size:10px] [font-weight:700] [text-transform:uppercase] [letter-spacing:0.6px] [margin-bottom:6px]">{p.role}</div>
            <PartyPhoto url={p.photoUrl} name={p.name} lang={lang} />
            <div className="[font-size:11.5px] [font-weight:700] [margin-top:6px] [min-height:16px]">{p.name || '—'}</div>
            <div className="[border-top:1px_solid_#000] [margin:28px_6px_0] [padding-top:3px] [font-size:9.5px] [color:#374151]">{tr('signature', lang)}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Reusable Component: DocumentHeader ─────────────────────────────────────────
export function DocumentHeader({ branch }: { branch?: any }) {
  return (
    <div className="[border-bottom:4px_double_#000000] [padding-bottom:10px] [margin-bottom:12px] [position:relative] [z-index:1]">
      {/* One row always: name on the left, address on the right, which wraps inside its own column */}
      <div className="[display:grid] [grid-template-columns:auto_1fr] [align-items:center] [gap:16px]">
        <div className="[display:flex] [align-items:center] [gap:10px]">
          <img
            src="/LOGO.png"
            alt="Dada Finance Logo"
            className="[height:52px] [width:auto] [object-fit:contain] [display:block] [flex-shrink:0]"
            onError={(e) => {
              (e.target as HTMLImageElement).src = '/Dada_Finance_Full_Logo 1.png'
            }}
          />
          <div>
            <h1 className="[font-size:19px] [font-weight:900] [color:#000000] [margin:0px] [letter-spacing:0.3px] [line-height:1.1] [text-transform:uppercase] [white-space:nowrap]">
              Dada Finance &amp; Corporation
            </h1>
            <p className="[font-size:10px] [font-weight:600] [margin:4px_0_0_0] [color:#374151] [letter-spacing:0.3px]">
              R.G. No.: GMLAHC2526000074
            </p>
          </div>
        </div>

        <div className="[font-size:9.5px] [text-align:right] [line-height:1.45] [color:#1e293b] [min-width:0]">
          Shop Non W-32, Devandan Supermys, Opp. RAD Camp,<br />
          200 Ft Ring Road, Vastral, Ahmedabad-382418.<br />
          <strong>Mob.:</strong> 8000957765
          {branch && (
            <div className="[font-size:9px] [color:#475569] [margin-top:2px]">
              Branch: {branch.name} {branch.phone ? `| Mob: ${branch.phone}` : ''}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Reusable Component: DocumentTitle ──────────────────────────────────────────
export function DocumentTitle({
  jurisdiction = 'Subject to Ahmedabad Jurisdiction',
  ruleTitle = '(નમુનો નં.૧૧) કરજની શરતોની વિગતો દર્શાવતુ વિવરણ પત્રક (નિયમ ૧૪)',
  sectionHeader,
  docNo,
  loanNo,
  docDate,
  isGuFont,
}: {
  jurisdiction?: string
  ruleTitle?: string
  sectionHeader?: string
  docNo?: string
  loanNo?: string
  docDate?: string
  isGuFont?: boolean
}) {
  const guStyle = isGuFont ? { fontFamily: GU_FONT } : {}
  return (
    <div className="[text-align:center] [margin-bottom:14px] [position:relative] [z-index:1]">
      <div className="[font-size:9.5px] [font-weight:600] [color:#4b5563] [text-transform:uppercase] [letter-spacing:1px]">
        {jurisdiction}
      </div>
      {ruleTitle && (
        <div className="[font-size:15px] [font-weight:800] [margin:6px_0_0] [padding:6px_8px] [color:#000000] [letter-spacing:0.8px] [text-transform:uppercase] [background:#f3f4f6] [border-top:1px_solid_#000] [border-bottom:1px_solid_#000] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]" style={{ ...guStyle }}>
          {ruleTitle}
        </div>
      )}
      {sectionHeader && (
        <div className="[font-size:11px] [font-weight:600] [margin-top:4px] [color:#374151] [letter-spacing:0.4px]" style={{ ...guStyle }}>
          {sectionHeader}
        </div>
      )}
      {(docNo || loanNo || docDate) && (
        <div className="doc-wrap [display:flex] [justify-content:space-between] [gap:8px] [font-size:10px] [color:#374151] [margin-top:8px] [border:1px_solid_#9ca3af] [padding:4px_8px]">
          {docNo && <span>Doc No: <strong className="[color:#000]">{docNo}</strong></span>}
          {loanNo && <span>Loan No: <strong className="[color:#000]">{loanNo}</strong></span>}
          {docDate && <span>Date: <strong className="[color:#000]">{docDate}</strong></span>}
        </div>
      )}
    </div>
  )
}

// ── Reusable Component: DetailsTable (Two Column Official Table) ───────────────
export function DetailsTable({
  rows,
  isGuFont,
  labelWidth = 40,
}: {
  rows: Array<{ label: string; value?: string | number | null }>
  isGuFont?: boolean
  /** Percent of the table for the label column; half-width tables need more so labels stay on one line */
  labelWidth?: number
}) {
  const guStyle = isGuFont ? { fontFamily: GU_FONT } : {}
  return (
    <table
      className="[width:100%] [border-collapse:collapse] [margin-bottom:14px] [background-color:transparent] [position:relative] [z-index:1] [page-break-inside:avoid]"
    >
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className={`[page-break-inside:avoid] ${i % 2 ? '[background:#fafafa]' : ''} [-webkit-print-color-adjust:exact] [print-color-adjust:exact]`}>
            <td
              className="[border:1px_solid_#9ca3af] [padding:6px_10px] [font-size:11.5px] [font-weight:700] [background-color:#f3f4f6] [color:#111111] [line-height:1.4] [-webkit-print-color-adjust:exact] [print-color-adjust:exact]" style={{ ...guStyle, width: `${labelWidth}%` }}
            >
              {r.label}
            </td>
            <td
              className="[border:1px_solid_#9ca3af] [padding:6px_10px] [font-size:12px] [color:#0f172a] [line-height:1.4] [font-weight:500]"
            >
              {r.value ?? '—'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ── Reusable Component: NoticeSection ──────────────────────────────────────────
export function NoticeSection({ text, isGuFont }: { text?: string; isGuFont?: boolean }) {
  const guStyle = isGuFont ? { fontFamily: GU_FONT } : {}
  return (
    <div
      className="[font-size:11px] [font-weight:700] [margin:14px_0_24px_0] [line-height:1.6] [color:#000000] [position:relative] [z-index:1] [page-break-inside:avoid]" style={{ ...guStyle }}
    >
      {text || 'સુચના :- (૧) દાગીના છોડાવવા હોય તો એક દિવસ પહેલાં કહેવું (૨) દર મહિને વ્યાજ ભરી જવું. (૩) બીલ સાથે લાવવું. (૪) બેંક બંધના દિવસે દાગીના મળશે નહિ.'}
    </div>
  )
}

// ── Reusable Component: Section (numbered heading, same on every document) ─────
export function Section({ n, title, children, isGuFont }: { n: number; title: string; children: React.ReactNode; isGuFont?: boolean }) {
  const guStyle = isGuFont ? { fontFamily: GU_FONT } : {}
  return (
    <section className="[margin-bottom:14px] [position:relative] [z-index:1]">
      <h2 className="[display:flex] [gap:6px] [font-size:12px] [font-weight:800] [letter-spacing:0.8px] [text-transform:uppercase] [color:#000] [border-bottom:1.5px_solid_#000] [padding-bottom:3px] [margin:0_0_8px] [break-after:avoid]" style={guStyle}>
        <span>{n}.</span><span>{title}</span>
      </h2>
      {children}
    </section>
  )
}

// ── Reusable Component: Statement (the paragraph the signer agrees to) ─────────
export function Statement({ children, isGuFont }: { children: React.ReactNode; isGuFont?: boolean }) {
  const guStyle = isGuFont ? { fontFamily: GU_FONT } : {}
  return (
    <div className="[border-left:3px_solid_#000] [background:#fafafa] [padding:8px_12px] [font-size:11.5px] [line-height:1.7] [text-align:justify] [color:#0f172a] [break-inside:avoid] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]" style={guStyle}>
      {children}
    </div>
  )
}

type Row = { label: string; value?: string | number | null }

// ── Reusable Component: DetailGroups (related rows together, two groups side by side) ─
export function DetailGroups({ groups, isGuFont }: { groups: Array<{ title?: string; rows: Row[] }>; isGuFont?: boolean }) {
  const guStyle = isGuFont ? { fontFamily: GU_FONT } : {}
  const shown = groups.filter(g => g.rows.length)
  return (
    <div className={`doc-groups [display:grid] [gap:12px] ${shown.length > 1 ? '[grid-template-columns:1fr_1fr]' : ''}`}>
      {shown.map((g, i) => (
        <div key={i}>
          {g.title && (
            <div className="[font-size:10px] [font-weight:700] [text-transform:uppercase] [letter-spacing:0.6px] [color:#374151] [margin-bottom:4px]" style={guStyle}>{g.title}</div>
          )}
          <DetailsTable rows={g.rows} isGuFont={isGuFont} labelWidth={shown.length > 1 ? 52 : 40} />
        </div>
      ))}
    </div>
  )
}

// ── Reusable Component: Signatures (lender with stamp, each signer, thumb impression) ─
export function Signatures({ signers, lang, isGuFont }: { signers: string[]; lang: Lang; isGuFont?: boolean }) {
  const guStyle = isGuFont ? { fontFamily: GU_FONT } : {}
  // Every cell has the same three bands (box, signature line + label, note), so all lines and labels line up
  const BOX = '[height:60px] [display:flex] [align-items:flex-end] [justify-content:center] [padding-bottom:6px]'
  const LINE = '[border-top:1px_solid_#000] [padding-top:4px] [font-size:10.5px] [font-weight:700] [color:#000] [min-height:30px]'
  const NOTE = '[font-size:8.5px] [color:#4b5563] [min-height:12px]'
  const cells = [
    { box: <div className="[width:72px] [height:52px] [border:1px_dashed_#6b7280] [display:flex] [align-items:center] [justify-content:center] [font-size:8px] [color:#6b7280]">{tr('companyStamp', lang)}</div>,
      label: tr('authorisedSignatory', lang), note: tr('forCompany', lang) },
    ...signers.map(label => ({ box: null, label, note: '' })),
    { box: <div className="[width:72px] [height:52px] [border:1px_solid_#000] [border-radius:8px]" />, label: tr('thumbImpressionText', lang), note: '', noLine: true },
  ]
  return (
    <div className="[display:grid] [gap:16px] [break-inside:avoid] [text-align:center]" style={{ ...guStyle, gridTemplateColumns: `repeat(${cells.length}, 1fr)` }}>
      {cells.map((c, i) => (
        <div key={i}>
          <div className={BOX}>{c.box}</div>
          <div className={LINE} style={'noLine' in c ? { borderTopColor: 'transparent', fontSize: 9.5 } : undefined}>{c.label}</div>
          <div className={NOTE}>{c.note}</div>
        </div>
      ))}
    </div>
  )
}

// ── Reusable Component: LegalDisclaimer ────────────────────────────────────────
export function LegalDisclaimer({
  lang = 'gu',
  text,
  isGuFont,
}: {
  lang?: Lang
  text?: string
  isGuFont?: boolean
}) {
  const guStyle = isGuFont ? { fontFamily: GU_FONT } : {}
  const contentText = text || tr('disclaimerText', lang)

  return (
    <div
      className="[font-size:10px] [border-top:1px_solid_#94a3b8] [padding-top:8px] [text-align:justify] [line-height:1.35] [color:#000000] [position:relative] [z-index:1] [page-break-inside:avoid]" style={{ ...guStyle }}
    >
      {contentText}
    </div>
  )
}

// ── Reusable Component: MissingPartyNotice ─────────────────────────────────────
export function MissingPartyNotice({ type, slot, lang }: { type: 'Nominee' | 'Guarantor'; slot: string; lang: Lang }) {
  const isGu = lang === 'gu' || lang === 'both'
  return (
    <div className="[border:1.5px_dashed_#f59e0b] [border-radius:6px] [padding:20px_16px] [text-align:center] [background:#fffbeb] [margin-bottom:14px]">
      <div className="[font-size:13px] [font-weight:700] [color:#b45309] [margin-bottom:4px]">
        {type} {slot} Details Not Filled
      </div>
      <div className="[font-size:11px] [color:#92400e] [line-height:1.6]">
        {isGu
          ? `${type === 'Nominee' ? 'નોમિની' : 'ગેરેન્ટર'} ${slot} ની વિગત ભરવામાં આવી નથી. આ દસ્તાવેજ બનાવી શકાશે નહીં.`
          : `No ${type.toLowerCase()} ${slot} details have been entered for this loan. Please add the ${type.toLowerCase()} details before generating this document.`
        }
      </div>
    </div>
  )
}

// ── Main DocTemplate Component ────────────────────────────────────────────────
export default function DocTemplate({ loanData, docType, lang, docNo, userName, fillMm }: DocTemplateProps) {
  const { loan, branch } = loanData ?? {}
  const loanNo = loan?.loanNo ?? '—'
  const customer = loan?.customer ?? {}
  const nominees: any[] = loan?.nominees?.length ? loan.nominees : (loan?.customer?.nominees ?? [])
  const guarantors: any[] = loan?.guarantors?.length ? loan.guarantors : (loan?.customer?.guarantors ?? [])
  const n1 = nominees.find((n: any) => n.slot === 1) ?? nominees[0] ?? null
  const n2 = nominees.find((n: any) => n.slot === 2) ?? nominees[1] ?? null
  const g1 = guarantors.find((g: any) => g.slot === 1) ?? guarantors[0] ?? null
  const g2 = guarantors.find((g: any) => g.slot === 2) ?? guarantors[1] ?? null

  const { amount, months, fee: processingFee, extra: extraCharges, interest: interestAmount, totalPayable, installments, netPaid } = documentAmounts(loan)
  const interestRate = loan?.interestRate ?? 0
  // A written-off loan is not cancelled: the customer may still owe the money
  const isCancelled = ['CANCELLED', 'REJECTED'].includes(loan?.status)
  // Papers that say money was paid out are drafts until it actually was
  const needsPayout = docType === 'cash-voucher' && !loan?.disbursedAt && !isCancelled
  const isDraft = needsPayout || ['DRAFT', 'NEW', 'PENDING_APPROVAL', 'CHANGES_REQUESTED', 'PENDING_VERIFICATION', 'UNDER_REVIEW'].includes(loan?.status)
  const loanDateStr = fmtDateStr(loan?.loanDate ?? loan?.createdAt)
  const payoutDateStr = fmtDateStr(loan?.disbursedAt)
  const isGuFont = lang === 'gu' || lang === 'both'
  const sd: Record<string, string> = (loan?.securityData as any) ?? {}
  const cheques = [sd.cheque1No, sd.cheque2No, sd.cheque3No].filter(Boolean)

  const guStyle: React.CSSProperties = isGuFont
    ? { fontFamily: GU_FONT }
    : {}

  // The borrower's identity and photo, at the top of every paper the customer signs
  const borrowerBox = (
    <PartyBox
      title={tr('borrower', lang)} name={customer?.name} photoUrl={customer?.photoUrl} lang={lang} isGuFont={isGuFont}
      rows={[
        { label: tr('customerName', lang), value: customer?.name },
        { label: tr('mobile', lang), value: customer?.phone },
        { label: tr('aadhaarNo', lang), value: customer?.aadhaar },
        { label: tr('panNo', lang), value: customer?.pan },
        { label: tr('address', lang), value: customer?.address },
      ]}
    />
  )

  // Who signs besides the lender: the borrower, and Guarantor 1 when there is one, else a witness
  const borrowerSigners = [tr('borrowerSignature', lang), g1 ? tr('guarantorSignature', lang) : tr('witnessSignature', lang)]

  /**
   * Every document has the same shape: letterhead, title with references, then numbered sections
   * (parties, details, statement, signatures), then the disclaimer. Empty sections are left out and the rest renumbered.
   */
  const page = ({ title, date, sections, signers }: {
    title: string
    date: string
    sections: Array<{ title: string; body: React.ReactNode } | false | null | undefined>
    signers?: string[]
  }) => {
    const shown = sections.filter((s): s is { title: string; body: React.ReactNode } => !!s)
    return (
      <>
        <div className="doc-top">
          <DocumentHeader branch={branch} />
          <DocumentTitle ruleTitle={title} docNo={docNo} loanNo={loanNo} docDate={date} isGuFont={isGuFont} />
          {shown.map((s, i) => <Section key={i} n={i + 1} title={s.title} isGuFont={isGuFont}>{s.body}</Section>)}
        </div>
        {/* Pinned to the foot of the sheet (margin-top:auto in the sheet's column) */}
        <div className="doc-bottom [margin-top:auto] [padding-top:12px]">
          {signers && (
            <Section n={shown.length + 1} title={tr('secSignatures', lang)} isGuFont={isGuFont}>
              <Signatures signers={signers} lang={lang} isGuFont={isGuFont} />
            </Section>
          )}
          <LegalDisclaimer lang={lang} isGuFont={isGuFont} />
        </div>
      </>
    )
  }

  const parties = (body: React.ReactNode = borrowerBox) => ({ title: tr('secParties', lang), body })
  const details = (titleKey: Parameters<typeof tr>[0], groups: Array<{ title?: string; rows: Row[] }>) =>
    ({ title: tr(titleKey, lang), body: <DetailGroups groups={groups} isGuFont={isGuFont} /> })
  const statement = (body: React.ReactNode, titleKey: Parameters<typeof tr>[0] = 'secStatement') =>
    ({ title: tr(titleKey, lang), body: <Statement isGuFont={isGuFont}>{body}</Statement> })

  const renderBody = () => {
    switch (docType) {
      case 'agreement': {
        const data = agreementDataFromLoan(loan, loanData?.charges)
        // The security pledged (the old Mortgage Details paper); gold has its own Gold Receipt
        const securityRows: Row[] = loan?.securityType && !isGoldLoan(loan) ? [
          { label: tr('securityType', lang), value: loan.securityType },
          { label: tr('securityDesc', lang), value: loan.securityDesc },
          { label: tr('securityValue', lang), value: loan.securityValue ? fmtCurrency(loan.securityValue) : '—' },
          ...(loan.loanCategory === 'VEHICLE' ? [
            { label: tr('vehicleType', lang), value: sd.vehicleType },
            { label: tr('vehicleMake', lang), value: sd.vehicleMake },
            { label: tr('vehicleModel', lang), value: sd.vehicleModel },
            { label: tr('vehicleYear', lang), value: sd.vehicleYear },
            { label: tr('regNumber', lang), value: sd.regNumber },
            { label: tr('chassisNo', lang), value: sd.chassisNo },
            { label: tr('engineNo', lang), value: sd.engineNo },
            { label: tr('noOfKeys', lang), value: sd.keysProvided },
            { label: tr('rcReceived', lang), value: sd.rcBookSubmitted },
            { label: tr('insuranceCompany', lang), value: sd.insuranceCompany },
            { label: tr('insurancePolicyNo', lang), value: sd.insurancePolicyNo },
          ] : []),
        ] : []
        return (
          <>
            {lang !== 'gu' && <><DocumentHeader branch={branch} /><LoanAgreement data={data} lang="en" /></>}
            {lang === 'both' && <div style={{ breakBefore: 'page' }} />}
            {lang !== 'en' && <><DocumentHeader branch={branch} /><LoanAgreement data={data} lang="gu" /></>}
            <PartiesPage lang={lang} isGuFont={isGuFont} parties={[
              { role: tr('borrower', lang), name: customer?.name, photoUrl: customer?.photoUrl },
              ...[n1, n2].filter(Boolean).map((p, i) => ({ role: `${tr('nominee', lang)} ${p.slot ?? i + 1}`, name: p.name, photoUrl: p.photoUrl })),
              ...[g1, g2].filter(Boolean).map((p, i) => ({ role: `${tr('guarantor', lang)} ${p.slot ?? i + 1}`, name: p.name, photoUrl: p.photoUrl })),
            ]} />
            {securityRows.length > 0 && (
              <div className="[margin-top:16px] [position:relative] [z-index:1]">
                <DetailGroups groups={[{ title: tr('grpSecurity', lang), rows: securityRows }]} isGuFont={isGuFont} />
              </div>
            )}
          </>
        )
      }

      case 'sanction': {
        const sanctionDate = fmtDateStr(loan?.approvedAt ?? loan?.loanDate ?? loan?.createdAt)
        return page({
          title: tr('sanctionLetter', lang),
          date: sanctionDate,
          sections: [
            parties(),
            statement(tr('sanctionBody', lang)),
            details('secLoanDetails', [
              { title: tr('grpLoanTerms', lang), rows: [
                { label: tr('sanctionedAmt', lang), value: fmtCurrency(amount) },
                { label: tr('interestRate', lang), value: `${interestRate}% p.a.` },
                { label: tr('repaymentPeriod', lang), value: `${months} ${tr('monthsUnit', lang)}` },
              ] },
              { title: tr('grpRepayment', lang), rows: [
                { label: tr('installments', lang), value: installments },
                { label: tr('emiStartDate', lang), value: fmtDateStr(loan?.emiStartDate) },
                { label: tr('processingFee', lang), value: fmtCurrency(processingFee) },
              ] },
            ]),
          ],
          signers: borrowerSigners,
        })
      }

      case 'promissory':
        return page({
          title: tr('promissoryNote', lang),
          date: loanDateStr,
          sections: [
            parties(),
            // The promise follows the chosen language (it was English even on a Gujarati paper). Not "equal" installments:
            // the last one is adjusted for rounding, so the paper points to the schedule instead.
            statement(<>
              {lang !== 'gu' && <div>
                I, <strong>{customer?.name}</strong>, hereby promise to pay Dada Finance &amp; Corporation the sum of <strong>{fmtCurrency(amount)}</strong> with interest at <strong>{interestRate}%</strong> p.a. in <strong>{installments}</strong> installments as per the repayment schedule, starting from <strong>{fmtDateStr(loan?.emiStartDate)}</strong>.
              </div>}
              {lang !== 'en' && <div className={lang === 'both' ? '[margin-top:6px]' : ''}>{t.promissoryBody.gu}</div>}
            </>),
            details('secLoanDetails', [{ rows: [
              { label: tr('principalAmt', lang), value: fmtCurrency(amount) },
              { label: tr('interestRate', lang), value: `${interestRate}%` },
              { label: tr('installments', lang), value: installments },
              { label: tr('emiStartDate', lang), value: fmtDateStr(loan?.emiStartDate) },
              { label: tr('totalInterest', lang), value: fmtCurrency(interestAmount) },
              { label: tr('totalPayable', lang), value: fmtCurrency(totalPayable) },
            ] }]),
            // Only when cheques were taken: the note must not mention cheques that do not exist
            cheques.length > 0 && statement(<>
              {tr('chequeBody', lang)}
              <div className="[margin-top:8px]">
                <DetailGroups isGuFont={isGuFont} groups={[{ title: tr('grpCheques', lang), rows: [
                  ...cheques.map((no, i) => ({ label: `${tr('chequeNo', lang)} ${i + 1}`, value: no })),
                  { label: tr('chequeBank', lang), value: sd.chequeBank },
                ] }]} />
              </div>
            </>, 'grpCheques'),
          ],
          signers: borrowerSigners,
        })

      case 'verification': {
        const v = loan?.fieldVerification
        const title = tr('verificationReport', lang)
        if (!v) return page({ title, date: loanDateStr, sections: [statement(tr('verificationMissing', lang))] })
        const visitDate = fmtDateStr(v.visitedAt)
        const hasGps = v.latitude != null && v.longitude != null
        return page({
          title,
          date: visitDate,
          sections: [
            parties(),
            details('secVisit', [
              { rows: [
                { label: tr('visitDate', lang), value: visitDate },
                { label: tr('verifiedByStaff', lang), value: [v.verifier?.name, v.verifier?.designation].filter(Boolean).join(', ') },
                { label: tr('residence', lang), value: tr(v.residenceType === 'RENTED' ? 'residenceRented' : 'residenceOwned', lang) },
                ...(v.residenceType === 'RENTED' ? [
                  { label: tr('landlordName', lang), value: v.landlordName },
                  { label: tr('landlordAddress', lang), value: v.landlordAddress },
                ] : []),
                { label: tr('gpsLocation', lang), value: hasGps ? `https://maps.google.com/?q=${v.latitude},${v.longitude}` : '—' },
              ] },
              { rows: [
                { label: tr('neighbourFeedback', lang), value: v.neighbourFeedback },
                { label: tr('remarks', lang), value: v.remarks },
                { label: tr('guarantorName', lang), value: g1?.name },
                { label: tr('guarantorAddress', lang), value: g1?.address },
              ] },
            ]),
            v.photoUrl && {
              title: tr('secHousePhoto', lang),
              body: (
                <figure className="[margin:0] [text-align:center] [break-inside:avoid]">
                  <img src={v.photoUrl} alt={tr('secHousePhoto', 'en')} className="[max-height:70mm] [max-width:100%] [object-fit:contain] [border:1px_solid_#94a3b8] [margin:0_auto]" />
                  <figcaption className="[font-size:10px] [margin-top:4px] [color:#374151]" style={guStyle}>
                    {tr('photoTakenOn', lang)} {visitDate}{hasGps ? ` · ${v.latitude.toFixed(6)}, ${v.longitude.toFixed(6)}` : ''}
                  </figcaption>
                </figure>
              ),
            },
            statement(tr('verificationBody', lang)),
          ],
          signers: [tr('customerSignature', lang), g1 ? tr('guarantorSignature', lang) : tr('witnessSignature', lang), tr('staffSignature', lang)],
        })
      }

      case 'no-dues': {
        // Also guarded here: this letter is legal proof, and a reversal can reopen a loan while the page is open
        if (!['COMPLETED', 'CLOSED'].includes(loan?.status)) {
          return <div className="[font-size:12px] [color:#b91c1c]" style={{ ...guStyle }}>{tr('noDuesNotClosed', lang)}</div>
        }
        const collateralStatus = !loan?.securityType
          ? tr('collateralNone', lang)
          : loan?.collateralReleasedAt
            ? `${tr('collateralReleased', lang)}: ${loan.collateralReleasedTo} (${fmtDateStr(loan.collateralReleasedAt)})`
            : tr('collateralHeld', lang)
        return page({
          title: tr('noDuesLetter', lang),
          date: fmtDateStr(loan?.closedAt),
          sections: [
            parties(),
            statement(tr('noDuesBody', lang)),
            details('secClosureDetails', [{ rows: [
              { label: tr('principalAmt', lang), value: fmtCurrency(amount) },
              { label: tr('closedOn', lang), value: fmtDateStr(loan?.closedAt) },
              ...(loan?.foreclosedAt ? [{ label: tr('foreclosureAmount', lang), value: fmtCurrency(loan.foreclosureAmount) }] : []),
              { label: tr('collateral', lang), value: collateralStatus },
            ] }]),
          ],
          // The company certifies; the customer acknowledges receipt
          signers: [tr('customerSignature', lang)],
        })
      }

      case 'declaration':
        return page({
          title: tr('declarationForm', lang),
          date: loanDateStr,
          sections: [
            parties(),
            statement(
              <ol className="[margin:0] [padding-left:18px]">
                {trArr('declarationPoints', lang).map((pt, i) => <li key={i}>{pt}</li>)}
              </ol>,
              'secDeclaration',
            ),
            g1 && statement(<><strong>{g1.name}</strong>: {tr('addressChangeGuarantor', lang)}</>, 'secGuarantorConfirmation'),
          ],
          signers: borrowerSigners,
        })

      // One voucher for every payout (it replaced the General Voucher and Receiver Details papers)
      case 'cash-voucher': {
        const isCash = !loan?.disbursementMode || loan.disbursementMode === 'CASH'
        return page({
          title: isCash ? tr('cashVoucher', lang) : tr('paymentVoucher', lang),
          date: payoutDateStr,
          sections: [
            parties(),
            details('secPaymentDetails', [
              { title: tr('grpPayment', lang), rows: [
                { label: tr('voucherNo', lang), value: `${isCash ? 'CV' : 'PV'}-${loanNo}` },
                { label: tr('date', lang), value: payoutDateStr },
                { label: tr('mode', lang), value: loan?.disbursementMode ?? '—' },
                ...(loan?.disbursementRef ? [{ label: tr('paymentRef', lang), value: loan.disbursementRef }] : []),
              ] },
              { title: tr('grpCharges', lang), rows: [
                { label: tr('loanAmount', lang), value: fmtCurrency(amount) },
                { label: tr('lessFileCharges', lang), value: fmtCurrency(processingFee) },
                { label: tr('lessExtraCharges', lang), value: fmtCurrency(extraCharges) },
                { label: tr('netPaid', lang), value: fmtCurrency(netPaid) },
              ] },
            ]),
            details('grpReceiver', [{ rows: [
              { label: tr('receiverName', lang), value: loan?.receiverName || customer?.name },
              { label: tr('receiverMobile', lang), value: loan?.receiverMobile },
              ...(isCash ? [] : [
                { label: tr('receiverBank', lang), value: loan?.receiverBank },
                { label: tr('receiverAccount', lang), value: fmtAccNo(loan?.receiverAccount) },
                { label: tr('receiverIfsc', lang), value: loan?.receiverIfsc },
              ]),
            ] }]),
          ],
          signers: [tr('customerSignature', lang), tr('witnessSignature', lang)],
        })
      }

      case 'nominee1':
      case 'nominee2': {
        const nom = docType === 'nominee1' ? n1 : n2
        const slot = docType === 'nominee1' ? '1' : '2'
        if (!nom) return page({ title: `${tr('nomineeDetails', lang)} — ${slot}`, date: loanDateStr, sections: [parties(<MissingPartyNotice type="Nominee" slot={slot} lang={lang} />)] })
        return page({
          title: `${tr('nomineeDetails', lang)} — ${slot}`,
          date: loanDateStr,
          sections: [
            parties(
              <PartyBox
                title={`${tr('nominee', lang)} ${slot}`} name={nom.name} photoUrl={nom.photoUrl} lang={lang} isGuFont={isGuFont}
                rows={[
                  { label: tr('nomineeName', lang), value: nom.name },
                  { label: tr('relation', lang), value: nom.relationship },
                  { label: tr('dob', lang), value: fmtDateStr(nom.dob) },
                  { label: tr('mobile', lang), value: nom.phone },
                  { label: tr('aadhaarNo', lang), value: nom.aadhaar },
                  { label: tr('panNo', lang), value: nom.pan },
                ]}
              />,
            ),
            details('secLoanDetails', [
              { title: tr('grpLinkedLoan', lang), rows: [
                { label: tr('customerName', lang), value: customer?.name },
                { label: tr('loanAmount', lang), value: fmtCurrency(amount) },
                { label: tr('sharePercent', lang), value: nom.sharePercent ? `${nom.sharePercent}%` : '100%' },
              ] },
              { title: tr('grpBank', lang), rows: [
                { label: tr('bankAccount', lang), value: fmtAccNo(nom.bankAccountNo) },
                { label: tr('bankNameIfsc', lang), value: nom.bankName ? `${nom.bankName} (${nom.bankIfsc ?? '—'})` : '—' },
              ] },
            ]),
          ],
          signers: [tr('borrowerSignature', lang), tr('nomineeSignature', lang)],
        })
      }

      case 'guarantor1':
      case 'guarantor2': {
        const g = docType === 'guarantor1' ? g1 : g2
        const slot = docType === 'guarantor1' ? '1' : '2'
        if (!g) return page({ title: `${tr('guarantorDetails', lang)} — ${slot}`, date: loanDateStr, sections: [parties(<MissingPartyNotice type="Guarantor" slot={slot} lang={lang} />)] })
        return page({
          title: `${tr('guarantorDetails', lang)} — ${slot}`,
          date: loanDateStr,
          sections: [
            parties(
              <PartyBox
                title={`${tr('guarantor', lang)} ${slot}`} name={g.name} photoUrl={g.photoUrl} lang={lang} isGuFont={isGuFont}
                rows={[
                  { label: tr('guarantorName', lang), value: g.name },
                  { label: tr('dob', lang), value: fmtDateStr(g.dob) },
                  { label: tr('mobile', lang), value: g.phone },
                  { label: tr('identityProof', lang), value: g.idProofType },
                  { label: tr('identityNo', lang), value: g.identificationNo },
                  { label: tr('panNo', lang), value: g.pan },
                  { label: tr('guarantorAddress', lang), value: g.address },
                ]}
              />,
            ),
            statement(tr('guaranteeBody', lang), 'secDeclaration'),
            details('secLoanDetails', [
              { title: tr('grpLinkedLoan', lang), rows: [
                { label: tr('customerName', lang), value: customer?.name },
                { label: tr('loanAmount', lang), value: fmtCurrency(amount) },
                { label: tr('totalPayable', lang), value: fmtCurrency(totalPayable) },
              ] },
              { title: tr('grpBank', lang), rows: [
                { label: tr('bankAccount', lang), value: fmtAccNo(g.bankAccountNo) },
                { label: tr('bankNameIfsc', lang), value: g.bankName ? `${g.bankName} (${g.bankIfsc ?? '—'})` : '—' },
              ] },
            ]),
          ],
          signers: [tr('borrowerSignature', lang), tr('guarantorSignature', lang)],
        })
      }

      case 'gold-receipt': {
        if (!isGoldLoan(loan)) {
          return <div className="[font-size:12px] [color:#b91c1c]" style={{ ...guStyle }}>{tr('docNotGold', lang)}</div>
        }
        const gold = goldDetails(loan)
        return page({
          title: tr('goldReceipt', lang),
          date: loanDateStr,
          sections: [
            parties(),
            details('secSecurityDetails', [
              { title: tr('grpItem', lang), rows: [
                { label: tr('itemName', lang), value: gold.item },
                { label: tr('netWeight', lang), value: gold.netWeight },
                { label: tr('grossWeight', lang), value: gold.grossWeight },
                { label: tr('purity', lang), value: gold.purity },
                { label: tr('pieces', lang), value: gold.pieces },
                { label: tr('appraiserName', lang), value: (loan?.securityData as any)?.appraiserName },
              ] },
              { title: tr('grpLoanTerms', lang), rows: [
                { label: tr('receiptDate', lang), value: loanDateStr },
                { label: tr('loanAmount', lang), value: fmtCurrency(amount) },
              ] },
            ]),
            statement(<>{tr('goldReceiptBody', lang)}<NoticeSection isGuFont={isGuFont} /></>, 'secTerms'),
          ],
          signers: borrowerSigners,
        })
      }

      // Never fall back to another document: printing the wrong legal paper is worse than printing none
      default:
        return <div className="[font-size:12px] [color:#b91c1c]" style={{ ...guStyle }}>{tr('docUnknown', lang)}</div>
    }
  }

  return (
    <>
      <style jsx global>{`
        /* The page already has its padding: the agreement's own would indent it from the letterhead above it */
        #doc-print-area .doc-agreement { padding: 0 !important; }
        @media print {
          /* Paper size, page margins, width and scale come from paperCss in lib/paperSize.ts */
          body {
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          #doc-print-area {
            box-shadow: none !important;
            background: #ffffff !important;
            overflow-wrap: anywhere;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          /* Nothing wider than the paper, whatever its size */
          #doc-print-area img, #doc-print-area div { max-width: 100%; }
          /* On every page, not just once in the middle of a long document */
          #doc-print-area .doc-watermark { position: fixed !important; max-width: none; }
          /* A table can be longer than a small page */
          #doc-print-area table { break-inside: auto !important; }
          .no-print {
            display: none !important;
          }
          /* Rows only: a table or wrapper longer than a page has to be allowed to break */
          tr {
            break-inside: avoid !important;
          }
        }
      `}</style>

      <div
        id="doc-print-area"
        className="[position:relative] [width:210mm] [padding:16mm_18mm] [background:#ffffff] [color:#0f172a] [box-sizing:border-box] [margin:0_auto]" style={{ fontFamily: isGuFont ? GU_FONT : 'Arial, sans-serif' }}
      >
        <Watermark isDraft={isDraft} isCancelled={isCancelled} isGuFont={isGuFont} />
        {/* A column as tall as the sheet allows, so the signatures sit at the foot of a one-page document */}
        <div className="doc-sheet [position:relative] [z-index:1] [display:flex] [flex-direction:column]" style={{ minHeight: fillMm ? `${fillMm}mm` : undefined }}>
          {renderBody()}
          <div
            className="[border-top:1px_solid_#cbd5e1] [margin-top:20px] [padding-top:6px] [font-size:9px] [color:#64748b] [position:relative] [z-index:1]"
          >
            Generated by: {userName} | {format(new Date(), 'dd/MM/yyyy HH:mm')}
          </div>
        </div>
      </div>
    </>
  )
}

