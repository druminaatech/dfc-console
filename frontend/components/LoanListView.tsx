'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Trash2, Banknote, Send, Clock, CheckCircle, FileText, Undo2, Ban, XCircle, Landmark, PackageCheck, CalendarClock } from 'lucide-react'
import { useAuthStore } from '@/store/authStore'
import { StandardTable } from '@/components/ui/StandardTable'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { RowActions } from '@/components/ui/RowActions'
import { Select } from '@/components/ui/Select'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { DataTableToolbar } from '@/components/ui/DataTableToolbar'
import { useTableFilters } from '@/hooks/useTableFilters'
import { useTableExport } from '@/hooks/useTableExport'
import { loansApi, branchesApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'
import { useStore, type Branch } from '@/store/appStore'
import { disbursementDefaults, disbursementErrors, firstEmiWarning, needsBankDetails, referenceLabel, type DisbursementForm } from '@/lib/disbursement'
import { format } from 'date-fns'

interface LoanListProps {
  title: string
  subtitle?: string
  statusFilter?: string   // pre-filter this page to a specific status
}

const DISBURSE_MODES = [
  { value: 'CASH', label: 'Cash' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'NEFT', label: 'NEFT' },
  { value: 'RTGS', label: 'RTGS' },
  { value: 'IMPS', label: 'IMPS' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CHEQUE', label: 'Cheque' },
]

// Cleared funds only, matching the API: a cheque or DD can bounce after the loan has closed
const FORECLOSURE_MODES = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'NEFT', label: 'NEFT' },
  { value: 'RTGS', label: 'RTGS' },
  { value: 'IMPS', label: 'IMPS' },
]

export function LoanListView({ title, subtitle, statusFilter }: LoanListProps) {
  const router = useRouter()
  const [loans, setLoans] = useState<any[]>([])
  const [branches, setBranches] = useState<Branch[]>([])
  const [loading, setLoading] = useState(true)

  // simple confirm modal (approve / submit / disbursement-pending / delete)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [confirmAction, setConfirmAction] = useState<'submit' | 'approve' | 'disbursement-pending' | 'delete' | null>(null)
  const [acting, setActing] = useState(false)
  const actingRef = useRef(false) // blocks a second click/retry before the first request settles
  const { hasPermission, hasRole } = useAuthStore()
  const canUpdate = hasPermission('loan.update')
  const canApprove = hasPermission('loan.approve')
  const canDisburse = hasPermission('loan.disburse')
  const canViewEmi = hasPermission('emi.view')
  const canDelete = hasRole('SUPER_ADMIN', 'ADMIN', 'BRANCH_MANAGER', 'MANAGER')
  const canRequestWriteOff = canDelete
  const canDecideWriteOff = hasRole('SUPER_ADMIN', 'ADMIN')
  const userId = useAuthStore(s => s.user?.id)

  const [writeOff, setWriteOff] = useState<{ loan: any; kind: 'request' | 'approve' | 'reject' } | null>(null)
  const [writeOffReason, setWriteOffReason] = useState('')

  const [forecloseLoan, setForecloseLoan] = useState<any | null>(null)
  const [quote, setQuote] = useState<any | null>(null)
  const [forecloseForm, setForecloseForm] = useState({ paymentMode: 'CASH', transactionId: '', remarks: '' })

  const [releaseLoan, setReleaseLoan] = useState<any | null>(null)
  const [releaseForm, setReleaseForm] = useState({ releasedTo: '', note: '' })

  // "Request changes" modal
  const [changesId, setChangesId] = useState<string | null>(null)
  const [changesReason, setChangesReason] = useState('')

  // disburse modal with receiver fields
  const [disburseId, setDisburseId] = useState<string | null>(null)
  const [disburseData, setDisburseData] = useState<DisbursementForm>(disbursementDefaults(null, ''))
  const [disburseErrors, setDisburseErrors] = useState<Partial<Record<keyof DisbursementForm, string>>>({})
  const setDisburseField = (key: keyof DisbursementForm, value: string) => {
    setDisburseData(d => ({ ...d, [key]: value }))
    setDisburseErrors(e => ({ ...e, [key]: undefined }))
  }

  const {
    searchValue, debouncedSearch, filters,
    handleSearchChange, handleFilterChange, clearFilters, activeFilterCount,
  } = useTableFilters({ status: '', branchId: '' })

  const { setLoans: setStoreLoans } = useStore()

  const fetchSeq = useRef(0) // a slower, older search must not overwrite the newest one
  const fetchLoans = useCallback(async () => {
    const seq = ++fetchSeq.current
    try {
      setLoading(true)
      const [data, bRes] = await Promise.all([
        loansApi.getEvery({ search: debouncedSearch, ...filters, status: statusFilter || filters.status || undefined }),
        branchesApi.getAll(),
      ])
      if (seq !== fetchSeq.current) return
      const loanList = data
      setLoans(loanList)
      setBranches(bRes?.branches ?? bRes ?? [])
      // Sync global store so other pages reflect deletions/updates
      if (!statusFilter && !debouncedSearch && !filters.status && !filters.branchId) {
        setStoreLoans(loanList)
      }
    } catch {
      if (seq === fetchSeq.current) toast.error('Failed to load loans')
    } finally {
      if (seq === fetchSeq.current) setLoading(false)
    }
  }, [debouncedSearch, filters, statusFilter, setStoreLoans])

  useEffect(() => { fetchLoans() }, [fetchLoans])

  const formatINR = (n: number) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)

  // Paise shown: this is the exact amount staff collect
  const formatMoney = (n: number) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n ?? 0)

  const openConfirm = (id: string, action: typeof confirmAction) => {
    setConfirmId(id); setConfirmAction(action)
  }

  const executeConfirm = async () => {
    if (!confirmId || !confirmAction || actingRef.current) return
    actingRef.current = true
    setActing(true)
    try {
      if (confirmAction === 'submit') {
        await loansApi.submit(confirmId)
        toast.success('Loan submitted for approval')
      } else if (confirmAction === 'approve') {
        await loansApi.approve(confirmId)
        toast.success('Loan approved')
      } else if (confirmAction === 'disbursement-pending') {
        await loansApi.markDisbursementPending(confirmId)
        toast.success('Loan marked for disbursement')
      } else {
        await loansApi.delete(confirmId)
        toast.success('Loan deleted')
      }
      await fetchLoans()
    } catch (e: any) {
      toast.error(e.message || 'Action failed')
    } finally {
      actingRef.current = false
      setActing(false); setConfirmId(null); setConfirmAction(null)
    }
  }

  const executeRequestChanges = async () => {
    if (!changesId || actingRef.current) return
    if (changesReason.trim().length < 5) { toast.error('Please write what needs to change (at least 5 characters)'); return }
    actingRef.current = true
    setActing(true)
    try {
      await loansApi.requestChanges(changesId, changesReason.trim())
      toast.success('Sent back to staff for changes')
      await fetchLoans()
      setChangesId(null); setChangesReason('')
    } catch (e: any) {
      toast.error(e.message || 'Action failed')
    } finally {
      actingRef.current = false
      setActing(false)
    }
  }

  const openWriteOff = (loan: any, kind: 'request' | 'approve' | 'reject') => {
    setWriteOffReason(''); setWriteOff({ loan, kind })
  }

  const executeWriteOff = async () => {
    if (!writeOff || actingRef.current) return
    const { loan, kind } = writeOff
    const reason = writeOffReason.trim()
    if (kind !== 'approve' && reason.length < 5) { toast.error('Please write a reason (at least 5 characters)'); return }
    actingRef.current = true
    setActing(true)
    try {
      if (kind === 'request') await loansApi.requestWriteOff(loan.id, reason)
      else if (kind === 'approve') await loansApi.approveWriteOff(loan.id)
      else await loansApi.rejectWriteOff(loan.id, reason)
      toast.success(kind === 'request' ? 'Write-off sent for approval' : kind === 'approve' ? 'Loan written off' : 'Write-off request rejected')
      setWriteOff(null)
      await fetchLoans()
    } catch (e: any) {
      toast.error(e.message || 'Action failed')
    } finally {
      actingRef.current = false
      setActing(false)
    }
  }

  const loadQuote = async (loanId: string) => {
    setQuote(null)
    try {
      setQuote(await loansApi.foreclosureQuote(loanId))
    } catch (e: any) {
      toast.error(e.message || 'Could not work out the amount')
      setForecloseLoan(null)
    }
  }

  const openForeclose = (loan: any) => {
    setForecloseForm({ paymentMode: 'CASH', transactionId: '', remarks: '' })
    setForecloseLoan(loan)
    loadQuote(loan.id)
  }

  const executeForeclose = async () => {
    if (!forecloseLoan || !quote || actingRef.current) return
    if (forecloseForm.paymentMode !== 'CASH' && !forecloseForm.transactionId.trim()) {
      toast.error('Enter the transaction ID'); return
    }
    actingRef.current = true
    setActing(true)
    try {
      await loansApi.foreclose(forecloseLoan.id, {
        paymentMode: forecloseForm.paymentMode,
        expectedTotal: quote.total,
        transactionId: forecloseForm.transactionId.trim() || undefined,
        remarks: forecloseForm.remarks.trim() || undefined,
      })
      toast.success('Loan foreclosed and closed')
      setForecloseLoan(null)
      await fetchLoans()
    } catch (e: any) {
      toast.error(e.message || 'Foreclosure failed')
      // The amount or the loan may have changed since the quote: show the current figure before anyone tries again
      await loadQuote(forecloseLoan.id)
    } finally {
      actingRef.current = false
      setActing(false)
    }
  }

  const openRelease = (loan: any) => {
    setReleaseForm({ releasedTo: loan.customer?.name ?? '', note: '' })
    setReleaseLoan(loan)
  }

  const executeRelease = async () => {
    if (!releaseLoan || actingRef.current) return
    if (releaseForm.releasedTo.trim().length < 2) { toast.error('Enter who received the collateral'); return }
    actingRef.current = true
    setActing(true)
    try {
      await loansApi.releaseCollateral(releaseLoan.id, {
        releasedTo: releaseForm.releasedTo.trim(),
        note: releaseForm.note.trim() || undefined,
      })
      toast.success('Collateral released')
      setReleaseLoan(null)
      await fetchLoans()
    } catch (e: any) {
      toast.error(e.message || 'Could not release collateral')
    } finally {
      actingRef.current = false
      setActing(false)
    }
  }

  const executeDisburse = async () => {
    if (!disburseId || actingRef.current) return
    const errors = disbursementErrors(disburseData, format(new Date(), 'yyyy-MM-dd'))
    setDisburseErrors(errors)
    if (Object.keys(errors).length) { toast.error('Please fill in the highlighted fields'); return }
    const withBank = needsBankDetails(disburseData.mode)
    actingRef.current = true
    setActing(true)
    try {
      await loansApi.disburse(disburseId, {
        mode: disburseData.mode,
        receiverName: disburseData.receiverName.trim(),
        ...(withBank && {
          receiverBank: disburseData.receiverBank.trim(),
          receiverAccount: disburseData.receiverAccount.trim(),
          receiverIfsc: disburseData.receiverIfsc.trim().toUpperCase(),
          disbursementRef: disburseData.disbursementRef.trim(),
        }),
        disbursedAt: new Date(disburseData.disbursedAt).toISOString(),
      })
      toast.success('Loan disbursed successfully')
      setDisburseId(null)
      await fetchLoans()
    } catch (e: any) {
      // The form stays open so nothing typed is lost
      toast.error(e.message || 'Disbursement failed')
    } finally {
      actingRef.current = false
      setActing(false)
    }
  }

  const enriched = loans.map(l => ({
    ...l,
    customerName: l.customer?.name ?? l.customerName ?? '—',
    employeeName: l.employeeName ?? l.customer?.employee?.name ?? l.employee?.name ?? '—',
    amountFmt: formatINR(l.amount ?? 0),
    dateFmt: l.createdAt ? format(new Date(l.createdAt), 'dd/MM/yyyy') : '—',
  }))

  const { isExporting, handleExport } = useTableExport({
    fileName: `loan-list-${format(new Date(), 'yyyy-MM-dd')}`,
    title,
    columns: [
      { header: 'Loan ID', key: 'loanNo' },
      { header: 'Customer', key: 'customerName' },
      { header: 'Employee', key: 'employeeName' },
      { header: 'Amount', key: 'amountFmt' },
      { header: 'Rate %', key: 'interestRate' },
      { header: 'Status', key: 'status' },
      { header: 'Date', key: 'dateFmt' },
    ],
    fetchData: async () => {
      // Same status as the page shows (Pending Approval, Approved, Disbursed…), not every loan
      const data = await loansApi.getEvery({ search: debouncedSearch, ...filters, status: statusFilter || filters.status || undefined })
      return data.map((l: any) => ({
        ...l,
        customerName: l.customer?.name ?? '—',
        amountFmt: formatINR(l.amount ?? 0),
        dateFmt: l.createdAt ? format(new Date(l.createdAt), 'dd/MM/yyyy') : '—',
      }))
    },
  })

  const openDisburse = (loan: any) => {
    setDisburseData(disbursementDefaults(loan, format(new Date(), 'yyyy-MM-dd')))
    setDisburseErrors({})
    setDisburseId(loan.id)
  }
  const disburseWarning = firstEmiWarning(loans.find(l => l.id === disburseId)?.emiStartDate, disburseData.disbursedAt)
  const disburseNeedsBank = needsBankDetails(disburseData.mode)
  return (
    <div className="rounded-2xl border p-3 sm:p-4 lg:p-6 [background:var(--card)] [border-color:var(--border)]" >
      <DataTableToolbar
        searchValue={searchValue}
        onSearchChange={handleSearchChange}
        activeFilterCount={activeFilterCount}
        onClearFilters={clearFilters}
        onRefresh={fetchLoans}
        isRefreshing={loading}
        onExport={(fmt, scope) => handleExport(fmt, enriched, scope)}
        isExporting={isExporting}
        filterContent={
          <div className="space-y-4">
            <Select
              label="Branch"
              value={filters.branchId || ''}
              onChange={e => handleFilterChange('branchId', e.target.value)}
              options={[{ label: 'All Branches', value: '' }, ...branches.map(b => ({ label: b.name, value: b.id }))]}
            />
            {!statusFilter && (
              <Select
                label="Status"
                value={filters.status || ''}
                onChange={e => handleFilterChange('status', e.target.value)}
                options={[
                  { label: 'All', value: '' },
                  { label: 'Draft', value: 'DRAFT' },
                  { label: 'New', value: 'NEW' },
                  { label: 'Pending Approval', value: 'PENDING_APPROVAL' },
                  { label: 'Changes Requested', value: 'CHANGES_REQUESTED' },
                  { label: 'Approved', value: 'APPROVED' },
                  { label: 'Disbursement Pending', value: 'DISBURSEMENT_PENDING' },
                  { label: 'Disbursed', value: 'DISBURSED' },
                  { label: 'Active', value: 'ACTIVE' },
                  { label: 'Overdue', value: 'OVERDUE' },
                  { label: 'Completed', value: 'COMPLETED' },
                  { label: 'Written Off', value: 'WRITTEN_OFF' },
                  { label: 'Rejected', value: 'REJECTED' },
                  { label: 'Cancelled', value: 'CANCELLED' },
                ]}
              />
            )}
          </div>
        }
      />

      <StandardTable
        hideToolbar
        data={enriched}
        loading={loading}
        searchPlaceholder="Search loans..."
        columns={[
          {
            key: 'loanNo', header: 'Loan ID',
            accessor: (row) => (
              <span title={(row as any).loanNo} className="font-mono text-xs">
                {((row as any).loanNo ?? '—').split('-').pop()}
              </span>
            ),
          },
          { key: 'customerName', header: 'Customer' },
          { key: 'employeeName', header: 'Employee' },
          { key: 'amountFmt', header: 'Amount' },
          { key: 'interestRate', header: 'Rate %' },
          { key: 'tenure', header: 'Tenure' },
          {
            key: 'status', header: 'Status', sortable: false,
            accessor: (row) => {
              const r = row as any
              return (
                <div className="flex flex-col gap-1 items-start">
                  <Badge status={r.status} />
                  {r.status === 'CHANGES_REQUESTED' && r.changesRequestedReason && (
                    <span className="text-xs max-w-[220px] [color:var(--text-secondary)]" title={r.changesRequestedReason}>
                      Reviewer: {r.changesRequestedReason}
                    </span>
                  )}
                  {r.writeOffRequestedAt && ['DISBURSED', 'ACTIVE', 'OVERDUE'].includes(r.status) && (
                    <span className="text-xs max-w-[220px] [color:var(--text-secondary)]" title={r.writeOffReason}>
                      Write-off requested: {r.writeOffReason}
                    </span>
                  )}
                </div>
              )
            },
          },
          { key: 'dateFmt', header: 'Date' },
          {
            key: 'actions', header: 'Actions', sortable: false,
            accessor: (row) => {
              const loan = row as any
              const s = (loan.status ?? '').toUpperCase()
              const editable = ['DRAFT', 'NEW', 'CHANGES_REQUESTED', 'APPROVED']
              const running = ['DISBURSED', 'ACTIVE', 'OVERDUE'].includes(s)
              const writeOffPending = running && !!loan.writeOffRequestedAt
              return (
                <RowActions
                  viewTitle="View customer, loan details and documents"
                  onView={() => router.push(`/customers/${loan.customerId}/details`)}
                  editTitle={s === 'APPROVED' ? 'Edit (sends the loan back for re-review)' : s === 'CHANGES_REQUESTED' ? 'Edit requested changes' : 'Resume draft'}
                  onEdit={canUpdate && editable.includes(s) ? () => router.push(`/loans/add?loanId=${loan.id}`) : undefined}
                  editDisabledReason={canUpdate && !editable.includes(s) ? 'Loans in this status cannot be edited' : undefined}
                  items={[
                    { label: s === 'CHANGES_REQUESTED' ? 'Resubmit for approval' : 'Submit for approval', icon: <Send size={14} />,
                      hidden: !(canUpdate && (s === 'DRAFT' || s === 'NEW' || s === 'CHANGES_REQUESTED')), onClick: () => openConfirm(loan.id, 'submit') },
                    { label: 'Approve loan', icon: <CheckCircle size={14} />,
                      hidden: !(canApprove && s === 'PENDING_APPROVAL'), onClick: () => openConfirm(loan.id, 'approve') },
                    { label: 'Request changes', icon: <Undo2 size={14} />,
                      hidden: !(canApprove && (s === 'PENDING_APPROVAL' || s === 'APPROVED')), onClick: () => { setChangesReason(''); setChangesId(loan.id) } },
                    { label: 'Mark disbursement pending', icon: <Clock size={14} />,
                      hidden: !(canApprove && s === 'APPROVED'), onClick: () => openConfirm(loan.id, 'disbursement-pending') },
                    { label: 'Disburse loan', icon: <Banknote size={14} />,
                      hidden: !(canDisburse && (s === 'APPROVED' || s === 'DISBURSEMENT_PENDING')), onClick: () => openDisburse(loan) },
                    { label: 'Foreclose loan', icon: <Landmark size={14} />,
                      hidden: !(canDelete && running), onClick: () => openForeclose(loan) },
                    { label: 'Release collateral', icon: <PackageCheck size={14} />,
                      hidden: !(canUpdate && (s === 'COMPLETED' || s === 'CLOSED') && loan.securityType && !loan.collateralReleasedAt),
                      onClick: () => openRelease(loan) },
                    { label: 'Request write-off', icon: <Ban size={14} />, danger: true,
                      hidden: !(canRequestWriteOff && running && !loan.writeOffRequestedAt), onClick: () => openWriteOff(loan, 'request') },
                    { label: 'Approve write-off', icon: <CheckCircle size={14} />, danger: true,
                      hidden: !(canDecideWriteOff && writeOffPending && loan.writeOffRequestedBy !== userId), onClick: () => openWriteOff(loan, 'approve') },
                    { label: 'Reject write-off', icon: <XCircle size={14} />,
                      hidden: !(canDecideWriteOff && writeOffPending), onClick: () => openWriteOff(loan, 'reject') },
                    // Same statuses the Collection page's loan search accepts: every loan that has EMIs
                    { label: 'EMI schedule', icon: <CalendarClock size={14} />,
                      hidden: !(canViewEmi && ['DISBURSED', 'ACTIVE', 'OVERDUE', 'WRITTEN_OFF', 'COMPLETED', 'CLOSED'].includes(s)),
                      onClick: () => router.push(`/emi/collection?loan=${loan.id}`) },
                    { label: 'Documents', icon: <FileText size={14} />, onClick: () => router.push(`/loans/documents?loanId=${loan.id}`) },
                    { label: 'Delete', icon: <Trash2 size={14} />, danger: true,
                      hidden: !(canDelete && (s === 'DRAFT' || s === 'NEW' || s === 'CHANGES_REQUESTED')), onClick: () => openConfirm(loan.id, 'delete') },
                  ]}
                />
              )
            },
          },
        ]}
      />

      {/* Simple confirm modal */}
      <Modal open={!!confirmId} onClose={() => { setConfirmId(null); setConfirmAction(null) }} title="Confirm Action" size="sm">
        <p className="text-sm mb-4 [color:var(--text-secondary)]" >
          {confirmAction === 'delete' ? 'Delete this loan? This cannot be undone.'
            : confirmAction === 'submit' ? 'Submit this loan for approval?'
              : confirmAction === 'approve' ? 'Approve this loan application?'
                : 'Mark this loan as Disbursement Pending?'}
        </p>
        <div className="flex gap-2 justify-end">
          <Button variant="outline" size="sm" onClick={() => { setConfirmId(null); setConfirmAction(null) }}>Cancel</Button>
          <Button size="sm" disabled={acting} loading={acting}
            variant={confirmAction === 'delete' ? 'danger' : confirmAction === 'approve' ? 'success' : 'primary'}
            onClick={executeConfirm}>
            {confirmAction === 'delete' ? 'Delete'
              : confirmAction === 'submit' ? 'Submit'
                : confirmAction === 'approve' ? 'Approve'
                  : 'Confirm'}
          </Button>
        </div>
      </Modal>

      {/* Request changes: the reason is shown to staff on the loan */}
      <Modal open={!!changesId} onClose={() => setChangesId(null)} title="Request changes" size="sm">
        <label className="text-xs font-semibold [color:var(--text-secondary)]" htmlFor="changes-reason">What needs to change?</label>
        <textarea id="changes-reason" rows={4} maxLength={500} autoFocus value={changesReason}
          onChange={e => setChangesReason(e.target.value)}
          placeholder="e.g. Gold weight does not match the appraisal slip"
          className="mt-1 w-full px-3 py-2 text-sm rounded-xl outline-none resize-none bg-[var(--form-field)] text-[var(--text-primary)] border-[1.5px] border-[var(--border)] focus:border-[var(--accent)]" />
        <p className="text-xs mt-1 [color:var(--text-muted)]">Staff will see this, fix the loan and send it back for review.</p>
        <div className="flex gap-2 justify-end mt-4">
          <Button variant="outline" size="sm" onClick={() => setChangesId(null)}>Cancel</Button>
          <Button size="sm" disabled={acting} loading={acting} onClick={executeRequestChanges}>Send back</Button>
        </div>
      </Modal>

      {/* Foreclosure: the server recalculates and refuses if the amount has changed since this quote */}
      <Modal open={!!forecloseLoan} onClose={() => setForecloseLoan(null)} title={`Foreclose loan ${forecloseLoan?.loanNo ?? ''}`} size="md">
        {!quote ? (
          <p role="status" className="text-sm [color:var(--text-secondary)]">Working out the amount…</p>
        ) : (
          <div className="space-y-4">
            <dl className="text-sm space-y-1.5 [color:var(--text-secondary)]">
              <div className="flex justify-between"><dt>Unpaid principal</dt><dd>{formatMoney(quote.principal)}</dd></div>
              <div className="flex justify-between"><dt>Interest already due</dt><dd>{formatMoney(quote.interest)}</dd></div>
              <div className="flex justify-between"><dt>Late fees</dt><dd>{formatMoney(quote.fees)}</dd></div>
              <div className="flex justify-between"><dt>Foreclosure charge</dt><dd>{formatMoney(quote.charge)}</dd></div>
              <div className="flex justify-between pt-2 font-bold [border-top:1px_solid_var(--border)] [color:var(--text-primary)]"><dt>Total to collect</dt><dd>{formatMoney(quote.total)}</dd></div>
            </dl>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select label="Payment Mode" required value={forecloseForm.paymentMode}
                onChange={e => setForecloseForm(f => ({ ...f, paymentMode: e.target.value }))} options={FORECLOSURE_MODES} />
              {forecloseForm.paymentMode !== 'CASH' && (
                <Input label="Transaction / UTR ID" required value={forecloseForm.transactionId}
                  onChange={e => setForecloseForm(f => ({ ...f, transactionId: e.target.value }))} />
              )}
            </div>
            <Input label="Remarks (optional)" value={forecloseForm.remarks}
              onChange={e => setForecloseForm(f => ({ ...f, remarks: e.target.value }))} />
            <p className="text-xs [color:var(--text-muted)]">This closes the loan and cannot be reversed. Cheque and DD are not accepted, because they can bounce after closure.</p>
          </div>
        )}
        <div className="flex gap-2 justify-end mt-4">
          <Button variant="outline" size="sm" onClick={() => setForecloseLoan(null)}>Cancel</Button>
          <Button size="sm" disabled={acting || !quote} loading={acting} onClick={executeForeclose}>
            {quote ? `Collect ${formatMoney(quote.total)} and close` : 'Collect and close'}
          </Button>
        </div>
      </Modal>

      {/* Collateral release: records who took the gold or vehicle back */}
      <Modal open={!!releaseLoan} onClose={() => setReleaseLoan(null)} title={`Release collateral: ${releaseLoan?.loanNo ?? ''}`} size="sm">
        <div className="space-y-4">
          <p className="text-sm [color:var(--text-secondary)]">
            {releaseLoan?.securityType}{releaseLoan?.securityDesc ? `: ${releaseLoan.securityDesc}` : ''}
          </p>
          <Input label="Given back to" required value={releaseForm.releasedTo}
            onChange={e => setReleaseForm(f => ({ ...f, releasedTo: e.target.value }))} />
          <Input label="Note (optional)" value={releaseForm.note}
            onChange={e => setReleaseForm(f => ({ ...f, note: e.target.value }))} />
          <p className="text-xs [color:var(--text-muted)]">After this, payments on this loan can no longer be reversed.</p>
        </div>
        <div className="flex gap-2 justify-end mt-4">
          <Button variant="outline" size="sm" onClick={() => setReleaseLoan(null)}>Cancel</Button>
          <Button size="sm" disabled={acting} loading={acting} onClick={executeRelease}>Release</Button>
        </div>
      </Modal>

      {/* Write-off: request, then a different person approves or rejects */}
      <Modal open={!!writeOff} onClose={() => setWriteOff(null)} size="sm"
        title={writeOff?.kind === 'request' ? 'Request write-off' : writeOff?.kind === 'approve' ? 'Approve write-off' : 'Reject write-off'}>
        {writeOff?.kind === 'approve' ? (
          <div className="text-sm space-y-2 [color:var(--text-secondary)]">
            <p>Write off loan <strong>{writeOff.loan.loanNo}</strong> for <strong>{writeOff.loan.customerName}</strong>?</p>
            <p>Unpaid principal when requested: <strong>{formatINR(writeOff.loan.writeOffAmount ?? 0)}</strong></p>
            <p>Reason: {writeOff.loan.writeOffReason}</p>
            <p>This cannot be undone. Money recovered later can still be collected.</p>
          </div>
        ) : (
          <>
            <label className="text-xs font-semibold [color:var(--text-secondary)]" htmlFor="write-off-reason">
              {writeOff?.kind === 'request' ? 'Why should this loan be written off?' : 'Why is this request rejected?'}
            </label>
            <textarea id="write-off-reason" rows={4} maxLength={500} autoFocus value={writeOffReason}
              onChange={e => setWriteOffReason(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-sm rounded-xl outline-none resize-none bg-[var(--form-field)] text-[var(--text-primary)] border-[1.5px] border-[var(--border)] focus:border-[var(--accent)]" />
            {writeOff?.kind === 'request' && (
              <p className="text-xs mt-1 [color:var(--text-muted)]">The loan must be at least 90 days overdue, and a different admin must approve.</p>
            )}
          </>
        )}
        <div className="flex gap-2 justify-end mt-4">
          <Button variant="outline" size="sm" onClick={() => setWriteOff(null)}>Cancel</Button>
          <Button size="sm" disabled={acting} loading={acting} variant={writeOff?.kind === 'reject' ? 'primary' : 'danger'} onClick={executeWriteOff}>
            {writeOff?.kind === 'request' ? 'Send for approval' : writeOff?.kind === 'approve' ? 'Write off' : 'Reject request'}
          </Button>
        </div>
      </Modal>

      {/* Disburse modal with receiver details */}
      <Modal open={!!disburseId} onClose={() => setDisburseId(null)} title="Disburse Loan" size="md">
        <div className="space-y-4">
          <div className="p-3 rounded-lg text-sm [background:var(--accent-tint)] [color:var(--accent)]" >
            {disburseNeedsBank
              ? 'All fields are required.'
              : 'All fields are required. Cash needs no bank details.'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Disbursement Mode"
              required
              value={disburseData.mode}
              onChange={e => setDisburseField('mode', e.target.value)}
              options={DISBURSE_MODES}
            />
            <Input
              label="Disbursement Date"
              type="date"
              required
              max={format(new Date(), 'yyyy-MM-dd')}
              value={disburseData.disbursedAt}
              error={disburseErrors.disbursedAt}
              onChange={e => setDisburseField('disbursedAt', e.target.value)}
            />
            <Input
              label="Receiver Name"
              required
              value={disburseData.receiverName}
              error={disburseErrors.receiverName}
              onChange={e => setDisburseField('receiverName', e.target.value)}
              placeholder="Who receives the money"
            />
            {disburseNeedsBank && (
              <>
                <Input
                  label="Receiver Bank"
                  required
                  value={disburseData.receiverBank}
                  error={disburseErrors.receiverBank}
                  onChange={e => setDisburseField('receiverBank', e.target.value)}
                  placeholder="Bank name"
                />
                <Input
                  label="Account Number"
                  required
                  autoComplete="off"
                  value={disburseData.receiverAccount}
                  error={disburseErrors.receiverAccount}
                  onChange={e => setDisburseField('receiverAccount', e.target.value)}
                  placeholder="Account number"
                />
                <Input
                  label="IFSC Code"
                  required
                  autoComplete="off"
                  value={disburseData.receiverIfsc}
                  error={disburseErrors.receiverIfsc}
                  onChange={e => setDisburseField('receiverIfsc', e.target.value.toUpperCase())}
                  placeholder="e.g. SBIN0001234"
                />
                <Input
                  label={referenceLabel(disburseData.mode)}
                  required
                  autoComplete="off"
                  value={disburseData.disbursementRef}
                  error={disburseErrors.disbursementRef}
                  onChange={e => setDisburseField('disbursementRef', e.target.value)}
                />
              </>
            )}
          </div>
          {disburseWarning && (
            <p role="alert" className="text-sm p-3 rounded-lg [background:rgba(234,88,12,0.1)] [color:#9a3412]">{disburseWarning}</p>
          )}
        </div>
        <div className="flex gap-2 justify-end mt-6">
          <Button variant="outline" size="sm" onClick={() => setDisburseId(null)}>Cancel</Button>
          <Button size="sm" variant="success" disabled={acting} loading={acting} onClick={executeDisburse}>
            <Banknote size={14} /> Disburse Now
          </Button>
        </div>
      </Modal>
    </div>
  )
}
