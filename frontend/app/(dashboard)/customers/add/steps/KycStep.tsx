'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ShieldCheck, ExternalLink, Loader2, AlertCircle, Clock, XCircle, CheckCircle2, Keyboard, Copy } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { PhotoCapture } from '@/components/ui/PhotoCapture'
import { AadhaarField } from '@/components/ui/AadhaarField'
import { digilockerApi, customerDraftsApi } from '@/lib/apiService'
import API_BASE_URL, { API_ENDPOINTS } from '@/lib/api'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/toastStore'
import { useCustomerDraftStore, KycData } from '@/store/customerDraftStore'

interface Props {
  onNext: (kycData: KycData) => void
  onSkip: () => void
}

/** Aadhaar details as returned by the backend (number already masked, photo is base64) */
interface AadhaarReview {
  name: string; dob: string; gender: string; maskedUid: string | null
  co: string; house: string; street: string; lm: string; loc: string
  vtc: string; dist: string; state: string; pc: string; photo: string
}

/** A typed detail that differs from Aadhaar */
type Mismatch = { field: 'name' | 'dob'; typed: string }

type Phase = 'idle' | 'consent' | 'done' | 'manual' | 'starting' | 'waiting' | 'applying' | 'review' | 'error'

// The backend stores this exact text with the customer's consent (digilocker.service.js). Change both together.
const CONSENT_VERSION = 'digilocker-1.0'
const CONSENT_TEXT = 'I agree that DFC may get my name, date of birth, gender, address, photo and masked Aadhaar number from DigiLocker to verify my identity for my loan application.'

const SESSION_WARN_SECONDS = 2 * 60 // the server says how long the link lasts
const REVIEW_WARN_SECONDS = 60      // saved-details window is only 5 minutes long
// Rely on tab focus / the return page's message and keep the timer slow
const FALLBACK_POLL_MS = 30_000
const FOCUS_THROTTLE_MS = 5_000
// localStorage, not sessionStorage: a phone can kill the backgrounded PWA while the customer is in DigiLocker
const RESUME_KEY = 'kyc_review_session'
const PENDING_KEY = 'kyc_pending_session' // "sessionId|draftId|expiresAt", set until consent is read

const GENDER: Record<string, string> = { M: 'Male', F: 'Female', T: 'Other', O: 'Other' }
const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

/**
 * Aadhaar KYC. Two routes:
 *  - DigiLocker: consent -> the customer signs in with the link -> backend reads the Aadhaar details -> staff check
 *    them and choose the customer photo -> only then does the server save KYC as verified.
 *  - Manual: staff type the Aadhaar number; saved as NOT verified.
 * Parsed details are kept server-side for 5 minutes, so a lapsed session or refresh doesn't restart consent.
 */
export default function KycStep({ onNext }: Props) {
  const { draftId, kyc, setKyc, setPersonal } = useCustomerDraftStore()
  // Drafts saved before `source` existed: a verified KYC can only have come from DigiLocker
  const savedSource = kyc.source ?? (kyc.verified ? 'digilocker' : undefined)
  const token = useAuthStore(s => s.token)
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState('')
  const [review, setReview] = useState<AadhaarReview | null>(null)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [mismatch, setMismatch] = useState<Mismatch[]>([])
  const [link, setLink] = useState('') // kept in memory only: it lets the customer into this session
  const [agreed, setAgreed] = useState(false)
  const [newUser, setNewUser] = useState(false)
  const [manualAadhaar, setManualAadhaar] = useState('')
  const [busy, setBusy] = useState(false)

  const deadline = useRef(0)
  const warned = useRef(false)
  const checking = useRef(false)
  const lastCheck = useRef(0)
  const cleanup = useRef<(() => void) | null>(null)

  const stop = useCallback(() => { cleanup.current?.(); cleanup.current = null }, [])
  useEffect(() => stop, [stop])

  const fail = useCallback((msg: string) => {
    stop(); localStorage.removeItem(RESUME_KEY); localStorage.removeItem(PENDING_KEY); setLink(''); setSecondsLeft(null); setError(msg); setPhase('error')
  }, [stop])

  // Countdown. Waiting: DigiLocker session (alert at 5 min). Review: saved-details window (alert at 1 min).
  useEffect(() => {
    if (phase !== 'waiting' && phase !== 'review') return
    const warnAt = phase === 'waiting' ? SESSION_WARN_SECONDS : REVIEW_WARN_SECONDS
    const tick = () => {
      const left = Math.max(0, Math.round((deadline.current - Date.now()) / 1000))
      setSecondsLeft(left)
      if (left <= warnAt && left > 0 && !warned.current) {
        warned.current = true
        toast.warning(
          phase === 'waiting' ? 'DigiLocker session expiring' : 'Saved details expiring',
          phase === 'waiting' ? 'Less than 2 minutes left. Finish the verification soon.' : 'Less than 1 minute left. Confirm now or you will need to start again.',
        )
      }
      if (left === 0) fail(phase === 'waiting' ? 'DigiLocker session expired. Please start again.' : 'The saved details expired. Please start again.')
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [phase, fail])

  const showReview = useCallback((res: { aadhaar: AadhaarReview; mismatch: Mismatch[]; reviewExpiresAt: string }, sid: string) => {
    deadline.current = new Date(res.reviewExpiresAt).getTime()
    warned.current = false
    setSessionId(sid)
    setLink('')
    setReview(res.aadhaar)
    setMismatch(res.mismatch)
    localStorage.removeItem(PENDING_KEY)
    localStorage.setItem(RESUME_KEY, sid)
    setPhase('review')
  }, [])

  // Coming back (Back button from Personal & Bank): show the KYC already captured instead of starting over
  useEffect(() => {
    if (phase === 'idle' && savedSource) setPhase('done')
  }, [phase, savedSource])

  const loadReview = useCallback(async (sid: string) => {
    setPhase('applying')
    try {
      showReview(await digilockerApi.review(sid), sid)
    } catch (e: any) {
      fail(e?.message || 'Could not read Aadhaar from DigiLocker. Please try again.')
    }
  }, [fail, showReview])

  const checkSession = useCallback(async (sid: string) => {
    if (checking.current) return
    checking.current = true
    lastCheck.current = Date.now()
    try {
      const { status } = await digilockerApi.status(sid)
      if (status === 'succeeded') { stop(); await loadReview(sid) }
      else if (status === 'aadhaar_not_linked') {
        fail('Aadhaar is not linked to this DigiLocker account. The customer can link it in DigiLocker and try again, or use Manual KYC.')
      }
      else if (status === 'failed' || status === 'expired') {
        fail(status === 'expired' ? 'DigiLocker session expired. Please start again.' : 'DigiLocker authorization failed.')
      }
    } catch (e: any) {
      if (e?.status === 503) fail(e.message) // our DigiLocker setup is wrong: waiting will not help
      /* anything else is transient; next trigger retries */
    } finally { checking.current = false }
  }, [stop, loadReview, fail])

  const watchSession = useCallback((sid: string, expiresAt: string) => {
    stop()
    deadline.current = new Date(expiresAt).getTime()
    setSessionId(sid)
    setPhase('waiting')
    const onReturn = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheck.current > FOCUS_THROTTLE_MS) checkSession(sid)
    }
    const channel = new BroadcastChannel('digilocker')
    channel.onmessage = () => checkSession(sid)
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    const poll = setInterval(() => checkSession(sid), FALLBACK_POLL_MS)
    cleanup.current = () => {
      channel.close(); clearInterval(poll)
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [stop, checkSession])

  // Resume after a refresh or the PWA being reloaded: no repeat consent for the customer
  useEffect(() => {
    if (!draftId) return
    const sid = localStorage.getItem(RESUME_KEY)
    if (sid) {
      digilockerApi.review(sid)
        .then((saved: any) => {
          if (saved.draftId === draftId) showReview(saved, sid)
          else localStorage.removeItem(RESUME_KEY)
        })
        .catch(() => localStorage.removeItem(RESUME_KEY))
      return
    }
    const [pendingSid, pendingDraft, expiresAt] = (localStorage.getItem(PENDING_KEY) ?? '').split('|')
    if (!pendingSid) return
    // Never apply a session to a different draft, e.g. after "Start New"
    if (pendingDraft !== draftId || new Date(expiresAt).getTime() <= Date.now()) {
      localStorage.removeItem(PENDING_KEY)
      return
    }
    watchSession(pendingSid, expiresAt)
    checkSession(pendingSid)
  }, [draftId, showReview, watchSession, checkSession])

  const cancelWaiting = () => {
    stop(); localStorage.removeItem(PENDING_KEY); setLink(''); setSecondsLeft(null); setError(''); setPhase('consent')
  }

  const start = async () => {
    if (!draftId) { fail('Draft is not ready yet. Please wait a moment and retry.'); return }
    setError(''); setReview(null); setPhase('starting'); warned.current = false
    try {
      const s: any = await digilockerApi.createSession({
        draftId, redirectUrl: `${window.location.origin}/kyc/digilocker`, consentVersion: CONSENT_VERSION, newUser,
      })
      setLink(s.authorizationUrl)
      localStorage.setItem(PENDING_KEY, `${s.sessionId}|${draftId}|${s.expiresAt}`)
      watchSession(s.sessionId, s.expiresAt)
    } catch (e: any) {
      fail(e?.message || 'Could not start DigiLocker.')
    }
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link)
      toast.success('Link copied', 'Paste it in a private window.')
    } catch {
      toast.error('Could not copy the link', 'Use "Open here" instead.')
    }
  }

  /** The Aadhaar photo is base64 in the review; the customer photo field wants an uploaded file key */
  const uploadAadhaarPhoto = async (base64: string): Promise<string> => {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
    const fd = new FormData()
    fd.append('photo', new Blob([bytes], { type: 'image/jpeg' }), `aadhaar-${Date.now()}.jpg`)
    const res = await fetch(`${API_BASE_URL}${API_ENDPOINTS.PHOTOS}/upload`, {
      method: 'POST', body: fd, headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data?.data?.key) throw new Error(data?.message || 'Could not use the Aadhaar photo. Pick a different photo.')
    return data.data.key
  }

  const confirm = async (photo: { source: 'aadhaar' } | { source: 'other'; key: string }) => {
    if (!review || !sessionId) return
    setBusy(true)
    try {
      const photoKey = photo.source === 'aadhaar' ? await uploadAadhaarPhoto(review.photo) : photo.key
      // The confirm button stays off until the mismatch box is ticked
      const { kyc: saved }: any = await digilockerApi.confirm(sessionId, mismatch.length > 0)
      const kyc: KycData = { ...saved, canReveal: false } // DigiLocker gives only the masked number
      setPersonal({ photoKey, maskedAadhaar: kyc.maskedAadhaar ?? '' })
      setKyc(kyc)
      localStorage.removeItem(RESUME_KEY)
      onNext(kyc)
    } catch (e: any) {
      toast.error('Could not continue', e?.message)
    } finally {
      setBusy(false)
    }
  }

  const reject = () => {
    setReview(null)
    fail('Details were marked as not matching. Start again or ask the customer to check their DigiLocker.')
  }

  const submitManual = async () => {
    if (!draftId) return fail('Draft is not ready yet. Please wait a moment and retry.')
    setBusy(true); setError('')
    try {
      const draft: any = await customerDraftsApi.saveStep(draftId, 1, { manual: true, aadhaar: manualAadhaar })
      const kyc: KycData = {
        verified: false, maskedAadhaar: draft.step1Data?.maskedAadhaar ?? null, sessionId: null,
        name: null, dob: null, gender: null, address: null, canReveal: true, source: 'manual',
      }
      setKyc(kyc)
      onNext(kyc)
    } catch (e: any) {
      setError(e?.message || 'Invalid Aadhaar number')
    } finally {
      setBusy(false)
    }
  }

  const working = phase === 'starting' || phase === 'applying'
  const warnAt = phase === 'review' ? REVIEW_WARN_SECONDS : SESSION_WARN_SECONDS
  const urgent = secondsLeft !== null && secondsLeft <= warnAt

  return (
    <div className="flex flex-col gap-4">
      {secondsLeft !== null && (phase === 'waiting' || phase === 'review') && (
        <div role={urgent ? 'alert' : 'status'}
          className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold [border:1px_solid_var(--border)]"
          style={{ color: urgent ? 'var(--error)' : 'var(--text-secondary)', background: urgent ? 'var(--error-tint)' : 'var(--hover)' }}>
          <Clock size={16} aria-hidden="true" />
          {phase === 'review' ? 'Saved details expire in' : 'Session expires in'} {clock(secondsLeft)}
          {urgent && <span className="font-normal">— {phase === 'review' ? 'confirm soon' : 'less than 2 minutes left'}</span>}
        </div>
      )}

      {phase === 'review' && review ? (
        <ReviewCard review={review} mismatch={mismatch} draftId={draftId} busy={busy} onConfirm={confirm} onReject={reject} />
      ) : phase === 'done' && savedSource ? (
        <div className="rounded-2xl overflow-hidden [border:1px_solid_var(--border)] [background:var(--surface)]">
          <div className="px-5 py-4 flex items-center gap-2 [border-bottom:1px_solid_var(--border)] [background:var(--hover)]">
            <CheckCircle2 size={18} className={kyc.verified ? '[color:var(--success)]' : '[color:var(--text-secondary)]'} />
            <div>
              <p className="text-sm font-bold [color:var(--text-primary)]">
                {savedSource === 'digilocker' ? 'KYC verified via DigiLocker' : 'KYC entered manually (not verified)'}
              </p>
              <p className="text-xs [color:var(--text-secondary)]">
                {savedSource === 'digilocker'
                  ? 'The customer has already given consent. You can continue, or repeat the verification.'
                  : 'You can continue, change the number, or verify with DigiLocker instead.'}
              </p>
            </div>
          </div>
          <div className="p-5 flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <AadhaarField label="Aadhaar" draftId={draftId} masked={kyc.maskedAadhaar} canReveal={kyc.canReveal} />
              {savedSource === 'digilocker' && <Field label="Full name" value={kyc.name} />}
              {savedSource === 'digilocker' && <Field label="Date of birth" value={kyc.dob} />}
              {savedSource === 'digilocker' && <Field label="Gender" value={kyc.gender} />}
            </div>
            {savedSource === 'digilocker' && kyc.address && <Field label="Address" value={kyc.address} />}
            <div className="flex flex-wrap justify-between gap-3">
              <div className="flex flex-wrap gap-3">
                <Button variant="outline" onClick={() => setPhase('consent')}><ExternalLink size={15} /> Verify with DigiLocker again</Button>
                <Button variant="outline" onClick={() => { setError(''); setManualAadhaar(''); setPhase('manual') }}>
                  <Keyboard size={15} /> {savedSource === 'manual' ? 'Change number' : 'Manual KYC'}
                </Button>
              </div>
              <Button onClick={() => onNext(kyc)}>Continue</Button>
            </div>
          </div>
        </div>
      ) : phase === 'manual' ? (
        <div className="rounded-2xl p-8 flex flex-col items-center text-center gap-4 [border:1px_solid_var(--border)] [background:var(--surface)]">
          <span className="w-14 h-14 rounded-full flex items-center justify-center [background:var(--accent-tint)] [color:var(--accent)]">
            <Keyboard size={28} />
          </span>
          <div>
            <h2 className="text-lg font-bold [color:var(--text-primary)]">Manual KYC</h2>
            <p className="text-sm mt-1 [color:var(--text-secondary)]">
              Enter the 12-digit Aadhaar number. It is saved as <strong>not verified</strong> because it is not checked with DigiLocker.
            </p>
          </div>
          <div className="w-full max-w-xs">
            <Input label="Aadhaar number" required inputMode="numeric" placeholder="XXXX XXXX XXXX" autoComplete="off"
              value={manualAadhaar.replace(/(\d{4})(?=\d)/g, '$1 ')}
              onChange={e => setManualAadhaar(e.target.value.replace(/\D/g, '').slice(0, 12))} />
          </div>
          {error && <p role="alert" className="text-sm flex items-center gap-2 [color:var(--error)]"><AlertCircle size={16} /> {error}</p>}
          <div className="flex gap-3">
            <Button variant="outline" onClick={() => { setError(''); setPhase('idle') }}>Back</Button>
            <Button onClick={submitManual} loading={busy} disabled={busy || manualAadhaar.length !== 12}>Save &amp; Continue</Button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl p-8 flex flex-col items-center text-center gap-4 [border:1px_solid_var(--border)] [background:var(--surface)]">
          <span className="w-14 h-14 rounded-full flex items-center justify-center [background:var(--accent-tint)] [color:var(--accent)]">
            <ShieldCheck size={28} />
          </span>
          <div>
            <h2 className="text-lg font-bold [color:var(--text-primary)]">Aadhaar KYC via DigiLocker</h2>
            <p className="text-sm mt-1 [color:var(--text-secondary)]">
              The customer signs in to DigiLocker and consents to share their Aadhaar. You then check the
              details and photo before they are saved.
            </p>
          </div>
          {(phase === 'idle' || phase === 'consent' || phase === 'error' || phase === 'starting') && (
            <fieldset disabled={working} className="w-full max-w-lg text-left rounded-xl p-4 flex flex-col gap-3 [border:1px_solid_var(--border)]">
              <legend className="px-1 text-xs font-semibold [color:var(--text-secondary)]">Read this to the customer</legend>
              <p className="text-sm [color:var(--text-primary)]">&ldquo;{CONSENT_TEXT}&rdquo;</p>
              <label className="flex items-start gap-2 text-sm cursor-pointer [color:var(--text-primary)]">
                <input type="checkbox" className="mt-0.5" checked={agreed} onChange={e => setAgreed(e.target.checked)} />
                The customer agreed to this.
              </label>
              <label className="flex items-start gap-2 text-sm cursor-pointer [color:var(--text-primary)]">
                <input type="checkbox" className="mt-0.5" checked={newUser} onChange={e => setNewUser(e.target.checked)} />
                The customer does not have a DigiLocker account yet.
              </label>
            </fieldset>
          )}
          {phase === 'waiting' && link && (
            <div className="w-full max-w-lg flex flex-col gap-3">
              <p className="text-sm [color:var(--text-secondary)]">
                Open the link in a private window and let the customer type their own login, OTP and PIN. When they finish,
                close every private window, so the next customer does not see their DigiLocker.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <Button onClick={copyLink}><Copy size={15} /> Copy link</Button>
                <Button variant="outline" onClick={() => window.open(link, '_blank', 'noopener')}><ExternalLink size={15} /> Open here</Button>
              </div>
            </div>
          )}
          {phase === 'waiting' && (
            <p className="text-sm flex items-center gap-2 [color:var(--text-secondary)]" role="status">
              <Loader2 size={16} className="animate-spin" /> Waiting for the customer to finish in DigiLocker…
            </p>
          )}
          {phase === 'applying' && (
            <p className="text-sm flex items-center gap-2 [color:var(--text-secondary)]" role="status">
              <Loader2 size={16} className="animate-spin" /> Reading Aadhaar details…
            </p>
          )}
          {phase === 'error' && (
            <p role="alert" className="text-sm flex items-center gap-2 [color:var(--error)]">
              <AlertCircle size={16} /> {error}
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-3">
            <Button onClick={start} loading={working} disabled={working || phase === 'waiting' || !agreed} size="lg">
              <ExternalLink size={15} />
              {phase === 'error' ? 'Try again' : phase === 'waiting' ? 'Verification in progress' : 'Verify with DigiLocker'}
            </Button>
            <Button variant="outline" size="lg" disabled={working || phase === 'waiting'}
              onClick={() => { stop(); setError(''); setPhase('manual') }}>
              <Keyboard size={15} /> Manual KYC
            </Button>
            {/* The wait now survives a reload, so an abandoned consent needs its own way out */}
            {phase === 'waiting' && (
              <Button variant="outline" size="lg" onClick={cancelWaiting}>
                <XCircle size={15} /> Cancel
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Field({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="rounded-lg px-3 py-2 [background:var(--hover)]">
      <p className="text-xs [color:var(--text-secondary)]">{label}</p>
      <p className="text-sm font-medium [color:var(--text-primary)]">{value || '—'}</p>
    </div>
  )
}

function ReviewCard({ review: r, mismatch, draftId, busy, onConfirm, onReject }: {
  review: AadhaarReview; mismatch: Mismatch[]; draftId: string | null; busy: boolean
  onConfirm: (photo: { source: 'aadhaar' } | { source: 'other'; key: string }) => void
  onReject: () => void
}) {
  const [confirmed, setConfirmed] = useState(false)
  const [mismatchChecked, setMismatchChecked] = useState(false)
  const [photoBroken, setPhotoBroken] = useState(false) // Aadhaar photos are often JPEG 2000, which most browsers can't render
  const hasAadhaarPhoto = !!r.photo && !photoBroken
  const [useOther, setUseOther] = useState(!r.photo)
  const [otherKey, setOtherKey] = useState('')
  const other = useOther || !hasAadhaarPhoto
  const canConfirm = confirmed && (!mismatch.length || mismatchChecked) && !busy && (!other || !!otherKey)

  return (
    <div className="rounded-2xl overflow-hidden [border:1px_solid_var(--border)] [background:var(--surface)]">
      <div className="px-5 py-4 [border-bottom:1px_solid_var(--border)] [background:var(--hover)]">
        <p className="text-sm font-bold [color:var(--text-primary)]">Verify Aadhaar details</p>
        <p className="text-xs [color:var(--text-secondary)]">
          Compare with the customer and their Aadhaar. Nothing is saved as verified until you confirm.
        </p>
      </div>
      <div className="p-5 flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row gap-5">
          {hasAadhaarPhoto ? (
            <img src={`data:image/jpeg;base64,${r.photo}`} alt="Aadhaar photo" onError={() => setPhotoBroken(true)}
              className="w-[120px] h-[150px] rounded-xl object-cover shrink-0 [border:1px_solid_var(--border)]" />
          ) : (
            <div className="w-[120px] h-[150px] rounded-xl shrink-0 flex items-center justify-center text-center px-2 text-xs [background:var(--hover)] [color:var(--text-secondary)]">
              Aadhaar photo not available
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 content-start">
            <Field label="Full name" value={r.name} />
            <Field label="Date of birth" value={r.dob} />
            <Field label="Gender" value={GENDER[r.gender?.toUpperCase()] ?? r.gender} />
            <AadhaarField label="Aadhaar" draftId={draftId} masked={r.maskedUid} canReveal={false} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Care of" value={r.co} />
          <Field label="House / Flat" value={r.house} />
          <Field label="Street" value={r.street} />
          <Field label="Landmark" value={r.lm} />
          <Field label="Locality" value={r.loc} />
          <Field label="Village / Town" value={r.vtc} />
          <Field label="District" value={r.dist} />
          <Field label="State" value={r.state} />
          <Field label="PIN code" value={r.pc} />
        </div>

        {mismatch.length > 0 && (
          <div role="alert" className="rounded-xl p-4 flex flex-col gap-2 text-sm [border:1px_solid_var(--error)] [background:var(--error-tint)] [color:var(--text-primary)]">
            <p className="font-semibold flex items-center gap-2 [color:var(--error)]"><AlertCircle size={16} /> Different from what was typed</p>
            {mismatch.map(m => (
              <p key={m.field}>
                {m.field === 'name' ? 'Name' : 'Date of birth'}: typed <strong>{m.typed}</strong>, Aadhaar says <strong>{m.field === 'name' ? r.name : r.dob}</strong>
              </p>
            ))}
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" className="mt-0.5" checked={mismatchChecked} onChange={e => setMismatchChecked(e.target.checked)} />
              I checked this with the customer. The typed details stay as they are, and this is recorded.
            </label>
          </div>
        )}

        <fieldset className="rounded-xl p-4 flex flex-col gap-3 [border:1px_solid_var(--border)]">
          <legend className="px-1 text-xs font-semibold [color:var(--text-secondary)]">Customer photo</legend>
          {hasAadhaarPhoto && (
            <>
              <label className="flex items-center gap-2 text-sm cursor-pointer [color:var(--text-primary)]">
                <input type="radio" name="photo" checked={!other} onChange={() => setUseOther(false)} />
                Use the photo from Aadhaar
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer [color:var(--text-primary)]">
                <input type="radio" name="photo" checked={other} onChange={() => setUseOther(true)} />
                Use a different photo (take a new one or upload)
              </label>
            </>
          )}
          {!hasAadhaarPhoto && (
            <p className="text-xs [color:var(--text-secondary)]">Add the customer photo below.</p>
          )}
          {other && <PhotoCapture compact label="Customer Photo" value={otherKey || null} onChange={k => setOtherKey(k || '')} />}
        </fieldset>

        <label className="flex items-start gap-2 text-sm cursor-pointer [color:var(--text-primary)]">
          <input type="checkbox" className="mt-0.5" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
          I have checked every detail and the photo against the customer and their Aadhaar.
        </label>
        <div className="flex flex-wrap justify-between gap-3">
          <Button variant="outline" onClick={onReject} disabled={busy}><XCircle size={15} /> Details don&apos;t match</Button>
          <Button loading={busy} disabled={!canConfirm}
            onClick={() => onConfirm(other ? { source: 'other', key: otherKey } : { source: 'aadhaar' })}>
            <CheckCircle2 size={15} /> Confirm &amp; Continue
          </Button>
        </div>
      </div>
    </div>
  )
}
