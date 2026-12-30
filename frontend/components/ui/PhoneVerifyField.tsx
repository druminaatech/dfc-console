'use client'
import React, { useEffect, useId, useRef, useState } from 'react'
import { Phone, CheckCircle2, ShieldCheck, Check, AlertCircle } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { smsOtpApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'

const INDIAN_MOBILE = /^[6-9]\d{9}$/
const DEFAULT_OTP_SECONDS = 120 // used only if the server does not say how long the OTP is valid
const OTP_LENGTH = 6
const NAV_KEYS = ['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight']

interface Props extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  required?: boolean
  /** Current value. The input can stay uncontrolled (react-hook-form register) or be controlled via value/onChange */
  phone: string
  verified?: boolean
  onVerified?: (phone: string) => void
  /** Same field look without the OTP step (nominee / guarantor numbers) */
  noVerify?: boolean
  error?: string
}

export const PhoneVerifyField = React.forwardRef<HTMLInputElement, Props>(
  ({ label = 'Mobile Number', required, phone, verified, onVerified, noVerify, error, onKeyDown, ...inputProps }, ref) => {
    const id = useId()
    const errorId = `${id}-error`
    const [open, setOpen] = useState(false)
    const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''))
    const [done, setDone] = useState(false)
    const [busy, setBusy] = useState(false)
    const boxes = useRef<(HTMLInputElement | null)[]>([])
    const otp = digits.join('')
    const [otpError, setOtpError] = useState('')
    const [expiresAt, setExpiresAt] = useState<number | null>(null)
    const [remaining, setRemaining] = useState(0)
    const expired = expiresAt !== null && remaining <= 0

    const valid = INDIAN_MOBILE.test(phone ?? '')
    const localError = phone?.length === 10 && !valid ? 'Enter a valid Indian mobile number (starts with 6-9)' : ''
    const shownError = localError || error

    // After Back or a reload the page state is gone: ask the server whether this number was already verified (last hour)
    useEffect(() => {
      if (noVerify || verified || !valid) return
      let alive = true
      smsOtpApi.status(phone).then(r => { if (alive && r?.verified) onVerified?.(phone) }).catch(() => {})
      return () => { alive = false }
    }, [phone, valid, verified, noVerify]) // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
      if (expiresAt === null) return
      const tick = () => setRemaining(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)))
      tick()
      const t = setInterval(tick, 1000)
      return () => clearInterval(t)
    }, [expiresAt])

    const send = async (isResend = false) => {
      setBusy(true)
      setOtpError('')
      try {
        const res: any = await smsOtpApi.send(phone)
        // alreadySent: an OTP sent earlier is still valid (e.g. the tab was closed), so keep what was typed
        if (!res?.alreadySent) setDigits(Array(OTP_LENGTH).fill(''))
        setDone(false)
        setExpiresAt(Date.now() + (res?.expiresIn ?? DEFAULT_OTP_SECONDS) * 1000)
        setOpen(true)
        setTimeout(() => boxes.current[0]?.focus(), 50)
        if (res?.alreadySent) toast.info('OTP already sent', `Enter the OTP sent to +91 ${phone}`)
        else toast.success(isResend ? 'OTP resent' : 'OTP sent', `SMS sent to +91 ${phone}`)
      } catch (e: any) {
        const msg = e?.message || 'Failed to send OTP. Try again.'
        if (isResend) setOtpError(msg)
        else toast.error('Failed to send OTP', msg)
      } finally {
        setBusy(false)
      }
    }

    const verify = async () => {
      setBusy(true)
      setOtpError('')
      try {
        const res = await smsOtpApi.verify(phone, otp)
        if (res?.verified) {
          onVerified?.(phone)
          setDone(true)
        } else setOtpError('Invalid or expired OTP. Please try again.')
      } catch (e: any) {
        setOtpError(e?.message || 'Verification failed. Try again.')
      } finally {
        setBusy(false)
      }
    }

    const borderColor = shownError ? 'var(--error)' : 'var(--border)'

    return (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-xs font-semibold [color:var(--text-secondary)]" >
          {label}{required && <span  className="ml-0.5 [color:var(--error)]">*</span>}
        </label>
        <div
          className="h-11 flex items-center rounded-xl overflow-hidden transition-all focus-within:[border-color:var(--accent)] focus-within:[box-shadow:0_0_0_3px_var(--accent-tint)] [background:var(--form-field)] [box-shadow:0_1px_2px_rgba(0,0,0,0.04)]"
          style={{ border: `1.5px solid ${borderColor}` }}
        >
          <span className="pl-4 pr-2 flex items-center gap-2 shrink-0 text-sm select-none [color:var(--text-secondary)]" >
            <Phone size={15} className="[color:var(--accent)]" aria-hidden="true" />
            <span className="font-medium [color:var(--text-primary)]" >+91</span>
          </span>
          <input
            {...inputProps}
            ref={ref}
            id={id}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            maxLength={10}
            placeholder="Enter 10-digit mobile number"
            aria-invalid={shownError ? true : undefined}
            aria-describedby={shownError ? errorId : undefined}
            onKeyDown={e => {
              if (!NAV_KEYS.includes(e.key) && !e.ctrlKey && !e.metaKey && !/^\d$/.test(e.key)) e.preventDefault()
              onKeyDown?.(e)
            }}
            className="flex-1 min-w-0 h-full px-2 text-sm bg-transparent outline-none [color:var(--text-primary)]"
            
          />
          {!noVerify && <span className="self-stretch my-2 w-px shrink-0 [background:var(--border)]"  aria-hidden="true" />}
          {!noVerify && <div className="px-2 shrink-0">
            {verified ? (
              <span className="flex items-center gap-1 px-2 text-xs font-semibold [color:var(--success,_#16a34a)]" >
                <CheckCircle2 size={16} aria-hidden="true" /> Verified
              </span>
            ) : (
              <button
                type="button"
                disabled={!valid || busy || !!error} // e.g. the number belongs to another customer: no OTP for it
                onClick={() => send()}
                aria-label="Send OTP to verify mobile number"
                className="h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 [background:var(--accent-tint)] [color:var(--accent)]"
                
              >
                {busy && !open && <span className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />}
                Verify
              </button>
            )}
          </div>}
        </div>
        {shownError && <p id={errorId} role="alert" className="text-xs [color:var(--error)]" >{shownError}</p>}

        {!noVerify && <Modal open={open} onClose={() => setOpen(false)} title="Verify mobile number" size="sm" bare>
          {done ? (
            <div className="flex flex-col items-center text-center gap-3 pt-2">
              <span className="w-16 h-16 rounded-full flex items-center justify-center [background:var(--success-tint,_rgba(22,163,74,0.12))] [color:var(--success,_#16a34a)]"
                >
                <Check size={30} aria-hidden="true" />
              </span>
              <p className="text-base font-bold [color:var(--text-primary)]" >Mobile Number Verified</p>
              <p className="text-xs [color:var(--text-secondary)]" >Your mobile number has been successfully verified.</p>
              <Button type="button" size="lg" className="w-full mt-2" onClick={() => setOpen(false)}>Done</Button>
            </div>
          ) : (
            <div className="flex flex-col items-center text-center gap-3">
              <span className="w-12 h-12 rounded-full flex items-center justify-center [background:var(--accent-tint)] [color:var(--accent)]"
                >
                <ShieldCheck size={22} aria-hidden="true" />
              </span>
              <p className="text-base font-bold [color:var(--text-primary)]" >Verify Mobile Number</p>
              <p className="text-xs [color:var(--text-secondary)]" >
                {busy ? 'Verifying your OTP...' : <>We have sent a {OTP_LENGTH}-digit OTP to<br /><strong className="[color:var(--text-primary)]">+91 {phone}</strong></>}
              </p>
              <div className="flex gap-2 my-1" role="group" aria-label={`${OTP_LENGTH}-digit OTP`}>
                {digits.map((d, i) => (
                  <input
                    key={i}
                    ref={el => { boxes.current[i] = el }}
                    type={busy ? 'password' : 'text'}
                    inputMode="numeric"
                    autoComplete={i === 0 ? 'one-time-code' : 'off'}
                    maxLength={1}
                    value={d}
                    disabled={busy}
                    aria-label={`Digit ${i + 1}`}
                    aria-invalid={otpError ? true : undefined}
                    onChange={e => {
                      const v = e.target.value.replace(/\D/g, '').slice(-1)
                      setDigits(prev => prev.map((x, j) => (j === i ? v : x)))
                      setOtpError('')
                      if (v && i < OTP_LENGTH - 1) boxes.current[i + 1]?.focus()
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Backspace' && !d && i > 0) boxes.current[i - 1]?.focus()
                      else if (e.key === 'ArrowLeft' && i > 0) boxes.current[i - 1]?.focus()
                      else if (e.key === 'ArrowRight' && i < OTP_LENGTH - 1) boxes.current[i + 1]?.focus()
                      else if (e.key === 'Enter' && otp.length === OTP_LENGTH && !busy) { e.preventDefault(); verify() }
                    }}
                    onPaste={e => {
                      const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH)
                      if (!text) return
                      e.preventDefault()
                      setDigits(Array.from({ length: OTP_LENGTH }, (_, j) => text[j] ?? ''))
                      setOtpError('')
                      boxes.current[Math.min(text.length, OTP_LENGTH - 1)]?.focus()
                    }}
                    className="w-10 h-11 sm:w-11 sm:h-12 rounded-xl text-center text-lg font-semibold outline-none transition-all [background:var(--form-field)] [color:var(--text-primary)]"
                    style={{ border: `1.5px solid ${otpError ? 'var(--error)' : d ? 'var(--accent)' : 'var(--border)'}` }}
                    onFocus={e => { e.currentTarget.style.boxShadow = '0 0 0 3px var(--accent-tint)'; e.currentTarget.select() }}
                    onBlur={e => { e.currentTarget.style.boxShadow = 'none' }}
                  />
                ))}
              </div>
              {otpError && (
                <p role="alert" className="text-xs font-medium flex items-center gap-1 [color:var(--error)]" >
                  <AlertCircle size={13} aria-hidden="true" /> {otpError}
                </p>
              )}
              <div className="text-xs [color:var(--text-secondary)]" >
                {expired ? (
                  <span role="alert">
                    <span className="font-medium [color:var(--error)]">OTP expired.</span>{' '}
                    <button type="button" disabled={busy} onClick={() => send(true)}
                      className="font-semibold cursor-pointer disabled:opacity-50 [color:var(--accent)]" >
                      Resend OTP
                    </button>
                  </span>
                ) : (
                  <span aria-live="polite">
                    OTP expires in {String(Math.floor(remaining / 60)).padStart(2, '0')}:{String(remaining % 60).padStart(2, '0')}
                  </span>
                )}
              </div>
              <Button type="button" size="lg" className="w-full" loading={busy}
                disabled={otp.length < OTP_LENGTH || expired} onClick={verify}>
                {busy ? 'Verifying...' : 'Verify OTP'}
              </Button>
            </div>
          )}
        </Modal>}
      </div>
    )
  }
)
PhoneVerifyField.displayName = 'PhoneVerifyField'
