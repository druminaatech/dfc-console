'use client'
import { useEffect, useState } from 'react'
import { Download, RefreshCw, X } from 'lucide-react'

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

const DISMISS_KEY = 'pwa-install-dismissed'
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !(window as any).MSStream
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true

/** Registers the service worker (production only) and shows the "Install app" and "New version" banners. */
export function PwaProvider() {
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null)
  const [iosHint, setIosHint] = useState(false)
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return
    let reloading = false

    navigator.serviceWorker.register('/sw.js').then((reg) => {
      const watch = (sw: ServiceWorker | null) => {
        sw?.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) setWaiting(sw)
        })
      }
      if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting)
      reg.addEventListener('updatefound', () => watch(reg.installing))
    }).catch(() => {})

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return
      reloading = true
      window.location.reload()
    })
  }, [])

  useEffect(() => {
    if (isStandalone() || localStorage.getItem(DISMISS_KEY)) return
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallEvent(e as InstallEvent) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', () => setInstallEvent(null))
    if (isIos()) setIosHint(true)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  const dismiss = () => { localStorage.setItem(DISMISS_KEY, '1'); setInstallEvent(null); setIosHint(false) }
  const install = async () => {
    if (!installEvent) return
    await installEvent.prompt()
    await installEvent.userChoice
    setInstallEvent(null)
  }

  const bar = 'fixed left-1/2 -translate-x-1/2 z-[9999] flex items-center gap-3 rounded-2xl px-4 py-3 text-sm shadow-xl [background:var(--card,#fff)] [color:var(--text-primary,#111)] [border:1px_solid_var(--border,#e5e7eb)]'
  const btn = 'h-8 px-3 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 [background:var(--accent-fill,#462C7D)]'

  return (
    <>
      {waiting && (
        <div className={`${bar} bottom-4`}>
          <RefreshCw size={16} />
          <span>A new version is available.</span>
          <button className={btn} onClick={() => waiting.postMessage('SKIP_WAITING')}>Refresh</button>
        </div>
      )}
      {!waiting && installEvent && (
        <div className={`${bar} bottom-4`}>
          <Download size={16} />
          <span>Install Dada Finance on this device</span>
          <button className={btn} onClick={install}>Install</button>
          <button onClick={dismiss} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}
      {!waiting && !installEvent && iosHint && (
        <div className={`${bar} bottom-4`}>
          <Download size={16} />
          <span>To install: tap Share, then “Add to Home Screen”.</span>
          <button onClick={dismiss} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}
    </>
  )
}
