'use client'

type BadgeStatus = string

const STATUS_CFG: Record<string, { dot: string; text: string; bg: string; label: string }> = {
  DRAFT:                { dot: '#94a3b8', text: 'text-slate-600 dark:text-slate-300',     bg: 'bg-slate-100 dark:bg-slate-800/40',       label: 'Draft' },
  NEW:                  { dot: '#3b82f6', text: 'text-blue-700 dark:text-blue-300',       bg: 'bg-blue-50/80 dark:bg-blue-900/20',       label: 'New' },
  PENDING_APPROVAL:     { dot: '#f97316', text: 'text-orange-700 dark:text-orange-300',   bg: 'bg-orange-50/80 dark:bg-orange-900/20',   label: 'Pending Approval' },
  CHANGES_REQUESTED:    { dot: '#eab308', text: 'text-yellow-800 dark:text-yellow-300',   bg: 'bg-yellow-50/80 dark:bg-yellow-900/20',   label: 'Changes Requested' },
  APPROVED:             { dot: '#10b981', text: 'text-emerald-700 dark:text-emerald-300', bg: 'bg-emerald-50/80 dark:bg-emerald-900/20', label: 'Approved' },
  DISBURSEMENT_PENDING: { dot: '#8b5cf6', text: 'text-violet-700 dark:text-violet-300',   bg: 'bg-violet-50/80 dark:bg-violet-900/20',   label: 'Disbursement Pending' },
  DISBURSED:            { dot: '#462C7D', text: 'text-[#462C7D] dark:text-[#D552A3]',    bg: 'bg-[#462C7D]/10 dark:bg-[#D552A3]/15',   label: 'Disbursed' },
  ACTIVE:               { dot: '#06b6d4', text: 'text-cyan-700 dark:text-cyan-300',       bg: 'bg-cyan-50/80 dark:bg-cyan-900/20',       label: 'Active' },
  OVERDUE:              { dot: '#ef4444', text: 'text-red-700 dark:text-red-300',         bg: 'bg-red-50/80 dark:bg-red-900/20',         label: 'Overdue' },
  COMPLETED:            { dot: '#10b981', text: 'text-emerald-700 dark:text-emerald-300', bg: 'bg-emerald-50/80 dark:bg-emerald-900/20', label: 'Completed' },
  REJECTED:             { dot: '#ef4444', text: 'text-red-700 dark:text-red-300',         bg: 'bg-red-50/80 dark:bg-red-900/20',         label: 'Rejected' },
  WRITTEN_OFF:          { dot: '#6b7280', text: 'text-gray-600 dark:text-gray-400',       bg: 'bg-gray-100 dark:bg-gray-800/40',         label: 'Written Off' },
  CANCELLED:            { dot: '#6b7280', text: 'text-gray-600 dark:text-gray-400',       bg: 'bg-gray-100 dark:bg-gray-800/40',         label: 'Cancelled' },
  // Support tickets: status, then priority
  OPEN:                 { dot: '#3b82f6', text: 'text-blue-700 dark:text-blue-300',       bg: 'bg-blue-50/80 dark:bg-blue-900/20',       label: 'Open' },
  IN_PROGRESS:          { dot: '#f97316', text: 'text-orange-700 dark:text-orange-300',   bg: 'bg-orange-50/80 dark:bg-orange-900/20',   label: 'In Progress' },
  RESOLVED:             { dot: '#10b981', text: 'text-emerald-700 dark:text-emerald-300', bg: 'bg-emerald-50/80 dark:bg-emerald-900/20', label: 'Resolved' },
  CLOSED:               { dot: '#6b7280', text: 'text-gray-600 dark:text-gray-400',       bg: 'bg-gray-100 dark:bg-gray-800/40',         label: 'Closed' },
  LOW:                  { dot: '#6b7280', text: 'text-gray-600 dark:text-gray-400',       bg: 'bg-gray-100 dark:bg-gray-800/40',         label: 'Low priority' },
  MEDIUM:               { dot: '#3b82f6', text: 'text-blue-700 dark:text-blue-300',       bg: 'bg-blue-50/80 dark:bg-blue-900/20',       label: 'Medium priority' },
  HIGH:                 { dot: '#f97316', text: 'text-orange-700 dark:text-orange-300',   bg: 'bg-orange-50/80 dark:bg-orange-900/20',   label: 'High priority' },
  URGENT:               { dot: '#ef4444', text: 'text-red-700 dark:text-red-300',         bg: 'bg-red-50/80 dark:bg-red-900/20',         label: 'Urgent' },
}

export function Badge({ status }: { status: BadgeStatus }) {
  const key = (status ?? '').toUpperCase()
  const item = STATUS_CFG[key] ?? {
    dot: '#94a3b8', text: 'text-slate-600 dark:text-slate-300',
    bg: 'bg-slate-100 dark:bg-slate-800/40',
    label: status ?? '—',
  }
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap ${item.bg} ${item.text}`}>
      <span className="h-1.5 w-1.5 rounded-full flex-shrink-0" style={{ background: item.dot }} />
      {item.label}
    </span>
  )
}
