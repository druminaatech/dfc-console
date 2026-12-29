'use client'
import { useState, useEffect, useCallback, useMemo } from 'react'
import { Search, Plus, RefreshCw, Trash2, Save, ChevronRight, Map as MapIcon, Building, MapPin, Store, Tags, Landmark, X, Inbox } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Field, inputCls, primaryBtnCls, secondaryBtnCls } from '@/components/settings/ui'
import { masterApi, branchesApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'
import { useStore } from '@/store/appStore'

/* ── Config: one per master list ─────────────────────────────────────────── */

type Row = Record<string, any> & { id: string; name: string }
type Form = Record<string, string>
type FieldDef = {
  key: string; label: string; placeholder?: string; required?: boolean; hint?: string
  upper?: boolean; digits?: number; maxLength?: number
  options?: { value: string; label: string }[] // renders a select
}
type Config = {
  title: string; singular: string; description: string
  icon: typeof MapIcon; tone: string
  load: () => Promise<Row[]>
  save: (id: string | null, form: Form) => Promise<unknown>
  remove?: (id: string) => Promise<unknown>
  removeNote?: string
  fields: FieldDef[]
  toForm: (row: Row | null) => Form
  badge: (row: Row) => string
  sub: (row: Row) => string
  search: (row: Row) => string
  filter?: { label: string; all: string; options: { value: string; label: string }[]; match: (row: Row, value: string) => boolean }
}

const list = (r: any, key: string): Row[] => (Array.isArray(r) ? r : r?.[key] ?? r?.data ?? [])
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'
const opt = (v?: string) => (v?.trim() ? v.trim() : undefined)
const set = () => useStore.getState() // module-level loaders keep the shared store in step, as the old pages did

/* ── Shared split view ───────────────────────────────────────────────────── */

function MasterSplit({ config: c, ready = true }: { config: Config; ready?: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState<string | null>(null) // record id, 'new' or null
  const [form, setForm] = useState<Form>(() => c.toForm(null))
  const [base, setBase] = useState<Form>(() => c.toForm(null))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [pending, setPending] = useState<string | null | undefined>(undefined) // selection waiting on "discard changes?"

  const load = useCallback(async () => {
    try { setRows(await c.load()) } catch (e: any) { setRows(r => r ?? []); toast.error(`Failed to load ${c.title.toLowerCase()}`, e?.message) }
  }, [c.load])  
  useEffect(() => { load() }, [load])

  const dirty = selected !== null && Object.keys(form).some(k => form[k] !== base[k])
  const current = selected && selected !== 'new' ? rows?.find(r => r.id === selected) ?? null : null

  const open = (id: string | null) => {
    const row = id && id !== 'new' ? rows?.find(r => r.id === id) ?? null : null
    const f = c.toForm(row)
    setSelected(id); setForm(f); setBase(f); setErrors({})
  }
  // Ask before throwing away unsaved edits
  const select = (id: string | null) => (dirty ? setPending(id) : open(id))

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (rows ?? []).filter(r => (!q || c.search(r).toLowerCase().includes(q)) && (!filter || !c.filter || c.filter.match(r, filter)))
  }, [rows, search, filter, c])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const errs = Object.fromEntries(c.fields.filter(f => f.required && !form[f.key]?.trim()).map(f => [f.key, `${f.label} is required`]))
    for (const f of c.fields) if (f.digits && form[f.key] && form[f.key].length !== f.digits) errs[f.key] = `Enter ${f.digits} digits`
    setErrors(errs)
    if (Object.keys(errs).length) return
    setSaving(true)
    try {
      const isNew = selected === 'new'
      const res: any = await c.save(isNew ? null : selected, form)
      toast.success(`${c.singular} ${isNew ? 'created' : 'updated'}`)
      const fresh = await c.load()
      setRows(fresh)
      // Keep the saved record open
      const id = isNew ? (res?.id ?? res?.data?.id ?? fresh.find(r => r.name === form.name.trim())?.id ?? null) : selected
      const row = fresh.find(r => r.id === id) ?? null
      const f = c.toForm(row)
      setSelected(row ? row.id : null); setForm(f); setBase(f)
    } catch (e: any) { toast.error('Save failed', e?.message) } finally { setSaving(false) }
  }

  const remove = async () => {
    if (!current || !c.remove) return
    setDeleting(true)
    try {
      await c.remove(current.id)
      toast.success(`${c.singular} deleted`)
      setConfirmDelete(false); open(null); load()
    } catch (e: any) { toast.error('Delete failed', e?.message) } finally { setDeleting(false) }
  }

  const Icon = c.icon
  const count = rows?.length ?? 0

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${c.tone}`}><Icon size={24} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-slate-900">{c.title}</h1>
          <p className="text-sm text-slate-500">
            <span className="font-semibold text-slate-700">{rows ? count : '…'}</span> {count === 1 ? c.singular.toLowerCase() : c.title.toLowerCase()} · {c.description}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className={`${secondaryBtnCls} gap-1.5`} aria-label={`Refresh ${c.title.toLowerCase()}`}><RefreshCw size={15} />Refresh</button>
          <button onClick={() => select('new')} disabled={!ready} className={primaryBtnCls}><Plus size={16} />Add {c.singular.toLowerCase()}</button>
        </div>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
        {/* List */}
        <section aria-label={`${c.title} list`} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
            <div className="relative min-w-[180px] flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder={`Search ${c.title.toLowerCase()}`} aria-label={`Search ${c.title.toLowerCase()}`}
                className={`${inputCls} pl-9`} />
            </div>
            {c.filter && (
              <select value={filter} onChange={e => setFilter(e.target.value)} aria-label={c.filter.label} className={`${inputCls} sm:w-48`}>
                <option value="">{c.filter.all}</option>
                {c.filter.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            )}
          </div>

          {rows === null ? (
            <div className="space-y-2 p-3" aria-busy="true">{[0, 1, 2, 3, 4].map(i => <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}</div>
          ) : visible.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-14 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400"><Inbox size={22} aria-hidden /></span>
              <p className="mt-3 text-sm font-medium text-slate-900">{rows.length ? 'No matches' : `No ${c.title.toLowerCase()} yet`}</p>
              <p className="mt-1 text-sm text-slate-500">{rows.length ? 'Try a different search or filter.' : `Add the first ${c.singular.toLowerCase()} to get started.`}</p>
            </div>
          ) : (
            <ul className="max-h-[calc(100dvh-320px)] min-h-[200px] space-y-1 overflow-y-auto p-2">
              {visible.map(r => {
                const on = r.id === selected
                return (
                  <li key={r.id}>
                    <button onClick={() => select(r.id)} aria-current={on || undefined}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-tint-md)] ${
                        on ? 'bg-[var(--accent-tint)] ring-1 ring-[var(--accent)]' : 'hover:bg-slate-50'}`}>
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${on ? 'bg-[var(--accent-fill)] text-white' : c.tone}`}>{c.badge(r)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-900">{r.name}</span>
                        <span className="block truncate text-xs text-slate-500">{c.sub(r) || '—'}</span>
                      </span>
                      <ChevronRight size={16} className={on ? 'text-[var(--accent)]' : 'text-slate-300'} aria-hidden />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {rows && rows.length > 0 && (
            <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">Showing {visible.length} of {rows.length}</p>
          )}
        </section>

        {/* Editor */}
        <section aria-label={`${c.singular} editor`} className="order-first rounded-2xl border border-slate-200 bg-white lg:sticky lg:top-4 lg:order-none">
          {selected === null ? (
            <div className="flex flex-col items-center px-6 py-12 text-center">
              <span className={`flex h-14 w-14 items-center justify-center rounded-2xl ${c.tone}`}><Icon size={26} aria-hidden /></span>
              <p className="mt-4 text-sm font-semibold text-slate-900">Select a {c.singular.toLowerCase()} to edit</p>
              <p className="mt-1 text-sm text-slate-500">or add a new one.</p>
              <button onClick={() => select('new')} disabled={!ready} className={`${primaryBtnCls} mt-5`}><Plus size={16} />Add {c.singular.toLowerCase()}</button>
            </div>
          ) : (
            <form onSubmit={save} noValidate>
              <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{selected === 'new' ? 'New' : 'Edit'} {c.singular.toLowerCase()}</p>
                  <h2 className="truncate text-base font-semibold text-slate-900">{selected === 'new' ? (form.name?.trim() || `Untitled ${c.singular.toLowerCase()}`) : current?.name}</h2>
                </div>
                <button type="button" onClick={() => select(null)} aria-label="Close editor" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"><X size={18} /></button>
              </header>

              <fieldset disabled={saving} className="space-y-4 px-5 py-5">
                {c.fields.map(f => {
                  const id = `master-${f.key}`
                  const cls = `${inputCls} ${errors[f.key] ? 'border-red-500!' : ''}`
                  const change = (v: string) => {
                    const val = f.digits ? v.replace(/\D/g, '').slice(0, f.digits) : f.upper ? v.toUpperCase() : v
                    setForm(p => ({ ...p, [f.key]: val })); setErrors(p => ({ ...p, [f.key]: '' }))
                  }
                  return (
                    <Field key={f.key} id={id} label={`${f.label}${f.required ? '' : ' (optional)'}`} hint={f.hint} error={errors[f.key] || undefined}>
                      {f.options ? (
                        <select id={id} value={form[f.key]} onChange={e => change(e.target.value)} aria-invalid={!!errors[f.key]} aria-describedby={`${id}-msg`} className={cls}>
                          <option value="">Select {f.label.toLowerCase()}</option>
                          {f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      ) : (
                        <input id={id} value={form[f.key]} onChange={e => change(e.target.value)} placeholder={f.placeholder}
                          maxLength={f.digits ?? f.maxLength ?? 100} inputMode={f.digits ? 'numeric' : undefined}
                          aria-invalid={!!errors[f.key]} aria-describedby={`${id}-msg`} className={cls} />
                      )}
                    </Field>
                  )
                })}
              </fieldset>

              <footer className="flex flex-wrap items-center justify-between gap-2 rounded-b-2xl border-t border-slate-100 bg-slate-50 px-5 py-3">
                {selected !== 'new' && (c.remove
                  ? <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 text-sm font-medium text-red-600 hover:text-red-700"><Trash2 size={15} />Delete</button>
                  : <span className="text-xs text-slate-500">{c.removeNote}</span>)}
                <div className="ml-auto flex gap-2">
                  {dirty && selected !== 'new' && <button type="button" onClick={() => { setForm(base); setErrors({}) }} className={secondaryBtnCls}>Undo</button>}
                  <button type="submit" disabled={saving || (selected !== 'new' && !dirty)} className={primaryBtnCls}>
                    <Save size={16} />{saving ? 'Saving…' : selected === 'new' ? `Create ${c.singular.toLowerCase()}` : 'Save changes'}
                  </button>
                </div>
              </footer>
            </form>
          )}
        </section>
      </div>

      <ConfirmDialog open={confirmDelete} title={`Delete ${c.singular.toLowerCase()}`}
        message={`Are you sure you want to delete "${current?.name}"? This action cannot be undone.`}
        confirmText="Delete" isDanger loading={deleting} onConfirm={remove} onCancel={() => setConfirmDelete(false)} />
      <ConfirmDialog open={pending !== undefined} title="Discard changes?"
        message="You have unsaved changes to this record. They will be lost." confirmText="Discard" isDanger
        onConfirm={() => { const id = pending ?? null; setPending(undefined); open(id) }} onCancel={() => setPending(undefined)} />
    </div>
  )
}

/* ── Loaders (module-level so they stay stable) ──────────────────────────── */

const loadStates = async () => { const r = list(await masterApi.getStates(), 'states'); set().setStates(r as any); return r }
const loadCities = async () => { const r = list(await masterApi.getCities(), 'cities'); set().setCities(r as any); return r }
const loadAreas = async () => { const r = list(await masterApi.getAreas(), 'areas'); set().setAreas(r as any); return r }
const loadBranches = async () => { const r = list(await branchesApi.getAll(), 'branches'); set().setBranches(r as any); return r }
const loadLoanTypes = async () => { const r = list(await masterApi.getLoanTypes(), 'loanTypes'); set().setLoanTypes(r as any); return r }
const loadBanks = async () => { const r = list(await masterApi.getBanks(), 'banks'); set().setBanks(r as any); return r }

/** Parent lists for the City and Area pages, loaded once if the store doesn't have them yet */
function useParents(need: { states?: boolean; cities?: boolean }) {
  const states = useStore(s => s.states)
  const cities = useStore(s => s.cities)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    Promise.all([
      need.states && !states.length ? loadStates() : null,
      need.cities && !cities.length ? loadCities() : null,
    ]).catch(() => toast.error('Failed to load the parent list')).finally(() => setReady(true))
  }, [])  
  return { states, cities, ready }
}

/* ── Pages ───────────────────────────────────────────────────────────────── */

const stateConfig: Config = {
  title: 'States', singular: 'State', description: 'used in addresses', icon: MapIcon, tone: 'bg-sky-50 text-sky-600',
  load: loadStates,
  save: (id, f) => { const p = { name: f.name.trim(), code: f.code.trim() }; return id ? masterApi.updateState(id, p) : masterApi.createState(p) },
  remove: id => masterApi.deleteState(id),
  fields: [
    { key: 'name', label: 'State name', placeholder: 'e.g. Gujarat', required: true },
    { key: 'code', label: 'State code', placeholder: 'e.g. GJ', required: true, upper: true, maxLength: 10 },
  ],
  toForm: r => ({ name: r?.name ?? '', code: r?.code ?? '' }),
  badge: r => r.code || initials(r.name),
  sub: r => (r.code ? `Code ${r.code}` : ''),
  search: r => `${r.name} ${r.code ?? ''}`,
}

export function StatePage() {
  return <MasterSplit config={stateConfig} />
}

export function CityPage() {
  const { states, ready } = useParents({ states: true })
  const stateName = useCallback((id: string) => states.find(s => s.id === id)?.name ?? '', [states])
  const config = useMemo<Config>(() => ({
    title: 'Cities', singular: 'City', description: 'grouped by state', icon: Building, tone: 'bg-violet-50 text-violet-600',
    load: loadCities,
    save: (id, f) => { const p = { name: f.name.trim(), stateId: f.stateId }; return id ? masterApi.updateCity(id, p) : masterApi.createCity(p) },
    remove: id => masterApi.deleteCity(id),
    fields: [
      { key: 'stateId', label: 'State', required: true, options: states.map(s => ({ value: s.id, label: s.name })) },
      { key: 'name', label: 'City name', placeholder: 'e.g. Ahmedabad', required: true },
    ],
    toForm: r => ({ stateId: r?.stateId ?? '', name: r?.name ?? '' }),
    badge: r => initials(r.name),
    sub: r => stateName(r.stateId),
    search: r => `${r.name} ${stateName(r.stateId)}`,
    filter: { label: 'Filter by state', all: 'All states', options: states.map(s => ({ value: s.id, label: s.name })), match: (r, v) => r.stateId === v },
  }), [states, stateName])
  return <MasterSplit config={config} ready={ready} />
}

export function AreaPage() {
  const { states, cities, ready } = useParents({ states: true, cities: true })
  const where = useCallback((cityId: string) => {
    const city = cities.find(c => c.id === cityId)
    return [city?.name, states.find(s => s.id === city?.stateId)?.name].filter(Boolean).join(', ')
  }, [cities, states])
  const config = useMemo<Config>(() => ({
    title: 'Areas', singular: 'Area', description: 'suggested in address forms; the PIN code fills in automatically', icon: MapPin, tone: 'bg-emerald-50 text-emerald-600',
    load: loadAreas,
    save: (id, f) => {
      const p = { name: f.name.trim(), cityId: f.cityId, ...(opt(f.pincode) ? { pincode: f.pincode } : {}) }
      return id ? masterApi.updateArea(id, p) : masterApi.createArea(p)
    },
    remove: id => masterApi.deleteArea(id),
    fields: [
      { key: 'cityId', label: 'City', required: true, options: cities.map(c => ({ value: c.id, label: c.name })) },
      { key: 'name', label: 'Area name', placeholder: 'e.g. Navrangpura', required: true },
      { key: 'pincode', label: 'PIN code', placeholder: 'e.g. 380009', digits: 6, hint: 'Filled in for staff when they pick this area' },
    ],
    toForm: r => ({ cityId: r?.cityId ?? '', name: r?.name ?? '', pincode: r?.pincode ?? '' }),
    badge: r => initials(r.name),
    sub: r => [where(r.cityId), r.pincode].filter(Boolean).join(' · '),
    search: r => `${r.name} ${where(r.cityId)} ${r.pincode ?? ''}`,
    filter: { label: 'Filter by city', all: 'All cities', options: cities.map(c => ({ value: c.id, label: c.name })), match: (r, v) => r.cityId === v },
  }), [cities, where])
  return <MasterSplit config={config} ready={ready} />
}

const branchConfig: Config = {
  title: 'Branches', singular: 'Branch', description: 'customers and staff are assigned to a branch', icon: Store, tone: 'bg-amber-50 text-amber-600',
  load: loadBranches,
  save: (id, f) => {
    const p = { name: f.name.trim(), code: f.code.trim().toUpperCase(), ...(opt(f.address) ? { address: f.address.trim() } : {}), ...(opt(f.phone) ? { phone: f.phone.trim() } : {}) }
    return id ? branchesApi.update(id, p) : branchesApi.create(p)
  },
  removeNote: 'Contact an administrator to delete a branch.',
  fields: [
    { key: 'name', label: 'Branch name', placeholder: 'e.g. Ahmedabad Main', required: true },
    { key: 'code', label: 'Branch code', placeholder: 'e.g. AMD-01', required: true, upper: true, maxLength: 50 },
    { key: 'address', label: 'Address', placeholder: 'Branch address', maxLength: 300 },
    { key: 'phone', label: 'Phone', placeholder: 'Branch phone', maxLength: 20 },
  ],
  toForm: r => ({ name: r?.name ?? '', code: r?.code ?? '', address: r?.address ?? '', phone: r?.phone ?? '' }),
  badge: r => (r.code ? String(r.code).slice(0, 4) : initials(r.name)),
  sub: r => [r.code, r.address].filter(Boolean).join(' · '),
  search: r => `${r.name} ${r.code ?? ''} ${r.address ?? ''} ${r.phone ?? ''}`,
}

export function BranchPage() {
  return <MasterSplit config={branchConfig} />
}

// Hidden from the sidebar (no loan records a type yet); kept so existing data stays manageable
const loanTypeConfig: Config = {
  title: 'Loan Types', singular: 'Loan type', description: 'not used by loans yet', icon: Tags, tone: 'bg-rose-50 text-rose-600',
  load: loadLoanTypes,
  save: (id, f) => { const p = { name: f.name.trim(), description: f.description.trim() }; return id ? masterApi.updateLoanType(id, p) : masterApi.createLoanType(p) },
  remove: id => masterApi.deleteLoanType(id),
  fields: [
    { key: 'name', label: 'Loan type name', placeholder: 'e.g. Flat Rate', required: true },
    { key: 'description', label: 'Description', placeholder: 'Brief description', maxLength: 300 },
  ],
  toForm: r => ({ name: r?.name ?? '', description: r?.description ?? '' }),
  badge: r => initials(r.name),
  sub: r => r.description ?? '',
  search: r => `${r.name} ${r.description ?? ''}`,
}

export function LoanTypePage() {
  return <MasterSplit config={loanTypeConfig} />
}

const bankConfig: Config = {
  title: 'Banks', singular: 'Bank', description: 'suggested when staff type a bank name', icon: Landmark, tone: 'bg-indigo-50 text-indigo-600',
  load: loadBanks,
  save: (id, f) => {
    const p = { name: f.name.trim(), ...(opt(f.ifscPrefix) ? { ifscPrefix: f.ifscPrefix.trim().toUpperCase() } : {}) }
    return id ? masterApi.updateBank(id, p) : masterApi.createBank(p)
  },
  remove: id => masterApi.deleteBank(id),
  fields: [
    { key: 'name', label: 'Bank name', placeholder: 'e.g. State Bank of India', required: true },
    { key: 'ifscPrefix', label: 'IFSC prefix', placeholder: 'e.g. SBIN', upper: true, maxLength: 4, hint: 'First 4 letters of the bank’s IFSC codes. Used to warn about mistyped IFSC codes.' },
  ],
  toForm: r => ({ name: r?.name ?? '', ifscPrefix: r?.ifscPrefix ?? '' }),
  badge: r => r.ifscPrefix || initials(r.name),
  sub: r => (r.ifscPrefix ? `IFSC ${r.ifscPrefix}…` : 'No IFSC prefix'),
  search: r => `${r.name} ${r.ifscPrefix ?? ''}`,
}

export function BankPage() {
  return <MasterSplit config={bankConfig} />
}
