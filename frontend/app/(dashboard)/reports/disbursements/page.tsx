'use client'
import { ReportView, loanLink } from '@/components/reports/ReportView'
import { reportsApi } from '@/lib/apiService'

const MODE_OPTIONS = [
  { value: '', label: 'All modes' },
  { value: 'CASH', label: 'Cash' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'NEFT', label: 'NEFT' },
  { value: 'RTGS', label: 'RTGS' },
  { value: 'IMPS', label: 'IMPS' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CHEQUE', label: 'Cheque' },
]

const cashPaid = (d: any) => d.byMode.find((m: any) => m.mode === 'CASH')?.netPaid ?? 0

export default function DisbursementReportPage() {
  return (
    <ReportView
      title="Disbursement Report"
      subtitle="Every loan paid out in the period: how much, how it was paid, and who received it."
      fileName="disbursement-report"
      fetcher={reportsApi.getDisbursements}
      dateRange={{ defaultDays: 30 }}
      branch
      extras={[{ key: 'mode', label: 'Mode', type: 'select', default: '', options: MODE_OPTIONS }]}
      cards={d => [
        { label: 'Loans disbursed', value: d.totals.loans, type: 'num' },
        { label: 'Loan amount', value: d.totals.amount, type: 'money' },
        { label: 'Net amount paid', value: d.totals.netPaid, type: 'money' },
        { label: 'Paid in cash', value: cashPaid(d), type: 'money' },
      ]}
      rows={d => d.rows}
      columns={[
        { header: 'Date', key: 'disbursedAt', type: 'date' },
        { header: 'Loan No', key: 'loanNo', link: loanLink },
        { header: 'Customer', key: 'customer' },
        { header: 'Mobile', key: 'phone' },
        { header: 'Category', key: 'category' },
        { header: 'Loan status', key: 'status' },
        { header: 'Loan amount', key: 'amount', type: 'money' },
        { header: 'Fees deducted', key: 'fees', type: 'money' },
        { header: 'Net paid', key: 'netPaid', type: 'money' },
        { header: 'Mode', key: 'mode' },
        { header: 'Reference', key: 'reference' },
        { header: 'Receiver', key: 'receiver' },
        { header: 'Bank', key: 'bank' },
        { header: 'Account', key: 'account' },
        { header: 'IFSC', key: 'ifsc' },
        { header: 'Disbursed by', key: 'disbursedBy' },
      ]}
      totals={d => ({ amount: d.totals.amount, fees: d.totals.fees, netPaid: d.totals.netPaid })}
    />
  )
}
