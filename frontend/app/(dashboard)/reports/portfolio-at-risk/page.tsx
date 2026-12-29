'use client'
import { ReportView, inr, loanLink } from '@/components/reports/ReportView'
import { reportsApi } from '@/lib/apiService'

const num = (n: number) => new Intl.NumberFormat('en-IN').format(n)

function AgingTable({ buckets, totalPrincipal }: { buckets: any[]; totalPrincipal: number }) {
  const cell = 'px-4 py-2.5 text-xs'
  return (
    <div className="rounded-2xl overflow-hidden mb-5 [background:var(--card)] [border:1px_solid_var(--border)]">
      <h3 className="px-5 py-4 text-sm font-bold [color:var(--text-primary)] [border-bottom:1px_solid_var(--border)]">How late the portfolio is</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="[background:var(--surface)] [color:var(--text-secondary)]">
              <th className={`${cell} text-left font-bold`}>Days late</th>
              <th className={`${cell} text-right font-bold`}>Loans</th>
              <th className={`${cell} text-right font-bold`}>Overdue amount</th>
              <th className={`${cell} text-right font-bold`}>Principal outstanding</th>
              <th className={`${cell} text-right font-bold`}>Share of principal</th>
            </tr>
          </thead>
          <tbody className="[color:var(--text-primary)]">
            {buckets.map(b => (
              <tr key={b.bucket} className="[border-top:1px_solid_var(--border)]">
                <td className={`${cell} font-semibold`}>{b.bucket}</td>
                <td className={`${cell} text-right`}>{num(b.loans)}</td>
                <td className={`${cell} text-right`}>{inr(b.overdueAmount)}</td>
                <td className={`${cell} text-right`}>{inr(b.principalOutstanding)}</td>
                <td className={`${cell} text-right`}>{totalPrincipal > 0 ? `${Math.round((b.principalOutstanding / totalPrincipal) * 1000) / 10}%` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default function PortfolioAtRiskPage() {
  return (
    <ReportView
      title="Portfolio at Risk (PAR / NPA)"
      subtitle="Running loans by how many days their oldest unpaid EMI is late. Loans over 90 days are NPA."
      fileName="portfolio-at-risk"
      fetcher={reportsApi.getPortfolioAtRisk}
      branch
      cards={d => [
        { label: 'Principal outstanding', value: d.totalPrincipal, type: 'money' },
        { label: 'Running loans', value: d.totalLoans, type: 'num' },
        { label: 'PAR 30+', value: d.par30, type: 'pct' },
        { label: 'NPA (PAR 90+)', value: d.par90, type: 'pct' },
        { label: `Written off (${d.writtenOff?.loans ?? 0} loans)`, value: d.writtenOff?.amount ?? 0, type: 'money' },
      ]}
      aside={d => <AgingTable buckets={d.buckets} totalPrincipal={d.totalPrincipal} />}
      rows={d => d.loans}
      columns={[
        { header: 'Loan No', key: 'loanNo', link: loanLink },
        { header: 'Customer', key: 'customer' },
        { header: 'Mobile', key: 'phone' },
        { header: 'Days past due', key: 'daysPastDue', type: 'num' },
        { header: 'Class', key: 'class' },
        { header: 'Overdue amount', key: 'overdueAmount', type: 'money' },
        { header: 'Principal outstanding', key: 'principalOutstanding', type: 'money' },
        { header: 'Status', key: 'status' },
      ]}
      noDataText="No loans are overdue"
    />
  )
}
