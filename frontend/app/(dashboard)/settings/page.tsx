'use client'
import { Suspense, useEffect, useState, useRef, type KeyboardEvent } from 'react'
import { useSearchParams } from 'next/navigation'
import { User, Shield, Bell, Send, UserCheck, FlaskConical, Percent, Activity } from 'lucide-react'
import SmsDeliverySettings from '@/components/settings/SmsDeliverySettings'
import SmsTestSettings from '@/components/settings/SmsTestSettings'
import ProfileSettings from '@/components/settings/ProfileSettings'
import SecuritySettings from '@/components/settings/SecuritySettings'
import NotificationSettings from '@/components/settings/NotificationSettings'
import ProfileApprovals from '@/components/settings/ProfileApprovals'
import LoanPolicySettings from '@/components/settings/LoanPolicySettings'
import LoginActivitySettings from '@/components/settings/LoginActivitySettings'
import { useAuthStore } from '@/store/authStore'

type Tab = {
  id: string; label: string; description: string; icon: typeof User; Panel: () => React.ReactNode
  reviewer?: boolean; permission?: string; wide?: boolean
}

// Static whitelist: the active tab is always one of these ids, never user-supplied input.
const allTabs: Tab[] = [
  { id: 'profile',        label: 'Profile',        icon: User,         Panel: ProfileSettings,       description: 'Your name, contact details and photo.' },
  { id: 'security',       label: 'Security',       icon: Shield,       Panel: SecuritySettings,      description: 'Password, two-factor authentication and signed-in devices.' },
  { id: 'notifications',  label: 'Notifications',  icon: Bell,         Panel: NotificationSettings,  description: 'Choose which emails you receive.' },
  { id: 'login-activity', label: 'Login Activity', icon: Activity,     Panel: LoginActivitySettings, description: 'Who is signed in and recent sign-in attempts across all staff. Sign-ins are kept for 90 days.', permission: 'security.view', wide: true },
  { id: 'sms-delivery',   label: 'SMS Delivery',   icon: Send,         Panel: SmsDeliverySettings,   description: 'Track messages and resolve delivery issues.', permission: 'settings.view', wide: true },
  { id: 'sms-test',       label: 'Test SMS',       icon: FlaskConical, Panel: SmsTestSettings,       description: 'Send test messages to verified numbers.', permission: 'settings.update' },
  { id: 'approvals',      label: 'Approvals',      icon: UserCheck,    Panel: ProfileApprovals,      description: 'Review profile change requests from staff.', reviewer: true },
  { id: 'loan-rules',     label: 'Loan Rules',     icon: Percent,      Panel: LoanPolicySettings,    description: 'Late fees and foreclosure rules. Changes need a second administrator.', reviewer: true },
]

// useSearchParams needs a Suspense boundary in the App Router
export default function SettingsPage() {
  return <Suspense fallback={null}><Settings /></Suspense>
}

function Settings() {
  const role = useAuthStore((s) => s.user?.role)
  const hasPermission = useAuthStore((s) => s.hasPermission)
  // UI convenience only: the API enforces roles and permissions itself
  const tabs = allTabs.filter((t) =>
    (!t.reviewer || role === 'ADMIN' || role === 'SUPER_ADMIN') && (!t.permission || hasPermission(t.permission)))
  const [index, setIndex] = useState(0)

  // ?tab=security (profile menu links) opens that tab, also when Settings is already open
  const wanted = useSearchParams().get('tab')
  useEffect(() => {
    const i = tabs.findIndex((t) => t.id === wanted)
    if (i >= 0) setIndex(i)
  }, [wanted, tabs.length])
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const active = Math.min(index, tabs.length - 1)
  const { id, label, description, wide, Panel } = tabs[active]

  const open = (i: number) => {
    setIndex(i)
    window.history.replaceState(null, '', `?tab=${tabs[i].id}`) // keeps ?tab in step, so the menu links always switch tabs
  }

  const select = (i: number) => {
    open(i)
    refs.current[i]?.focus()
    refs.current[i]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  // Horizontal tabs per the WAI-ARIA pattern: arrows move, Home/End jump to the ends
  const onKeyDown = (e: KeyboardEvent) => {
    const n = tabs.length
    const next = { ArrowRight: (active + 1) % n, ArrowLeft: (active - 1 + n) % n, Home: 0, End: n - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    select(next)
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">Manage your account preferences and system configuration</p>
      </div>

      {/* Header tab row; scrolls sideways on narrow screens */}
      <nav
        role="tablist"
        aria-label="Settings sections"
        onKeyDown={onKeyDown}
        className="flex gap-1 overflow-x-auto border-b border-slate-200 [scrollbar-width:none]"
      >
        {tabs.map(({ id: tid, label: tlabel, icon: Icon }, i) => {
          const on = i === active
          return (
            <button
              key={tid}
              ref={(el) => { refs.current[i] = el }}
              role="tab"
              id={`tab-${tid}`}
              type="button"
              aria-selected={on}
              aria-controls="settings-panel"
              tabIndex={on ? 0 : -1}
              onClick={() => open(i)}
              className={`-mb-px flex items-center gap-2 shrink-0 h-11 px-3 border-b-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent-tint-md)] ${
                on ? 'border-[var(--accent)] text-[var(--accent-hover)]' : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
              }`}
            >
              <Icon size={17} className="shrink-0" aria-hidden />
              {tlabel}
            </button>
          )
        })}
      </nav>

      <div
        id="settings-panel"
        role="tabpanel"
        aria-labelledby={`tab-${id}`}
        tabIndex={0}
        className={`min-w-0 space-y-5 focus-visible:outline-none ${wide ? '' : 'max-w-4xl'}`}
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{label}</h2>
          <p className="mt-0.5 text-sm text-slate-500">{description}</p>
        </div>
        <Panel />
      </div>
    </div>
  )
}
