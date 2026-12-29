'use client'
import { use, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { CustomerHeader } from '@/components/customers/CustomerHeader'
import { EditSections } from '@/components/customers/EditSections'
import { TabBar } from '@/components/customers/TabBar'
import { DocumentsTab } from '@/components/customers/DocumentsTab'
import { DocumentViewer, type ViewDoc } from '@/components/customers/DocumentViewer'
import { customersApi, nomineesApi, guarantorsApi, branchesApi, employeesApi, masterApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'
import { useAuthStore } from '@/store/authStore'
import { adultDobError } from '@/lib/age'
import { IFSC_RE, IFSC_HINT } from '@/lib/ifsc'
import { idNumberError } from '@/lib/idProofs'
import { SECTIONS, UUID, personSections, isEditable, type FieldDef, type Opt } from '@/lib/customerFields'

type Key = 'customer' | 'nominee' | 'guarantor1' | 'guarantor2'
type Values = Record<string, string>

// Same tabs as the details page. Only the customer tab has no `api`: it saves through customersApi.
const EDITORS: { key: Key; label: string; sections: { title: string; fields: FieldDef[] }[]; api?: typeof nomineesApi; slot?: number }[] = [
  { key: 'customer', label: 'Customer', sections: SECTIONS },
  { key: 'nominee', label: 'Nominee', sections: personSections('nominee'), api: nomineesApi, slot: 1 },
  { key: 'guarantor1', label: 'Guarantor 1', sections: personSections('guarantor'), api: guarantorsApi, slot: 1 },
  { key: 'guarantor2', label: 'Guarantor 2', sections: personSections('guarantor'), api: guarantorsApi, slot: 2 },
]
const TABS = [...EDITORS.map(e => e.label), 'Documents']
const DOCUMENTS_TAB = EDITORS.length
const MOBILE_RE = /^[6-9]\d{9}$/
const UPPERCASE = ['pan', 'bankIfsc', 'identificationNo']

const list = (r: any) => r?.items || r?.data || (Array.isArray(r) ? r : [])

/** City and area are typed text, but older customers hold a master-list id: show its name, never a raw id. */
async function geoNames(c: any) {
  const nameOf = (rows: any[], id: string) => rows.find(r => String(r.id) === id)?.name ?? ''
  const cityIsId = UUID.test(c.cityId ?? '')
  const areaIsId = UUID.test(c.areaId ?? '')
  const [cities, areas] = await Promise.all([
    cityIsId && c.stateId ? masterApi.getCities({ stateId: String(c.stateId) }).then(list).catch(() => []) : [],
    areaIsId && cityIsId ? masterApi.getAreas({ cityId: String(c.cityId) }).then(list).catch(() => []) : [],
  ])
  return {
    ...(cityIsId ? { cityId: nameOf(cities, c.cityId) } : {}),
    ...(areaIsId ? { areaId: nameOf(areas, c.areaId) } : {}),
  }
}

/** The stored record as form values. Secrets start empty, so they are only sent when staff type a new one. */
function toValues(sections: { fields: FieldDef[] }[], rec: any): Values {
  const out: Values = {}
  for (const s of sections) for (const f of s.fields) {
    const v = rec?.[f.key]
    out[f.key] = f.kind === 'secret' || v === null || v === undefined ? '' : f.kind === 'date' ? String(v).slice(0, 10) : String(v)
  }
  return out
}

/** Edit a customer and their nominee, guarantors and documents, laid out like the details page. */
export default function CustomerEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { hasPermission } = useAuthStore()
  const canUpdate = hasPermission('customer.update')
  const canUpload = hasPermission('document.upload')
  const canViewDocs = hasPermission('document.download')

  const [records, setRecords] = useState<Partial<Record<Key, any>>>({})
  const [form, setForm] = useState<Partial<Record<Key, Values>>>({})
  const [initial, setInitial] = useState<Partial<Record<Key, Values>>>({})
  const [changing, setChanging] = useState<Partial<Record<Key, Record<string, boolean>>>>({})
  const [failed, setFailed] = useState(false)
  const [tab, setTab] = useState(0)
  const [branches, setBranches] = useState<any[]>([])
  const [employees, setEmployees] = useState<any[]>([])
  const [saving, setSaving] = useState(false)
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null)
  const [viewing, setViewing] = useState<ViewDoc | null>(null)

  useEffect(() => {
    let alive = true
    customersApi.getById(id).then(async (res: any) => {
      const c = res?.customer ?? res
      const bySlot = (rows: any[] | undefined, slot: number) => rows?.find(r => r.slot === slot) ?? null
      const recs: Record<Key, any> = {
        customer: c,
        nominee: bySlot(c.nominees, 1),
        guarantor1: bySlot(c.guarantors, 1),
        guarantor2: bySlot(c.guarantors, 2),
      }
      const values = Object.fromEntries(EDITORS.map(e => [e.key, toValues(e.sections, recs[e.key])])) as Record<Key, Values>
      Object.assign(values.customer, await geoNames(c))
      if (alive) { setRecords(recs); setForm(values); setInitial(values) }
    }).catch((e: any) => {
      toast.error('Could not load customer', e.message)
      if (alive) setFailed(true)
    })
    branchesApi.getAll().then((r: any) => alive && setBranches(r?.branches || r || [])).catch(() => {})
    employeesApi.getEvery().then(list => alive && setEmployees(list)).catch(() => toast.error('Could not load staff list', 'Refresh the page to choose an employee.'))
    return () => { alive = false }
  }, [id])

  const goBack = () => (window.history.length > 1 ? router.back() : router.push(`/customers/${id}/details`))

  const optionsFor = (f: FieldDef): Opt[] => {
    if (Array.isArray(f.options)) return f.options
    const rows = f.options === 'branches' ? branches : f.options === 'employees' ? employees : []
    return rows.map((r: any) => ({ value: String(r.id), label: r.name }))
  }

  // Only changed, non-empty fields are sent; problem() stops a filled field from being emptied.
  const changes = (e: typeof EDITORS[number]) => {
    const f = form[e.key] ?? {}
    const payload: Record<string, any> = {}
    for (const s of e.sections) for (const d of s.fields) {
      if (!isEditable(d) || (d.kind === 'secret' && !changing[e.key]?.[d.key])) continue
      const v = (f[d.key] ?? '').trim()
      if (!v || v === initial[e.key]?.[d.key]) continue
      payload[d.key] = d.kind === 'number' ? Number(v) : UPPERCASE.includes(d.key) ? v.toUpperCase() : v
    }
    return payload
  }

  /** The first thing wrong with this tab, or null. An untouched nominee or guarantor is never checked. */
  const problem = (e: typeof EDITORS[number]): string | null => {
    const f = form[e.key] ?? {}
    const was = initial[e.key] ?? {}
    const who = e.api ? `${e.label}: ` : ''
    const ifsc = (f.bankIfsc ?? '').toUpperCase()
    const ifscError = ifsc && ifsc !== was.bankIfsc && !IFSC_RE.test(ifsc) ? `${who}${IFSC_HINT}` : null
    const dobError = f.dob && f.dob !== was.dob ? adultDobError(f.dob, e.label) : null

    // Every customer field is required, so a field that had a value cannot be emptied (it would otherwise be silently skipped)
    for (const s of e.sections) for (const d of s.fields) {
      if (isEditable(d) && d.kind !== 'secret' && d.kind !== 'photo' && was[d.key]?.trim() && !f[d.key]?.trim()) return `${who}${d.label} can't be left empty`
    }

    if (!e.api) {
      if (!f.name?.trim()) return 'Full name is required'
      if (!MOBILE_RE.test(f.phone || '')) return 'Enter a valid 10-digit mobile number'
      // Only when a number changes, so a customer saved before this rule can still have other details edited
      const numbers = [f.phone, f.altPhone, f.altPhone2].filter(Boolean)
      const numberChanged = f.phone !== was.phone || f.altPhone !== was.altPhone || f.altPhone2 !== was.altPhone2
      if (numberChanged && new Set(numbers).size < numbers.length) return 'The mobile number and both alternate numbers must all be different'
      return dobError ?? ifscError
    }

    const photoRemoved = !!was.photoPath && !f.photoPath
    if (!Object.keys(changes(e)).length && !photoRemoved) return null
    const isNew = !records[e.key]
    if ((f.name?.trim().length ?? 0) < 2) return `${who}full name is required`
    if (isNew && !f.dob) return adultDobError(f.dob, e.label)
    if (dobError) return dobError
    const phoneNeeded = e.key !== 'nominee'
    if (f.phone ? (f.phone !== was.phone && !MOBILE_RE.test(f.phone)) : phoneNeeded && (isNew || !!was.phone)) return `${who}enter a valid 10-digit mobile number`
    if (photoRemoved) return `${who}choose a new photo, or press Cancel to keep the current one`
    if (changing[e.key]?.identificationNo) {
      const no = (f.identificationNo ?? '').trim().toUpperCase()
      if (!no) return `${who}enter the identity ID number`
      const idError = idNumberError(f.idProofType, no)
      if (idError) return `${who}${idError}`
    }
    const pan = (f.pan ?? '').trim().toUpperCase()
    if (pan && pan !== (was.pan ?? '') && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return `${who}PAN must look like ABCDE1234F`
    return ifscError
  }

  const save = async () => {
    for (const [i, e] of EDITORS.entries()) {
      const err = problem(e)
      if (err) { setTab(i); toast.error(err); return }
    }
    const pending = EDITORS.map(e => ({ e, payload: changes(e) })).filter(p => Object.keys(p.payload).length)
    if (!pending.length) { toast.info?.('No changes to save'); return }

    setSaving(true)
    let current = EDITORS[0]
    try {
      for (const { e, payload } of pending) {
        current = e
        const rec = records[e.key]
        const saved: any = !e.api ? await customersApi.update(id, payload)
          : rec ? await e.api.update(rec.id, payload)
          : await e.api.create({ ...payload, customerId: id, slot: e.slot })
        // Remember each save as it lands: if a later tab fails, a retry must not add this person a second time
        setRecords(r => ({ ...r, [e.key]: { ...r[e.key], ...saved } }))
        setInitial(p => ({ ...p, [e.key]: form[e.key] }))
      }
      toast.success('Customer updated successfully')
      router.replace(`/customers/${id}/details`) // replace: Back from details must not reopen this form
    } catch (err: any) {
      setTab(EDITORS.indexOf(current))
      toast.error(`${current.label} not saved`, err.message)
      setSaving(false)
    }
  }

  // Unlike the form fields, a document is saved as soon as it is uploaded
  const uploadDocument = async (owner: string, documentType: string, file: File) => {
    if (file.size > 10 * 1024 * 1024) { toast.error('File Too Large', 'Maximum file size is 10 MB'); return }
    const fd = new FormData()
    fd.append('documentType', documentType)
    fd.append('owner', owner)
    fd.append('file', file)
    setUploadingSlot(`${owner}:${documentType}`)
    try {
      await customersApi.uploadDocument(id, fd)
      const fresh: any = await customersApi.getById(id)
      setRecords(r => ({ ...r, customer: { ...r.customer, documents: (fresh?.customer ?? fresh).documents } }))
      toast.success('Document saved', file.name)
    } catch (err: any) {
      toast.error('Upload failed', err.message)
    } finally {
      setUploadingSlot(null)
    }
  }

  const message = (text: string) => (
    <div className="text-center py-20 text-sm [color:var(--text-secondary)]">
      {text}{' '}
      <button onClick={() => router.push('/customers/list')} className="underline cursor-pointer [color:var(--accent)]">Go back</button>
    </div>
  )
  if (!canUpdate) return message('You do not have permission to edit customers.')
  if (failed) return message('This customer could not be loaded.')
  if (!records.customer) return <div className="flex items-center justify-center min-h-[40vh]"><p className="text-sm [color:var(--text-secondary)]">Loading…</p></div>

  const editor = EDITORS[tab]

  return (
    <>
      <button onClick={goBack}
        className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer [color:var(--text-secondary)] hover:[color:var(--text-primary)]">
        <ArrowLeft size={16} /> Back
      </button>

      <CustomerHeader customer={records.customer} />

      {/* overflow-clip, not hidden: hidden would stop the save bar from sticking */}
      <div className="rounded-2xl overflow-clip [background:var(--surface)] [border:1px_solid_var(--border)]">
        <h2 className="px-5 py-3 text-sm font-semibold [color:var(--accent)] [background:var(--accent-tint)] [border-bottom:1px_solid_var(--border)]">Edit customer details</h2>
        <TabBar tabs={TABS} active={tab} onSelect={setTab} />

        <div className="p-4 sm:p-5">
          {tab === DOCUMENTS_TAB ? (
            <>
              <p className="mb-4 text-xs [color:var(--text-secondary)]">
                Documents are saved as soon as they are uploaded. Save Changes and Cancel do not affect them.
              </p>
              <DocumentsTab customer={records.customer} canView={canViewDocs} onOpen={setViewing}
                onUpload={canUpload ? uploadDocument : undefined} uploadingSlot={uploadingSlot} />
            </>
          ) : (
            <>
              {editor.api && !records[editor.key] && (
                <p className="mb-4 text-xs [color:var(--text-secondary)]">No {editor.label.toLowerCase()} on record yet. Fill this in to add one.</p>
              )}
              <EditSections key={editor.key} sections={editor.sections} record={records[editor.key]}
                form={form[editor.key] ?? {}}
                onField={(k, v) => setForm(p => ({ ...p, [editor.key]: { ...p[editor.key], [k]: v } }))}
                changing={changing[editor.key] ?? {}}
                onChanging={(k, on) => setChanging(p => ({ ...p, [editor.key]: { ...p[editor.key], [k]: on } }))}
                optionsFor={optionsFor} />
            </>
          )}
        </div>

        <div className="sticky bottom-0 flex justify-end gap-2 px-5 py-3 [background:var(--surface)] [border-top:1px_solid_var(--border)]">
          <Button variant="outline" size="sm" onClick={goBack} disabled={saving}>Cancel</Button>
          <Button size="sm" loading={saving} onClick={save}>Save Changes</Button>
        </div>
      </div>

      <DocumentViewer customerId={id} doc={viewing} onClose={() => setViewing(null)} />
    </>
  )
}
