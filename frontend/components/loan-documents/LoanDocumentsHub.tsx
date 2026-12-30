'use client'
import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowLeft, History, Mail, MessageCircle, PenLine, Printer, Save } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { RowActions } from '@/components/ui/RowActions'
import { Select } from '@/components/ui/Select'
import { loanDocumentsApi, nomineesApi, guarantorsApi } from '@/lib/apiService'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/toastStore'
import { DESIGN_WIDTH_MM, MIN_READABLE_SCALE, PAPER_OPTIONS, documentScale, paperCss, paperDimensions, type PaperId } from '@/lib/paperSize'
import { isGoldLoan } from '@/lib/loanDocuments'
import { Lang } from './translations'
import DocTemplate from './DocTemplate'
import NomineeGuarantorModal from './NomineeGuarantorModal'
import { DocHistoryModal, EditDocFieldsModal, VerificationModal } from './DocModals'

// ── Document list ──────────────────────────────────────────────────────────────
const DOC_SECTIONS = [
  { id: 'agreement', label: 'Formal Loan Agreement', group: 'Loan documents' },
  { id: 'sanction', label: 'Sanction Letter', group: 'Loan documents' },
  { id: 'promissory', label: 'Promissory Note', group: 'Loan documents' },
  { id: 'declaration', label: 'Declaration Form', group: 'Loan documents' },
  { id: 'no-dues', label: 'No Dues Letter', group: 'Loan documents' },
  { id: 'verification', label: 'Verification Report', group: 'Loan documents' },
  { id: 'cash-voucher', label: 'Payment Voucher', group: 'Disbursement' },
  { id: 'gold-receipt', label: 'Gold Receipt', group: 'Security and parties' },
  { id: 'nominee1', label: 'Nominee 1', group: 'Security and parties' },
  { id: 'nominee2', label: 'Nominee 2', group: 'Security and parties' },
  { id: 'guarantor1', label: 'Guarantor 1', group: 'Security and parties' },
  { id: 'guarantor2', label: 'Guarantor 2', group: 'Security and parties' },
]
const GROUPS = [...new Set(DOC_SECTIONS.map(d => d.group))]
// Removed documents still appear in older document history entries
const RETIRED_LABELS: Record<string, string> = { contract: 'Loan Contract', voucher: 'General Voucher', receiver: 'Receiver Details', mortgage: 'Mortgage Details' }
const labelFor = (id?: string) => DOC_SECTIONS.find(d => d.id === id)?.label ?? (id && RETIRED_LABELS[id]) ?? id ?? '—'

const LANG_OPTIONS: { value: Lang; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'gu', label: 'ગુજરાતી' },
  { value: 'both', label: 'Both' },
]

const PX_PER_MM = 96 / 25.4
// The Formal Agreement is many pages of legal text: it flows over pages instead of being shrunk onto one
const MULTI_PAGE_DOCS = ['agreement']
// DocTemplate's page padding (16 mm top and bottom), and room for the margins between its parts that a measure of the parts misses
const PAGE_PADDING_MM = 32
const GAP_ALLOWANCE_MM = 8

function genDocNo(loanNo: string, docType: string) {
  const seed = `${loanNo}-${docType}`.split('').reduce((a, c) => a + c.charCodeAt(0), 0).toString(36).toUpperCase()
  return `${loanNo}-${docType.toUpperCase()}-${seed}`
}

const money = (n?: number) => (n === undefined || n === null ? '—' : `₹${Number(n).toLocaleString('en-IN')}`)

/** Shows the whole sheet on any screen, instead of making phones scroll sideways through it. */
function FitToWidth({ widthMm, children }: { widthMm: number; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    if (!box.current) return
    const watcher = new ResizeObserver(([entry]) => setZoom(Math.min(1, entry.contentRect.width / (widthMm * PX_PER_MM))))
    watcher.observe(box.current)
    return () => watcher.disconnect()
  }, [widthMm])
  return (
    <div ref={box} className="w-full">
      <div className="mx-auto w-fit" style={{ zoom }}>{children}</div>
    </div>
  )
}

function PageMessage({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col items-center justify-center gap-3 min-h-[40vh] px-4 text-center text-sm [color:var(--text-secondary)]">{children}</div>
}

// ── Page ───────────────────────────────────────────────────────────────────────
export default function LoanDocumentsHub({ loanId }: { loanId: string }) {
  const router = useRouter()
  const user = useAuthStore(s => s.user)
  const { hasPermission } = useAuthStore()
  // The same permissions the server checks on these actions
  const canEdit = hasPermission('loan.update')
  const canVault = hasPermission('document.upload')

  const [loanData, setLoanData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lang, setLang] = useState<Lang>('en')
  // A known size, so the document can be fitted to one sheet of it
  const [paper, setPaper] = useState<PaperId>('a4')
  // The document's height in mm when laid out at DESIGN_WIDTH_MM, measured from the preview
  const [contentMm, setContentMm] = useState(0)
  const previewRef = useRef<HTMLDivElement>(null)
  const [activeDoc, setActiveDoc] = useState('agreement')
  const [partyEditing, setPartyEditing] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [visitOpen, setVisitOpen] = useState(false)

  const load = useCallback(async () => {
    if (!loanId) { setLoading(false); return }
    setLoading(true)
    setError('')
    try {
      setLoanData(await loanDocumentsApi.getLoanData(loanId))
    } catch (e: any) {
      // fetch itself throws TypeError ("Failed to fetch") when the server cannot be reached
      setError(e instanceof TypeError ? 'Could not reach the server. Check your connection and try again.' : e.message || 'The loan could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [loanId])
  useEffect(() => { load() }, [load])

  const loan = loanData?.loan
  const nominees: any[] = loan?.nominees?.length ? loan.nominees : (loan?.customer?.nominees ?? [])
  const guarantors: any[] = loan?.guarantors?.length ? loan.guarantors : (loan?.customer?.guarantors ?? [])
  const docNo = useMemo(() => genDocNo(loan?.loanNo ?? 'LOAN', activeDoc), [loan?.loanNo, activeDoc])

  const paperSize = paperDimensions(paper)
  const fitOnePage = !MULTI_PAGE_DOCS.includes(activeDoc)
  const scale = documentScale(contentMm, paperSize, fitOnePage)
  // A flowing document's page: 5% margins top and bottom (paperCss), the rest is text
  const marginMm = paperSize[1] * 0.05
  const pageBodyMm = paperSize[1] - 2 * marginMm

  // The document's own height: its parts added up, not the page, which is stretched to the sheet (that would feed back
  // into the scale). Measured against the page width so any zoom around it cancels out; re-measured as photos load.
  useEffect(() => {
    const page = previewRef.current?.querySelector<HTMLElement>('#doc-print-area')
    const parts = page?.querySelector<HTMLElement>('.doc-sheet')?.children
    if (!page || !parts) return
    const measure = () => {
      const width = page.getBoundingClientRect().width
      if (!width) return
      const partsPx = [...parts].reduce((sum, el) => sum + el.getBoundingClientRect().height, 0)
      setContentMm(DESIGN_WIDTH_MM * partsPx / width + PAGE_PADDING_MM + GAP_ALLOWANCE_MM)
    }
    const watcher = new ResizeObserver(measure)
    watcher.observe(page)
    for (const el of parts) watcher.observe(el)
    return () => watcher.disconnect()
  }, [activeDoc, lang, loanData])
  // Stretch a one-page document to the sheet, so its signatures and footer sit at the bottom
  const fillMm = fitOnePage && contentMm ? paperSize[1] / scale - PAGE_PADDING_MM - 2 : undefined

  /** Nominee / guarantor documents print that person's details, so they can be missing */
  const partyOf = (docId: string) => {
    const match = /^(nominee|guarantor)([12])$/.exec(docId)
    if (!match) return null
    const type = match[1] as 'nominee' | 'guarantor'
    const slot = Number(match[2]) as 1 | 2
    return { type, slot, data: (type === 'nominee' ? nominees : guarantors).find((p: any) => p.slot === slot) }
  }
  const isMissing = (docId: string) => {
    if (docId === 'verification') return !loan?.fieldVerification
    const p = partyOf(docId); return !!p && !p.data
  }
  const party = partyOf(activeDoc)

  const logAction = async (action: string, docType = activeDoc) => {
    try {
      await loanDocumentsApi.logAction(loanId, { docType, language: lang, action, customerId: loan?.customerId })
    } catch { /* the audit trail must not block the document */ }
  }

  const selectDoc = (id: string) => { setActiveDoc(id); logAction('VIEW', id) }

  // The first document shown on opening counts as viewed too (only later clicks were logged)
  const loggedFirstView = useRef(false)
  useEffect(() => {
    if (!loanData || loggedFirstView.current) return
    loggedFirstView.current = true
    logAction('VIEW', activeDoc)
  }, [loanData])

  // Browsers suggest the page title as the file name under "Save as PDF"
  // One button: the browser's print window is also how a PDF is saved ("Save as PDF"), so a separate
  // "Download PDF" only opened the same window. The history records that it was opened, not that it was printed.
  const handlePrint = () => {
    const pageTitle = document.title
    document.title = `${labelFor(activeDoc)} ${loan?.loanNo ?? ''}`.trim()
    window.print()
    document.title = pageTitle
    logAction('PRINT')
  }

  const email = loan?.customer?.email ?? ''
  const phone = (loan?.customer?.whatsapp ?? loan?.customer?.phone ?? '').replace(/\D/g, '')
  // Last 10 digits as an Indian mobile: a number saved as 91xxxxxxxxxx or 0xxxxxxxxxx used to become 9191… / 910…
  const mobile10 = phone.slice(-10)
  const waNumber = /^[6-9]\d{9}$/.test(mobile10) ? `91${mobile10}` : ''

  const handleEmail = () => {
    const subject = encodeURIComponent(`Loan Document — ${loan?.loanNo}`)
    const body = encodeURIComponent(`Dear ${loan?.customer?.name},\n\nYour loan document (${labelFor(activeDoc)}, loan ${loan?.loanNo}) is ready. Please contact Dada Finance & Corporation to collect it.\n\nRegards,\nDada Finance & Corporation`)
    window.location.href = `mailto:${email}?subject=${subject}&body=${body}` // hands off to the mail app; no empty tab left behind
    logAction('EMAIL')
  }

  const handleWhatsApp = () => {
    const msg = encodeURIComponent(`Dear ${loan?.customer?.name}, your loan document (${loan?.loanNo}) is ready. Please contact Dada Finance & Corporation for details.`)
    if (!waNumber) return
    window.open(`https://wa.me/${waNumber}?text=${msg}`, '_blank', 'noopener,noreferrer')
    logAction('WHATSAPP')
  }

  const handleSaveVault = async () => {
    try {
      await loanDocumentsApi.saveToVault(loanId, { docType: activeDoc, language: lang, version: '1.0', docNo, customerId: loan?.customerId })
      toast.success('Recorded', `${labelFor(activeDoc)} marked as issued in the document history. No copy is stored.`)
    } catch (e: any) {
      toast.error('Could not save', e.message)
    }
  }

  const handleSaveParty = async (data: any) => {
    if (!party) return
    const isNominee = party.type === 'nominee'
    try {
      // The server sends these masked: saving an untouched one back would overwrite the real number with XXXX
      const changed = Object.fromEntries(Object.entries(data).filter(([k, v]) =>
        !['aadhaar', 'identificationNo', 'bankAccountNo'].includes(k) || v !== (party.data?.[k] ?? '')))
      const payload = { ...changed, slot: party.slot, loanId, customerId: loan?.customerId }
      if (party.data?.id) {
        await (isNominee ? nomineesApi : guarantorsApi).update(party.data.id, payload)
      } else {
        await (isNominee ? nomineesApi : guarantorsApi).create(payload)
      }
      toast.success('Saved', `${labelFor(activeDoc)} saved.`)
      setPartyEditing(false)
      load()
    } catch (e: any) {
      toast.error('Could not save', e.message)
    }
  }

  const backLink = (
    <button onClick={() => (window.history.length > 1 ? router.back() : router.push('/loans/disbursed'))}
      className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer [color:var(--text-secondary)] hover:[color:var(--text-primary)]">
      <ArrowLeft size={16} /> Back
    </button>
  )

  if (!loanId) return <PageMessage><AlertTriangle size={20} /> No loan selected. Open documents from the loan list.</PageMessage>

  if (loading && !loanData) return (
    <div role="status" aria-busy="true" aria-label="Loading documents" className="flex flex-col gap-4 animate-pulse">
      <div className="h-24 rounded-2xl [background:var(--hover)]" />
      <div className="h-[60vh] rounded-2xl [background:var(--hover)]" />
    </div>
  )

  if (error || !loanData) return (
    <>
      {backLink}
      <PageMessage>
        <AlertTriangle size={20} className="[color:var(--error)]" />
        <p role="alert">{error || 'This loan could not be found.'}</p>
        {error && <Button variant="ghost" size="sm" onClick={load}>Try again</Button>}
      </PageMessage>
    </>
  )

  const facts = [
    { label: 'Amount', value: money(loan?.amount) },
    { label: 'Interest', value: loan?.interestRate ? `${loan.interestRate}%` : '—' },
    { label: 'Tenure', value: loan?.tenure ? `${loan.tenure} months` : '—' },
    { label: 'EMI', value: money(loan?.emiAmount) },
  ]
  const isLive = ['DISBURSED', 'ACTIVE', 'OVERDUE'].includes(loan?.status)
  // The No Dues Letter exists only for a loan that is actually closed
  const isClosed = ['COMPLETED', 'CLOSED'].includes(loan?.status)
  const docSections = DOC_SECTIONS.filter(d => (d.id !== 'no-dues' || isClosed) && (d.id !== 'gold-receipt' || isGoldLoan(loan)))
  // Same statuses the server allows: after disbursement, these details are fixed
  const canEditDetails = canEdit && ['DRAFT', 'NEW', 'CHANGES_REQUESTED', 'APPROVED'].includes(loan?.status)

  return (
    <>
      <style>{`
        @media print {
          html, body { height: auto !important; overflow: visible !important; }
          body > *:not(#loan-doc-print-wrapper) { display: none !important; }
          #loan-doc-print-wrapper { display: block !important; background: #fff !important; }
        }
        /* A flowing document fills the paper's width on screen, as paperCss makes it do in print */
        .doc-preview-flow #doc-print-area { width: auto !important; padding: 0 8.5% !important; }
        ${paperCss(paperSize, scale, fitOnePage)}
      `}</style>

      {/* A direct child of <body>, in normal page flow, so a long document runs onto as many pages as it needs.
          position:fixed prints one page only, and the dashboard's scrolling layout would clip it too. */}
      {createPortal(
        <div id="loan-doc-print-wrapper" className="[display:none]">
          <DocTemplate loanData={loanData} docType={activeDoc} lang={lang} docNo={docNo} userName={user?.name ?? 'System'} fillMm={fillMm} />
        </div>,
        document.body,
      )}

      {backLink}

      {/* Loan summary, like the customer details header */}
      <header className="rounded-2xl p-4 mb-4 flex flex-col lg:flex-row lg:items-center gap-4 [background:var(--surface)] [border:1px_solid_var(--border)]">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold [color:var(--text-primary)]">{loan?.loanNo ?? 'Loan documents'}</h1>
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${isLive ? '[background:rgba(16,185,129,0.12)] [color:var(--success)]' : '[background:var(--hover)] [color:var(--text-secondary)]'}`}>
              {String(loan?.status ?? '—').replace(/_/g, ' ')}
            </span>
          </div>
          {loan?.customerId ? (
            <button onClick={() => router.push(`/customers/${loan.customerId}/details`)}
              className="mt-0.5 text-sm text-left cursor-pointer underline-offset-2 hover:underline [color:var(--text-secondary)]">
              {loan?.customer?.name}
            </button>
          ) : <p className="mt-0.5 text-sm [color:var(--text-secondary)]">{loan?.customer?.name}</p>}
        </div>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2">
          {facts.map(f => (
            <div key={f.label}>
              <dt className="text-xs [color:var(--text-secondary)]">{f.label}</dt>
              <dd className="text-sm font-semibold whitespace-nowrap [color:var(--text-primary)]">{f.value}</dd>
            </div>
          ))}
        </dl>
      </header>

      <div className="flex gap-4 items-start">
        {/* Document list (phones use the dropdown below) */}
        <nav aria-label="Documents" className="hidden lg:block sticky top-0 w-60 xl:w-64 shrink-0 rounded-2xl overflow-hidden [background:var(--surface)] [border:1px_solid_var(--border)]">
          {GROUPS.map(group => (
            <div key={group} className="py-2 [border-bottom:1px_solid_var(--border)] last:border-0">
              <h2 className="px-4 py-1.5 text-xs font-bold uppercase tracking-wide [color:var(--text-secondary)]">{group}</h2>
              <ul>
                {docSections.filter(d => d.group === group).map(doc => {
                  const active = activeDoc === doc.id
                  return (
                    <li key={doc.id}>
                      <button onClick={() => selectDoc(doc.id)} aria-current={active ? 'page' : undefined}
                        className={`w-full flex items-center justify-between gap-2 px-4 py-2 text-sm text-left cursor-pointer transition-colors ${active ? 'font-semibold [background:var(--accent-tint)] [color:var(--accent)] [box-shadow:inset_3px_0_0_var(--accent)]' : '[color:var(--text-primary)] hover:[background:var(--hover)]'}`}>
                        {doc.label}
                        {isMissing(doc.id) && <span className="shrink-0 text-[11px] font-medium [color:var(--text-secondary)]">Not filled</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="flex-1 min-w-0 flex flex-col gap-3">
          <div className="lg:hidden">
            <Select label="Document" value={activeDoc} onChange={e => selectDoc(e.target.value)}
              options={docSections.map(d => ({ value: d.id, label: `${d.label}${isMissing(d.id) ? ' (not filled)' : ''}` }))} />
          </div>

          {/* Stays in reach while scrolling a long document */}
          <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2.5 [background:var(--surface)] [border:1px_solid_var(--border)]">
            <div role="group" aria-label="Document language" className="flex rounded-lg overflow-hidden [border:1px_solid_var(--border)]">
              {LANG_OPTIONS.map(o => (
                <button key={o.value} onClick={() => setLang(o.value)} aria-pressed={lang === o.value}
                  className={`px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${lang === o.value ? '[background:var(--accent-fill)] text-white' : '[color:var(--text-secondary)] hover:[background:var(--hover)]'}`}>
                  {o.label}
                </button>
              ))}
            </div>

            <select aria-label="Paper size" value={paper} onChange={e => setPaper(e.target.value as PaperId)}
              className="max-w-full px-2 py-1.5 rounded-lg text-xs font-medium cursor-pointer [background:var(--surface)] [color:var(--text-primary)] [border:1px_solid_var(--border)]">
              {PAPER_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>

            <div className="flex-1" />

            <Button size="sm" onClick={handlePrint} title="Opens the print window. To get a PDF, choose “Save as PDF” as the printer.">
              <Printer size={14} /> Print / Save as PDF
            </Button>
            <RowActions items={[
              { label: 'Edit document details', icon: <PenLine size={14} />, hidden: !canEditDetails, onClick: () => setEditOpen(true) },
              { label: 'Mark as issued', icon: <Save size={14} />, hidden: !canVault, onClick: handleSaveVault },
              // These send a short "ready to collect" note, not the document itself
              { label: email ? 'Email "document ready" note' : 'Email note (no email on file)', icon: <Mail size={14} />, disabled: !email, onClick: handleEmail },
              { label: waNumber ? 'WhatsApp "document ready" note' : 'WhatsApp note (no valid mobile)', icon: <MessageCircle size={14} />, disabled: !waNumber, onClick: handleWhatsApp },
              { label: 'Document history', icon: <History size={14} />, onClick: () => setHistoryOpen(true) },
            ]} />
          </div>

          {/* A nominee / guarantor document depends on that person's details */}
          {/* Locked after disbursement, like the other document details: the papers are signed by then */}
          {party && (party.data ? canEdit : true) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-sm [background:var(--surface)] [border:1px_solid_var(--border)] [color:var(--text-primary)]">
              <span>
                {party.data ? `Details shown for ${party.data.name}.` : `${labelFor(activeDoc)} has not been filled in, so this document is not ready to print.`}
                {canEdit && !canEditDetails && <span className="block text-xs [color:var(--text-secondary)]">This loan has been disbursed, so these details can no longer be changed here.</span>}
              </span>
              {canEditDetails && (
                <Button variant="ghost" size="sm" onClick={() => setPartyEditing(true)}>
                  <PenLine size={14} /> {party.data ? 'Edit details' : 'Add details'}
                </Button>
              )}
            </div>
          )}

          {/* The server locks the visit once the loan is paid out */}
          {activeDoc === 'verification' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-sm [background:var(--surface)] [border:1px_solid_var(--border)] [color:var(--text-primary)]">
              <span>
                {loan?.fieldVerification
                  ? `Home visited on ${new Date(loan.fieldVerification.visitedAt).toLocaleDateString('en-IN')} by ${loan.fieldVerification.verifier?.name ?? 'staff'}.`
                  : 'The home visit has not been recorded, so this report is not ready to print.'}
                {canEdit && loan?.disbursedAt && <span className="block text-xs [color:var(--text-secondary)]">This loan has been paid out, so the visit can no longer be changed.</span>}
              </span>
              {canEdit && !loan?.disbursedAt && (
                <Button variant="ghost" size="sm" onClick={() => setVisitOpen(true)}>
                  <PenLine size={14} /> {loan?.fieldVerification ? 'Edit visit' : 'Record visit'}
                </Button>
              )}
            </div>
          )}

          <section aria-label={`${labelFor(activeDoc)} preview`} className="rounded-2xl overflow-hidden [background:var(--hover)] [border:1px_solid_var(--border)]">
            <div className="flex flex-wrap items-center justify-between gap-x-3 px-4 py-2.5 [background:var(--surface)] [border-bottom:1px_solid_var(--border)]">
              <h2 className="text-sm font-semibold [color:var(--text-primary)]">{labelFor(activeDoc)}</h2>
              <span className="text-xs [overflow-wrap:anywhere] [color:var(--text-secondary)]">{docNo}</span>
            </div>
            {fitOnePage && scale < MIN_READABLE_SCALE && (
              <p role="status" className="px-4 py-2 text-xs [background:rgba(245,158,11,0.12)] [color:var(--text-primary)] [border-bottom:1px_solid_var(--border)]">
                To fit on one sheet, this document is printed at {Math.round(scale * 100)}% and the text will be very small. Choose a larger paper size.
              </p>
            )}
            <div className="p-2 sm:p-4">
              <FitToWidth widthMm={paperSize[0]}>
                {/* The sheet itself: the chosen paper's exact shape */}
                {/* bg-[#fff], not bg-white: the dark theme turns .bg-white grey, and paper is always white */}
                <div className="relative bg-[#fff] shadow-[0_4px_20px_rgba(0,0,0,0.08)]"
                  style={{ width: `${paperSize[0]}mm`, minHeight: `${paperSize[1]}mm`, height: fitOnePage ? `${paperSize[1]}mm` : undefined, overflow: fitOnePage ? 'hidden' : undefined,
                    // The same 5% top and bottom page margins paperCss prints with
                    paddingBlock: fitOnePage ? undefined : `${marginMm}mm` }}>
                  <div ref={previewRef} className={fitOnePage ? undefined : 'doc-preview-flow'} style={{ zoom: scale }}>
                    <DocTemplate loanData={loanData} docType={activeDoc} lang={lang} docNo={docNo} userName={user?.name ?? 'System'} fillMm={fillMm} />
                  </div>
                  {/* Where each printed page of the chosen paper ends; the printer may break a little earlier to keep a row whole */}
                  {!fitOnePage && (
                    <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0"
                      style={{ top: `${marginMm}mm`, backgroundImage: `linear-gradient(to bottom, transparent calc(100% - 1px), #94a3b8 calc(100% - 1px))`, backgroundSize: `100% ${pageBodyMm}mm`, backgroundRepeat: 'repeat-y' }} />
                  )}
                </div>
              </FitToWidth>
            </div>
          </section>
        </div>
      </div>

      {party && partyEditing && (
        <NomineeGuarantorModal type={party.type} slot={party.slot} data={party.data} onSave={handleSaveParty} onClose={() => setPartyEditing(false)}
          otherShare={party.type === 'nominee' ? Number(nominees.find((n: any) => n.slot !== party.slot)?.sharePercent) || 0 : 0} />
      )}
      <EditDocFieldsModal open={editOpen} loan={loan} onClose={() => setEditOpen(false)} onSaved={() => { setEditOpen(false); load() }} />
      <VerificationModal open={visitOpen} loan={loan} onClose={() => setVisitOpen(false)} onSaved={() => { setVisitOpen(false); load() }} />
      <DocHistoryModal open={historyOpen} loanId={loanId} labelFor={labelFor} onClose={() => setHistoryOpen(false)} />
    </>
  )
}
