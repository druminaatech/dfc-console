'use client'
import { useState, useEffect, useMemo } from 'react'
import { PageHeader } from '@/components/layout/PageHeader'
import { StandardTable } from '@/components/ui/StandardTable'
import { ExportMenu } from '@/components/ui/ExportMenu'
import { useTableExport } from '@/hooks/useTableExport'
import { format, parseISO, startOfMonth } from 'date-fns'
import { Banknote, Download, FileText, Landmark, Loader2, ReceiptText, Smartphone } from 'lucide-react'
import { emiApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'

const MODES: Record<string, { label: string; color: string; icon: React.ElementType }> = {
  CASH:          { label: 'Cash',          color: '#059669', icon: Banknote },
  UPI:           { label: 'UPI',           color: '#0284c7', icon: Smartphone },
  PAYTM:         { label: 'Paytm',         color: '#0284c7', icon: Smartphone },
  BANK_TRANSFER: { label: 'Bank Transfer', color: '#7c3aed', icon: Landmark },
  NEFT:          { label: 'NEFT',          color: '#7c3aed', icon: Landmark },
  RTGS:          { label: 'RTGS',          color: '#7c3aed', icon: Landmark },
  IMPS:          { label: 'IMPS',          color: '#7c3aed', icon: Landmark },
  CHEQUE:        { label: 'Cheque',        color: '#b45309', icon: FileText },
  DD:            { label: 'DD',            color: '#b45309', icon: FileText },
}

const fmt = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)

const dayInput = 'rounded-lg border px-3 py-2 text-sm [background:var(--card)] [border-color:var(--border)] [color:var(--text-primary)]'

const EXPORT_COLUMNS = [
  { header: 'Date', key: 'date' },
  { header: 'Receipt No', key: 'receiptNo' },
  { header: 'Customer', key: 'customerName' },
  { header: 'Loan No', key: 'loanNo' },
  { header: 'EMI', key: 'emiNumber' },
  { header: 'Amount', key: 'amount', total: true },
  { header: 'Mode', key: 'modeLabel' },
  { header: 'Reference', key: 'transactionId' },
  { header: 'Collected By', key: 'collectedByName' },
]

// Flat fields so the table search can find them
const toRow = (p: any) => ({
  ...p,
  customerName: p.emi?.loan?.customer?.name ?? '—',
  loanNo: p.emi?.loan?.loanNo ?? '—',
  emiNumber: p.emi?.emiNumber ?? '—',
  modeLabel: MODES[p.paymentMode]?.label ?? p.paymentMode,
})
const toExportRow = (r: any) => ({ ...r, date: format(parseISO(r.paidAt), 'dd MMM yyyy') })

export default function PaymentMethodsPage() {
  const [from, setFrom] = useState(() => format(startOfMonth(new Date()), 'yyyy-MM-dd'))
  const [to, setTo] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [mode, setMode] = useState('')
  const [search, setSearch] = useState('')
  const [payments, setPayments] = useState<any[]>([])
  const [summary, setSummary] = useState<Array<{ mode: string; count: number; amount: number }>>([])
  const [loading, setLoading] = useState(true)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)

  useEffect(() => {
    let stale = false
    setLoading(true)
    emiApi.listPayments({ from, to, mode })
      .then((res: any) => {
        if (stale) return
        setPayments(res?.payments ?? [])
        setSummary(res?.summary ?? [])
      })
      .catch((e: any) => { if (!stale) toast.error('Failed to load payments', e.message) })
      .finally(() => { if (!stale) setLoading(false) })
    return () => { stale = true }
  }, [from, to, mode])

  const totalAmount = summary.reduce((s, m) => s + m.amount, 0)
  const totalCount = summary.reduce((s, m) => s + m.count, 0)
  const cards = [...summary].sort((a, b) => b.amount - a.amount)

  const rows = useMemo(() => payments.map(toRow), [payments])

  // Same match as the table's search box, so the export holds what is on screen
  const matchesSearch = (r: any) => !search || Object.values(r).some(v => String(v ?? '').toLowerCase().includes(search.toLowerCase()))

  const { isExporting, handleExport } = useTableExport({
    fileName: 'payment-methods',
    title: 'Payment Methods',
    columns: EXPORT_COLUMNS,
    // The screen stops at 500 rows; "All Records" must not, or a financial export would silently lose payments
    fetchData: async () => {
      const res: any = await emiApi.listPayments({ from, to, mode, all: 'true' })
      const list: any[] = res?.payments ?? []
      const expected = (res?.summary ?? []).filter((m: any) => !mode || m.mode === mode).reduce((s: number, m: any) => s + m.count, 0)
      if (list.length < expected) toast.warning('Export is incomplete', `Exporting the latest ${list.length} of ${expected} payments. Choose a shorter date range to get them all.`)
      return list.map(toRow).filter(matchesSearch).map(toExportRow)
    },
  })

  const download = async (id: string) => {
    setDownloadingId(id)
    try {
      await emiApi.downloadReceipt(id)
    } catch (e: any) {
      toast.error('Download Failed', e.message)
    } finally { setDownloadingId(null) }
  }

  return (
    <>
      <PageHeader title="Payment Methods" subtitle="See how EMI payments were collected, by mode and date" />
      <div className="flex flex-col gap-4">

        {/* Date range */}
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm font-medium [color:var(--text-secondary)]">
            From
            <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} className={dayInput} />
          </label>
          <label className="flex items-center gap-2 text-sm font-medium [color:var(--text-secondary)]">
            To
            <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} className={dayInput} />
          </label>
          <div className="ml-auto">
            <ExportMenu isExporting={isExporting} onExport={(f, scope) => handleExport(f, rows.filter(matchesSearch).map(toExportRow), scope)} />
          </div>
        </div>

        {/* Total + per-mode cards. Clicking one filters the table. */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
          <ModeCard
            active={!mode} onClick={() => setMode('')}
            icon={ReceiptText} color="var(--accent)" label="All modes"
            amount={loading && !summary.length ? '…' : fmt(totalAmount)}
            sub={`${totalCount} ${totalCount === 1 ? 'payment' : 'payments'}`}
          />
          {cards.map(m => {
            const cfg = MODES[m.mode] ?? { label: m.mode, color: 'var(--text-secondary)', icon: ReceiptText }
            const share = totalAmount ? Math.round((m.amount / totalAmount) * 100) : 0
            return (
              <ModeCard key={m.mode}
                active={mode === m.mode} onClick={() => setMode(mode === m.mode ? '' : m.mode)}
                icon={cfg.icon} color={cfg.color} label={cfg.label}
                amount={fmt(m.amount)}
                sub={`${m.count} ${m.count === 1 ? 'payment' : 'payments'} · ${share}%`}
              />
            )
          })}
        </div>

        <StandardTable
          key={mode}
          data={rows}
          loading={loading}
          searchValue={search}
          filters={
            <input type="search" value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Search customer, loan, receipt or reference" aria-label="Search customer, loan, receipt or reference"
              className="flex-1 min-w-[200px] max-w-sm rounded-lg border px-3 py-1.5 text-sm [background:var(--card)] [border-color:var(--border)] [color:var(--text-primary)]" />
          }
          columns={[
            { key: 'paidAt', header: 'Date', accessor: r => <span className="whitespace-nowrap">{format(parseISO(r.paidAt), 'dd MMM yyyy')}</span> },
            { key: 'receiptNo', header: 'Receipt No', accessor: r => r.receiptNo ?? '—' },
            { key: 'customerName', header: 'Customer' },
            { key: 'loanNo', header: 'Loan No' },
            { key: 'emiNumber', header: 'EMI', sortable: false },
            { key: 'amount', header: 'Amount', sortable: false, accessor: r => <span className="font-bold whitespace-nowrap">{fmt(r.amount)}</span> },
            {
              key: 'modeLabel', header: 'Mode',
              accessor: r => (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap" style={{ color: MODES[r.paymentMode]?.color }}>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: MODES[r.paymentMode]?.color }} />
                  {r.modeLabel}
                </span>
              ),
            },
            { key: 'transactionId', header: 'Reference', sortable: false, accessor: r => r.transactionId ?? '—' },
            { key: 'collectedByName', header: 'Collected By', accessor: r => r.collectedByName ?? '—' },
            {
              key: 'actions', header: 'Receipt', sortable: false,
              accessor: r => (
                <button onClick={() => download(r.id)} disabled={downloadingId === r.id}
                  aria-label={`Download receipt ${r.receiptNo ?? ''}`} title="Download receipt"
                  className="rounded-lg p-1.5 transition-opacity hover:opacity-70 disabled:opacity-50 [background:var(--accent-tint)] [color:var(--accent)]">
                  {downloadingId === r.id ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                </button>
              ),
            },
          ]}
        />
      </div>
    </>
  )
}

function ModeCard({ active, onClick, icon: Icon, color, label, amount, sub }: {
  active: boolean; onClick: () => void; icon: React.ElementType; color: string; label: string; amount: string; sub: string
}) {
  return (
    <button onClick={onClick} aria-pressed={active}
      className="text-left rounded-2xl border p-4 transition-shadow hover:shadow-md [background:var(--card)]"
      style={{ borderColor: active ? 'var(--accent)' : 'var(--border)', boxShadow: active ? '0 0 0 1px var(--accent)' : undefined }}>
      <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide truncate [color:var(--text-secondary)]">
        <Icon size={14} style={{ color }} className="shrink-0" /> {label}
      </span>
      <span className="block text-xl md:text-[22px] font-bold tabular-nums mt-2 truncate [color:var(--text-primary)]">{amount}</span>
      <span className="block text-xs mt-0.5 [color:var(--text-secondary)]">{sub}</span>
    </button>
  )
}
