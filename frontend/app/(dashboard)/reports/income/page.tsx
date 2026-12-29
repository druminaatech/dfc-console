'use client'
import { ReportView } from '@/components/reports/ReportView'
import { reportsApi } from '@/lib/apiService'

export default function IncomeReportPage() {
  return (
    <ReportView
      title="Income Report"
      subtitle="Interest, fees and processing fees actually earned. Each payment covers fees first, then interest, then principal. Extra charges are shown but not counted in total income."
      fileName="income-report"
      fetcher={reportsApi.getIncome}
      dateRange={{ defaultDays: 180, monthStart: true }}
      branch
      extras={[{ key: 'groupBy', label: 'Group by', type: 'select', default: 'month', options: [{ value: 'month', label: 'Month' }, { value: 'day', label: 'Day' }] }]}
      cards={d => [
        { label: 'Total income', value: d.totals.totalIncome, type: 'money' },
        { label: 'Interest earned', value: d.totals.interest, type: 'money' },
        { label: 'Late, penalty & foreclosure fees', value: d.totals.lateFees, type: 'money' },
        { label: 'Processing fees', value: d.totals.processingFee, type: 'money' },
      ]}
      rows={d => d.rows}
      columns={[
        { header: 'Period', key: 'period' },
        { header: 'Interest', key: 'interest', type: 'money' },
        { header: 'Late, penalty & foreclosure fees', key: 'lateFees', type: 'money' },
        { header: 'Processing fee', key: 'processingFee', type: 'money' },
        { header: 'Total income', key: 'totalIncome', type: 'money' },
        { header: 'Extra charges', key: 'extraCharges', type: 'money' },
        { header: 'Principal recovered', key: 'principalRecovered', type: 'money' },
      ]}
      totals={d => d.totals}
    />
  )
}
