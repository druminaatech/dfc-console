'use client'
import { useCallback, useEffect, useState } from 'react'
import { Save, Mail, FileText, AlarmClock, AlertTriangle, BarChart3 } from 'lucide-react'
import { toast } from '@/store/toastStore'
import { accountSecurityApi } from '@/lib/apiService'
import { useAuthStore } from '@/store/authStore'
import { primaryBtnCls, secondaryBtnCls } from './ui'

const GROUPS = [
  {
    title: 'Loans & EMIs',
    items: [
      { key: 'emailLoanUpdates', label: 'Loan status updates', description: 'When the status of a loan changes', icon: FileText },
      { key: 'emailEmiReminders', label: 'EMI reminders', description: 'A reminder before EMI due dates', icon: AlarmClock },
    ],
  },
  {
    title: 'Collections & reports',
    items: [
      { key: 'emailCollections', label: 'Collection alerts', description: 'Alerts for overdue collections', icon: AlertTriangle },
      { key: 'emailReports', label: 'Weekly reports', description: 'A weekly summary of activity', icon: BarChart3 },
    ],
  },
] as const

type Key = (typeof GROUPS)[number]['items'][number]['key']
type Prefs = Record<Key, boolean>
const KEYS = GROUPS.flatMap(g => g.items.map(i => i.key)) as Key[]

export default function NotificationSettings() {
  const email = useAuthStore(s => s.user?.email)
  const [saved, setSaved] = useState<Prefs | null>(null)
  const [prefs, setPrefs] = useState<Prefs | null>(null)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => {
    setFailed(false)
    accountSecurityApi.notificationPrefs().then((p: Prefs) => { setSaved(p); setPrefs(p) }).catch(() => setFailed(true))
  }, [])
  useEffect(load, [load])

  const changed = prefs && saved ? KEYS.filter(k => prefs[k] !== saved[k]).length : 0
  const onCount = prefs ? KEYS.filter(k => prefs[k]).length : 0

  const handleSave = async () => {
    if (!prefs) return
    setSaving(true)
    try {
      const p = await accountSecurityApi.saveNotificationPrefs(prefs)
      setSaved(p)
      setPrefs(p)
      toast.success('Preferences saved', 'Your notification preferences have been updated')
    } catch (e: any) {
      toast.error('Could not save', e.message || 'Please try again')
    } finally { setSaving(false) }
  }

  if (failed) {
    return (
      <div role="alert" className="flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
        Couldn&apos;t load your preferences.<button onClick={load} className={secondaryBtnCls}>Retry</button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Where emails go */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-tint)] text-[var(--accent)]"><Mail size={20} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-slate-500">Emails are sent to</p>
          <p className="truncate text-sm font-semibold text-slate-900">{email || 'your account email'}</p>
        </div>
        {prefs && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">{onCount} of {KEYS.length} on</span>}
      </div>

      {GROUPS.map(group => (
        <section key={group.title} aria-labelledby={`ng-${group.title}`}>
          <h3 id={`ng-${group.title}`} className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">{group.title}</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {group.items.map(({ key, label, description, icon: Icon }) => {
              if (!prefs) return <div key={key} className="h-[84px] animate-pulse rounded-xl bg-slate-100" aria-busy="true" />
              const on = prefs[key]
              return (
                // The whole tile is the switch, so it is one large, easy target
                <button key={key} type="button" role="switch" aria-checked={on} disabled={saving}
                  onClick={() => setPrefs(p => p && { ...p, [key]: !p[key] })}
                  className={`flex items-start gap-3 rounded-xl border bg-white p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-tint-md)] disabled:opacity-60 ${
                    on ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-slate-200 hover:border-slate-300'}`}>
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${on ? 'bg-[var(--accent-tint)] text-[var(--accent)]' : 'bg-slate-100 text-slate-400'}`}>
                    <Icon size={18} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-900">{label}</span>
                    <span className="mt-0.5 block text-sm text-slate-500">{description}</span>
                  </span>
                  <span aria-hidden className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-[var(--accent)]' : 'bg-slate-300'}`}>
                    <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      ))}

      {/* Save bar only when something changed */}
      {changed > 0 && (
        <div role="status" className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-5 py-3 shadow-lg backdrop-blur">
          <p className="text-sm text-slate-700">{changed} unsaved change{changed === 1 ? '' : 's'}</p>
          <div className="flex gap-2">
            <button onClick={() => setPrefs(saved)} disabled={saving} className={secondaryBtnCls}>Discard</button>
            <button onClick={handleSave} disabled={saving} className={primaryBtnCls}><Save size={16} /> {saving ? 'Saving…' : 'Save preferences'}</button>
          </div>
        </div>
      )}
    </div>
  )
}
