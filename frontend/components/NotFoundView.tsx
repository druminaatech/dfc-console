'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { MaterialIcon as Icon } from '@/components/ui/MaterialIcon'
import { useAuthStore } from '@/store/authStore'
import { clientErrorsApi } from '@/lib/apiService'
import { manrope, jetbrainsMono } from '@/lib/fonts'

const POPULAR = [
  { label: 'Dashboard', href: '/dashboard', icon: 'space_dashboard' },
  { label: 'Customers', href: '/customers/list', icon: 'group' },
  { label: 'Loans', href: '/loans/list', icon: 'payments' },
  { label: 'EMI Collection', href: '/emi/collection', icon: 'point_of_sale' },
]

// #6b6979 instead of the spec's #8a8898 for text: #8a8898 is only ~3.4:1 on white (needs 4.5:1)
const RING = 'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]'
const SECONDARY = 'text-[#5d5b6b] dark:text-[#a09eb0]'
const CARD = 'bg-white border border-[#e3e2ea] dark:bg-[#17161f] dark:border-[#2c2b38]'
const PRIMARY_BTN = `h-[54px] md:h-12 w-full md:w-auto px-6 inline-flex items-center justify-center gap-2 rounded-xl text-base font-bold text-white
                     bg-[#4f46e5] hover:bg-[#4338ca] transition-colors shadow-[0_8px_20px_-8px_rgba(79,70,229,.6)] ${RING}`
const OUTLINE_BTN = `h-[54px] md:h-12 w-full md:w-auto px-6 inline-flex items-center justify-center gap-2 rounded-xl text-base font-bold cursor-pointer
                     ${CARD} text-[#16151f] hover:bg-[#f4f4f8] dark:text-[#ecebf3] dark:hover:bg-white/5 transition-colors ${RING}`

export default function NotFoundView() {
  const router = useRouter()
  const pathname = usePathname() || '/'
  const isAuthenticated = useAuthStore(s => s.isAuthenticated)
  const hasHydrated = useAuthStore(s => s.hasHydrated)
  const headingRef = useRef<HTMLHeadingElement>(null)

  const [address, setAddress] = useState(pathname)
  const [copied, setCopied] = useState(false)
  const [report, setReport] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [query, setQuery] = useState('')

  useEffect(() => {
    // The exact address, including ?query and #hash, which usePathname leaves out
    setAddress(window.location.pathname + window.location.search + window.location.hash)
    document.title = 'Page not found · Dada Finance' // also set by metadata; covers client-side navigations
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1800)
    return () => clearTimeout(t)
  }, [copied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin + address)
      setCopied(true)
    } catch { /* clipboard blocked (e.g. insecure context): leave the button as is */ }
  }

  const goBack = () => {
    // Opened directly (no history to go back to): fall back to a sensible page
    if (window.history.length > 1) window.history.back()
    else router.push(loggedIn ? '/dashboard' : '/login')
  }

  const sendReport = async () => {
    setReport('sending')
    try {
      await clientErrorsApi.reportBrokenLink(address, document.referrer || undefined)
      setReport('sent')
    } catch {
      setReport('error')
    }
  }

  const search = (e: React.FormEvent) => {
    e.preventDefault()
    const q = query.trim()
    if (q) router.push(`/customers/list?search=${encodeURIComponent(q)}`)
  }

  // Auth state comes from localStorage, so it's only known after hydration; until then hide the auth-dependent parts
  const loggedIn = hasHydrated && isAuthenticated

  return (
    <div className={`${manrope.className} min-h-dvh flex flex-col bg-[#f7f7fa] text-[#16151f] dark:bg-[#0f0e17] dark:text-[#ecebf3]`}>
      <header className="px-5 md:px-8 py-4 flex items-center gap-3">
        <div className={`w-9 h-9 shrink-0 rounded-[10px] grid place-items-center ${CARD} dark:bg-white`}>
          <img src="/LOGO.png" alt="" className="w-[78%] h-[78%] object-contain" />
        </div>
        <div className="flex flex-col leading-tight">
          <span className="text-[15px] font-extrabold">Dada Finance</span>
          <span className={`text-xs font-medium ${SECONDARY}`}>Loan Management</span>
        </div>
      </header>

      <main className="flex-1 flex justify-center md:items-center px-5 md:px-8 pt-4 pb-12 md:py-12">
        <div className="w-full max-w-[640px] flex flex-col items-start md:items-center text-left md:text-center">
          <p aria-hidden="true"
            className="select-none font-extrabold leading-[0.85] tracking-[-0.04em] text-[112px] md:text-[168px] min-[1200px]:text-[200px]
                       text-[#eef0ff] [-webkit-text-stroke:2px_#c7c9fb] dark:text-[#4f46e5]/15 dark:[-webkit-text-stroke:2px_#4f46e5]">
            404
          </p>

          <span className={`mt-4 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold ${CARD} ${SECONDARY}`}>
            <span aria-hidden className="w-2 h-2 rounded-full bg-[#f59e0b]" />
            Error 404 · Page not found
          </span>

          <h1 ref={headingRef} tabIndex={-1}
            className="mt-5 text-[28px] md:text-[34px] min-[1200px]:text-[40px] font-extrabold leading-[1.15] tracking-[-0.02em] [text-wrap:balance] focus:outline-none">
            We can&apos;t find that page
          </h1>
          <p className={`mt-3 max-w-[480px] text-[15px] md:text-base min-[1200px]:text-[17px] leading-relaxed ${SECONDARY}`}>
            The link may be out of date, or the page was moved or removed. Your data is safe. Nothing was changed.
          </p>

          {/* The address that failed */}
          <div className={`mt-6 w-full max-w-[480px] h-[52px] flex items-center gap-2 rounded-xl pl-3.5 pr-1 ${CARD}`}>
            <Icon name="link_off" size={20} className="text-[#6b6979] dark:text-[#a09eb0]" />
            <span className="sr-only">Address you tried to open:</span>
            <code title={address} className={`${jetbrainsMono.className} flex-1 min-w-0 truncate text-left text-sm text-[#16151f] dark:text-[#ecebf3]`}>
              {address}
            </code>
            <button type="button" onClick={copy}
              className={`h-11 px-3 shrink-0 inline-flex items-center gap-1.5 rounded-lg text-sm font-bold cursor-pointer transition-colors ${RING}
                ${copied ? 'text-[#15803d] bg-[#e8f6ee]' : 'text-[#4338ca] hover:bg-[#eef0ff] dark:text-[#a5b4fc] dark:hover:bg-white/5'}`}>
              <Icon name={copied ? 'check' : 'content_copy'} size={18} />
              <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          {/* Actions */}
          <div className={`mt-6 w-full flex flex-col md:flex-row md:justify-center gap-3 ${hasHydrated ? '' : 'invisible'}`}>
            {loggedIn ? (
              <>
                <Link href="/dashboard" className={PRIMARY_BTN}><Icon name="space_dashboard" size={20} /> Go to Dashboard</Link>
                <button type="button" onClick={goBack} className={OUTLINE_BTN}><Icon name="arrow_back" size={20} /> Go back</button>
              </>
            ) : (
              <Link href="/login" className={PRIMARY_BTN}><Icon name="login" size={20} /> Go to Login</Link>
            )}
          </div>

          {loggedIn && (
            <>
              <hr className="mt-10 w-full border-0 h-px bg-[#e3e2ea] dark:bg-[#2c2b38]" />

              <form role="search" onSubmit={search} className="mt-8 w-full">
                <label htmlFor="nf-search" className="sr-only">Search customers</label>
                <div className={`h-12 flex items-center gap-2 rounded-xl px-3.5 transition-[border-color,box-shadow] ${CARD}
                                 focus-within:border-[#4f46e5] focus-within:ring-[3px] focus-within:ring-[#4f46e5]/20`}>
                  <Icon name="search" size={20} className="text-[#6b6979] dark:text-[#a09eb0]" />
                  <input id="nf-search" type="search" enterKeyHint="search" autoComplete="off" value={query} onChange={e => setQuery(e.target.value)}
                    placeholder="Search customers, loans, EMI…"
                    className="flex-1 min-w-0 bg-transparent outline-none text-base text-left placeholder:text-[#6b6979] dark:placeholder:text-[#a09eb0]" />
                </div>
              </form>

              <h2 className={`mt-8 w-full text-left md:text-center text-xs font-bold uppercase tracking-[0.08em] ${SECONDARY}`}>Popular pages</h2>
              {/* 4 columns need a little more than 640px so "EMI Collection" isn't cut off */}
              <ul className="mt-3 w-full min-[1200px]:w-[720px] grid grid-cols-1 md:grid-cols-2 min-[1200px]:grid-cols-4 gap-2.5">
                {POPULAR.map(p => (
                  <li key={p.href}>
                    <Link href={p.href}
                      className={`h-12 flex items-center gap-2.5 rounded-xl px-3 text-sm font-bold transition-colors ${CARD}
                                  hover:border-[#c7c9fb] hover:bg-[#f8f8ff] dark:hover:bg-[#4f46e5]/10 ${RING}`}>
                      <Icon name={p.icon} size={20} className="text-[#4f46e5] dark:text-[#a5b4fc]" />
                      <span className="flex-1 min-w-0 truncate text-left">{p.label}</span>
                      <Icon name="chevron_right" size={18} className="text-[#6b6979] dark:text-[#a09eb0]" />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}

          {/* Report */}
          <div className={`mt-10 flex flex-wrap items-center justify-start md:justify-center gap-x-1 gap-y-2 text-sm ${SECONDARY}`}>
            <span>Think this is a mistake?</span>
            <span aria-live="polite" className="inline-flex">
              {report === 'sent' ? (
                <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-bold text-[#15803d] bg-[#e8f6ee]">
                  <Icon name="check_circle" size={18} fill /> Reported. Thanks!
                </span>
              ) : (
                <button type="button" onClick={sendReport} disabled={report === 'sending'}
                  className={`min-h-11 px-2 inline-flex items-center gap-1.5 rounded-lg font-bold cursor-pointer text-[#4338ca] hover:underline
                              disabled:opacity-60 disabled:cursor-wait dark:text-[#a5b4fc] ${RING}`}>
                  <Icon name="flag" size={18} />
                  {report === 'sending' ? 'Reporting…' : report === 'error' ? "Couldn't send. Try again" : 'Report broken link'}
                </button>
              )}
            </span>
          </div>
        </div>
      </main>
    </div>
  )
}
