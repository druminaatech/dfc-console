'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { LogOut, ShieldCheck } from 'lucide-react'
import { useAuthStore } from '@/store/authStore'
import { TwoFactorSetup } from '@/components/settings/TwoFactor'
import { toast } from '@/store/toastStore'

// Admins and Super Admins land here until 2FA is on; the API refuses everything else for them meanwhile.
export default function SetupTwoFactorPage() {
  const router = useRouter()
  const { hasHydrated, isAuthenticated, user, logout, markTwoFactorDone } = useAuthStore()

  useEffect(() => {
    if (hasHydrated && !isAuthenticated) router.replace('/login')
  }, [hasHydrated, isAuthenticated, router])

  if (!hasHydrated || !isAuthenticated) return null

  const done = () => {
    markTwoFactorDone()
    toast.success('Two-step verification is on', 'You will be asked for a code each time you sign in')
    router.replace('/dashboard')
  }
  const role = user?.role?.replace(/_/g, ' ').toLowerCase()

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text-primary)]">
      <header className="flex items-center gap-3 px-5 py-4 sm:px-8">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[11px] border border-[var(--border)] bg-white">
          <img src="/LOGO.png" alt="" className="h-[78%] w-[78%] object-contain" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-bold">Dada Finance &amp; Corp.</p>
          <p className="text-[13px] text-[var(--text-secondary)]">Loan Management System</p>
        </div>
        <button type="button" onClick={() => { logout(); router.replace('/login') }}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-3.5 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)]">
          <LogOut size={15} aria-hidden />Sign out
        </button>
      </header>

      <main className="mx-auto w-full max-w-xl px-4 pb-12 pt-4 sm:pt-8">
        <section aria-labelledby="setup-2fa-title" className="rounded-3xl bg-white p-6 shadow-[0_10px_40px_-16px_rgba(22,21,31,0.18)] sm:p-8">
          <header className="mb-6 flex flex-col items-center gap-3 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[var(--accent-tint)] text-[var(--accent)]"><ShieldCheck size={26} aria-hidden /></span>
            <h1 id="setup-2fa-title" className="text-2xl font-extrabold tracking-[-0.02em] sm:text-[28px]">Turn on two-step verification</h1>
            <p className="max-w-md text-[15px] text-[var(--text-secondary)] [text-wrap:pretty]">
              {role ? <>As {/^[aeiou]/.test(role) ? 'an' : 'a'} <strong className="font-semibold capitalize text-[var(--text-primary)]">{role}</strong>, you</> : 'You'} need a code from your phone each time you sign in.
              Set it up now to continue{user?.email ? <> as <strong className="break-all font-semibold text-[var(--text-primary)]">{user.email}</strong></> : null}.
            </p>
          </header>
          <TwoFactorSetup onEnabled={done} />
        </section>
      </main>
    </div>
  )
}
