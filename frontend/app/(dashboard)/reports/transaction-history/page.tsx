'use client'
import { useEffect, useState } from 'react'
import { ReportView, loanLink, type Col, type Extra } from '@/components/reports/ReportView'
import { employeesApi, reportsApi } from '@/lib/apiService'

const MODE_OPTIONS = [
  { value: '', label: 'All modes' },
  ...['CASH', 'UPI', 'PAYTM', 'CHEQUE', 'DD', 'BANK_TRANSFER', 'NEFT', 'RTGS', 'IMPS'].map(m => ({ value: m, label: m.replace('_', ' ') })),
]

const BASE_COLUMNS: Col[] = [
  { header: 'Date & Time', key: 'date', type: 'datetime' },
  { header: 'Receipt No', key: 'receiptNo' },
  { header: 'Loan No', key: 'loanNo', link: loanLink },
  { header: 'Customer', key: 'customer' },
  { header: 'Mobile', key: 'mobile' },
  { header: 'EMI #', key: 'emi', type: 'num' },
  { header: 'Amount', key: 'amount', type: 'money' },
  { header: 'Mode', key: 'mode' },
  { header: 'Reference', key: 'reference' },
  { header: 'Collected By', key: 'collectedBy' },
]

const REVERSAL_COLUMNS: Col[] = [
  { header: 'Reversed On', key: 'reversedAt', type: 'datetime' },
  { header: 'Reversed By', key: 'reversedBy' },
  { header: 'Reason', key: 'reason' },
]

const toRow = (t: any) => ({
  loanId: t.loanId,
  date: t.paidDate,
  receiptNo: t.receiptNo,
  loanNo: t.loan?.loanNo,
  customer: t.loan?.customer?.name,
  mobile: t.loan?.customer?.phone,
  emi: t.emiNumber,
  amount: t.paidAmount,
  mode: t.paymentMode,
  reference: t.transactionId,
  collectedBy: t.collectedBy?.name,
  reversedAt: t.reversedAt,
  reversedBy: t.reversedByName,
  reason: t.reversalReason,
})

export default function TransactionHistoryPage() {
  const [employees, setEmployees] = useState<any[]>([])

  useEffect(() => {
    // Not every role may list staff; the filter is simply left out for them
    employeesApi.getEvery()
      .then(setEmployees)
      .catch(() => {})
  }, [])

  const extras: Extra[] = [
    { key: 'paymentMode', label: 'Mode', type: 'select', default: '', options: MODE_OPTIONS },
    { key: 'reversed', label: 'Show', type: 'select', default: '', options: [{ value: '', label: 'Payments' }, { value: 'true', label: 'Reversed payments' }] },
    ...(employees.length ? [{
      key: 'collectedBy', label: 'Collected by', type: 'select' as const, default: '',
      options: [{ value: '', label: 'Everyone' }, ...employees.map(e => ({ value: e.id, label: e.name }))],
    }] : []),
  ]

  return (
    <ReportView
      title="Transaction History"
      subtitle="All EMI payments. Switch to Reversed payments to see what was cancelled, by whom and why."
      fileName="transaction-history"
      fetcher={reportsApi.getTransactionHistory}
      dateRange={{ defaultDays: null }}
      branch
      paged
      extras={extras}
      searchPlaceholder="Search loan, customer, mobile, receipt or reference"
      noDataText="No transactions found"
      cards={d => [
        { label: 'Total transactions', value: d.totalCount, type: 'num' },
        { label: 'Total amount', value: d.totalAmount, type: 'money' },
        { label: 'Cash collections', value: d.cashAmount, type: 'money' },
        { label: 'Unique loans', value: d.uniqueLoans, type: 'num' },
      ]}
      rows={d => (d.transactions ?? []).map(toRow)}
      columns={vals => (vals.reversed === 'true' ? [...BASE_COLUMNS, ...REVERSAL_COLUMNS] : BASE_COLUMNS)}
      totals={d => ({ amount: d.totalAmount })}
    />
  )
}
