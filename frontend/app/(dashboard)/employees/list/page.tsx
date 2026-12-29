'use client'
import { useState, useEffect, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil, Trash2, Plus, RefreshCw, ShieldCheck, UserCheck, UserX, Send, Mail, Phone, Eye, Lock, ChevronDown } from 'lucide-react'
import { StandardTable } from '@/components/ui/StandardTable'
import { DataTableToolbar } from '@/components/ui/DataTableToolbar'
import { Modal } from '@/components/ui/Modal'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { PhotoCapture } from '@/components/ui/PhotoCapture'
import { DatePicker } from '@/components/ui/DatePicker'
import { PhoneVerifyField } from '@/components/ui/PhoneVerifyField'
import { DESIGNATIONS } from '@/lib/designations'
import { STAFF_ROLES, ROLE_LABEL, rolesFor } from '@/lib/roles'
import { useAuthStore } from '@/store/authStore'
import { useStore, type Employee } from '@/store/appStore'
import { MasterLists, LIST_IDS } from '@/components/ui/MasterSuggestions'
import { employeesApi, branchesApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'
import { isAdult, latestAdultDob, MIN_AGE } from '@/lib/age'
import { useTableExport } from '@/hooks/useTableExport'
import { format } from 'date-fns'
import type React from 'react'
import { usePermission } from '@/hooks/useAuth'
import { PERMISSIONS } from '@/lib/auth.types'

const ADMIN_COLOR   = { bg: 'rgba(239,68,68,0.1)', color: '#ef4444' }
const MANAGER_COLOR = { bg: 'rgba(245,158,11,0.12)', color: '#d97706' }
const GREY          = { bg: 'rgba(100,116,139,0.1)', color: '#64748b' }
// Any role not listed shows in the accent colour
const ROLE_COLORS: Record<string, { bg: string; color: string }> = {
  SUPER_ADMIN: ADMIN_COLOR, ADMIN: ADMIN_COLOR,
  BRANCH_MANAGER: MANAGER_COLOR, MANAGER: MANAGER_COLOR,
  VIEWER: GREY, USER: GREY,
}

type EmpRow = Employee & { branchName: string; statusLabel: string }
type ViewTab = 'overview' | 'personal' | 'kyc' | 'bank'
type EditTab = 'employment' | 'personal' | 'kyc' | 'bank'
const EDIT_TABS: { id: EditTab; label: string }[] = [
  { id: 'employment', label: 'Employment' }, { id: 'personal', label: 'Personal' },
  { id: 'kyc', label: 'KYC' }, { id: 'bank', label: 'Bank' },
]
const FIELD_TAB: Record<string, EditTab> = {
  name: 'employment', branchId: 'employment', phone: 'employment', designation: 'employment', role: 'employment', joiningDate: 'employment',
  dob: 'personal', refPhone: 'personal',
  stateId: 'personal', cityId: 'personal', areaId: 'personal', address: 'personal', pincode: 'personal',
  pan: 'kyc', aadhaar: 'kyc',
  bankHolderName: 'bank', bankName: 'bank', bankBranch: 'bank', bankIfsc: 'bank', bankAccountNo: 'bank', confirmBankAccountNo: 'bank',
}

function ReadOnlyField({ label, value, hint }: { label: string; value?: string | null; hint?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium [color:var(--text-secondary)]" >{label}</span>
      <div className="h-11 px-4 flex items-center justify-between gap-2 rounded-xl text-sm [background:var(--hover)] [border:1.5px_dashed_var(--border)] [color:var(--text-secondary)]"
        >
        <span className="truncate">{value || 'Not provided'}</span>
        <Lock size={13} aria-label="Read-only" />
      </div>
      {hint && <span className="text-xs [color:var(--text-muted)]" >{hint}</span>}
    </div>
  )
}

// Existing sensitive value shown masked; the input only appears after an explicit Change
function SecretField({ label, masked, changing, onChange, children }: {
  label: string; masked?: string | null; changing?: boolean; onChange: (on: boolean) => void; children: React.ReactNode
}) {
  if (masked && !changing) {
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold [color:var(--text-secondary)]" >{label}</span>
        <div className="h-11 px-4 flex items-center justify-between gap-2 rounded-xl text-sm font-mono [background:var(--hover)] [border:1.5px_dashed_var(--border)] [color:var(--text-primary)]"
          >
          <span>{masked}</span>
          <button type="button" onClick={() => onChange(true)} className="text-xs font-semibold cursor-pointer [color:var(--accent)]" >
            Change
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-1.5">
      {children}
      {masked && (
        <button type="button" onClick={() => onChange(false)} className="self-start text-xs font-semibold cursor-pointer [color:var(--accent)]" >
          Keep existing value
        </button>
      )}
    </div>
  )
}

const EDIT_KEYS = [
  'name', 'branchId', 'phone', 'designation', 'role', 'dob', 'joiningDate', 'refPhone',
  'stateId', 'cityId', 'areaId', 'address', 'pincode', 'bankHolderName', 'bankName', 'bankBranch', 'bankIfsc',
  'bankAccountNo', 'confirmBankAccountNo', 'pan', 'aadhaar',
] as const
type EditKey = typeof EDIT_KEYS[number]
const EMPTY_FORM = Object.fromEntries(EDIT_KEYS.map(k => [k, ''])) as Record<EditKey, string>

const EXPORT_COLUMNS = [
  { header: 'Employee Code', key: 'employeeCode' },
  { header: 'Name', key: 'name' },
  { header: 'Email', key: 'email' },
  { header: 'Phone', key: 'phone' },
  { header: 'Designation', key: 'designation' },
  { header: 'Role', key: 'role' },
  { header: 'Branch', key: 'branchName' },
  { header: 'Status', key: 'statusLabel' },
]

export default function EmployeeListPage() {
  const { employees, branches, setEmployees, setBranches } = useStore()
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [toggling, setToggling] = useState<string | null>(null)
  const [sending, setSending] = useState<string | null>(null)
  const [sendMenuId, setSendMenuId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [confirmDeleteName, setConfirmDeleteName] = useState('')
  const [editModal, setEditModal] = useState(false)
  const [editing, setEditing] = useState<EmpRow | null>(null)
  const [form, setForm] = useState<Record<EditKey, string>>(EMPTY_FORM)
  const [photoKey, setPhotoKey] = useState<string | null>(null)
  const [photoView, setPhotoView] = useState<string | null>(null)
  const [changePhoto, setChangePhoto] = useState(false)
  const [viewingId, setViewingId] = useState<string | null>(null)
  const [viewTab, setViewTab] = useState<ViewTab>('overview')
  const [revealPan, setRevealPan] = useState(false)
  // Full Aadhaar is fetched on demand (never sent with the list); tied to the employee it belongs to
  const [revealedAadhaar, setRevealedAadhaar] = useState<{ id: string; value: string } | null>(null)
  const [revealingAadhaar, setRevealingAadhaar] = useState(false)
  const toggleAadhaar = async (id: string) => {
    if (revealedAadhaar?.id === id) return setRevealedAadhaar(null)
    setRevealingAadhaar(true)
    try {
      const res = await employeesApi.revealAadhaar(id)
      if (res?.aadhaar) setRevealedAadhaar({ id, value: String(res.aadhaar) })
    } catch (e: any) {
      toast.error('Could not reveal Aadhaar', e?.message || 'Please try again.')
    } finally {
      setRevealingAadhaar(false)
    }
  }
  const canRevealPan = usePermission(PERMISSIONS.EMPLOYEE_UPDATE)
  const me = useAuthStore(s => s.user)
  const openView = (row: EmpRow) => { setViewTab('overview'); setRevealPan(false); setViewingId(row.id) }
  const closeEdit = () => {
    setEditModal(false)
    setConfirmDiscard(false)
  }
  const [editTab, setEditTab] = useState<EditTab>('employment')
  const [verifiedPhone, setVerifiedPhone] = useState('')
  const [errors, setErrors] = useState<Partial<Record<EditKey, string>>>({})
  const [initialForm, setInitialForm] = useState<Record<EditKey, string>>(EMPTY_FORM)
  const [changing, setChanging] = useState<Partial<Record<'pan' | 'aadhaar' | 'bankAccountNo', boolean>>>({})
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const dirty = editModal && (photoKey !== null || EDIT_KEYS.some(k => form[k] !== initialForm[k]))
  const requestClose = () => (dirty ? setConfirmDiscard(true) : closeEdit())
  const update = (k: EditKey, v: string) => {
    setForm(p => ({ ...p, [k]: v }))
    setErrors(p => (p[k] ? { ...p, [k]: undefined } : p))
  }
  const set = (k: EditKey) => (e: { target: { value: string } }) => update(k, e.target.value)
  const setDigits = (k: EditKey, n: number) => (e: { target: { value: string } }) =>
    update(k, e.target.value.replace(/\D/g, '').slice(0, n))
  const setUpper = (k: EditKey) => (e: { target: { value: string } }) => update(k, e.target.value.toUpperCase())
  const setChange = (k: 'pan' | 'aadhaar' | 'bankAccountNo', on: boolean) => {
    setChanging(p => ({ ...p, [k]: on }))
    if (!on) {
      update(k, '')
      if (k === 'bankAccountNo') update('confirmBankAccountNo', '')
    }
  }
  const validate = () => {
    const e: Partial<Record<EditKey, string>> = {}
    if (form.name.trim().length < 2) e.name = 'Enter the full name (at least 2 characters).'
    if (!form.branchId) e.branchId = 'Select a branch.'
    if (!form.designation) e.designation = 'Select a designation.'
    if (!form.role) e.role = 'Select a role.'
    if (!form.phone) e.phone = 'Mobile number is required.'
    else if (!/^[6-9]\d{9}$/.test(form.phone)) e.phone = 'Enter a valid Indian mobile number.'
    else if (form.phone !== verifiedPhone) e.phone = 'Verify the new mobile number with OTP.'
    if (form.dob && !isAdult(form.dob)) e.dob = `Employee must be at least ${MIN_AGE} years old.`
    if (form.pincode && !/^[1-9]\d{5}$/.test(form.pincode)) e.pincode = 'Enter a valid 6-digit PIN code.'
    if (form.joiningDate && form.dob && form.joiningDate <= form.dob) e.joiningDate = 'Joining date must be after the date of birth.'
    if (form.refPhone && !/^[6-9]\d{9}$/.test(form.refPhone)) e.refPhone = 'Enter a valid 10-digit mobile number (starts with 6-9).'
    else if (form.refPhone && form.refPhone === form.phone) e.refPhone = "Use a different number from the employee's own mobile."
    if (form.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(form.pan)) e.pan = 'PAN must look like ABCDE1234F.'
    if (form.aadhaar && !/^\d{12}$/.test(form.aadhaar)) e.aadhaar = 'Aadhaar must be exactly 12 digits.'
    if (form.bankIfsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(form.bankIfsc)) e.bankIfsc = 'IFSC must look like SBIN0001234.'
    if (form.bankAccountNo && form.bankAccountNo !== form.confirmBankAccountNo)
      e.confirmBankAccountNo = 'Account numbers do not match. Re-enter to confirm.'
    return e
  }
  const [search, setSearch] = useState('')
  const [filterRole, setFilterRole] = useState('')
  const [filterBranch, setFilterBranch] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const router = useRouter()

  const fetchAll = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true)
    else setLoading(true)
    try {
      const [empRes, branchRes] = await Promise.all([
        employeesApi.getEvery(),
        branches.length === 0 ? branchesApi.getAll() : Promise.resolve(null),
      ])
      const list: Employee[] = empRes
      setEmployees(list)
      if (branchRes) {
        const bl = branchRes?.items ?? branchRes?.data ?? (Array.isArray(branchRes) ? branchRes : [])
        setBranches(bl)
      }
    } catch (e: any) {
      toast.error('Failed to load employees', e?.message || 'Please refresh the page.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [setEmployees, setBranches, branches.length])

  useEffect(() => { fetchAll() }, [fetchAll])

  const openEdit = (row: EmpRow) => {
    setViewingId(null) // only one popup at a time: opening Edit closes the details popup
    setEditing(row)
    setVerifiedPhone(row.phone ?? '') // the saved number counts as verified; only a changed number needs OTP
    const initial: Record<EditKey, string> = {
      ...EMPTY_FORM,
      ...Object.fromEntries(EDIT_KEYS.map(k => [k, (row as any)[k] ?? ''])),
      dob: row.dob?.slice(0, 10) ?? '',
      joiningDate: row.joiningDate?.slice(0, 10) ?? '',
      // sensitive values stay masked; blank = keep existing until the user clicks Change
      pan: '', bankAccountNo: '', confirmBankAccountNo: '', aadhaar: '',
    }
    setForm(initial)
    setInitialForm(initial)
    setErrors({})
    setChanging({})
    setEditTab('employment')
    setPhotoKey(null)
    setPhotoView(row.photoUrl ?? null)
    setChangePhoto(false)
    setEditModal(true)
  }

  const save = async () => {
    if (!editing || saving) return
    const errs = validate()
    if (Object.keys(errs).length) {
      setErrors(errs)
      setEditTab(FIELD_TAB[Object.keys(errs)[0] as EditKey])
      toast.error('Please fix the highlighted fields')
      return
    }
    setSaving(true)
    try {
      const payload: Record<string, string> = { ...form }
        // blank secrets mean "unchanged"; never send them as empty (would clear them)
        ; (['pan', 'bankAccountNo', 'confirmBankAccountNo', 'aadhaar'] as const).forEach(k => { if (!payload[k]) delete payload[k] })
      // Role only when changed: the server refuses Super Admin here, and any change to your own role
      if (payload.role === initialForm.role) delete payload.role
      if (photoKey) payload.photoUrl = photoKey
      await employeesApi.update(editing.id, payload)
      toast.success('Employee updated successfully')
      await fetchAll(true)
      closeEdit()
    } catch (e: any) {
      const msg = e?.message ?? ''
      const lower = msg.toLowerCase()
      // Exact server wording only: a loose "pan" also matched words like "company"
      const field: EditKey | null = /otp|mobile number is already/.test(lower) ? 'phone'
        : lower.includes('pan number is already') ? 'pan'
        : lower.includes('aadhaar number is already') ? 'aadhaar'
        : null
      if (field) {
        setErrors(p => ({ ...p, [field]: msg }))
        setEditTab(FIELD_TAB[field])
        toast.error('Update failed', msg)
      } else {
        toast.error('Update failed', msg || 'Please try again.')
      }
    } finally {
      setSaving(false)
    }
  }

  const handleToggle = async (row: EmpRow) => {
    setToggling(row.id)
    try {
      await employeesApi.toggleStatus(row.id)
      toast.success(row.isActive ? 'Employee deactivated' : 'Employee activated')
      await fetchAll(true)
    } catch (e: any) {
      toast.error('Status toggle failed', e?.message || 'Please try again.')
    } finally {
      setToggling(null)
    }
  }

  const handleSend = async (row: EmpRow, channel: 'email' | 'sms') => {
    setSendMenuId(null)
    setSending(row.id)
    try {
      const res = await employeesApi.resendCredentials(row.id, channel)
      const channelSent = channel === 'email' ? res?.emailSent : res?.smsSent
      if (channelSent) {
        toast.success(`Details sent via ${channel === 'email' ? 'Email' : 'SMS'}`, `Credentials sent to ${row.name}`)
      } else {
        toast.error(`${channel === 'email' ? 'Email' : 'SMS'} not configured`, 'Check your notification settings.')
      }
    } catch (e: any) {
      toast.error('Send failed', e?.message || 'Please try again.')
    } finally {
      setSending(null)
    }
  }

  const handleDelete = async (id: string) => {
    setDeleting(id)
    setConfirmDeleteId(null)
    try {
      await employeesApi.delete(id)
      toast.success('Employee deleted', `${confirmDeleteName} has been removed`)
      await fetchAll(true)
    } catch (e: any) {
      toast.error('Delete failed', e?.message || 'Please try again.')
    } finally {
      setDeleting(null)
    }
  }

  const enriched: EmpRow[] = useMemo(() =>
    employees.map(e => ({
      ...e,
      branchName: branches.find(b => b.id === e.branchId)?.name ?? '—',
      statusLabel: e.isActive ? 'Active' : 'Inactive',
    })),
    [employees, branches])

  const viewing = enriched.find(e => e.id === viewingId) ?? null

  const filtered: EmpRow[] = useMemo(() =>
    enriched.filter(e => {
      if (filterRole && e.role !== filterRole) return false
      if (filterBranch && e.branchId !== filterBranch) return false
      if (filterStatus && (filterStatus === 'active') !== e.isActive) return false
      if (search) {
        const q = search.toLowerCase()
        return (
          e.name.toLowerCase().includes(q) ||
          e.email.toLowerCase().includes(q) ||
          (e.employeeCode ?? '').toLowerCase().includes(q) ||
          (e.phone ?? '').includes(q)
        )
      }
      return true
    }),
    [enriched, filterRole, filterBranch, filterStatus, search])

  const activeFilterCount = [filterRole, filterBranch, filterStatus].filter(Boolean).length

  const { isExporting, handleExport } = useTableExport({
    fileName: `employees-${format(new Date(), 'yyyy-MM-dd')}`,
    title: 'Employee List',
    columns: EXPORT_COLUMNS,
    fetchData: async () => {
      const list: Employee[] = await employeesApi.getEvery()
      return list.map(e => ({
        ...e,
        branchName: branches.find(b => b.id === e.branchId)?.name ?? '—',
        statusLabel: e.isActive ? 'Active' : 'Inactive',
      }))
    },
  })

  const columns = [
    {
      key: 'name', header: 'Employee',
      accessor: (row: EmpRow) => (
        <div className="flex items-center gap-3">
          {row.photoUrl ? (
            <img src={row.photoUrl} alt={row.name} className="w-9 h-9 rounded-full object-cover flex-shrink-0" />
          ) : (
            <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 [background:var(--accent-tint)] [color:var(--accent)]"
              >
              {row.name.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate [color:var(--text-primary)]" >{row.name}</div>
            <div className="text-xs truncate [color:var(--text-secondary)]" >{row.email}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'employeeCode', header: 'Code',
      accessor: (row: EmpRow) => (
        <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-lg [background:var(--hover)] [color:var(--text-secondary)]"
          >
          {row.employeeCode ?? '—'}
        </span>
      ),
    },
    {
      key: 'designation', header: 'Designation',
      accessor: (row: EmpRow) => <span className="text-sm [color:var(--text-primary)]" >{row.designation ?? '—'}</span>,
    },
    {
      key: 'role', header: 'Role',
      accessor: (row: EmpRow) => {
        const c = ROLE_COLORS[row.role] ?? { bg: 'var(--accent-tint)', color: 'var(--accent)' }
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold"
            style={{ background: c.bg, color: c.color }}>
            <ShieldCheck size={10} />
            {ROLE_LABEL[row.role] ?? row.role}
          </span>
        )
      },
    },
    {
      key: 'branchName', header: 'Branch',
      accessor: (row: EmpRow) => <span className="text-sm [color:var(--text-primary)]" >{row.branchName}</span>,
    },
    {
      key: 'phone', header: 'Contact',
      accessor: (row: EmpRow) => <span className="text-sm font-mono [color:var(--text-primary)]" >{row.phone ?? '—'}</span>,
    },
    {
      key: 'isActive', header: 'Status',
      accessor: (row: EmpRow) => (
        <button
          onClick={() => handleToggle(row)}
          disabled={toggling === row.id}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer transition-all disabled:opacity-50"
          style={{
            background: row.isActive ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)',
            color: row.isActive ? '#10b981' : '#ef4444',
            border: `1px solid ${row.isActive ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}`,
          }}
        >
          {toggling === row.id
            ? <RefreshCw size={10} className="animate-spin" />
            : row.isActive ? <UserCheck size={11} /> : <UserX size={11} />
          }
          {row.isActive ? 'Active' : 'Inactive'}
        </button>
      ),
    },
    {
      key: 'actions', header: 'Actions', sortable: false,
      accessor: (row: EmpRow) => (
        <div className="flex gap-1.5 items-center">
          <button onClick={() => openView(row)}
            className="p-1.5 rounded-lg cursor-pointer transition-colors [color:#6366f1]"
            
            title="View"
            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(99,102,241,0.1)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
            <Eye size={13} />
          </button>
          <button onClick={() => openEdit(row)}
            className="p-1.5 rounded-lg cursor-pointer transition-colors [color:var(--accent)]"
            
            title="Edit"
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--accent-tint)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
            <Pencil size={13} />
          </button>

          {/* Send Details dropdown */}
          <div className="relative">
            <button
              onClick={() => setSendMenuId(sendMenuId === row.id ? null : row.id)}
              disabled={sending === row.id}
              className="flex items-center gap-0.5 p-1.5 rounded-lg cursor-pointer transition-colors disabled:opacity-40 [color:#10b981]"
              
              title="Send Details"
              onMouseEnter={e => (e.currentTarget.style.background = 'rgba(16,185,129,0.1)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
              {sending === row.id
                ? <RefreshCw size={13} className="animate-spin" />
                : <><Send size={13} /><ChevronDown size={10} /></>}
            </button>
            {sendMenuId === row.id && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setSendMenuId(null)} />
                <div className="absolute right-0 top-full mt-1 z-20 rounded-xl shadow-lg border py-1 min-w-[140px] [background:var(--card)] [border-color:var(--border)]"
                  >
                  <button
                    onClick={() => handleSend(row, 'email')}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-[var(--hover)] transition-colors [color:var(--text-primary)]"
                    >
                    <Mail size={12} className="[color:#6366f1]" /> Send via Email
                  </button>
                  <button
                    onClick={() => handleSend(row, 'sms')}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-[var(--hover)] transition-colors [color:var(--text-primary)]"
                    >
                    <Phone size={12} className="[color:#f59e0b]" /> Send via SMS
                  </button>
                </div>
              </>
            )}
          </div>

          <button
            onClick={() => { setConfirmDeleteId(row.id); setConfirmDeleteName(row.name) }}
            disabled={!!deleting}
            className="p-1.5 rounded-lg cursor-pointer transition-colors disabled:opacity-40 [color:var(--error)]"
            
            title="Delete"
            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(239,68,68,0.1)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
            <Trash2 size={13} />
          </button>
        </div>
      ),
    },
  ]

  return (
    <>
      <div className="flex items-center justify-between mb-4 sm:mb-6">
        <div>
          <h1 className="text-2xl font-bold [color:var(--text-primary)]" >Employee List</h1>
          <p className="text-sm mt-0.5 [color:var(--text-secondary)]" >
            {loading ? 'Loading…' : `${filtered.length} of ${enriched.length} employee${enriched.length !== 1 ? 's' : ''}`}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border p-3 sm:p-4 lg:p-5 [background:var(--card)] [border-color:var(--border)]" >
        <DataTableToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by name, email, code, phone…"
          activeFilterCount={activeFilterCount}
          onClearFilters={() => { setFilterRole(''); setFilterBranch(''); setFilterStatus('') }}
          onRefresh={() => fetchAll(true)}
          isRefreshing={refreshing}
          onExport={(fmt, scope) => handleExport(fmt, filtered, scope)}
          isExporting={isExporting}
          filterContent={
            <div className="space-y-3">
              <Select
                label="Role"
                value={filterRole}
                onChange={e => setFilterRole(e.target.value)}
                options={[
                  { value: '', label: 'All Roles' },
                  { value: 'SUPER_ADMIN', label: 'Super Admin' },
                  ...STAFF_ROLES,
                ]}
              />
              <Select
                label="Branch"
                value={filterBranch}
                onChange={e => setFilterBranch(e.target.value)}
                options={[{ value: '', label: 'All Branches' }, ...branches.map(b => ({ value: b.id, label: b.name }))]}
              />
              <Select
                label="Status"
                value={filterStatus}
                onChange={e => setFilterStatus(e.target.value)}
                options={[
                  { value: '', label: 'All Status' },
                  { value: 'active', label: 'Active' },
                  { value: 'inactive', label: 'Inactive' },
                ]}
              />
            </div>
          }
        />

        <StandardTable
          data={filtered}
          columns={columns as any}
          loading={loading}
          searchValue={search}
          onSearchChange={setSearch}
          hideToolbar
          selectedIds={selectedIds}
          onSelectChange={setSelectedIds}
          rowId={r => r.id}
        />
      </div>

      {/* View Modal */}
      <Modal
        open={!!viewing}
        onClose={() => setViewingId(null)}
        title="Employee details"
        size="lg"
        fullScreenMobile
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setViewingId(null)}>Close</Button>
            {viewing && <Button size="sm" onClick={() => openEdit(viewing)}>Edit employee</Button>}
          </>
        }
      >
        {viewing && (() => {
          const d = (v?: string) => (v ? format(new Date(v), 'dd MMM yyyy') : undefined)
          const maskPan = (v?: string) => (v && !revealPan ? `•••••${v.slice(5)}` : v)
          const TABS: Record<ViewTab, { label: string; fields: { label: string; value?: string | null; full?: boolean; action?: React.ReactNode }[] }> = {
            overview: {
              label: 'Employment', fields: [
                { label: 'Full name', value: viewing.name },
                { label: 'Employee code', value: viewing.employeeCode },
                { label: 'Branch', value: viewing.branchName === '—' ? undefined : viewing.branchName },
                { label: 'Designation', value: viewing.designation },
                { label: 'Joining date', value: d(viewing.joiningDate) },
                { label: 'Mobile number', value: viewing.phone },
                { label: 'Work email', value: viewing.email, full: true },
              ]
            },
            personal: {
              label: 'Personal', fields: [
                { label: 'Date of birth', value: d(viewing.dob) },
                { label: 'Emergency contact number', value: viewing.refPhone },
                { label: 'Street address', value: viewing.address, full: true },
                { label: 'Area / Locality', value: viewing.areaId },
                { label: 'City', value: viewing.cityId },
                { label: 'State', value: viewing.stateId },
                { label: 'PIN code', value: viewing.pincode },
              ]
            },
            kyc: {
              label: 'KYC', fields: [
                {
                  label: 'PAN number', value: maskPan(viewing.pan), action: canRevealPan && viewing.pan ? (
                    <button type="button" onClick={() => setRevealPan(v => !v)} className="text-xs font-semibold cursor-pointer [color:var(--accent)]"
                      >{revealPan ? 'Hide' : 'Reveal'}</button>
                  ) : undefined
                },
                {
                  label: 'Aadhaar number',
                  value: revealedAadhaar?.id === viewing.id ? revealedAadhaar.value.replace(/(\d{4})(?=\d)/g, '$1 ') : viewing.aadhaar,
                  action: canRevealPan && viewing.aadhaar ? (
                    <button type="button" disabled={revealingAadhaar} onClick={() => toggleAadhaar(viewing.id)}
                      className="text-xs font-semibold cursor-pointer disabled:opacity-50 [color:var(--accent)]" >
                      {revealingAadhaar ? 'Loading…' : revealedAadhaar?.id === viewing.id ? 'Hide' : 'Reveal'}
                    </button>
                  ) : undefined
                },
              ]
            },
            bank: {
              label: 'Bank', fields: [
                { label: 'Account holder name', value: viewing.bankHolderName },
                { label: 'Account number', value: viewing.bankAccountNo },
                { label: 'IFSC code', value: viewing.bankIfsc },
                { label: 'Bank name', value: viewing.bankName },
                { label: 'Bank branch', value: viewing.bankBranch },
              ]
            },
          }
          const tab = TABS[viewTab]
          return (
            <div>
              <div className="flex items-center gap-4 pb-5">
                {viewing.photoUrl
                  ? <img src={viewing.photoUrl} alt={viewing.name} className="w-[72px] h-[72px] rounded-full object-cover shrink-0 [border:1.5px_solid_var(--border)]"  />
                  : <div className="w-[72px] h-[72px] rounded-full flex items-center justify-center text-2xl font-bold shrink-0 [background:var(--accent-tint)] [color:var(--accent)]"
                    >{viewing.name.charAt(0).toUpperCase()}</div>}
                <div className="min-w-0">
                  <p className="text-xl font-semibold truncate [color:var(--text-primary)]" >{viewing.name}</p>
                  <p className="text-sm truncate [color:var(--text-secondary)]" >
                    {[viewing.designation, viewing.branchName !== '—' ? viewing.branchName : null].filter(Boolean).join(' · ') || 'Not provided'}
                  </p>
                  <div className="flex items-center gap-2 mt-1.5">
                    <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-lg [background:var(--hover)] [color:var(--text-secondary)]" >
                      {viewing.employeeCode ?? '—'}
                    </span>
                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full"
                      style={{ background: viewing.isActive ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)', color: viewing.isActive ? '#10b981' : '#ef4444' }}>
                      {viewing.statusLabel}
                    </span>
                  </div>
                </div>
              </div>

              <div role="tablist" aria-label="Employee sections" className="flex gap-1 overflow-x-auto [border-bottom:1px_solid_var(--border)]" >
                {(Object.keys(TABS) as ViewTab[]).map(k => (
                  <button key={k} type="button" role="tab" id={`emp-tab-${k}`} aria-selected={viewTab === k} aria-controls="emp-tabpanel"
                    onClick={() => setViewTab(k)}
                    className="px-4 py-2.5 text-sm font-semibold cursor-pointer whitespace-nowrap -mb-px"
                    style={{
                      color: viewTab === k ? 'var(--accent)' : 'var(--text-secondary)',
                      borderBottom: `2px solid ${viewTab === k ? 'var(--accent)' : 'transparent'}`,
                    }}>
                    {TABS[k].label}
                  </button>
                ))}
              </div>

              <div role="tabpanel" id="emp-tabpanel" aria-labelledby={`emp-tab-${viewTab}`} className="pt-6">
                <h3 className="text-base font-semibold mb-6 [color:var(--text-primary)]" >{tab.label}</h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-6">
                  {tab.fields.map(f => (
                    <div key={f.label} className={f.full ? 'sm:col-span-2' : ''}>
                      <dt className="text-[13px] [color:var(--text-muted)]" >{f.label}</dt>
                      <dd className="mt-1.5 text-[15px] break-words flex items-center gap-3 [color:var(--text-primary)]" >
                        {f.value
                          ? <span className="font-medium">{f.value}</span>
                          : <span className="italic [color:var(--text-muted)]" >Not provided</span>}
                        {f.action}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          )
        })()}
      </Modal>

      {/* Edit Modal */}
      <Modal
        open={editModal}
        onClose={requestClose}
        title="Edit employee"
        subtitle={editing ? `${editing.name} · ${editing.employeeCode ?? 'No code'}` : undefined}
        size="2xl"
        fullScreenMobile
        tabs={
          <div role="tablist" aria-label="Edit sections" className="flex gap-1 px-6 overflow-x-auto [border-bottom:1px_solid_var(--border)]" >
            {EDIT_TABS.map(t => {
              const hasError = Object.entries(errors).some(([k, v]) => v && FIELD_TAB[k] === t.id)
              return (
                <button key={t.id} type="button" role="tab" id={`edit-tab-${t.id}`} aria-selected={editTab === t.id} aria-controls="edit-tabpanel"
                  onClick={() => setEditTab(t.id)}
                  className="px-4 h-12 text-sm font-semibold cursor-pointer whitespace-nowrap -mb-px flex items-center gap-1.5"
                  style={{
                    color: editTab === t.id ? 'var(--accent)' : 'var(--text-secondary)',
                    borderBottom: `2px solid ${editTab === t.id ? 'var(--accent)' : 'transparent'}`,
                  }}>
                  {t.label}
                  {hasError && <span className="w-2 h-2 rounded-full [background:var(--error)]"  aria-label="Has errors" />}
                </button>
              )
            })}
          </div>
        }
        footer={
          <>
            <Button variant="outline" size="lg" className="h-11 min-w-24" onClick={requestClose} disabled={saving}>Cancel</Button>
            <Button size="lg" className="h-11 min-w-[140px]" loading={saving} disabled={saving} onClick={save}>Save Changes</Button>
          </>
        }
      >
        <div role="tabpanel" id="edit-tabpanel" aria-labelledby={`edit-tab-${editTab}`}
          className="[&_.rounded-xl]:!rounded-lg [&_input]:!rounded-lg [&_textarea]:!rounded-lg [&_.h-11]:!pl-3 [&_input.h-11]:!pr-3 [&_label]:!text-[13px] [&_label]:!font-medium">
          <h3 className="text-base font-semibold mb-1 [color:var(--text-primary)]" >
            {{ employment: 'Employment details', personal: 'Personal details', kyc: 'KYC details', bank: 'Bank account' }[editTab]}
          </h3>
          <p className="text-xs mb-4 [color:var(--text-muted)]" >Fields marked * are required. All others are optional.</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4 items-start">
            {editTab === 'employment' && (
              <div className="sm:col-span-2 grid grid-cols-1 md:grid-cols-[176px_minmax(0,1fr)] items-stretch min-w-0">
                {/* Photo column; divider is the column's own border so it spans the full content height */}
                <div className="flex flex-col items-center md:items-start pb-5 mb-5 border-b md:border-b-0 md:pb-0 md:mb-0 md:pr-6 md:border-r [border-color:var(--border)]"
                  >
                  {photoView && !changePhoto ? (
                    <div className="flex flex-col items-center gap-2 [width:150px]" >
                      <span className="text-[13px] font-medium self-start [color:var(--text-secondary)]" >Profile photo</span>
                      <img src={photoView} alt={editing?.name} className="rounded-lg object-cover [width:150px] [height:180px] [border:1.5px_solid_var(--border)]"  />
                      <Button type="button" variant="outline" size="sm" className="!h-10 w-full" onClick={() => setChangePhoto(true)}>Change photo</Button>
                    </div>
                  ) : (
                    <PhotoCapture compact="lg" key={editing?.id} label="Profile photo" onChange={setPhotoKey} />
                  )}
                  <p className="mt-2 text-xs text-center md:text-left [color:var(--text-muted)] [width:150px]" >
                    JPG, PNG or WebP, up to 10 MB. Passport-size, face centred.
                  </p>
                </div>

                {/* Fields */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-4 items-start min-w-0 md:pl-6 [&>*]:min-w-0">
                  <Input label="Full name" required value={form.name} onChange={set('name')} error={errors.name} placeholder="Enter full name" />
                  <ReadOnlyField label="Employee code" value={editing?.employeeCode} />
                  <Select label="Branch" required value={form.branchId} onChange={set('branchId')} error={errors.branchId}
                    options={branches.map(b => ({ value: b.id, label: b.name }))} placeholder="Select branch" />
                  <Select label="Designation" required value={form.designation} onChange={set('designation')} error={errors.designation}
                    options={[...(form.designation && !DESIGNATIONS.includes(form.designation) ? [form.designation] : []), ...DESIGNATIONS]
                      .map(d => ({ value: d, label: d }))} placeholder="Select designation" />
                  {editing && (editing.id === me?.id || editing.role === 'SUPER_ADMIN')
                    ? <ReadOnlyField label="Role" value={ROLE_LABEL[editing.role] ?? editing.role}
                        hint={editing.id === me?.id ? 'You cannot change your own role.' : 'A Super Admin keeps this role.'} />
                    : <Select label="Role" required value={form.role} onChange={set('role')} error={errors.role}
                        options={[...(form.role && !rolesFor(me?.role).some(r => r.value === form.role) ? [{ value: form.role, label: ROLE_LABEL[form.role] ?? form.role }] : []), ...rolesFor(me?.role)]}
                        placeholder="Select role" />}
                  <DatePicker label="Joining date" value={form.joiningDate} onChange={v => update('joiningDate', v)} minDate={form.dob || undefined} error={errors.joiningDate} />
                  <PhoneVerifyField required phone={form.phone} verified={!!form.phone && form.phone === verifiedPhone}
                    onVerified={setVerifiedPhone} error={errors.phone} value={form.phone} onChange={setDigits('phone', 10)} />
                  <div className="md:col-span-2"><ReadOnlyField label="Work email" value={editing?.email} /></div>
                </div>
              </div>
            )}

            {editTab === 'personal' && (
              <>
                <DatePicker label="Date of birth" value={form.dob} onChange={v => update('dob', v)} maxDate={latestAdultDob()} error={errors.dob} />
                <Input label="Emergency contact number" value={form.refPhone} onChange={setDigits('refPhone', 10)} error={errors.refPhone}
                  placeholder="Family member or friend's mobile" maxLength={10} inputMode="numeric" />
                <div className="sm:col-span-2 flex flex-col gap-1.5">
                  <label htmlFor="edit-address" className="text-xs font-semibold [color:var(--text-secondary)]" >Street address</label>
                  <textarea
                    id="edit-address" rows={3} value={form.address} onChange={set('address')} placeholder="House / flat no., street, landmark"
                    className="w-full px-4 py-3 rounded-xl text-sm resize-none outline-none [background:var(--form-field)] [border:1.5px_solid_var(--border)] [color:var(--text-primary)]"
                    
                    onFocus={e => { e.currentTarget.style.borderColor = 'var(--accent)'; e.currentTarget.style.boxShadow = '0 0 0 3px var(--accent-tint)' }}
                    onBlur={e => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.boxShadow = 'none' }}
                  />
                </div>
                <MasterLists stateName={form.stateId} cityName={form.cityId} />
                <Input label="Area / Locality" value={form.areaId} onChange={set('areaId')} placeholder="Enter area or locality" list={LIST_IDS.areas} autoComplete="off" />
                <Input label="City" value={form.cityId} onChange={set('cityId')} placeholder="Enter city" list={LIST_IDS.cities} autoComplete="off" />
                <Input label="State" value={form.stateId} onChange={set('stateId')} placeholder="Enter state" list={LIST_IDS.states} autoComplete="off" />
                <Input label="PIN code" value={form.pincode} onChange={setDigits('pincode', 6)} error={errors.pincode}
                  placeholder="6-digit PIN code" maxLength={6} inputMode="numeric" />
              </>
            )}

            {editTab === 'kyc' && (
              <>
                <div className="flex flex-col gap-1.5">
                  <SecretField label="PAN number (Optional)" masked={editing?.pan ? `•••••${editing.pan.slice(5)}` : null} changing={changing.pan} onChange={on => setChange('pan', on)}>
                    <Input label="PAN number (Optional)" value={form.pan} onChange={setUpper('pan')} error={errors.pan} placeholder="e.g. ABCDE1234F" maxLength={10} />
                  </SecretField>
                  <p className="text-xs [color:var(--text-secondary)]" >Collected for tax (TDS) and salary records.</p>
                </div>
                <div className="flex flex-col gap-1.5">
                  <SecretField label="Aadhaar number (Optional)" masked={editing?.aadhaar} changing={changing.aadhaar} onChange={on => setChange('aadhaar', on)}>
                    <Input label="Aadhaar number (Optional)" value={form.aadhaar} onChange={setDigits('aadhaar', 12)} error={errors.aadhaar} placeholder="12-digit Aadhaar" maxLength={12} inputMode="numeric" />
                  </SecretField>
                  <p className="text-xs [color:var(--text-secondary)]" >Collected for identity verification.</p>
                </div>
                <p className="sm:col-span-2 text-xs [color:var(--text-muted)]" >
                  Existing PAN and Aadhaar are hidden for security. Click Change to enter a new value.
                </p>
              </>
            )}

            {editTab === 'bank' && (
              <>
                <Input label="Account holder name" value={form.bankHolderName} onChange={set('bankHolderName')} placeholder="As per bank records" />
                <SecretField label="Account number" masked={editing?.bankAccountNo} changing={changing.bankAccountNo} onChange={on => setChange('bankAccountNo', on)}>
                  <Input label="Account number" value={form.bankAccountNo} onChange={set('bankAccountNo')} placeholder="Enter account number" inputMode="numeric" />
                </SecretField>
                {(!editing?.bankAccountNo || changing.bankAccountNo) && (
                  <Input label="Confirm account number" value={form.confirmBankAccountNo} onChange={set('confirmBankAccountNo')}
                    error={errors.confirmBankAccountNo} placeholder="Re-enter account number" inputMode="numeric" />
                )}
                <Input label="IFSC code" value={form.bankIfsc} onChange={setUpper('bankIfsc')} error={errors.bankIfsc} placeholder="e.g. SBIN0001234" maxLength={11} />
                <MasterLists />
                <Input label="Bank name" value={form.bankName} onChange={set('bankName')} placeholder="e.g. State Bank of India" list={LIST_IDS.banks} autoComplete="off" />
                <Input label="Bank branch" value={form.bankBranch} onChange={set('bankBranch')} placeholder="Branch name" />
              </>
            )}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDiscard}
        title="Discard changes?"
        message="You have unsaved changes to this employee. If you close now they will be lost."
        confirmText="Discard"
        isDanger
        onConfirm={() => closeEdit()}
        onCancel={() => setConfirmDiscard(false)}
      />

      <ConfirmDialog
        open={!!confirmDeleteId}
        title="Delete Employee"
        message={`Are you sure you want to delete "${confirmDeleteName}"? They will be signed out and can no longer log in. Their activity history is kept.`}
        confirmText="Delete"
        isDanger
        loading={!!deleting}
        onConfirm={() => confirmDeleteId && handleDelete(confirmDeleteId)}
        onCancel={() => setConfirmDeleteId(null)}
      />
    </>
  )
}
