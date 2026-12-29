'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Activity, ArrowDownRight, ArrowUpRight, Banknote,
  CheckCircle, Clock, CreditCard, IndianRupee, Plus,
  Target, TrendingUp, Users, Wallet, FileText, AlertCircle,
} from 'lucide-react'
import { format, parseISO } from 'date-fns'
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid,
  Cell, Pie, PieChart, ResponsiveContainer,
  Tooltip as RechartTooltip, XAxis, YAxis,
} from 'recharts'
import { Badge } from '@/components/ui/Badge'
import { dashboardApi } from '@/lib/apiService'

const formatINR = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)

type Stage = { count: number; amount: number }
/** What GET /dashboard returns that this page uses. The server counts, limited to the user's branch. */
interface Summary {
  customers: { total: number }
  staff: number
  pipeline: { pending: Stage; approved: Stage; disbursed: Stage }
  portfolio: Stage
  approval: { approved: number; decided: number }
  months: { month: string; loans: number; amount: number; disbursed: number }[] // last 6, oldest first
  recentLoans: { id: string; loanNo?: string; amount?: number; tenure?: number; status: string; createdAt?: string; customer?: { name?: string } }[]
}
const NONE: Stage = { count: 0, amount: 0 }

const chartTooltipStyle = {
  contentStyle: {
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: '10px',
    color: 'var(--text-primary)',
    fontSize: '12px',
    boxShadow: 'var(--shadow-md)',
  },
  labelStyle: { color: 'var(--text-secondary)', fontWeight: 600 },
}

export default function Dashboard() {
  const router = useRouter()
  const [summary, setSummary]     = useState<Summary | null>(null)
  const [loading, setLoading]     = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [attempt, setAttempt]     = useState(0)

  useEffect(() => {
    // Promise chain only sets state after awaiting, never synchronously inside the effect
    dashboardApi.getSummary()
      .then((s: Summary) => { setSummary(s); setLoadError(false) })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  }, [attempt])

  const retry = () => { setLoading(true); setLoadError(false); setAttempt(a => a + 1) }

  const { pending = NONE, approved = NONE, disbursed = NONE } = summary?.pipeline ?? {}
  const portfolio      = summary?.portfolio ?? NONE
  const totalDisbursed = disbursed.amount
  const activeLoans    = approved.count + disbursed.count
  const avgLoanAmount  = portfolio.count > 0 ? portfolio.amount / portfolio.count : 0
  // Of the loans a reviewer has decided, the share that was approved. Drafts and loans still waiting are left out,
  // and paid-off or written-off loans still count as approved.
  const { approved: approvedEver = 0, decided = 0 } = summary?.approval ?? {}
  const approvalRate = decided > 0 ? Math.round((approvedEver / decided) * 100) : 0

  // The server sends the last 6 calendar months in Indian time, oldest first, months with no loans included
  const months         = (summary?.months ?? []).map(m => ({ ...m, label: format(parseISO(`${m.month}-01`), 'MMM yy') }))
  const thisMonthLoans = months.at(-1)?.loans ?? 0
  const lastMonthLoans = months.at(-2)?.loans ?? 0
  const loanGrowth     = lastMonthLoans > 0 ? ((thisMonthLoans - lastMonthLoans) / lastMonthLoans) * 100 : thisMonthLoans > 0 ? 100 : 0
  const sixMonthDisbursed = months.reduce((s, m) => s + m.disbursed, 0)

  const recentLoans = summary?.recentLoans ?? []

  const kpis = [
    {
      label: 'Total Loans', value: portfolio.count, sub: `${thisMonthLoans} this month`,
      icon: CreditCard, color: '#4F46E5', bg: '#EEF2FF',
      trend: loanGrowth, trendLabel: `${Math.abs(loanGrowth).toFixed(1)}% vs last month`,
    },
    {
      label: 'Customers', value: summary?.customers.total ?? 0, sub: 'Registered borrowers',
      icon: Users, color: '#0EA5E9', bg: '#E0F2FE',
      trend: null, trendLabel: `${summary?.staff ?? 0} staff members`,
    },
    {
      label: 'Avg Ticket', value: formatINR(avgLoanAmount), sub: 'Per application',
      icon: Wallet, color: '#8B5CF6', bg: '#EDE9FE',
      trend: null, trendLabel: formatINR(portfolio.amount) + ' total',
    },
    {
      label: 'Approval Rate', value: `${approvalRate}%`, sub: `${approvedEver} of ${decided} reviewed applications`,
      icon: Target, color: '#10B981', bg: '#D1FAE5',
      trend: approvalRate >= 50 ? 1 : -1, trendLabel: `${activeLoans} active loans`,
    },
  ]

  const pipeline = [
    { label: 'Pending Review', count: pending.count,   amount: pending.amount,   icon: Clock,        color: '#F59E0B', bg: '#FEF3C7' },
    { label: 'Approved',       count: approved.count,  amount: approved.amount,  icon: CheckCircle,  color: '#10B981', bg: '#D1FAE5' },
    { label: 'Disbursed',      count: disbursed.count, amount: disbursed.amount, icon: Banknote,     color: '#4F46E5', bg: '#EEF2FF' },
  ]

  const pieData = pipeline.map(p => ({ name: p.label, value: p.count, color: p.color }))

  return (
    <div className="space-y-6">

      {loadError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm [background:var(--error-tint)] [color:var(--error)] [border:1px_solid_var(--error)]"
          >
          <span>Could not load dashboard data. The figures below may be incomplete.</span>
          <button type="button" onClick={retry} className="font-semibold underline cursor-pointer">Retry</button>
        </div>
      )}

      {/* ── Hero Banner ── */}
      <div
        className="relative overflow-hidden rounded-2xl p-6 sm:p-8 [background:linear-gradient(135deg,_#4F46E5_0%,_#6366F1_50%,_#818CF8_100%)] [box-shadow:0_8px_32px_rgba(79,70,229,0.35)]"
        
      >
        {/* decorative circles */}
        <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full opacity-10 [background:#fff]"  />
        <div className="pointer-events-none absolute -bottom-10 right-32 h-40 w-40 rounded-full opacity-10 [background:#fff]"  />

        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <p className="text-sm font-semibold text-indigo-200">Finance Command Center</p>
            <h1 className="text-2xl font-bold text-white">Welcome Back! </h1>
            <p className="max-w-md text-sm text-indigo-100">
              Track disbursements, approvals, and collections from one workspace.
            </p>
          </div>

          {/* Portfolio snapshot */}
          <div
            className="shrink-0 rounded-xl p-4 sm:min-w-[220px] [background:rgba(255,255,255,0.15)] [backdrop-filter:blur(12px)] [border:1px_solid_rgba(255,255,255,0.25)]"
            
          >
            <p className="text-xs font-semibold uppercase tracking-widest text-indigo-200">Disbursed Portfolio</p>
            <p className="mt-1 text-xl md:text-[22px] font-bold tabular-nums text-white">{loading ? '…' : formatINR(totalDisbursed)}</p>
            <div className="mt-3 flex items-center gap-1.5 text-xs text-indigo-100">
              {loanGrowth >= 0
                ? <ArrowUpRight size={14} className="text-emerald-300" />
                : <ArrowDownRight size={14} className="text-red-300" />
              }
              <span>{Math.abs(loanGrowth).toFixed(1)}% vs last month</span>
            </div>
          </div>
        </div>

        {/* Quick actions */}
        <div className="relative z-10 mt-5 flex flex-wrap gap-2">
          <button
            onClick={() => router.push('/loans/add')}
            className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition-all cursor-pointer [background:#fff] [color:#4F46E5]"
            
            onMouseEnter={e => (e.currentTarget.style.background = '#EEF2FF')}
            onMouseLeave={e => (e.currentTarget.style.background = '#fff')}
          >
            <Plus size={15} /> New Loan
          </button>
          <button
            onClick={() => router.push('/customers/add')}
            className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition-all cursor-pointer [background:rgba(255,255,255,0.18)] [color:#fff] [border:1px_solid_rgba(255,255,255,0.35)]"
            
            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.28)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.18)')}
          >
            <Users size={15} /> Add Customer
          </button>
          <button
            onClick={() => router.push('/loans/approval')}
            className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition-all cursor-pointer [background:rgba(255,255,255,0.18)] [color:#fff] [border:1px_solid_rgba(255,255,255,0.35)]"
            
            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.28)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.18)')}
          >
            <CheckCircle size={15} /> Pending ({pending.count})
          </button>
        </div>
      </div>

      {/* ── KPI Cards ── */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {kpis.map(kpi => (
          <div
            key={kpi.label}
            className="rounded-2xl p-5 transition-all duration-200 hover:-translate-y-0.5 [background:var(--surface)] [border:1px_solid_var(--border)] [box-shadow:var(--shadow-sm)]"
            
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide [color:var(--text-muted)]" >
                  {kpi.label}
                </p>
                <p className="mt-2 text-xl md:text-[22px] font-bold leading-none tabular-nums [color:var(--text-primary)]" >
                  {loading ? '…' : kpi.value}
                </p>
                <p className="mt-1.5 text-xs [color:var(--text-muted)]" >{kpi.sub}</p>
              </div>
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                style={{ background: kpi.bg, color: kpi.color }}
              >
                <kpi.icon size={20} />
              </span>
            </div>
            {kpi.trendLabel && (
              <div className="mt-3 flex items-center gap-1 text-xs [color:var(--text-muted)]" >
                {kpi.trend !== null && (
                  kpi.trend >= 0
                    ? <ArrowUpRight size={13} className="[color:#10B981]" />
                    : <ArrowDownRight size={13} className="[color:#EF4444]" />
                )}
                <span>{kpi.trendLabel}</span>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* ── Charts Row ── */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">

        {/* Loan Trend — 2/3 width */}
        <div
          className="xl:col-span-2 rounded-2xl p-5 [background:var(--surface)] [border:1px_solid_var(--border)] [box-shadow:var(--shadow-sm)]"
          
        >
          <div className="mb-4 flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl [background:#EEF2FF] [color:#4F46E5]" >
              <Activity size={17} />
            </span>
            <div>
              <p className="text-sm font-bold [color:var(--text-primary)]" >Loan Momentum</p>
              <p className="text-xs [color:var(--text-muted)]" >Applications over last 6 months</p>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={months} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%"  stopColor="#4F46E5" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#4F46E5" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} allowDecimals={false} />
              <RechartTooltip {...chartTooltipStyle} formatter={(v) => [v, 'Loans']} />
              <Area
                type="monotone" dataKey="loans" stroke="#4F46E5" strokeWidth={2.5}
                fill="url(#areaGrad)"
                dot={{ fill: '#4F46E5', r: 3.5, strokeWidth: 2, stroke: '#fff' }}
                activeDot={{ r: 6 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Pipeline Donut — 1/3 width */}
        <div
          className="rounded-2xl p-5 [background:var(--surface)] [border:1px_solid_var(--border)] [box-shadow:var(--shadow-sm)]"
          
        >
          <div className="mb-4 flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl [background:#EEF2FF] [color:#4F46E5]" >
              <TrendingUp size={17} />
            </span>
            <div>
              <p className="text-sm font-bold [color:var(--text-primary)]" >Loan Pipeline</p>
              <p className="text-xs [color:var(--text-muted)]" >By status</p>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={160}>
            <PieChart>
              <Pie data={pieData} cx="50%" cy="50%" innerRadius={45} outerRadius={72} paddingAngle={3} dataKey="value">
                {pieData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
              </Pie>
              <RechartTooltip {...chartTooltipStyle} formatter={(v, n) => [v, n]} />
            </PieChart>
          </ResponsiveContainer>
          <div className="mt-3 space-y-2">
            {pipeline.map(p => (
              <div key={p.label} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
                  <span className="[color:var(--text-secondary)]">{p.label}</span>
                </div>
                <span className="font-semibold [color:var(--text-primary)]" >{p.count}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Pipeline Cards + Bar Chart ── */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">

        {/* Pipeline stat cards */}
        <div className="space-y-4">
          {pipeline.map(item => (
            <div
              key={item.label}
              className="flex items-center gap-4 rounded-2xl p-4 transition-all duration-200 hover:-translate-y-0.5 [background:var(--surface)] [border:1px_solid_var(--border)] [box-shadow:var(--shadow-sm)]"
              
            >
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
                style={{ background: item.bg, color: item.color }}
              >
                <item.icon size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold [color:var(--text-muted)]" >{item.label}</p>
                <p className="mt-0.5 text-lg font-black leading-none [color:var(--text-primary)]" >
                  {loading ? '…' : item.count} <span className="text-xs font-normal [color:var(--text-muted)]" >loans</span>
                </p>
              </div>
              <p className="shrink-0 text-sm font-bold [color:var(--text-secondary)]" >
                {loading ? '…' : formatINR(item.amount)}
              </p>
            </div>
          ))}
        </div>

        {/* Monthly Disbursement Bar — 2/3 */}
        <div
          className="xl:col-span-2 rounded-2xl p-5 [background:var(--surface)] [border:1px_solid_var(--border)] [box-shadow:var(--shadow-sm)]"
          
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl [background:#EEF2FF] [color:#4F46E5]" >
                <IndianRupee size={17} />
              </span>
              <div>
                <p className="text-sm font-bold [color:var(--text-primary)]" >Monthly Disbursement</p>
                <p className="text-xs [color:var(--text-muted)]" >Amount disbursed per month</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs [color:var(--text-muted)]" >Last 6 months</p>
              <p className="text-lg font-black [color:var(--text-primary)]" >{formatINR(sixMonthDisbursed)}</p>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={months} margin={{ top: 4, right: 4, left: -20, bottom: 0 }} barSize={32}>
              <defs>
                <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%"   stopColor="#4F46E5" stopOpacity={1} />
                  <stop offset="100%" stopColor="#818CF8" stopOpacity={0.8} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} tickFormatter={v => `${Number(v) / 1000}k`} />
              <RechartTooltip {...chartTooltipStyle} formatter={(v) => [formatINR(Number(v)), 'Disbursed']} />
              <Bar dataKey="disbursed" fill="url(#barGrad)" radius={[8, 8, 3, 3]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* ── Recent Loans Table ── */}
      <div
        className="overflow-hidden rounded-2xl [background:var(--surface)] [border:1px_solid_var(--border)] [box-shadow:var(--shadow-sm)]"
        
      >
        <div
          className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between [border-bottom:1px_solid_var(--border)]"
          
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl [background:#EEF2FF] [color:#4F46E5]" >
              <FileText size={17} />
            </span>
            <div>
              <p className="text-sm font-bold [color:var(--text-primary)]" >Recent Loans</p>
              <p className="text-xs [color:var(--text-muted)]" >Latest {recentLoans.length} applications</p>
            </div>
          </div>
          <button
            onClick={() => router.push('/loans/list')}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer [background:var(--accent-tint)] [color:var(--accent)] [border:1px_solid_var(--accent-tint)]"
            
            onMouseEnter={e => (e.currentTarget.style.opacity = '0.8')}
            onMouseLeave={e => (e.currentTarget.style.opacity = '1')}
          >
            View All <ArrowUpRight size={13} />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="[background:var(--bg)]">
                {['Loan ID', 'Customer', 'Amount', 'Tenure', 'Status', 'Date'].map(h => (
                  <th
                    key={h}
                    className="px-5 py-3 text-left text-xs font-bold uppercase tracking-wide [color:var(--text-muted)]"
                    
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-sm [color:var(--text-muted)]" >
                    Loading…
                  </td>
                </tr>
              ) : recentLoans.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center [color:var(--text-muted)]" >
                    <div className="flex flex-col items-center gap-2">
                      <AlertCircle size={28} className="[color:var(--border)]" />
                      <span className="text-sm">No loans yet</span>
                    </div>
                  </td>
                </tr>
              ) : recentLoans.map((loan, i) => (
                <tr
                  key={loan.id}
                  className="transition-colors [border-top:1px_solid_var(--border)]"
                  
                  onMouseEnter={e => (e.currentTarget.style.background = 'var(--sidebar-hover)')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  <td className="px-5 py-3 font-mono text-xs font-bold [color:var(--accent)]" >
                    #{(loan.loanNo ?? '—').split('-').pop()}
                  </td>
                  <td className="px-5 py-3 text-xs font-semibold [color:var(--text-primary)]" >
                    {loan.customer?.name ?? '—'}
                  </td>
                  <td className="px-5 py-3 text-xs font-bold [color:var(--text-primary)]" >
                    {formatINR(loan.amount ?? 0)}
                  </td>
                  <td className="px-5 py-3 text-xs [color:var(--text-secondary)]" >
                    {loan.tenure ?? '—'} mo
                  </td>
                  <td className="px-5 py-3">
                    <Badge status={loan.status} />
                  </td>
                  <td className="px-5 py-3 text-xs [color:var(--text-muted)]" >
                    {loan.createdAt ? format(parseISO(loan.createdAt), 'dd MMM yyyy') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  )
}
