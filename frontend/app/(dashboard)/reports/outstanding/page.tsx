'use client'
import { ReportView, loanLink } from '@/components/reports/ReportView'
import { reportsApi } from '@/lib/apiService'

const countOf = (d: any, label: string) => (d.accounts ?? []).filter((a: any) => a.class === label).length

export default function OutstandingDuesPage() {
  return (
    <ReportView
      title="Outstanding Dues"
      subtitle="Running loans with EMIs past their due date, most late first. EMIs due today and written-off loans are not counted."
      fileName="outstanding-dues"
      fetcher={reportsApi.getOutstanding}
      branch
      noDataText="No overdue accounts"
      cards={d => [
        { label: 'Overdue accounts', value: d.accounts.length, type: 'num' },
        { label: 'Overdue EMIs', value: d.totalOverdueEmis, type: 'num' },
        { label: 'Overdue amount', value: d.totalOverdueAmount, type: 'money' },
        { label: 'NPA (over 90 days)', value: countOf(d, 'NPA'), type: 'num' },
        { label: 'Substandard (61-90 days)', value: countOf(d, 'Substandard'), type: 'num' },
        { label: 'Watch (31-60 days)', value: countOf(d, 'Watch'), type: 'num' },
        { label: 'Early (up to 30 days)', value: countOf(d, 'Early'), type: 'num' },
      ]}
      rows={d => d.accounts.map((a: any) => ({
        loanId: a.loanId,
        customer: a.customer?.name,
        mobile: a.customer?.phone,
        loanNo: a.loan?.loanNo,
        emis: a.emisCount,
        amount: a.totalOverdue,
        oldestDue: a.emis?.[0]?.dueDate,
        days: a.daysOverdue,
        class: a.class,
      }))}
      columns={[
        { header: 'Customer', key: 'customer' },
        { header: 'Mobile', key: 'mobile' },
        { header: 'Loan No', key: 'loanNo', link: loanLink },
        { header: 'Overdue EMIs', key: 'emis', type: 'num' },
        { header: 'Overdue amount', key: 'amount', type: 'money' },
        { header: 'Oldest due date', key: 'oldestDue', type: 'date' },
        { header: 'Days overdue', key: 'days', type: 'num' },
        { header: 'Class', key: 'class' },
      ]}
      totals={d => ({ emis: d.totalOverdueEmis, amount: d.totalOverdueAmount })}
    />
  )
}
