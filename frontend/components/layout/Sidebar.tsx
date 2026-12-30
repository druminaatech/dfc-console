'use client'
import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { motion, AnimatePresence, MotionConfig, useReducedMotion } from 'framer-motion'
import { useAuth } from '@/hooks/useAuth'
import { PERMISSIONS } from '@/lib/auth.types'
import { manrope } from '@/lib/fonts'
import { MaterialIcon as Icon } from '@/components/ui/MaterialIcon'

// Desktop ≥1200: full 272px (collapsible to 76px rail) · Tablet 768–1199: 76px icon rail + fly-out · Mobile <768: drawer

/* ── Nav config ──────────────────────────────────────────────────────────── */
interface NavChild { label: string; path: string; permission?: string }
interface NavGroup { label: string; icon: string; section: string; permission?: string; children: NavChild[] }

const NAV: NavGroup[] = [
  {
    label: 'Employees', icon: 'badge', section: 'Management', permission: PERMISSIONS.EMPLOYEE_VIEW,
    children: [
      { label: 'Add Employee', path: '/employees/add', permission: PERMISSIONS.EMPLOYEE_CREATE },
      { label: 'Employee List', path: '/employees/list', permission: PERMISSIONS.EMPLOYEE_VIEW },
    ],
  },
  {
    label: 'Customers', icon: 'group', section: 'Management', permission: PERMISSIONS.CUSTOMER_VIEW,
    children: [
      { label: 'Add Customer', path: '/customers/add', permission: PERMISSIONS.CUSTOMER_CREATE },
      { label: 'Customer List', path: '/customers/list', permission: PERMISSIONS.CUSTOMER_VIEW },
    ],
  },
  {
    label: 'KYC', icon: 'verified_user', section: 'Management', permission: PERMISSIONS.CUSTOMER_UPDATE,
    children: [
      { label: 'DigiLocker Auth', path: '/kyc/digilocker', permission: PERMISSIONS.CUSTOMER_UPDATE },
    ],
  },
  {
    label: 'Loans', icon: 'payments', section: 'Finance', permission: PERMISSIONS.LOAN_VIEW,
    children: [
      { label: 'Add Loan', path: '/loans/add', permission: PERMISSIONS.LOAN_CREATE },
      { label: 'Loans List', path: '/loans/list', permission: PERMISSIONS.LOAN_VIEW },
      { label: 'Pending Approval', path: '/loans/approval', permission: PERMISSIONS.LOAN_APPROVE },
      { label: 'Approved Loans', path: '/loans/approved', permission: PERMISSIONS.LOAN_APPROVE },
      { label: 'Disbursed Loans', path: '/loans/disbursed', permission: PERMISSIONS.LOAN_DISBURSE },
    ],
  },
  {
    label: 'EMI', icon: 'calendar_month', section: 'Finance', permission: PERMISSIONS.EMI_VIEW,
    children: [
      { label: 'EMI Collection', path: '/emi/collection', permission: PERMISSIONS.EMI_COLLECT },
      { label: 'EMI Calendar', path: '/emi/calendar', permission: PERMISSIONS.EMI_VIEW },
      { label: 'Payment Methods', path: '/emi/payment-methods', permission: PERMISSIONS.PAYMENT_VIEW },
    ],
  },
  {
    label: 'Reports', icon: 'bar_chart', section: 'Analytics', permission: PERMISSIONS.REPORT_VIEW,
    children: [
      { label: 'Transaction History', path: '/reports/transaction-history' },
      { label: 'Cash Reconciliation', path: '/reports/cash-reconciliation' },
      { label: 'Outstanding Dues', path: '/reports/outstanding' },
      { label: 'Portfolio at Risk', path: '/reports/portfolio-at-risk' },
      { label: 'Income Report', path: '/reports/income' },
      { label: 'Disbursement Report', path: '/reports/disbursements' },
    ],
  },
  {
    label: 'Tools', icon: 'calculate', section: 'Analytics',
    children: [
      { label: 'EMI Calculator', path: '/tools/emi-calculator' },
      { label: 'CIBIL Report', path: '/credit-reports', permission: PERMISSIONS.CREDIT_REPORT_VIEW },
    ],
  },
  {
    label: 'Master Setup', icon: 'database', section: 'System', permission: PERMISSIONS.SETTINGS_VIEW,
    children: [
      { label: 'States', path: '/master/states', permission: PERMISSIONS.SETTINGS_VIEW },
      { label: 'Cities', path: '/master/cities', permission: PERMISSIONS.SETTINGS_VIEW },
      { label: 'Areas', path: '/master/areas', permission: PERMISSIONS.SETTINGS_VIEW },
      { label: 'Branches', path: '/master/branches', permission: PERMISSIONS.BRANCH_VIEW },
      // Loan Types is hidden: no loan records a type yet. The page (/master/loan-types) and its data are kept.
      { label: 'Banks', path: '/master/banks', permission: PERMISSIONS.SETTINGS_VIEW },
    ],
  },
]

const BOTTOM_NAV = [
  { label: 'Settings', path: '/settings', icon: 'settings' },
  { label: 'Help & Support', path: '/help', icon: 'help' },
]

// Material Symbols icon for each sub-item (keyed by path)
const CHILD_ICON: Record<string, string> = {
  '/employees/add': 'person_add',
  '/employees/list': 'list_alt',
  '/customers/add': 'person_add',
  '/customers/list': 'contacts',
  '/kyc/digilocker': 'fingerprint',
  '/loans/add': 'note_add',
  '/loans/list': 'receipt_long',
  '/loans/approval': 'pending_actions',
  '/loans/approved': 'task_alt',
  '/loans/disbursed': 'account_balance_wallet',
  '/emi/collection': 'point_of_sale',
  '/emi/calendar': 'event',
  '/emi/payment-methods': 'credit_card',
  '/reports/transaction-history': 'history',
  '/reports/cash-reconciliation': 'account_balance',
  '/reports/outstanding': 'report',
  '/reports/portfolio-at-risk': 'warning',
  '/reports/income': 'currency_rupee',
  '/reports/disbursements': 'payments',
  '/tools/emi-calculator': 'calculate',
  '/credit-reports': 'speed',
  '/master/states': 'map',
  '/master/cities': 'location_city',
  '/master/areas': 'pin_drop',
  '/master/branches': 'store',
  '/master/loan-types': 'category',
  '/master/banks': 'account_balance',
}
const childIcon = (path: string) => CHILD_ICON[path] ?? 'chevron_right'

const DASHBOARD = '/dashboard'

const childOn = (pathname: string, path: string) =>
  pathname === path || pathname.startsWith(path + '/')
const groupOn = (pathname: string, g: NavGroup) =>
  g.children.some(c => pathname === c.path || pathname.startsWith(c.path + '/'))

/** Breadcrumb for the top bar ("Customers / Customer List"); longest matching path wins. */
export function findCrumb(pathname: string): { parent: string; label: string } | null {
  let best: { parent: string; label: string; len: number } | null = null
  for (const g of NAV) for (const c of g.children) {
    if ((pathname === c.path || pathname.startsWith(c.path + '/')) && (!best || c.path.length > best.len)) {
      best = { parent: g.label, label: c.label, len: c.path.length }
    }
  }
  return best && { parent: best.parent, label: best.label }
}

/* ── Styles ──────────────────────────────────────────────────────────────── */
const RING = 'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]'
const PANEL = 'bg-white text-[#16151f] dark:bg-[#14131c] dark:text-[#ecebf3]'
const LINE = 'border-[#e3e2ea] dark:border-[#2c2b38]'
const MUTED = 'text-[#9a98a8]'
const SECONDARY = 'text-[#5d5b6b] dark:text-[#a09eb0]'
const HOVER = 'hover:bg-[#f4f4f8] dark:hover:bg-white/5'
const ON_TEXT = 'text-[#4338ca] font-bold dark:text-[#a5b4fc]'
const ON_BG = 'bg-[#eef0ff] dark:bg-[#4f46e5]/20'
const SECTION = `font-bold text-[11px] tracking-[0.08em] uppercase ${MUTED}`
const EASE = [0.2, 0.8, 0.2, 1] as const
const DRAWER_EASE = [0.32, 0.72, 0, 1] as const


/** Sliding #eef0ff highlight shared between items (Framer Motion layoutId). */
function ActiveBg({ id, radius = 'rounded-[10px]' }: { id: string; radius?: string }) {
  return <motion.span layoutId={id} transition={{ duration: 0.25, ease: EASE }} className={`absolute inset-0 -z-10 ${radius} ${ON_BG}`} />
}

/* ── Viewport mode ───────────────────────────────────────────────────────── */
type Mode = 'mobile' | 'tablet' | 'desktop'
const getMode = (): Mode => {
  if (typeof window === 'undefined') return 'desktop'
  return window.innerWidth < 768 ? 'mobile' : window.innerWidth < 1200 ? 'tablet' : 'desktop'
}
function useMode() {
  // Dashboard layout only renders after client-side auth hydration, so reading window here is safe
  const [mode, setMode] = useState<Mode>(getMode)
  useEffect(() => {
    const onResize = () => setMode(getMode())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return mode
}

/* ── Props (same contract as before with app/(dashboard)/layout.tsx) ─────── */
interface SidebarProps {
  open: boolean          // mobile drawer
  onClose?: () => void
  pinned: boolean        // desktop: full (true) or collapsed rail (false)
  onTogglePin: () => void
}

export function Sidebar(props: SidebarProps) {
  return (
    <MotionConfig reducedMotion="user">
      <SidebarInner {...props} />
    </MotionConfig>
  )
}

function SidebarInner({ open, onClose, pinned, onTogglePin }: SidebarProps) {
  const pathname = usePathname() || '/'
  const router = useRouter()
  const { user, logout, hasPermission } = useAuth()
  const mode = useMode()
  const reduce = useReducedMotion()
  const railRef = useRef<HTMLElement>(null)
  const drawerRef = useRef<HTMLElement>(null)

  const groups = NAV
    .map(g => ({ ...g, children: g.children.filter(c => !c.permission || hasPermission(c.permission as never)) }))
    .filter(g => (!g.permission || hasPermission(g.permission as never)) && g.children.length > 0)
  const sections = [...new Set(groups.map(g => g.section))].map(s => ({ label: s, groups: groups.filter(g => g.section === s) }))

  const [openGroups, setOpenGroups] = useState<string[]>(() => groups.filter(g => groupOn(pathname, g)).slice(0, 1).map(g => g.label))
  const [flyout, setFlyout] = useState<{ label: string; top: number; left: number } | null>(null)
  const [tip, setTip] = useState<{ label: string; top: number; left: number } | null>(null)
  const [q, setQ] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)

  // Menu search: a group matching by name keeps all its items, otherwise only matching items are kept
  const query = q.trim().toLowerCase()
  const match = (s: string) => s.toLowerCase().includes(query)
  const shownSections = !query ? sections : sections
    .map(s => ({ ...s, groups: s.groups
      .map(g => (match(g.label) || match(s.label) ? g : { ...g, children: g.children.filter(c => match(c.label)) }))
      .filter(g => g.children.length > 0) }))
    .filter(s => s.groups.length > 0)
  const showDash = !query || match('dashboard')
  const firstHit = query ? (showDash ? DASHBOARD : shownSections[0]?.groups[0]?.children[0]?.path) : undefined

  const rail = mode === 'tablet' || (mode === 'desktop' && !pinned)
  const dashOn = pathname === DASHBOARD || pathname === '/'
  const name = user?.name || 'User'
  const initials = name.split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase()

  // Accordion: opening one group closes the others
  const toggleGroup = (label: string) => setOpenGroups(p => (p.includes(label) ? [] : [label]))

  // New page → close fly-out, clear the menu search, open only that page's group
  useEffect(() => {
    setFlyout(null)
    setQ('')
    const g = groups.find(x => groupOn(pathname, x))
    if (g) setOpenGroups([g.label])
  }, [pathname])

  // ⌘K / Ctrl+K focuses the menu search while the full sidebar (or drawer) is showing.
  // Capture phase + stopPropagation so the topbar GlobalSearch only takes the shortcut when it isn't.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return
      const input = searchRef.current
      if (!input?.isConnected) return
      e.preventDefault()
      e.stopPropagation()
      input.focus()
      input.select()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  useEffect(() => { if (!rail) { setFlyout(null); setTip(null) } }, [rail])

  // Fly-out: outside click / Esc closes it
  useEffect(() => {
    if (!flyout) return
    const onDown = (e: MouseEvent) => { if (!railRef.current?.contains(e.target as Node)) setFlyout(null) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFlyout(null) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [flyout])

  // Mobile drawer: focus trap, Esc closes, focus returns to the menu button
  const drawerOpen = mode === 'mobile' && open
  const closeRef = useRef(onClose) // layout passes a new inline fn each render; don't re-run the trap for it
  useEffect(() => { closeRef.current = onClose })
  useEffect(() => {
    if (!drawerOpen) return
    const prev = document.activeElement as HTMLElement | null
    const focusables = () => Array.from(drawerRef.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [])
      .filter(el => !el.closest('[inert]'))
    requestAnimationFrame(() => focusables()[0]?.focus())
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current?.(); return }
      if (e.key !== 'Tab') return
      const els = focusables()
      if (!els.length) return
      const first = els[0], last = els[els.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.() }
  }, [drawerOpen])

  const handleLogout = () => { logout(); router.push('/login') }

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && firstHit) {
      e.preventDefault()
      if (firstHit !== pathname) router.push(firstHit)
      setQ('')
      if (mode === 'mobile') onClose?.()
    } else if (e.key === 'Escape' && q) {
      e.stopPropagation() // first Esc clears the search; the next one closes the drawer
      setQ('')
    }
  }

  const showTip = (label: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    setTip({ label, top: r.top + r.height / 2, left: r.right + 10 })
  }
  const tipProps = (label: string) => ({
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => showTip(label, e.currentTarget),
    onFocus: (e: React.FocusEvent<HTMLElement>) => { if (e.currentTarget.matches(':focus-visible')) showTip(label, e.currentTarget) },
    onMouseLeave: () => setTip(null),
    onBlur: () => setTip(null),
  })

  const openFlyout = (g: NavGroup, el: HTMLElement) => {
    setTip(null)
    if (flyout?.label === g.label) return setFlyout(null)
    const r = el.getBoundingClientRect()
    const h = 52 + g.children.length * 42
    setFlyout({ label: g.label, left: r.right + 16, top: Math.max(8, Math.min(r.top, window.innerHeight - h - 8)) })
  }

  /* ── Full list: desktop sidebar + mobile drawer ── */
  const fullContent = (m: boolean) => {
    const id = m ? 'drawer-active' : 'side-active'
    const iconSize = m ? 22 : 20
    const itemH = m ? 'h-11' : 'h-10'
    const text = m ? 'text-[15px]' : 'text-sm'
    const close = m ? onClose : undefined
    const itemCls = (on: boolean) =>
      `relative isolate flex items-center gap-3 px-2.5 rounded-[10px] ${itemH} ${text} transition-colors duration-150 motion-reduce:transition-none ${RING}
       ${on ? ON_TEXT : `text-[#3d3b4a] font-medium dark:text-[#c9c7d6] ${HOVER}`}`

    return (
      <div className={`flex flex-col h-full ${m ? 'w-full' : 'w-[272px]'}`}>
        <div className={`${m ? 'h-[60px] mt-[env(safe-area-inset-top)]' : 'h-[72px]'} shrink-0 flex items-center gap-3 pl-5 pr-4`}>
          <div className="w-9 h-9 shrink-0 rounded-[10px] bg-[#f1f1f6] grid place-items-center dark:bg-white">
            <img src="/LOGO.png" alt="" className="w-[78%] h-[78%] object-contain" />
          </div>
          <div className="flex-1 min-w-0 flex flex-col gap-px leading-tight">
            <span className="font-extrabold text-[15px] truncate">Dada Finance</span>
            <span className={`text-xs ${SECONDARY}`}>Loan Management</span>
          </div>
          {m ? (
            <button type="button" onClick={onClose} aria-label="Close menu"
              className={`w-11 h-11 shrink-0 grid place-items-center rounded-[10px] cursor-pointer transition-colors duration-150 ${SECONDARY} ${HOVER} ${RING}`}>
              <Icon name="close" size={22} />
            </button>
          ) : (
            <button type="button" onClick={onTogglePin} aria-label="Collapse sidebar" title="Collapse sidebar"
              className={`w-9 h-9 shrink-0 grid place-items-center rounded-[10px] border cursor-pointer transition-colors duration-150 ${LINE} ${SECONDARY} ${HOVER} ${RING}`}>
              <Icon name="left_panel_close" />
            </button>
          )}
        </div>

        <div className="px-4 pt-1 pb-2">
          <label className={`w-full ${m ? 'h-11' : 'h-10'} flex items-center gap-2 px-2.5 rounded-[10px] cursor-text transition-colors duration-150
                             bg-[#f4f4f8] text-[#8a8898] hover:bg-[#ececf3] dark:bg-[#1c1b26] dark:hover:bg-[#23222f]
                             focus-within:outline-2 focus-within:outline-solid focus-within:outline-offset-2 focus-within:outline-[#4f46e5]`}>
            <Icon name="search" size={iconSize} />
            <input ref={searchRef} type="text" value={q} onChange={e => setQ(e.target.value)} onKeyDown={onSearchKey}
              placeholder="Search" aria-label="Search menu" aria-controls={`${id}-nav`} autoComplete="off" spellCheck={false}
              className={`flex-1 min-w-0 bg-transparent outline-none ${m ? 'text-base' : 'text-sm'} text-[#16151f] placeholder:text-[#8a8898] dark:text-[#ecebf3]`} />
            {q ? (
              <button type="button" onClick={() => { setQ(''); searchRef.current?.focus() }} aria-label="Clear search"
                className={`${m ? 'w-8 h-8' : 'w-6 h-6'} shrink-0 grid place-items-center rounded-md cursor-pointer hover:bg-white dark:hover:bg-white/10 ${RING}`}>
                <Icon name="close" size={m ? 20 : 18} />
              </button>
            ) : (
              <kbd aria-hidden className={`font-sans text-[11px] font-medium px-1.5 py-0.5 rounded-[5px] border bg-white dark:bg-[#14131c] ${LINE}`}>⌘K</kbd>
            )}
          </label>
        </div>

        <nav id={`${id}-nav`} aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-3 flex flex-col [scrollbar-width:thin]">
          {showDash && (
            <Link href={DASHBOARD} onClick={close} aria-current={dashOn ? 'page' : undefined} className={itemCls(dashOn)}>
              {dashOn && <ActiveBg id={id} />}
              <Icon name="space_dashboard" fill={dashOn} size={iconSize} /> Dashboard
            </Link>
          )}

          {query && !showDash && shownSections.length === 0 && (
            <p role="status" className={`px-2.5 py-6 text-center text-sm ${SECONDARY}`}>No menu items match “{q.trim()}”</p>
          )}

          {shownSections.map(s => (
            <div key={s.label} className="flex flex-col gap-0.5">
              <div className={`px-2.5 ${m ? 'pt-4 pb-1.5' : 'pt-3 pb-1'} ${SECTION}`}>{s.label}</div>
              {s.groups.map(g => {
                const isOpen = query ? true : openGroups.includes(g.label) // searching shows every match
                const parent = groupOn(pathname, g)
                const subId = `${id}-${g.label.replace(/\W+/g, '-')}`
                return (
                  <div key={g.label} className="flex flex-col">
                    <button type="button" onClick={() => toggleGroup(g.label)} aria-expanded={isOpen} aria-controls={subId}
                      className={`${itemCls(parent)} w-full text-left cursor-pointer`}>
                      <Icon name={g.icon} fill={parent} size={iconSize} />
                      <span className="flex-1 truncate">{g.label}</span>
                      <Icon name="expand_more" size={iconSize} className={`${MUTED} ${isOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {/* grid-template-rows 0fr → 1fr animates to the natural height without measuring */}
                    <div id={subId} inert={!isOpen}
                      className={`grid transition-[grid-template-rows,opacity] duration-[220ms] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none
                                  ${isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                      <div className="min-h-0 overflow-hidden">
                        <div className={`ml-5 pl-3 pr-1 py-1 border-l flex flex-col gap-0.5 ${LINE}`}>
                          {g.children.map(c => {
                            const on = childOn(pathname, c.path)
                            return (
                              <Link key={c.path} href={c.path} onClick={close} aria-current={on ? 'page' : undefined}
                                className={`relative isolate flex items-center gap-2.5 px-3 rounded-[10px] ${m ? 'h-11 text-[15px]' : 'h-9 text-sm'}
                                            transition-colors duration-150 motion-reduce:transition-none ${RING}
                                            ${on ? ON_TEXT : `font-medium ${SECONDARY} ${HOVER}`}`}>
                                {on && <ActiveBg id={id} />}
                                <Icon name={childIcon(c.path)} fill={on} size={m ? 20 : 18} />
                                <span className="truncate">{c.label}</span>
                              </Link>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          ))}
        </nav>

        <div className={`border-t p-3 flex flex-col gap-0.5 ${LINE} ${m ? 'pb-[max(24px,env(safe-area-inset-bottom))]' : ''}`}>
          {BOTTOM_NAV.map(b => {
            const on = childOn(pathname, b.path)
            return (
              <Link key={b.path} href={b.path} onClick={close} aria-current={on ? 'page' : undefined} className={itemCls(on)}>
                {on && <ActiveBg id={id} />}
                <Icon name={b.icon} fill={on} size={iconSize} /> {b.label}
              </Link>
            )
          })}
          {m ? (
            <button type="button" onClick={handleLogout}
              className={`flex items-center gap-3 px-2.5 h-11 rounded-[10px] text-[15px] font-semibold cursor-pointer text-[#c2410c]
                          transition-colors duration-150 hover:bg-[#fff1eb] dark:hover:bg-white/5 ${RING}`}>
              <Icon name="logout" size={22} /> Sign out
            </button>
          ) : (
            <div className="mt-2 p-2.5 rounded-xl flex items-center gap-2.5 bg-[#f7f7fa] dark:bg-[#1c1b26]">
              <div aria-hidden className="w-9 h-9 shrink-0 rounded-full bg-[#4f46e5] text-white grid place-items-center font-bold text-[13px]">{initials}</div>
              <div className="flex-1 min-w-0 flex flex-col">
                <span className="font-bold text-[13px] truncate">{name}</span>
                <span className={`text-xs truncate ${SECONDARY}`} title={user?.email}>{user?.email}</span>
              </div>
              <button type="button" onClick={handleLogout} aria-label="Sign out" title="Sign out"
                className={`w-8 h-8 shrink-0 grid place-items-center rounded-lg cursor-pointer transition-colors duration-150
                            ${SECONDARY} hover:bg-[#ececf3] hover:text-[#c2410c] dark:hover:bg-white/5 ${RING}`}>
                <Icon name="logout" />
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  /* ── Icon rail: tablet always, desktop when collapsed ── */
  const railBtn = (on: boolean, flyOpen = false) =>
    `relative isolate w-12 h-12 shrink-0 grid place-items-center rounded-xl cursor-pointer transition-colors duration-150 motion-reduce:transition-none ${RING}
     ${on ? 'text-[#4338ca] dark:text-[#a5b4fc]' : `${SECONDARY} ${flyOpen ? 'bg-[#f4f4f8] dark:bg-white/5' : HOVER}`}`

  const railContent = (
    <div className="w-[76px] h-full flex flex-col items-center">
      <div className="h-[72px] shrink-0 flex items-center">
        {mode === 'desktop' ? (
          <button type="button" onClick={onTogglePin} aria-label="Expand sidebar" {...tipProps('Expand sidebar')}
            className={`w-10 h-10 rounded-[11px] bg-[#f1f1f6] grid place-items-center cursor-pointer dark:bg-white ${RING}`}>
            <img src="/LOGO.png" alt="" className="w-[78%] h-[78%] object-contain" />
          </button>
        ) : (
          <div className="w-10 h-10 rounded-[11px] bg-[#f1f1f6] grid place-items-center dark:bg-white">
            <img src="/LOGO.png" alt="Dada Finance" className="w-[78%] h-[78%] object-contain" />
          </div>
        )}
      </div>

      <nav aria-label="Main" className="flex-1 w-full overflow-y-auto flex flex-col items-center gap-1 pt-2 pb-2 [scrollbar-width:none]">
        <Link href={DASHBOARD} aria-label="Dashboard" aria-current={dashOn ? 'page' : undefined} className={railBtn(dashOn)} {...tipProps('Dashboard')}>
          {dashOn && <ActiveBg id="rail-active" radius="rounded-xl" />}
          <Icon name="space_dashboard" fill={dashOn} size={22} />
        </Link>
        {sections.map(s => (
          <div key={s.label} role="group" aria-label={s.label} className="flex flex-col items-center gap-1">
            <div aria-hidden className="w-7 h-px my-2 bg-[#e3e2ea] dark:bg-[#2c2b38]" />
            {s.groups.map(g => {
              const on = groupOn(pathname, g)
              const isFly = flyout?.label === g.label
              return (
                <div key={g.label}>
                  <button type="button" aria-label={g.label} aria-expanded={isFly} aria-haspopup="true"
                    onClick={e => openFlyout(g, e.currentTarget)} className={railBtn(on, isFly)} {...(isFly ? {} : tipProps(g.label))}>
                    {on && <ActiveBg id="rail-active" radius="rounded-xl" />}
                    <Icon name={g.icon} fill={on} size={22} />
                  </button>
                  {/* Rendered right after its button so Tab moves straight into it */}
                  <AnimatePresence>
                    {isFly && flyout && (
                      <motion.div
                        key="flyout"
                        initial={{ opacity: 0, x: -6, scale: 0.98 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        exit={{ opacity: 0, x: -6, scale: 0.98 }}
                        transition={{ duration: 0.16, ease: 'easeOut' }}
                        style={{ top: flyout.top, left: flyout.left, transformOrigin: 'left top' }}
                        className={`fixed z-50 w-[220px] max-h-[calc(100dvh-16px)] overflow-y-auto p-2 rounded-[14px] border flex flex-col gap-0.5
                                    shadow-[0_12px_32px_-12px_rgba(22,21,31,.25)] ${PANEL} ${LINE}`}
                      >
                        <div className={`px-2.5 pt-2 pb-1.5 ${SECTION}`}>{g.label}</div>
                        {g.children.map(c => {
                          const con = childOn(pathname, c.path)
                          return (
                            <Link key={c.path} href={c.path} aria-current={con ? 'page' : undefined}
                              className={`shrink-0 flex items-center gap-2.5 h-10 px-3 rounded-[10px] text-sm transition-colors duration-150 ${RING}
                                          ${con ? `${ON_BG} ${ON_TEXT}` : `font-medium ${SECONDARY} ${HOVER}`}`}>
                              <Icon name={childIcon(c.path)} fill={con} size={18} />
                              <span className="truncate">{c.label}</span>
                            </Link>
                          )
                        })}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )
            })}
          </div>
        ))}
      </nav>

      <div className={`w-full border-t pt-3 pb-5 flex flex-col items-center gap-1 ${LINE}`}>
        {BOTTOM_NAV.map(b => {
          const on = childOn(pathname, b.path)
          return (
            <Link key={b.path} href={b.path} aria-label={b.label} aria-current={on ? 'page' : undefined} className={railBtn(on)} {...tipProps(b.label)}>
              {on && <ActiveBg id="rail-active" radius="rounded-xl" />}
              <Icon name={b.icon} fill={on} size={22} />
            </Link>
          )
        })}
        <div title={name} aria-label={name} role="img"
          className="mt-1.5 w-10 h-10 rounded-full bg-[#4f46e5] text-white grid place-items-center font-bold text-[13px]">
          {initials}
        </div>
      </div>
    </div>
  )

  return (
    <>
      {mode !== 'mobile' && (
        <motion.aside
          ref={railRef}
          aria-label="Sidebar"
          initial={false}
          animate={{ width: rail ? 76 : 272 }}
          // Collapsing: labels fade (120ms) before the width shrinks
          transition={{ duration: reduce ? 0 : 0.25, ease: EASE, delay: rail && !reduce ? 0.12 : 0 }}
          className={`${manrope.className} relative shrink-0 h-full overflow-hidden border-r ${PANEL} ${LINE}`}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={rail ? 'rail' : 'full'}
              className="h-full"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.12, delay: rail || reduce ? 0 : 0.13 } }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
            >
              {rail ? railContent : fullContent(false)}
            </motion.div>
          </AnimatePresence>
        </motion.aside>
      )}

      {/* Rail tooltip (fixed so the rail's overflow doesn't clip it) */}
      {rail && tip && (
        <div role="tooltip" style={{ top: tip.top, left: tip.left }}
          className={`${manrope.className} fixed z-50 -translate-y-1/2 pointer-events-none whitespace-nowrap px-2.5 py-1.5 rounded-lg text-xs font-semibold
                      bg-[#16151f] text-white shadow-[0_8px_20px_-8px_rgba(22,21,31,.5)]`}>
          {tip.label}
        </div>
      )}

      <AnimatePresence>
        {drawerOpen && (
          <div key="drawer" className={`${manrope.className} fixed inset-0 z-50`} role="dialog" aria-modal="true" aria-label="Menu">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.2 } }}
              exit={{ opacity: 0, transition: { duration: 0.22 } }}
              onClick={onClose}
              className="absolute inset-0 bg-[rgba(22,21,31,.4)]"
            />
            <motion.aside
              ref={drawerRef}
              aria-label="Sidebar"
              initial={{ x: '-100%' }}
              animate={{ x: 0, transition: { duration: 0.28, ease: DRAWER_EASE } }}
              exit={{ x: '-100%', transition: { duration: 0.22, ease: DRAWER_EASE } }}
              className={`absolute inset-y-0 left-0 w-[312px] max-w-[85vw] shadow-[12px_0_32px_-12px_rgba(22,21,31,.3)] ${PANEL}`}
            >
              {fullContent(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  )
}
