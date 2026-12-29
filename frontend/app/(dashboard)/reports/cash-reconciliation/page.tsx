'use client'
import { ReportView } from '@/components/reports/ReportView'
import { reportsApi } from '@/lib/apiService'

export default function CashReconciliationPage() {
  return (
    <ReportView
      title="Cash Reconciliation"
      subtitle="What each collector should hand over for a day: cash separate from UPI and bank."
      fileName="cash-reconciliation"
      fetcher={reportsApi.getCashReconciliation}
      singleDate
      branch
      cards={d => [
        { label: 'Total collected', value: d.total, type: 'money' },
        { label: 'Cash to hand over', value: d.cashInHand, type: 'money' },
        { label: 'UPI / bank', value: d.total - d.cashInHand - d.chequeTotal, type: 'money' },
        { label: 'Cheque / DD (may not have cleared)', value: d.chequeTotal, type: 'money' },
        { label: 'Collectors', value: d.collectors.length, type: 'num' },
        { label: `Reversed this day (${d.reversed.count})`, value: d.reversed.amount, type: 'money' },
      ]}
      rows={d => d.collectors}
      columns={[
        { header: 'Collector', key: 'name' },
        { header: 'Payments', key: 'count', type: 'num' },
        { header: 'Cash', key: 'cash', type: 'money' },
        { header: 'Cheque / DD', key: 'cheque', type: 'money' },
        { header: 'UPI / bank', key: 'digital', type: 'money' },
        { header: 'Total', key: 'total', type: 'money' },
      ]}
      totals={d => ({ count: d.collectors.reduce((s: number, c: any) => s + c.count, 0), cash: d.cashInHand, cheque: d.chequeTotal, digital: d.total - d.cashInHand - d.chequeTotal, total: d.total })}
    />
  )
}
