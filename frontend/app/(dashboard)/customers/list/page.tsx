'use client'
import { useState, useEffect, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Trash2 } from 'lucide-react'
import { StandardTable } from '@/components/ui/StandardTable'
import { DataTableToolbar } from '@/components/ui/DataTableToolbar'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Select } from '@/components/ui/Select'
import { type Customer, type Branch, type Employee, useStore } from '@/store/appStore'
import { customersApi, branchesApi, employeesApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'
import { format } from 'date-fns'
import { useTableExport } from '@/hooks/useTableExport'
import { RowActions } from '@/components/ui/RowActions'
import { useAuthStore } from '@/store/authStore'
import { fmtAadhaar } from '@/lib/customerFields'

const EXPORT_COLUMNS = [
  { header: 'App No', key: 'appNo' },
  { header: 'Name', key: 'name' },
  { header: 'Phone', key: 'phone' },
  { header: 'Aadhaar', key: 'aadhaarFmt' },
  { header: 'Gender', key: 'gender' },
  { header: 'Branch', key: 'branchName' },
  { header: 'Employee', key: 'employeeName' },
  { header: 'Reg. Date', key: 'regDateFmt' },
]

export default function CustomerListPage() {
  const router = useRouter()
  const [customers, setCustomers] = useState<Customer[]>([])
  const [branches, setBranches] = useState<Branch[]>([])
  const [employees, setEmployees] = useState<Employee[]>([])
  const [loading, setLoading] = useState(true)
  // ?search= pre-fills the box (used by the 404 page search). Dashboard layout renders only on the client.
  const [search, setSearch] = useState(() =>
    typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('search') ?? '')
  const [filterBranch, setFilterBranch] = useState('')
  const [filterEmployee, setFilterEmployee] = useState('')
  const [filterGender, setFilterGender] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const { hasPermission } = useAuthStore()
  const canUpdate = hasPermission('customer.update')
  const canDelete = hasPermission('customer.delete')
  const canCreateLoan = hasPermission('loan.create')
  const [confirmDelete, setConfirmDelete] = useState<Customer | null>(null)
  const [deleting, setDeleting] = useState(false)

  const { setCustomers: setStoreCustomers, setBranches: setStoreBranches, setEmployees: setStoreEmployees } = useStore()

  const fetchAll = useCallback(async () => {
    setLoading(true)
    try {
      const [cRes, bRes, eRes] = await Promise.all([
        customersApi.getEvery(),
        branchesApi.getAll(),
        employeesApi.getEvery(),
      ])
      const cList = cRes
      const bList = bRes?.branches || bRes || []
      const eList = eRes
      setCustomers(cList)
      setBranches(bList)
      setEmployees(eList)
      setStoreCustomers(cList)
      setStoreBranches(bList)
      setStoreEmployees(eList)
    } catch (err: any) {
      toast.error('Failed to load customers', err.message)
    } finally {
      setLoading(false)
    }
  }, [setStoreCustomers, setStoreBranches, setStoreEmployees])

  useEffect(() => { fetchAll() }, [fetchAll])

  const enriched = useMemo(() => {
    // Map lookups: avoids a linear search per customer (O(n*m) -> O(n+m))
    const branchById = new Map<string | number, string>(branches.map(b => [b.id, b.name]))
    const employeeById = new Map<string | number, string>(employees.map(e => [e.id, e.name]))
    return customers.map(c => ({
      ...c,
      branchName: branchById.get(c.branchId ?? '') ?? '—',
      employeeName: employeeById.get(c.employeeId ?? '') ?? '—',
      regDateFmt: c.createdAt ? format(new Date(c.createdAt), 'dd/MM/yyyy') : '—',
      aadhaarFmt: fmtAadhaar((c as any).aadhaar),
    }))
  }, [customers, branches, employees])

  const activeFilterCount = [filterBranch, filterEmployee, filterGender].filter(Boolean).length

  const filtered = useMemo(() => enriched.filter(c => {
    if (filterBranch && c.branchId !== filterBranch) return false
    if (filterEmployee && c.employeeId !== filterEmployee) return false
    if (filterGender && c.gender !== filterGender) return false
    return true
  }), [enriched, filterBranch, filterEmployee, filterGender])

  const handleDelete = async () => {
    if (!confirmDelete) return
    setDeleting(true)
    try {
      await customersApi.delete(confirmDelete.id)
      toast.success('Customer deleted')
      setConfirmDelete(null)
      fetchAll()
    } catch (err: any) {
      toast.error('Delete failed', err.message)
    } finally {
      setDeleting(false)
    }
  }

  const { isExporting, handleExport } = useTableExport({
    fileName: `customers-${format(new Date(), 'yyyy-MM-dd')}`,
    title: 'Customer List',
    columns: EXPORT_COLUMNS,
    fetchData: async () => {
      const list = await customersApi.getEvery()
      return list.map((c: any) => ({
        ...c,
        branchName: branches.find(b => b.id === c.branchId)?.name ?? '—',
        employeeName: employees.find(e => e.id === c.employeeId)?.name ?? '—',
        regDateFmt: c.createdAt ? format(new Date(c.createdAt), 'dd/MM/yyyy') : '—',
        aadhaarFmt: fmtAadhaar(c.aadhaar),
      }))
    },
  })

  return (
    <>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold [color:var(--text-primary)]" >Customer List</h1>
          <p className="text-sm mt-0.5 [color:var(--text-secondary)]" >
            {loading ? 'Loading...' : `${filtered.length} of ${enriched.length} customer${enriched.length !== 1 ? 's' : ''}`}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border p-4 sm:p-5 [background:var(--card)] [border-color:var(--border)]" >
        <DataTableToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search customers..."
          activeFilterCount={activeFilterCount}
          onClearFilters={() => { setFilterBranch(''); setFilterEmployee(''); setFilterGender('') }}
          onRefresh={fetchAll}
          isRefreshing={loading}
          onExport={(fmt, scope) => handleExport(fmt, filtered, scope)}
          isExporting={isExporting}
          filterContent={
            <div className="space-y-3">
              <Select label="Branch" value={filterBranch} onChange={e => setFilterBranch(e.target.value)}
                options={[{ value: '', label: 'All Branches' }, ...branches.map(b => ({ value: b.id, label: b.name }))]} />
              <Select label="Employee" value={filterEmployee} onChange={e => setFilterEmployee(e.target.value)}
                options={[{ value: '', label: 'All Employees' }, ...employees.map(e => ({ value: e.id, label: e.name }))]} />
              <Select label="Gender" value={filterGender} onChange={e => setFilterGender(e.target.value)}
                options={[
                  { value: '', label: 'All Genders' },
                  { value: 'MALE', label: 'Male' },
                  { value: 'FEMALE', label: 'Female' },
                  { value: 'OTHER', label: 'Other' },
                ]} />
            </div>
          }
        />

        <StandardTable
          data={filtered}
          loading={loading}
          searchValue={search}
          onSearchChange={setSearch}
          hideToolbar
          selectedIds={selectedIds}
          onSelectChange={setSelectedIds}
          rowId={r => r.id}
          columns={[
            { key: 'appNo', header: 'App No' },
            {
              key: 'name', header: 'Customer Name',
              accessor: (row) => (
                <div className="flex items-center gap-2.5">
                  {row.photoUrl ? (
                    <img src={row.photoUrl} alt={row.name} className="w-8 h-8 rounded-full object-cover border [border-color:var(--border)]"  />
                  ) : (
                    <div className="w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold flex-shrink-0 [background:var(--accent-tint)] [color:var(--accent)]"
                      >
                      {row.name?.charAt(0)}
                    </div>
                  )}
                  <span className="font-semibold [color:var(--text-primary)]" >{row.name}</span>
                </div>
              ),
            },
            { key: 'phone', header: 'Mobile' },
            { key: 'aadhaarFmt', header: 'Aadhaar', accessor: (row) => <span className="font-mono text-xs whitespace-nowrap">{(row as any).aadhaarFmt}</span> },
            { key: 'branchName', header: 'Branch' },
            { key: 'employeeName', header: 'Employee' },
            { key: 'regDateFmt', header: 'Reg. Date' },
            {
              key: 'actions', header: 'Actions', sortable: false,
              accessor: (row) => (
                <RowActions
                  viewTitle="View customer details"
                  editTitle="Edit customer"
                  onView={() => router.push(`/customers/${row.id}/details`)}
                  onEdit={canUpdate ? () => router.push(`/customers/${row.id}/edit`) : undefined}
                  items={[
                    { label: 'Create loan', icon: <Plus size={14} />, hidden: !canCreateLoan, onClick: () => router.push(`/loans/add?customerId=${row.id}`) },
                    { label: 'Delete customer', icon: <Trash2 size={14} />, danger: true, hidden: !canDelete, onClick: () => setConfirmDelete(row as Customer) },
                  ]}
                />
              ),
            },
          ]}
        />
      </div>

      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete Customer"
        message={`Are you sure you want to delete "${confirmDelete?.name}"? This cannot be undone.`}
        confirmText="Delete"
        isDanger
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  )
}
