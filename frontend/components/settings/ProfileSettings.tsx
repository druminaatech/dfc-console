'use client'
import { useState, useEffect, useCallback, type ReactNode } from 'react'
import { Send, Lock, Clock, XCircle, CheckCircle2, Mail, BadgeCheck } from 'lucide-react'
import { inputCls, primaryBtnCls, secondaryBtnCls } from './ui'
import PhotoCapture from './PhotoCapture'
import { profileApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'

type Form = { name: string; phone: string; department: string }
const EMPTY: Form = { name: '', phone: '', department: '' }
const input = `${inputCls} h-11`

// One labelled row: label and hint on the left, control on the right (stacks on mobile)
function Row({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
  <div className="grid gap-2 py-5 md:grid-cols-[220px_1fr] md:gap-8">
    <div>
      <label htmlFor={id} className="text-sm font-medium text-slate-900">{label}</label>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
    <div className="min-w-0 max-w-md">{children}</div>
  </div>
  )
}

export default function ProfileSettings() {
  const [saved, setSaved] = useState<Form>(EMPTY)
  const [form, setForm] = useState<Form>(EMPTY)
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoKey, setPhotoKey] = useState(0) // remount PhotoCapture on discard
  const [account, setAccount] = useState<{ email: string; role: string; photoUrl: string | null }>({ email: '', role: '', photoUrl: null })
  const [request, setRequest] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(false)
    try {
      const [u, r] = await Promise.all([profileApi.me(), profileApi.mine()])
      const f = { name: u.name || '', phone: u.phone || '', department: u.department || '' }
      setSaved(f)
      setForm(f)
      setAccount({ email: u.email || '', role: u.role || '', photoUrl: u.photoUrl })
      setRequest(r)
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { load() }, [load])

  const pending = request?.status === 'PENDING'
  const dirty = !!photo || (Object.keys(form) as (keyof Form)[]).some((k) => form[k] !== saved[k])
  const phoneError = form.phone && !/^[6-9]\d{9}$/.test(form.phone) ? 'Enter a valid 10-digit mobile number' : ''
  // A new number must be proven with an OTP sent to it before the request can go in
  const [otp, setOtp] = useState({ sentTo: '', code: '', verified: '', busy: false, error: '' })
  const needsOtp = !!form.phone && form.phone !== saved.phone && !phoneError
  const phoneOk = !needsOtp || otp.verified === form.phone
  const canSubmit = dirty && !pending && form.name.trim().length >= 2 && !phoneError && phoneOk && !saving

  const sendOtp = async () => {
    setOtp(o => ({ ...o, busy: true, error: '' }))
    try {
      await profileApi.sendPhoneOtp(form.phone)
      setOtp(o => ({ ...o, sentTo: form.phone, code: '', busy: false }))
      toast.success('Code sent', `Check the SMS on ${form.phone}`)
    } catch (e: any) { setOtp(o => ({ ...o, busy: false, error: e?.message || 'Could not send the code' })) }
  }
  const verifyOtp = async () => {
    setOtp(o => ({ ...o, busy: true, error: '' }))
    try {
      await profileApi.verifyPhoneOtp(form.phone, otp.code)
      setOtp(o => ({ ...o, verified: form.phone, busy: false }))
    } catch (e: any) { setOtp(o => ({ ...o, busy: false, code: '', error: e?.message || 'That code did not work' })) }
  }

  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const discard = () => { setForm(saved); setPhoto(null); setPhotoKey((k) => k + 1) }

  const submit = async () => {
    setSaving(true)
    try {
      const fd = new FormData()
      fd.append('name', form.name.trim())
      fd.append('phone', form.phone.trim())
      fd.append('department', form.department.trim())
      if (photo) fd.append('photo', photo)
      await profileApi.submit(fd)
      toast.success('Sent for approval', 'Your changes will apply once an administrator approves them')
      setPhoto(null)
      setPhotoKey((k) => k + 1)
      await load()
    } catch (e: any) {
      toast.error('Could not submit', e?.message || 'Please try again') // form values are kept
    } finally {
      setSaving(false)
    }
  }

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: k === 'phone' ? e.target.value.replace(/\D/g, '').slice(0, 10) : e.target.value })
  const initials = saved.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'U'

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse" aria-busy="true">
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="h-24 bg-slate-100" />
          <div className="px-6 pb-6 -mt-12 flex items-end gap-6"><div className="w-28 h-28 rounded-full bg-slate-200 ring-4 ring-white" /><div className="h-5 w-48 rounded bg-slate-200 mb-4" /></div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">{[0, 1, 2].map((i) => <div key={i} className="h-11 rounded-lg bg-slate-100" />)}</div>
      </div>
    )
  }
  if (loadError) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 flex items-center justify-between gap-4">
        <p className="text-sm text-red-700">Couldn&apos;t load your profile.</p>
        <button onClick={load} className={secondaryBtnCls}>Retry</button>
      </div>
    )
  }

  const rejected = request?.status === 'REJECTED'
  const status = pending
    ? { label: 'Awaiting approval', cls: 'bg-amber-50 text-amber-800 ring-amber-200', Icon: Clock }
    : rejected
      ? { label: 'Last request rejected', cls: 'bg-red-50 text-red-700 ring-red-200', Icon: XCircle }
      : { label: 'Up to date', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', Icon: CheckCircle2 }
  const role = account.role ? account.role.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : '—'

  return (
    <div className="space-y-6">
      {/* Identity header */}
      <section aria-label="Your profile" className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div aria-hidden className="h-24 bg-gradient-to-r from-[var(--accent-tint-md)] via-[var(--accent-tint)] to-transparent" />
        <div className="px-6 pb-6 -mt-14">
          <PhotoCapture
            key={photoKey}
            onChange={setPhoto}
            disabled={pending || saving}
            current={account.photoUrl
               
              ? <img src={account.photoUrl} alt="Current profile photo" className="w-full h-full object-cover" />
              : <span className="w-full h-full flex items-center justify-center bg-[var(--accent-fill)] text-3xl font-semibold text-white">{initials}</span>}
          >
            <h3 className="text-xl font-semibold text-slate-900 truncate">{saved.name || 'No name set'}</h3>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-sm text-slate-500 sm:justify-start">
              <span className="inline-flex items-center gap-1.5 min-w-0"><Mail size={14} aria-hidden /><span className="truncate">{account.email}</span></span>
              <span className="inline-flex items-center gap-1.5"><BadgeCheck size={14} aria-hidden />{role}</span>
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${status.cls}`}>
                <status.Icon size={12} aria-hidden />{status.label}
              </span>
            </div>
          </PhotoCapture>
        </div>
        {(pending || rejected) && (
          <p role="status" className={`border-t px-6 py-3 text-sm ${pending ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
            {pending
              ? 'Your changes are waiting for an administrator. You can edit again once they are reviewed.'
              : `Your last request was rejected${request.rejectReason ? `: ${request.rejectReason}` : '.'}`}
          </p>
        )}
      </section>

      {/* Editable details */}
      <section aria-labelledby="personal-title" className="rounded-xl border border-slate-200 bg-white">
        <header className="px-6 pt-5">
          <h3 id="personal-title" className="text-base font-semibold text-slate-900">Personal information</h3>
          <p className="mt-0.5 text-sm text-slate-500">Changes to your name, phone, department or photo are applied after an administrator approves them.</p>
        </header>

        <fieldset disabled={pending || saving} className="min-w-0 px-6 divide-y divide-slate-100">
          <Row id="profile-name" label="Full name" hint="As it should appear on receipts and reports">
            <input id="profile-name" required maxLength={100} autoComplete="name" value={form.name} onChange={set('name')} className={input} />
          </Row>

          <Row id="profile-phone" label="Phone number" hint="Optional. A new number is confirmed with an SMS code.">
            <div className="flex gap-2">
              <input id="profile-phone" type="tel" inputMode="numeric" maxLength={10} autoComplete="tel" placeholder="9876543210" value={form.phone} onChange={set('phone')}
                aria-invalid={!!phoneError} aria-describedby="profile-phone-msg" className={input} />
              {needsOtp && otp.verified !== form.phone && otp.sentTo !== form.phone && (
                <button type="button" onClick={sendOtp} disabled={otp.busy} className={`${secondaryBtnCls} h-11 shrink-0`}>{otp.busy ? 'Sending…' : 'Send code'}</button>
              )}
            </div>
            <p id="profile-phone-msg" className={`mt-1.5 text-xs ${phoneError ? 'text-red-600' : 'text-slate-500'}`}>
              {phoneError || (needsOtp && otp.verified !== form.phone ? 'Verify the new number before submitting' : '10-digit mobile number')}
            </p>
            {needsOtp && (otp.verified === form.phone ? (
              <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-emerald-700"><CheckCircle2 size={14} aria-hidden />Number verified</p>
            ) : otp.sentTo === form.phone && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-3">
                <label htmlFor="profile-otp" className="text-xs font-medium text-slate-700">Code sent by SMS</label>
                <input id="profile-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={8} placeholder="••••••" value={otp.code}
                  onChange={e => setOtp(o => ({ ...o, code: e.target.value.replace(/\D/g, ''), error: '' }))} className={`${inputCls} w-32 tracking-widest`} />
                <button type="button" onClick={verifyOtp} disabled={otp.busy || otp.code.length < 4} className={secondaryBtnCls}>Verify</button>
                <button type="button" onClick={sendOtp} disabled={otp.busy} className="text-xs font-medium text-[var(--accent)] hover:underline">Resend</button>
              </div>
            ))}
            {otp.error && needsOtp && <p role="alert" className="mt-2 text-xs text-red-600">{otp.error}</p>}
          </Row>

          <Row id="profile-department" label="Department" hint="Optional">
            <input id="profile-department" maxLength={100} value={form.department} onChange={set('department')} className={input} />
          </Row>

          <div className="grid gap-2 py-5 md:grid-cols-[220px_1fr] md:gap-8">
            <div>
              <p className="text-sm font-medium text-slate-900">Email and role</p>
              <p className="mt-0.5 text-xs text-slate-500">Managed by your administrator</p>
            </div>
            <dl className="grid gap-3 sm:grid-cols-2 max-w-md text-sm">
              {[['Email', account.email], ['Role', role]].map(([label, value]) => (
                <div key={label} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 h-11 min-w-0">
                  <Lock size={14} className="text-slate-400 shrink-0" aria-hidden />
                  <dt className="sr-only">{label}</dt>
                  <dd className="truncate text-slate-700">{value || '—'}</dd>
                </div>
              ))}
            </dl>
          </div>
        </fieldset>

        {/* Save bar stays visible while scrolling */}
        <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-t border-slate-200 bg-white/95 backdrop-blur rounded-b-xl">
          <p className="text-xs text-slate-500">{pending ? 'Editing is locked until your request is reviewed.' : dirty ? 'You have unsaved changes.' : 'No changes yet.'}</p>
          <div className="flex gap-3">
            {dirty && !pending && <button onClick={discard} disabled={saving} className={secondaryBtnCls}>Discard</button>}
            <button onClick={submit} disabled={!canSubmit} className={primaryBtnCls}>
              <Send size={16} /> {saving ? 'Submitting…' : 'Submit for approval'}
            </button>
          </div>
        </footer>
      </section>
    </div>
  )
}
