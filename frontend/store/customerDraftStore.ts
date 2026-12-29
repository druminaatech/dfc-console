import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface KycData {
  verified: boolean
  maskedAadhaar: string | null
  sessionId: string | null
  name: string | null
  dob: string | null
  gender: string | null
  address: string | null
  /** Address parts from Aadhaar, used to pre-fill the address fields */
  house?: string | null
  street?: string | null
  landmark?: string | null
  area?: string | null
  city?: string | null
  state?: string | null
  pincode?: string | null
  /** Server holds the full Aadhaar number, so the masked value can be revealed on demand */
  canReveal?: boolean
  /** How KYC was captured; drives what the KYC step shows when staff come back to it */
  source?: 'digilocker' | 'manual'
}

export interface PersonalData {
  name: string
  fatherSpouseName: string
  motherName: string
  gender: string
  dob: string
  mobile: string
  altMobile: string
  altMobile2: string
  email: string
  address: string
  house: string
  street: string
  landmark: string
  stateId: string
  cityId: string
  areaId: string
  pincode: string
  occupation: string
  jobAddress: string
  income: string
  pan: string
  bloodGroup: string
  maritalStatus: string
  identificationNo: string
  branchId: string
  employeeId: string
  registrationDate: string
  maskedAadhaar: string
  photoKey: string
  /** The OTP-verified primary mobile. The server stamps it; the screen only reads it to show "Verified" */
  verifiedMobile?: string
}

export interface BankData {
  holderName: string
  bankName: string
  branchName: string
  accountNo: string
  ifsc: string
}

export interface PersonEntry {
  name: string
  relationship: string
  dob: string
  mobile: string
  gender: string
  aadhaar: string
  pan: string
  idProofType?: string
  identificationNo: string
  /** Guarantors only: printed on the Guarantor document and the Verification Report */
  address?: string
  holderName: string
  bankName: string
  branchName: string
  accountNo: string
  ifsc: string
  photoKey: string
}

export interface UploadedDoc {
  id: string
  documentType: string
  category: string        // entityOwner — backend stores it as 'category'
  originalName: string
  fileSize: number
  mimeType: string
  filePath: string
  uploadedAt: string
}

const emptyPerson = (): PersonEntry => ({
  name: '', relationship: '', dob: '', mobile: '',
  gender: '',
  aadhaar: '', pan: '', identificationNo: '',
  holderName: '', bankName: '', branchName: '', accountNo: '', ifsc: '', photoKey: '',
})

const emptyPersonal = (): PersonalData => ({
  name: '', fatherSpouseName: '', motherName: '', gender: '', dob: '', mobile: '', altMobile: '', altMobile2: '',
  email: '', address: '', house: '', street: '', landmark: '', stateId: '', cityId: '', areaId: '',
  pincode: '', occupation: '', jobAddress: '', income: '', pan: '', bloodGroup: '', maritalStatus: '',
  identificationNo: '', branchId: '', employeeId: '', registrationDate: '', maskedAadhaar: '', photoKey: '',
})

const emptyBank = (): BankData => ({
  holderName: '', bankName: '', branchName: '', accountNo: '', ifsc: '',
})

interface CustomerDraftStore {
  draftId: string | null
  draftNo: string | null
  currentStep: number
  step1Done: boolean
  step2Done: boolean
  step3Done: boolean
  step4Done: boolean
  step5Done: boolean

  kyc: KycData
  personal: PersonalData
  bank: BankData
  nominees: [PersonEntry, PersonEntry]
  guarantors: [PersonEntry, PersonEntry]
  documents: UploadedDoc[]

  setDraftId: (id: string) => void
  setDraftNo: (no: string) => void
  setStep: (step: number) => void
  markStepDone: (step: number) => void
  setKyc: (data: Partial<KycData>) => void
  setPersonal: (data: Partial<PersonalData>) => void
  setBank: (data: Partial<BankData>) => void
  setNominee: (index: 0 | 1, data: Partial<PersonEntry>) => void
  setGuarantor: (index: 0 | 1, data: Partial<PersonEntry>) => void
  setDocuments: (docs: UploadedDoc[]) => void
  addDocument: (doc: UploadedDoc) => void
  removeDocument: (id: string) => void
  reset: () => void
}

const initial = {
  draftId: null,
  draftNo: null,
  currentStep: 0,
  step1Done: false,
  step2Done: false,
  step3Done: false,
  step4Done: false,
  step5Done: false,
  kyc: { verified: false, maskedAadhaar: null, sessionId: null, name: null, dob: null, gender: null, address: null },
  personal: emptyPersonal(),
  bank: emptyBank(),
  nominees: [emptyPerson(), emptyPerson()] as [PersonEntry, PersonEntry],
  guarantors: [emptyPerson(), emptyPerson()] as [PersonEntry, PersonEntry],
  documents: [] as UploadedDoc[],
}

export const useCustomerDraftStore = create<CustomerDraftStore>()(
  persist(
    (set, get) => ({
      ...initial,

      setDraftId: (id) => set({ draftId: id }),
      setDraftNo: (no) => set({ draftNo: no }),
      setStep: (step) => set({ currentStep: step }),
      markStepDone: (step) => set({ [`step${step}Done`]: true } as any),

      setKyc: (data) => set((s) => ({ kyc: { ...s.kyc, ...data } })),
      setPersonal: (data) => set((s) => ({ personal: { ...s.personal, ...data } })),
      setBank: (data) => set((s) => ({ bank: { ...s.bank, ...data } })),

      setNominee: (index, data) =>
        set((s) => {
          const nominees = [...s.nominees] as [PersonEntry, PersonEntry]
          nominees[index] = { ...nominees[index], ...data }
          return { nominees }
        }),

      setGuarantor: (index, data) =>
        set((s) => {
          const guarantors = [...s.guarantors] as [PersonEntry, PersonEntry]
          guarantors[index] = { ...guarantors[index], ...data }
          return { guarantors }
        }),

      setDocuments: (docs) => set({ documents: docs }),
      addDocument: (doc) => set((s) => ({ documents: [...s.documents, doc] })),
      removeDocument: (id) => set((s) => ({ documents: s.documents.filter((d) => d.id !== id) })),

      reset: () => set({ ...initial }),
    }),
    { name: 'dada-customer-draft' }
  )
)
