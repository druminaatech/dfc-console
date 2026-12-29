// appStore.ts
import { create } from 'zustand'

export interface State { id: string; name: string; code?: string }
export interface City { id: string; stateId: string; name: string }
export interface Area { id: string; cityId: string; name: string; pincode?: string }
export interface Branch { id: string; name: string; code?: string; address?: string }
export interface Bank { id: string; name: string; ifscPrefix?: string }
export interface LoanType { id: string; name: string; description?: string; minAmount?: number; maxAmount?: number; minInterestRate?: number; maxInterestRate?: number; minTenure?: number; maxTenure?: number }

export interface Employee {
  id: string; name: string; employeeCode?: string; code?: string; branchId?: string
  phone?: string; contact?: string; role: string; email: string; isActive?: boolean
  designation?: string; lastLoginAt?: string; createdAt?: string
  dob?: string; fatherName?: string; nationality?: string; joiningDate?: string; refPhone?: string
  stateId?: string; cityId?: string; areaId?: string; address?: string; pincode?: string
  bankAccountNo?: string; bankHolderName?: string; bankName?: string; bankBranch?: string; bankIfsc?: string
  pan?: string; aadhaar?: string; photoUrl?: string | null
}

export interface NomineeDetails {
  name: string; relation: string; mobile: string; dob?: string
  identityProof?: string; identityNo?: string; address?: string
  accountNo?: string; holderName?: string; bankName?: string; bankBranch?: string; ifsc?: string
  age?: number; photoUrl?: string; documentUrl?: string
}

export interface GuarantorDetails {
  name: string; relation: string; mobile: string; address?: string
  accountNo?: string; holderName?: string; bankName?: string; bankBranch?: string; ifsc?: string
  identityProof?: string; identityNo?: string; dob?: string; age?: number
  photoUrl?: string; documentUrl?: string; slot?: 1 | 2
}

export interface CustomerBank {
  accountNo?: string; holderName?: string; bankName?: string; bankBranch?: string; ifsc?: string; documentUrl?: string
}

export interface Customer {
  id: string; appNo?: string; name: string; fatherName?: string; motherName?: string
  dob?: string; age?: number; gender?: string; maritalStatus?: string; bloodGroup?: string
  occupation?: string; createdAt?: string; regDate?: string
  phone: string; mobile?: string; altMobile?: string; altPhone?: string; altPhone2?: string
  email?: string; aadhaarNumber?: string; aadhar?: string; panNumber?: string; pan?: string
  address?: string; jobAddress?: string
  stateId?: string | number; cityId?: string | number; areaId?: string | number
  branchId?: string | number; employeeId?: string | number; photoUrl?: string
  bank?: CustomerBank
  nominee?: NomineeDetails
  guarantor1?: GuarantorDetails
  guarantor2?: GuarantorDetails
}

export interface Loan {
  id: string; loanNo?: string; loanNumber?: string; customerId: string; employeeId?: string | number
  loanDate?: string; emiStartDate?: string; loanTypeId?: string | number
  principalAmount?: number; amount?: number; tenure?: number; installments?: number
  interestRate: number; interestAmount?: number; interestType?: string
  processingFee?: number; fileCharges?: number; otherCharges?: number
  intervalDays?: string; status?: string; disbursedAt?: string; notes?: string; remarks?: string
  security?: Record<string, unknown>; receiver?: Record<string, unknown>
}

export interface EMIInstalment {
  id: string; loanId: string; installmentNumber: number; instNo?: number; dueDate: string
  emiAmount: number; amount?: number; principalAmount: number; principal?: number
  interestAmount: number; interest?: number; outstandingAmount: number; outstanding?: number
  status: string; paidDate?: string; paidAmount?: number; paymentMode?: string
  collectedById?: string; collectedBy?: string; penaltyAmount?: number
}

export interface Guarantor {
  id: string; loanId?: string; name: string; phone?: string; mobile?: string; relationship?: string; relation?: string
  aadhaarNumber?: string; panNumber?: string; address?: string; occupation?: string
  monthlyIncome?: number; photoUrl?: string
  identityProof?: string; identityNo?: string; dob?: string; age?: number
  accountNo?: string; holderName?: string; bankName?: string; bankBranch?: string; ifsc?: string
  documentUrl?: string; slot?: 1 | 2
}

export interface Nominee {
  id?: string; customerId?: string; name: string; relationship?: string; relation?: string
  phone?: string; mobile?: string; dob?: string; address?: string; aadhaarNumber?: string
  identityProof?: string; identityNo?: string; age?: number
  accountNo?: string; holderName?: string; bankName?: string; bankBranch?: string; ifsc?: string
  photoUrl?: string; documentUrl?: string
}

export type { NomineeDetails as NomineeDetailsType }

interface AppStore {
  loans: Loan[]
  customers: Customer[]
  employees: Employee[]
  branches: Branch[]
  states: State[]
  cities: City[]
  areas: Area[]
  loanTypes: LoanType[]
  banks: Bank[]
  emis: EMIInstalment[]
  setLoans: (loans: Loan[]) => void
  setCustomers: (customers: Customer[]) => void
  setEmployees: (employees: Employee[]) => void
  setBranches: (branches: Branch[]) => void
  setStates: (states: State[]) => void
  setCities: (cities: City[]) => void
  setAreas: (areas: Area[]) => void
  setLoanTypes: (loanTypes: LoanType[]) => void
  setBanks: (banks: Bank[]) => void
  setEmis: (emis: EMIInstalment[]) => void
  addEmployee: (data: Omit<Employee, 'id'> & { branchId: number | string }) => void
  updateEmployee: (id: string, data: Partial<Employee> & { branchId?: number | string }) => void
  deleteEmployee: (id: string) => void
  addCustomer: (data: Omit<Customer, 'id'>) => void
  updateNominee: (customerId: string, data: NomineeDetails) => void
  updateGuarantor: (customerId: string, slot: 1 | 2, data: GuarantorDetails) => void
  addLoan: (data: Omit<Loan, 'id'>) => void
  generateEMIs: (loanId: string) => void
  collectEMI: (emiId: string, data: Partial<EMIInstalment>) => void
  addState: (name: string) => void
  updateState: (id: string, name: string) => void
  deleteState: (id: string) => void
  addCity: (data: Omit<City, 'id'>) => void
  updateCity: (id: string, data: Partial<City>) => void
  deleteCity: (id: string) => void
  addArea: (data: Omit<Area, 'id'>) => void
  updateArea: (id: string, data: Partial<Area>) => void
  deleteArea: (id: string) => void
  addBranch: (data: Omit<Branch, 'id'>) => void
  updateBranch: (id: string, data: Partial<Branch>) => void
  deleteBranch: (id: string) => void
  addLoanType: (data: Omit<LoanType, 'id'>) => void
  updateLoanType: (id: string, data: Partial<LoanType>) => void
  deleteLoanType: (id: string) => void
  addBank: (data: Omit<Bank, 'id'>) => void
  updateBank: (id: string, data: Partial<Bank>) => void
  deleteBank: (id: string) => void
}

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`

export const useStore = create<AppStore>((set) => ({
  loans: [], customers: [], employees: [], branches: [],
  states: [], cities: [], areas: [], loanTypes: [], banks: [], emis: [],
  setLoans: (loans) => set({ loans }),
  setCustomers: (customers) => set({ customers }),
  setEmployees: (employees) => set({ employees }),
  setBranches: (branches) => set({ branches }),
  setStates: (states) => set({ states }),
  setCities: (cities) => set({ cities }),
  setAreas: (areas) => set({ areas }),
  setLoanTypes: (loanTypes) => set({ loanTypes }),
  setBanks: (banks) => set({ banks }),
  setEmis: (emis) => set({ emis }),
  addEmployee: () => {},
  updateEmployee: (id, data) => set((s) => ({
    employees: s.employees.map(e => e.id === id ? { ...e, ...data, branchId: data.branchId !== undefined ? String(data.branchId) : e.branchId } : e),
  })),
  deleteEmployee: (id) => set((s) => ({ employees: s.employees.filter(e => e.id !== id) })),
  addCustomer: () => {},
  updateNominee: () => {},
  updateGuarantor: () => {},
  addLoan: () => {},
  generateEMIs: () => {},
  collectEMI: (emiId, data) => set((s) => ({
    emis: s.emis.map(e => e.id === emiId ? { ...e, ...data } : e),
  })),
  addState: (name) => set((s) => ({ states: [...s.states, { id: uid(), name }] })),
  updateState: (id, name) => set((s) => ({ states: s.states.map(x => x.id === id ? { ...x, name } : x) })),
  deleteState: (id) => set((s) => ({ states: s.states.filter(x => x.id !== id) })),
  addCity: (data) => set((s) => ({ cities: [...s.cities, { ...data, id: uid() }] })),
  updateCity: (id, data) => set((s) => ({ cities: s.cities.map(x => x.id === id ? { ...x, ...data } : x) })),
  deleteCity: (id) => set((s) => ({ cities: s.cities.filter(x => x.id !== id) })),
  addArea: (data) => set((s) => ({ areas: [...s.areas, { ...data, id: uid() }] })),
  updateArea: (id, data) => set((s) => ({ areas: s.areas.map(x => x.id === id ? { ...x, ...data } : x) })),
  deleteArea: (id) => set((s) => ({ areas: s.areas.filter(x => x.id !== id) })),
  addBranch: (data) => set((s) => ({ branches: [...s.branches, { ...data, id: uid() }] })),
  updateBranch: (id, data) => set((s) => ({ branches: s.branches.map(x => x.id === id ? { ...x, ...data } : x) })),
  deleteBranch: (id) => set((s) => ({ branches: s.branches.filter(x => x.id !== id) })),
  addLoanType: (data) => set((s) => ({ loanTypes: [...s.loanTypes, { ...data, id: uid() }] })),
  updateLoanType: (id, data) => set((s) => ({ loanTypes: s.loanTypes.map(x => x.id === id ? { ...x, ...data } : x) })),
  deleteLoanType: (id) => set((s) => ({ loanTypes: s.loanTypes.filter(x => x.id !== id) })),
  addBank: (data) => set((s) => ({ banks: [...s.banks, { ...data, id: uid() }] })),
  updateBank: (id, data) => set((s) => ({ banks: s.banks.map(x => x.id === id ? { ...x, ...data } : x) })),
  deleteBank: (id) => set((s) => ({ banks: s.banks.filter(x => x.id !== id) })),
}))
