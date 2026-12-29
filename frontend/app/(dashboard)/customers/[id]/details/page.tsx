'use client'
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { customersApi, masterApi, branchesApi, employeesApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'
import { useAuthStore } from '@/store/authStore'
import type { FieldDef, Opt } from '@/lib/customerFields'
import { CustomerHeader } from '@/components/customers/CustomerHeader'
import { CustomerTab } from '@/components/customers/CustomerTab'
import { PartyTab } from '@/components/customers/PartyTab'
import { TabBar } from '@/components/customers/TabBar'
import { DocumentsTab } from '@/components/customers/DocumentsTab'
import { DocumentViewer, type ViewDoc } from '@/components/customers/DocumentViewer'

// Same order as the creation form: customer, nominee, guarantors, documents
const TABS = ['Customer', 'Nominee', 'Guarantor 1', 'Guarantor 2', 'Documents'] as const

const list = (r: any) => r?.items || r?.data || (Array.isArray(r) ? r : [])

function useLookups(c: any) {
  const [l, setL] = useState<Record<string, any[]>>({ cities: [], areas: [], branches: [], employees: [] })
  useEffect(() => {
    if (!c) return
    Promise.all([
      c.stateId ? masterApi.getCities({ stateId: String(c.stateId) }).then(list).catch(() => []) : [],
      c.cityId ? masterApi.getAreas({ cityId: String(c.cityId) }).then(list).catch(() => []) : [],
      branchesApi.getAll().then((r: any) => r?.branches || r || []).catch(() => []),
      employeesApi.getEvery().catch(() => []),
    ]).then(([cities, areas, branches, employees]) => setL({ cities, areas, branches, employees }))
  }, [c?.id, c?.stateId, c?.cityId])
  return (f: FieldDef): Opt[] =>
    Array.isArray(f.options) ? f.options : (l[f.options as string] ?? []).map((r: any) => ({ value: String(r.id), label: r.name }))
}

export default function CustomerDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter()
  const { hasPermission } = useAuthStore()
  const canViewDocs = hasPermission('document.download')
  const canCreateLoan = hasPermission('loan.create') // same check as the customer list

  const [id, setId] = useState('')
  const [customer, setCustomer] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState(0)
  const [viewing, setViewing] = useState<ViewDoc | null>(null)
  const optionsFor = useLookups(customer)

  useEffect(() => { params.then(p => setId(p.id)) }, [params])

  const load = useCallback(async () => {
    if (!id) return
    try {
      const res: any = await customersApi.getById(id)
      setCustomer(res?.customer ?? res)
    } catch (e: any) {
      toast.error('Failed to load customer', e.message)
    } finally {
      setLoading(false)
    }
  }, [id])
  useEffect(() => { load() }, [load])

  if (loading) return <div className="flex items-center justify-center min-h-[40vh]"><p className="text-sm [color:var(--text-secondary)]">Loading…</p></div>
  if (!customer) return (
    <div className="text-center py-20 [color:var(--text-secondary)]">
      Customer not found.{' '}
      <button onClick={() => router.push('/customers/list')} className="underline cursor-pointer [color:var(--accent)]">Go back</button>
    </div>
  )

  const docs = customer.documents ?? []
  // By slot, like the edit page: if Guarantor 1 was removed, Guarantor 2 must not move into the first tab
  // (it would sit next to Guarantor 1's documents)
  const bySlot = (rows: any[] | undefined, slot: number) => rows?.find(r => r.slot === slot) ?? null
  const counts = [null, customer.nominees?.length || null, customer.guarantors?.length || null, null, docs.length || null]

  return (
    <>
      {/* Back to wherever the user came from (customer list, loan list, search); the list if this tab was opened directly */}
      <button onClick={() => (window.history.length > 1 ? router.back() : router.push('/customers/list'))}
        className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer [color:var(--text-secondary)] hover:[color:var(--text-primary)]">
        <ArrowLeft size={16} /> Back
      </button>

      <CustomerHeader customer={customer}>
        {canCreateLoan && <Button size="sm" onClick={() => router.push(`/loans/add?customerId=${customer.id}`)}><Plus size={14} /> Create Loan</Button>}
      </CustomerHeader>

      <div className="rounded-2xl overflow-hidden [background:var(--surface)] [border:1px_solid_var(--border)]">
        <TabBar tabs={TABS} active={activeTab} counts={counts} onSelect={setActiveTab} />

        <div className="p-4 sm:p-5">
          {activeTab === 0 && <CustomerTab customer={customer} optionsFor={optionsFor} />}
          {activeTab === 1 && <PartyTab key="n" person={bySlot(customer.nominees, 1)} kind="nominee" label="Nominee" owner="NOMINEE_1"
            documents={docs} canView={canViewDocs} onOpen={setViewing} />}
          {activeTab === 2 && <PartyTab key="g1" person={bySlot(customer.guarantors, 1)} kind="guarantor" label="Guarantor 1" owner="GUARANTOR_1"
            documents={docs} canView={canViewDocs} onOpen={setViewing} />}
          {activeTab === 3 && <PartyTab key="g2" person={bySlot(customer.guarantors, 2)} kind="guarantor" label="Guarantor 2" owner="GUARANTOR_2"
            documents={docs} canView={canViewDocs} onOpen={setViewing} />}
          {activeTab === 4 && <DocumentsTab customer={customer} canView={canViewDocs} onOpen={setViewing} />}
        </div>
      </div>

      <DocumentViewer customerId={customer.id} doc={viewing} onClose={() => setViewing(null)} />

    </>
  )
}
