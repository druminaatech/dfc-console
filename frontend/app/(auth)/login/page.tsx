'use client'
import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTheme } from 'next-themes'
import { ShieldCheck, KeyRound, Smartphone, ChevronRight, AlertCircle, ArrowLeft } from 'lucide-react'
import { CodeInput, type CodeInputHandle } from '@/components/auth/CodeInput'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/toastStore'

// Implements Claude Design "Login Redesign" turn 1 (1a desktop · 1b tablet · 1c mobile)

const SLIDES = [
  { title: 'Loans, simplified', body: 'Manage applications, approvals and repayments from one place.', img: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?w=1600&q=80' },
  { title: 'Real-time Analytics', body: 'Track loan performance and customer insights instantly with live dashboards.', img: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=1600&q=80' },
  { title: 'Secure by default', body: 'Role-based access and audit trails keep every record protected.', img: 'https://images.unsplash.com/photo-1563013544-824ae1b704d3?w=1600&q=80' },
]

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('')
const CODE_ROT = [-14, 8, -6, 12, -10]

// Desktop breakpoint is 1200px (spec), so `min-[1200px]:` is used instead of Tailwind's 1280px `xl:`
const field =
  'w-full h-[52px] px-3.5 md:px-4 text-[15px] rounded-xl border border-[#e3e2ea] bg-white text-[#16151f] placeholder:text-[#9a98a8] ' +
  'outline-none transition-[border-color,box-shadow] focus:border-[#4f46e5] focus:ring-[3px] focus:ring-[#4f46e5]/20 ' +
  'dark:bg-[#17161f] dark:border-[#2c2b38] dark:text-[#ecebf3]'
const label = 'text-[15px] font-semibold text-[#16151f] dark:text-[#ecebf3]'
const link = 'font-semibold text-[#4338ca] hover:text-[#312e81] hover:underline dark:text-[#818cf8] dark:hover:text-[#a5b4fc]'
const muted = 'text-[#5d5b6b] dark:text-[#a09eb0]'

function ThemeToggle({ className = '' }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const dark = mounted && resolvedTheme === 'dark'
  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? 'light' : 'dark')}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={`w-11 h-11 shrink-0 grid place-items-center rounded-xl border text-lg cursor-pointer transition-colors ${className}`}
    >
      <span aria-hidden>{dark ? '☀' : '☾'}</span>
    </button>
  )
}

const plainToggle = 'bg-white border-[#e3e2ea] text-[#16151f] hover:bg-[#f1f1f6] dark:bg-[#17161f] dark:border-[#2c2b38] dark:text-[#ecebf3] dark:hover:bg-[#201f2b]'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [loading, setLoading] = useState(false)
  const [activeSlide, setActiveSlide] = useState(0)
  const [code, setCode] = useState('')
  const [captchaInput, setCaptchaInput] = useState('')
  const [captchaError, setCaptchaError] = useState('')
  // Second step for accounts with 2FA: the same request is sent again with a code
  const [step, setStep] = useState<'password' | 'code'>('password')
  const [otp, setOtp] = useState('')
  const [useRecovery, setUseRecovery] = useState(false)
  const [otpError, setOtpError] = useState('')
  const codeRef = useRef<CodeInputHandle>(null)
  const { login } = useAuthStore()
  const router = useRouter()

  useEffect(() => setCode(newCode()), []) // client-only, avoids an SSR hydration mismatch

  useEffect(() => {
    const t = setInterval(() => setActiveSlide(s => (s + 1) % SLIDES.length), 5000)
    return () => clearInterval(t)
  }, [activeSlide]) // restarts the timer after a manual dot click

  const refreshCaptcha = () => {
    setCode(newCode())
    setCaptchaInput('')
    setCaptchaError('')
  }

  const backToPassword = () => { setStep('password'); setOtp(''); setOtpError(''); setUseRecovery(false); setPassword(''); refreshCaptcha() }
  const switchMethod = () => { setUseRecovery(r => !r); setOtp(''); setOtpError('') }

  const handleSubmit = (e: React.FormEvent) => { e.preventDefault(); run(otp) }

  // `codeValue` is passed in so the digit boxes can verify the moment the last digit lands
  const run = async (codeValue: string) => {
    if (loading) return
    if (step === 'password' && captchaInput.trim().toUpperCase() !== code) {
      refreshCaptcha()
      setCaptchaError('Incorrect code. Please try again.')
      return
    }
    if (step === 'code' && !(useRecovery ? /^[a-z0-9]{5}-[a-z0-9]{5}$/.test(codeValue.trim()) : /^\d{6}$/.test(codeValue))) {
      setOtpError(useRecovery ? 'Enter the full recovery code, like abcde-fghij.' : 'Enter all 6 digits.')
      codeRef.current?.shake()
      return
    }
    setCaptchaError('')
    setOtpError('')
    setLoading(true)
    try {
      const second = step === 'code' ? (useRecovery ? { recoveryCode: codeValue.trim() } : { totpCode: codeValue }) : undefined
      const result = await login(email, password, second)
      if (result === '2fa') {
        setStep('code')
      } else if (result === 'ok') {
        const mustSetUp = useAuthStore.getState().user?.twoFactorSetupRequired
        toast.success('Welcome back!', mustSetUp ? 'Set up two-factor authentication to continue' : 'Redirecting to dashboard...')
        router.push(mustSetUp ? '/setup-2fa' : '/dashboard')
      } else {
        toast.error('Login Failed', 'Invalid email or password.')
        refreshCaptcha()
      }
    } catch (err: any) {
      const msg: string = err?.message ?? ''
      if (err instanceof TypeError || /fetch|network/i.test(msg)) {
        toast.error('Server Unreachable', 'Cannot connect to the server. Please ensure the backend is running.')
      } else if (step === 'code' && /verification code/i.test(msg)) {
        // Shown under the boxes, not as a toast, so it stays next to what needs fixing
        setOtpError(useRecovery ? 'That recovery code isn’t valid or was already used.' : 'That code didn’t work. Enter the newest code from your app.')
        setOtp('')
        codeRef.current?.shake()
        setTimeout(() => codeRef.current?.focus(), 0)
      } else {
        toast.error('Login Failed', msg || 'Invalid email or password.')
        // A failed password check (or a lockout) after the code step starts over
        if (step === 'code') backToPassword()
      }
      if (step === 'password') refreshCaptcha()
    } finally {
      setLoading(false)
    }
  }

  const slide = SLIDES[activeSlide]

  return (
    <div className="min-h-dvh flex flex-col min-[1200px]:flex-row bg-[#f7f7fa] text-[#16151f] dark:bg-[#0f0e17] dark:text-[#ecebf3]">

      {/* ── 1c Mobile top bar ───────────────────────────────────────── */}
      <header className="md:hidden flex items-center gap-3 px-5 pt-4 pb-2">
        <div className="w-10 h-10 shrink-0 rounded-[11px] bg-white border border-[#e3e2ea] grid place-items-center dark:border-[#2c2b38]">
          <img src="/LOGO.png" alt="" className="w-[78%] h-[78%] object-contain" />
        </div>
        <div className="min-w-0 flex-1 flex flex-col gap-px">
          <span className="text-base font-bold truncate">Dada Finance &amp; Corp.</span>
          <span className={`text-[13px] ${muted}`}>Loan Management System</span>
        </div>
        <ThemeToggle className={plainToggle} />
      </header>

      {/* ── Hero: 1b tablet band / 1a desktop left 56% ─────────────── */}
      <section aria-label="Highlights" className="hidden md:block p-4 pb-0 min-[1200px]:pb-4 min-[1200px]:w-[56%] min-[1200px]:shrink-0">
        <div className="relative h-[380px] min-[1200px]:h-full rounded-3xl overflow-hidden bg-[#6b6a66]">
          {SLIDES.map((s, i) => (
            <img key={s.img} src={s.img} alt="" className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${i === activeSlide ? 'opacity-100' : 'opacity-0'}`} />
          ))}
          <div aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,rgba(10,9,20,.4)_0%,rgba(10,9,20,0)_35%,rgba(10,9,20,.75)_100%)]
                                      min-[1200px]:bg-[linear-gradient(180deg,rgba(10,9,20,.35)_0%,rgba(10,9,20,0)_25%,rgba(10,9,20,0)_50%,rgba(10,9,20,.75)_100%)]" />

          <div className="absolute top-6 left-7 right-6 min-[1200px]:top-8 min-[1200px]:left-9 flex items-center gap-3 min-[1200px]:gap-3.5 text-white">
            <div className="w-10 h-10 min-[1200px]:w-11 min-[1200px]:h-11 shrink-0 rounded-[11px] min-[1200px]:rounded-xl bg-white grid place-items-center">
              <img src="/LOGO.png" alt="" className="w-[78%] h-[78%] object-contain" />
            </div>
            <div className="flex-1 flex flex-col gap-0.5">
              <span className="text-lg min-[1200px]:text-[19px] font-bold">Dada Finance &amp; Corporation</span>
              <span className="text-sm opacity-85">Loan Management System</span>
            </div>
            <ThemeToggle className="min-[1200px]:hidden text-white bg-white/15 border-white/30 hover:bg-white/25" />
          </div>

          <div className="absolute left-8 right-8 bottom-7 min-[1200px]:left-11 min-[1200px]:right-11 min-[1200px]:bottom-11 text-white
                          flex items-end justify-between gap-6 min-[1200px]:flex-col min-[1200px]:items-start min-[1200px]:justify-end min-[1200px]:gap-3">
            <div className="flex flex-col gap-2 min-[1200px]:gap-3" aria-live="polite">
              <h2 className="text-[34px] min-[1200px]:text-[48px] font-extrabold tracking-[-0.02em] leading-[1.1]">{slide.title}</h2>
              <p className="text-[17px] min-[1200px]:text-[19px] leading-normal max-w-[460px] min-[1200px]:max-w-[520px] opacity-90 [text-wrap:pretty]">{slide.body}</p>
            </div>
            <div className="flex gap-2 shrink-0 pb-2 min-[1200px]:pb-0 min-[1200px]:mt-3">
              {SLIDES.map((s, i) => (
                <button
                  key={s.title}
                  type="button"
                  onClick={() => setActiveSlide(i)}
                  aria-label={`Show slide: ${s.title}`}
                  aria-current={i === activeSlide}
                  className={`h-2 rounded cursor-pointer transition-all duration-300 ${i === activeSlide ? 'w-7 bg-white' : 'w-2 bg-white/50 hover:bg-white/75'}`}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Form column ─────────────────────────────────────────────── */}
      <main className="relative flex-1 flex flex-col px-5 md:px-10 min-[1200px]:items-center min-[1200px]:justify-center min-[1200px]:p-10">
        <ThemeToggle className={`hidden min-[1200px]:grid absolute top-7 right-7 ${plainToggle}`} />

        <div className="w-full max-w-[480px] mx-auto pt-9 md:pt-14 min-[1200px]:max-w-[400px] min-[1200px]:pt-0 flex flex-col gap-7 md:gap-8">
          {step === 'code' ? (
            <div className="flex flex-col items-center gap-3 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[#eef0ff] text-[#4f46e5] dark:bg-[#4f46e5]/15 dark:text-[#a5b4fc]">
                {useRecovery ? <KeyRound size={26} aria-hidden /> : <ShieldCheck size={26} aria-hidden />}
              </span>
              <h1 className="text-[28px] md:text-[32px] font-extrabold tracking-[-0.02em] leading-tight">
                {useRecovery ? 'Use a recovery code' : 'Two-step verification'}
              </h1>
              <p id="otp-hint" className={`text-[15px] md:text-base [text-wrap:pretty] ${muted}`}>
                {useRecovery ? 'Enter one of the recovery codes you saved when you set up two-step verification. Each code works once.' : 'Enter the 6-digit code from your authenticator app for'}
                {!useRecovery && <><br /><strong className="font-semibold text-[#16151f] dark:text-[#ecebf3] break-all">{email}</strong></>}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 md:gap-2">
              <h1 className="text-[30px] md:text-[34px] min-[1200px]:text-[36px] font-extrabold tracking-[-0.02em] leading-tight">Welcome back</h1>
              <p className={`text-base md:text-[17px] [text-wrap:pretty] ${muted}`}>Sign in to your Loan Management System dashboard.</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-7 md:gap-8">
            {step === 'code' ? (
            <div className="flex flex-col gap-3">
              {useRecovery ? (
                <>
                  <label htmlFor="otp" className={label}>Recovery code</label>
                  <input id="otp" autoFocus aria-describedby={otpError ? 'otp-hint otp-error' : 'otp-hint'} aria-invalid={!!otpError} spellCheck={false}
                    autoComplete="off" autoCapitalize="none" maxLength={11} placeholder="abcde-fghij" disabled={loading}
                    value={otp}
                    onChange={e => {
                      // Lower-case, letters and digits only, with the dash added after the 5th character
                      const raw = e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)
                      setOtp(raw.length > 5 ? `${raw.slice(0, 5)}-${raw.slice(5)}` : raw)
                      setOtpError('')
                    }}
                    className={`${field} h-14 text-center font-mono text-xl tracking-[0.15em] ${otpError ? '!border-[#dc2626]' : ''}`} />
                </>
              ) : (
                <CodeInput ref={codeRef} value={otp} autoFocus disabled={loading} invalid={!!otpError}
                  labelledBy="otp-hint" describedBy={otpError ? 'otp-error' : undefined}
                  onChange={v => { setOtp(v); setOtpError('') }} onComplete={run} />
              )}
              <p id="otp-error" role="alert" className={`flex items-center justify-center gap-1.5 text-center text-[15px] text-[#dc2626] min-h-[22px] ${otpError ? '' : 'invisible'}`}>
                {otpError && <><AlertCircle size={16} aria-hidden className="shrink-0" />{otpError}</>}
              </p>
            </div>
            ) : (
            <div className="flex flex-col gap-[18px] md:gap-5">
              <div className="flex flex-col gap-2">
                <label htmlFor="email" className={label}>Email</label>
                <input id="email" type="email" inputMode="email" autoComplete="username" required
                  value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" className={field} />
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between">
                  <label htmlFor="password" className={label}>Password</label>
                  <Link href="/forgot-password" className={`hidden md:inline text-sm ${link}`}>Forgot password?</Link>
                </div>
                <div className="relative">
                  <input id="password" type={showPwd ? 'text' : 'password'} autoComplete="current-password" required
                    value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password"
                    className={`${field} pr-20`} />
                  <button type="button" onClick={() => setShowPwd(p => !p)} aria-pressed={showPwd}
                    aria-label={showPwd ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 h-10 px-3 rounded-lg text-sm font-semibold cursor-pointer
                               bg-[#f1f1f6] text-[#4338ca] hover:bg-[#e8e7f3] dark:bg-[#24232f] dark:text-[#a5b4fc] dark:hover:bg-[#2c2b38]">
                    {showPwd ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="captcha" className={label}>Security check</label>
                <div className="flex flex-wrap md:flex-nowrap gap-2">
                  <div role="img" aria-label="Security code"
                    className="flex-1 md:flex-none md:basis-[140px] min-[1200px]:basis-[132px] h-[52px] rounded-xl flex items-center justify-center gap-1.5 md:gap-1
                               select-none font-[Georgia,serif] font-bold text-[22px] text-[#3b33b8]
                               bg-[repeating-linear-gradient(-30deg,#e8e6fb_0_6px,#efeefc_6px_12px)]">
                    {code.split('').map((ch, i) => (
                      <span key={i} className="inline-block" style={{ transform: `rotate(${CODE_ROT[i]}deg) translateY(${i % 2 ? 3 : -3}px)` }}>{ch}</span>
                    ))}
                  </div>
                  <button type="button" onClick={refreshCaptcha} title="New code" aria-label="Generate a new security code"
                    className="shrink-0 w-[52px] h-[52px] grid place-items-center rounded-xl border border-[#e3e2ea] bg-white text-xl cursor-pointer
                               text-[#5d5b6b] hover:text-[#4338ca] hover:border-[#4f46e5] dark:bg-[#17161f] dark:border-[#2c2b38] dark:text-[#a09eb0]">
                    <span aria-hidden>↻</span>
                  </button>
                  <input id="captcha" type="text" required maxLength={5} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                    value={captchaInput} onChange={e => { setCaptchaInput(e.target.value.toUpperCase()); setCaptchaError('') }}
                    placeholder="Enter code" aria-invalid={!!captchaError} aria-describedby={captchaError ? 'captcha-error' : undefined}
                    className={`${field} basis-full md:basis-auto md:flex-1 md:min-w-0 tracking-[0.08em] md:tracking-[0.1em] ${captchaError ? '!border-[#dc2626]' : ''}`} />
                </div>
                {captchaError && <p id="captcha-error" role="alert" className="text-[15px] text-[#dc2626]">{captchaError}</p>}
              </div>
            </div>
            )}

            <div className="flex flex-col items-center gap-4">
              <button type="submit" disabled={loading}
                className="h-14 min-[1200px]:h-[54px] w-full rounded-[14px] md:rounded-xl bg-[#4f46e5] text-white text-[17px] font-bold cursor-pointer transition-colors
                           shadow-[0_8px_20px_-8px_rgba(79,70,229,.6)] hover:bg-[#4338ca]
                           focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#4f46e5]/30 disabled:opacity-70 disabled:cursor-wait">
                {loading ? (step === 'code' ? 'Verifying…' : 'Signing in…') : step === 'code' ? 'Verify' : 'Sign in'}
              </button>
              {step === 'code' ? (
                <>
                  <button type="button" onClick={switchMethod}
                    className="group w-full flex items-center gap-3 rounded-xl border border-[#e3e2ea] bg-white p-3.5 text-left cursor-pointer transition-colors
                               hover:border-[#c7c4f5] hover:bg-[#f7f7ff] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#4f46e5]/25
                               dark:bg-[#17161f] dark:border-[#2c2b38] dark:hover:bg-[#1d1c28]">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#f1f1f6] text-[#4f46e5] dark:bg-[#24232f] dark:text-[#a5b4fc]">
                      {useRecovery ? <Smartphone size={19} aria-hidden /> : <KeyRound size={19} aria-hidden />}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[15px] font-semibold">{useRecovery ? 'Have your phone?' : 'Lost your phone?'}</span>
                      <span className={`block text-sm ${muted}`}>{useRecovery ? 'Use the code from your authenticator app' : 'Use one of your saved recovery codes'}</span>
                    </span>
                    <ChevronRight size={18} aria-hidden className="text-[#9a98a8] transition-transform group-hover:translate-x-0.5" />
                  </button>
                  <button type="button" onClick={backToPassword} className={`min-h-11 inline-flex items-center gap-1.5 text-[15px] ${link}`}>
                    <ArrowLeft size={16} aria-hidden />Not you? Sign in with another account
                  </button>
                </>
              ) : (
                <Link href="/forgot-password" className={`md:hidden min-h-11 p-3 flex items-center text-[15px] ${link}`}>
                  Forgot password?
                </Link>
              )}
            </div>
          </form>
        </div>

        <footer className="mt-auto pt-8 pb-7 text-center text-[13px] md:text-sm text-[#8a8898]
                           min-[1200px]:absolute min-[1200px]:bottom-7 min-[1200px]:p-0 min-[1200px]:mt-0">
          Copyright © 2025 Dada Finance &amp; Corporation
        </footer>
      </main>
    </div>
  )
}
