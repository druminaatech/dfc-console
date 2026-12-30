'use client'
import { Suspense } from 'react'
import Link from 'next/link'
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
  group: 'My account' | 'System'; reviewer?: boolean; permission?: string; wide?: boolean
}

// Static whitelist: the active section is always one of these ids, never user-supplied input.
const allTabs: Tab[] = [
  { id: 'profile',        label: 'Profile',        icon: User,         Panel: ProfileSettings,       group: 'My account', description: 'Your name, contact details and photo.' },
  { id: 'security',       label: 'Security',       icon: Shield,       Panel: SecuritySettings,      group: 'My account', description: "How you sign in, and where you're signed in now.", wide: true },
  { id: 'notifications',  label: 'Notifications',  icon: Bell,         Panel: NotificationSettings,  group: 'My account', description: 'Choose which emails you receive.' },
  { id: 'login-activity', label: 'Login Activity', icon: Activity,     Panel: LoginActivitySettings, group: 'My account', description: 'Who is signed in and recent sign-in attempts across all staff. Sign-ins are kept for 90 days.', permission: 'security.view', wide: true },
  { id: 'sms-delivery',   label: 'SMS Delivery',   icon: Send,         Panel: SmsDeliverySettings,   group: 'System', description: 'Track messages and resolve delivery issues.', permission: 'settings.view', wide: true },
  { id: 'sms-test',       label: 'Test SMS',       icon: FlaskConical, Panel: SmsTestSettings,       group: 'System', description: 'Send test messages to verified numbers.', permission: 'settings.update' },
  { id: 'approvals',      label: 'Approvals',      icon: UserCheck,    Panel: ProfileApprovals,      group: 'System', description: 'Review profile change requests from staff.', reviewer: true },
  { id: 'loan-rules',     label: 'Loan Rules',     icon: Percent,      Panel: LoanPolicySettings,    group: 'System', description: 'Late fees and foreclosure rules. Changes need a second administrator.', reviewer: true },
]
const GROUPS = ['My account', 'System'] as const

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
  // ?tab=security (profile menu links) opens that section; anything else falls back to the first one
  const wanted = useSearchParams().get('tab')
  const { id, label, description, wide, Panel } = tabs.find((t) => t.id === wanted) ?? tabs[0]

  return (
    <div className="mx-auto max-w-[1360px] space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">Manage your account preferences and system configuration</p>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <nav aria-label="Settings sections" className="space-y-4 lg:w-[220px] lg:shrink-0">
          {GROUPS.map((group) => {
            const items = tabs.filter((t) => t.group === group)
            if (!items.length) return null
            return (
              <div key={group}>
                <p id={`nav-${group.replace(' ', '-')}`} className="mb-1.5 px-3 text-xs font-semibold uppercase tracking-wide text-slate-500">{group}</p>
                <ul aria-labelledby={`nav-${group.replace(' ', '-')}`} className="grid grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-1">
                  {items.map(({ id: tid, label: tlabel, icon: Icon }) => {
                    const on = tid === id
                    return (
                      <li key={tid} className="min-w-0">
                        <Link
                          href={`/settings?tab=${tid}`}
                          scroll={false}
                          aria-current={on ? 'page' : undefined}
                          className={`flex h-11 min-w-0 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                            on ? 'bg-[var(--accent-tint)] text-[var(--accent-hover)]' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <Icon size={17} className="shrink-0" aria-hidden />
                          <span className="truncate">{tlabel}</span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
        </nav>

        <section aria-labelledby="settings-heading" className={`min-w-0 flex-1 space-y-5 ${wide ? '' : 'max-w-4xl'}`}>
          <div>
            <h2 id="settings-heading" className="text-lg font-semibold text-slate-900">{label}</h2>
            <p className="mt-0.5 text-sm text-slate-500">{description}</p>
          </div>
          <Panel key={id} />
        </section>
      </div>
    </div>
  )
}
