'use client'
import { useEffect, useRef, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { PageHeader } from '@/components/layout/PageHeader'
import { customerDraftsApi } from '@/lib/apiService'
import { useCustomerDraftStore } from '@/store/customerDraftStore'
import { toast } from '@/store/toastStore'

// Step components — each accepts onNext / onPrev and reads/writes customerDraftStore internally
import KycStep from './steps/KycStep'
import Step1PersonalBank from './steps/Step1PersonalBank'
import Step2Nominees from './steps/Step2Nominees'
import Step3Guarantors from './steps/Step3Guarantors'
import Step4Documents from './steps/Step4Documents'
import Step5Submit from './steps/Step5Submit'
import UnfinishedApplications from './UnfinishedApplications'

const STEPS = [
  'Aadhaar KYC',
  'Personal & Bank',
  'Nominees',
  'Guarantors',
  'Documents',
  'Review & Submit',
]

export default function AddCustomerPage() {
  const router = useRouter()
  const {
    draftId, draftNo, currentStep, step1Done, setDraftId, setDraftNo, setStep: setStoreStep,
    kyc, personal, bank, nominees, guarantors,
    setKyc, markStepDone, reset,
  } = useCustomerDraftStore()

  const [step, setStep] = useState(0)
  const [initialising, setInitialising] = useState(!draftId)
  const [resumePrompt, setResumePrompt] = useState(false)
  const initStarted = useRef(false)

  const startNew = async () => {
    setResumePrompt(false)
    setInitialising(true)
    setStep(0)
    reset()
    try {
      const data: any = await customerDraftsApi.create()
      setDraftId(data.draftId ?? data.id)
      if (data.draftNo) setDraftNo(data.draftNo)
    } catch (err: any) {
      toast.error('Failed to start draft', err.message)
    }
    setInitialising(false)
  }

  // ── Create or validate draft on mount ──────────────────────────────────────
  useEffect(() => {
    // Strict Mode runs effects twice in dev; the ref survives the remount so create() fires once
    if (initStarted.current) return
    initStarted.current = true
    const isMounted = true
    const initDraft = async () => {
      if (draftId) {
        try {
          const existing = await customerDraftsApi.get(draftId)
          if (existing && existing.status === 'DRAFT') {
            if (currentStep > 0 || step1Done) setResumePrompt(true)
            if (isMounted) setInitialising(false)
            return
          }
        } catch {
          // Stale, cancelled, or submitted draft in localStorage — reset & create new
        }
      }
      try {
        reset()
        const data: any = await customerDraftsApi.create()
        if (isMounted) {
          setDraftId(data.draftId ?? data.id)
          if (data.draftNo) setDraftNo(data.draftNo)
          setInitialising(false)
        }
      } catch (err: any) {
        if (isMounted) {
          toast.error('Failed to start draft', err.message)
          setInitialising(false)
        }
      }
    }
    initDraft()
  }, [])

  // Load a saved draft from the server into the form store and jump to the step after the last saved one
  const resumeDraft = async (id: string) => {
    try {
      const d: any = await customerDraftsApi.get(id)
      const st = useCustomerDraftStore.getState()
      if (id !== st.draftId) {
        st.reset()
        st.setDraftId(id)
        st.setDraftNo(d.draftNo)
        if (d.step1Data) st.setKyc(d.step1Data)
        if (d.step2Data?.personal) st.setPersonal(d.step2Data.personal)
        if (d.step2Data?.bank) st.setBank(d.step2Data.bank)
        ;(d.step3Data?.nominees ?? []).slice(0, 2).forEach((n: any, i: number) => st.setNominee(i as 0 | 1, n))
        ;(d.step4Data?.guarantors ?? []).slice(0, 2).forEach((g: any, i: number) => st.setGuarantor(i as 0 | 1, g))
        for (let k = 1; k <= 5; k++) if (d[`step${k}Done`]) st.markStepDone(k)
      }
      const last = [5, 4, 3, 2, 1].find(k => d[`step${k}Done`]) ?? 0
      go(Math.min(last, 5))
    } catch (err: any) {
      toast.error('Could not open application', err.message)
    }
  }

  const go = useCallback((next: number) => {
    setStep(next)
    setStoreStep(next)
    document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [setStoreStep])

  // Helper: if the draft expired or was removed, start a new one and keep what was typed. The Aadhaar details are
  // cleared from this browser too, so the staff member goes back to KYC; null tells the caller to stop.
  const ensureValidDraft = useCallback(async (): Promise<string | null> => {
    if (draftId) {
      try {
        const existing = await customerDraftsApi.get(draftId)
        if (existing && existing.status === 'DRAFT') return draftId
      } catch (err: any) {
        // Only "not found" / "expired" means a stale draft; a network or server error must not clear anything
        if (err?.status !== 404 && err?.status !== 400) throw err
      }
    }
    const data: any = await customerDraftsApi.create()
    const newId = data.draftId ?? data.id
    const st = useCustomerDraftStore.getState()
    if (draftId) {
      const viaDigilocker = st.kyc.source === 'digilocker' || !!st.kyc.sessionId
      st.setPersonal({
        maskedAadhaar: '',
        ...(viaDigilocker && {
          name: '', dob: '', gender: '', address: '', house: '', street: '', landmark: '', areaId: '', cityId: '', stateId: '', pincode: '',
        }),
        ...(st.personal.photoKey.includes('/aadhaar-') && { photoKey: '' }),
      })
      st.setKyc({
        verified: false, maskedAadhaar: null, sessionId: null, name: null, dob: null, gender: null, address: null,
        house: null, street: null, landmark: null, area: null, city: null, state: null, pincode: null,
        canReveal: false, source: undefined,
      })
      useCustomerDraftStore.setState({ step1Done: false, step2Done: false })
    } else {
      if (st.step1Done) await customerDraftsApi.saveStep(newId, 1, st.kyc)
      if (st.step2Done) await customerDraftsApi.saveStep(newId, 2, { personal: st.personal, bank: st.bank })
    }
    if (st.step3Done) await customerDraftsApi.saveStep(newId, 3, { nominees: st.nominees })
    if (st.step4Done) await customerDraftsApi.saveStep(newId, 4, { guarantors: st.guarantors })
    setDraftId(newId)
    if (data.draftNo) setDraftNo(data.draftNo)
    // Files were stored against the old draft on the server and cannot be moved
    if (st.documents.length) st.setDocuments([])
    if (!draftId) return newId
    toast.warning('Please complete KYC again', `This application had expired, so its Aadhaar details were removed. Your other details were kept.${st.documents.length ? ' Please upload the documents again.' : ''}`)
    go(0)
    return null
  }, [draftId, setDraftId, setDraftNo, go])

  // ── KYC step ─────────────────────────────────────────────────────────────
  const handleKycNext = useCallback(async (kycData: typeof kyc) => {
    try {
      setKyc(kycData)
      const currentDraftId = await ensureValidDraft()
      if (!currentDraftId) return
      await customerDraftsApi.saveStep(currentDraftId, 1, kycData)
      markStepDone(1)
      go(1)
    } catch (err: any) {
      toast.error('Failed to save KYC', err.message)
    }
  }, [ensureValidDraft, setKyc, markStepDone, go])

  // ── Step 1: personal + bank ───────────────────────────────────────────────
  const handleStep1Next = useCallback(async (data: { personal: typeof personal; bank: typeof bank }) => {
    try {
      const currentDraftId = await ensureValidDraft()
      if (!currentDraftId) return
      await customerDraftsApi.saveStep(currentDraftId, 2, data)
      markStepDone(2)
      go(2)
    } catch (err: any) {
      toast.error('Failed to save personal details', err.message)
    }
  }, [ensureValidDraft, markStepDone, go])

  // ── Step 2: nominees ──────────────────────────────────────────────────────
  const handleStep2Next = useCallback(async (data: { nominees: typeof nominees }) => {
    try {
      const currentDraftId = await ensureValidDraft()
      if (!currentDraftId) return
      // photoKey is the short storage key from PhotoCapture, so it is saved with the nominee
      await customerDraftsApi.saveStep(currentDraftId, 3, { nominees: data.nominees })
      markStepDone(3)
      toast.success('Nominees saved')
      go(3)
    } catch (err: any) {
      toast.error('Failed to save nominees', err.message)
    }
  }, [ensureValidDraft, markStepDone, go])

  // ── Step 3: guarantors ────────────────────────────────────────────────────
  const handleStep3Next = useCallback(async (data: { guarantors: typeof guarantors }) => {
    try {
      const currentDraftId = await ensureValidDraft()
      if (!currentDraftId) return
      await customerDraftsApi.saveStep(currentDraftId, 4, { guarantors: data.guarantors })
      markStepDone(4)
      toast.success('Guarantors saved')
      go(4)
    } catch (err: any) {
      toast.error('Failed to save guarantors', err.message)
    }
  }, [ensureValidDraft, markStepDone, go])

  // ── Step 4: documents (upload handled inside component via customerDraftsApi.uploadDocument) ──
  const handleStep4Next = useCallback(() => {
    markStepDone(5) // documents are the 5th step (KYC 1, personal 2, nominees 3, guarantors 4)
    go(5)
  }, [markStepDone, go])

  // ── Step 5: submit ────────────────────────────────────────────────────────
  const handleSubmit = useCallback(async () => {
    if (!draftId) return
    try {
      const customer: any = await customerDraftsApi.submit(draftId)
      toast.success('Customer registered successfully', customer?.appNo ? `Customer ID: ${customer.appNo}` : undefined)
      reset()
      router.push('/customers/list')
    } catch (err: any) {
      toast.error('Submission failed', err.message)
    }
  }, [draftId, reset, router])

  if (initialising) {
    return (
      <div className="flex items-center justify-center min-h-[40vh]">
        <p className="text-sm [color:var(--text-secondary)]" >Initialising draft…</p>
      </div>
    )
  }

  if (resumePrompt) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="w-[380px] rounded-2xl p-6 border border-[var(--border)] bg-[var(--surface)]">
          <p className="text-base font-bold mb-1 text-[var(--text-primary)]">Continue your application?</p>
          <p className="text-xs mb-5 text-[var(--text-secondary)]">
            You have an unfinished customer application{draftNo ? ` (${draftNo})` : ''} at step {currentStep + 1} of {STEPS.length} — {STEPS[currentStep]}.
            Unfinished applications are kept for 1 hour after the last save.
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={startNew}
              className="flex-1 py-2.5 rounded-xl text-sm font-semibold border border-[var(--border)] text-[var(--text-secondary)] bg-[var(--hover)]">
              Start New
            </button>
            <button type="button" onClick={() => { setStep(currentStep); setResumePrompt(false) }}
              className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white bg-[var(--accent-fill)]">
              Continue
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title="Add Customer"
        subtitle={`Step ${step + 1} of ${STEPS.length} — ${STEPS[step]}`}
        steps={STEPS}
        currentStep={step}
      />

      {step === 0 && (
        <>
          <KycStep
            key={draftId}
            onNext={handleKycNext}
            onSkip={() => go(1)}
          />
          <UnfinishedApplications onResume={resumeDraft} />
        </>
      )}

      {step === 1 && (
        <Step1PersonalBank
          onNext={handleStep1Next}
          onPrev={() => go(0)}
        />
      )}

      {step === 2 && (
        <Step2Nominees
          onNext={handleStep2Next}
          onPrev={() => go(1)}
        />
      )}

      {step === 3 && (
        <Step3Guarantors
          onNext={handleStep3Next}
          onPrev={() => go(2)}
        />
      )}

      {step === 4 && draftId && (
        <Step4Documents
          draftId={draftId}
          onNext={handleStep4Next}
          onPrev={() => go(3)}
        />
      )}

      {step === 5 && (
        <Step5Submit
          onSubmit={handleSubmit}
          onPrev={() => go(4)}
        />
      )}
    </div>
  )
}
