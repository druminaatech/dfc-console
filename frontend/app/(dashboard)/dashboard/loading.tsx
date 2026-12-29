// Dashboard-shaped skeleton (hero + KPI cards + panels) instead of the generic table skeleton
export default function DashboardLoading() {
  const block = 'animate-pulse rounded-2xl'
  const tone = { background: 'var(--border)' }
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <div className={`${block} h-36`} style={tone} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map(i => <div key={i} className={`${block} h-28`} style={tone} />)}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className={`${block} h-64 lg:col-span-2`} style={tone} />
        <div className={`${block} h-64`} style={tone} />
      </div>
    </div>
  )
}
