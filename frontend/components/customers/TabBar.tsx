'use client'

/** The numbered tab strip used by the customer details page and the review page. */
export function TabBar({ tabs, active, counts, onSelect }: {
  tabs: readonly string[]; active: number; counts?: (number | null | undefined)[]; onSelect: (i: number) => void
}) {
  return (
    <div className="flex overflow-x-auto [border-bottom:1px_solid_var(--border)]" role="tablist">
      {tabs.map((tab, i) => (
        <button key={tab} role="tab" aria-selected={active === i} onClick={() => onSelect(i)}
          className="px-5 py-3 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap flex-shrink-0 inline-flex items-center gap-2"
          style={{
            color: active === i ? 'var(--accent)' : 'var(--text-secondary)',
            background: active === i ? 'var(--accent-tint)' : 'transparent',
            borderBottom: active === i ? '2px solid var(--accent)' : '2px solid transparent',
          }}>
          <span className="text-[11px] font-bold opacity-70">{i + 1}</span>{tab}
          {counts?.[i] ? <span className="text-[10px] px-1.5 py-0.5 rounded-full [background:var(--hover)] [color:var(--text-secondary)]">{counts[i]}</span> : null}
        </button>
      ))}
    </div>
  )
}
