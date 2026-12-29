'use client'
import { useState, useEffect, useCallback } from 'react'
import { Check, X, ImageOff, ArrowRight, Inbox, RefreshCw } from 'lucide-react'
import { Field, inputCls, secondaryBtnCls, primaryBtnCls } from './ui'
import { Modal } from '@/components/ui/Modal'
import { profileApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'

type Values = { name: string | null; phone: string | null; department: string | null }
type Row = Values & {
  id: string; photoUrl: string | null; createdAt: string
  user: { name: string; email: string; role: string }
  current?: Values & { hasPhoto: boolean }
}

const FIELDS: [keyof Values, string][] = [['name', 'Name'], ['phone', 'Phone'], ['department', 'Department']]
const roleName = (r: string) => r.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'
const since = (d: string) => {
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60_000)
  return m < 60 ? `${Math.max(m, 1)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}

/** The photo endpoint needs the bearer token, so it can't be a plain <img src>. */
function PendingPhoto({ path }: { path: string }) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let url: string | null = null
    let alive = true
    profileApi.photoObjectUrl(path).then(u => { url = u; if (alive) setSrc(u); else URL.revokeObjectURL(u) }).catch(() => alive && setFailed(true))
    return () => { alive = false; if (url) URL.revokeObjectURL(url) }
  }, [path])
  if (failed) return <span className="grid h-20 w-20 place-items-center rounded-full bg-slate-100 text-slate-400" title="Photo could not be loaded"><ImageOff size={22} aria-hidden /></span>
   
  return src ? <img src={src} alt="Requested profile photo" className="h-20 w-20 rounded-full object-cover ring-4 ring-emerald-100" /> : <span className="block h-20 w-20 animate-pulse rounded-full bg-slate-100" />
}

export default function ProfileApprovals() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState('')
  const [rejecting, setRejecting] = useState<Row | null>(null)
  const [reason, setReason] = useState('')

  const load = useCallback(() => {
    setFailed(false)
    profileApi.pending().then(setRows).catch(() => setFailed(true))
  }, [])
  useEffect(load, [load])

  const approve = async (r: Row) => {
    setBusy(r.id)
    try {
      await profileApi.approve(r.id)
      toast.success('Approved', `${r.user.name}'s profile was updated`)
      load()
    } catch (e: any) { toast.error('Could not approve', e?.message || 'Please try again') } finally { setBusy('') }
  }

  const reject = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!rejecting) return
    setBusy(rejecting.id)
    try {
      await profileApi.reject(rejecting.id, reason.trim() || undefined)
      toast.success('Rejected', '')
      setRejecting(null)
      setReason('')
      load()
    } catch (e: any) { toast.error('Could not reject', e?.message || 'Please try again') } finally { setBusy('') }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-slate-600">
          <span className="rounded-full bg-[var(--accent-tint-md)] px-2.5 py-0.5 text-sm font-semibold text-[var(--accent)]">{rows?.length ?? '…'}</span>
          waiting for review
        </p>
        <button onClick={load} className={`${secondaryBtnCls} h-9! px-3! gap-1.5`}><RefreshCw size={15} />Refresh</button>
      </div>

      {failed ? (
        <div role="alert" className="flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">Couldn&apos;t load requests.<button onClick={load} className={secondaryBtnCls}>Retry</button></div>
      ) : rows === null ? (
        <div className="space-y-4" aria-busy="true">{[0, 1].map(i => <div key={i} className="h-48 animate-pulse rounded-xl bg-slate-100" />)}</div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400"><Inbox size={22} aria-hidden /></span>
          <p className="mt-3 text-sm font-medium text-slate-900">All caught up</p>
          <p className="mt-1 text-sm text-slate-500">New profile change requests from staff will appear here.</p>
        </div>
      ) : (
        <ul className="space-y-4">
          {rows.map(r => {
            const diffs = FIELDS.filter(([k]) => (r.current?.[k] || null) !== (r[k] || null)).length + (r.photoUrl ? 1 : 0)
            return (
              <li key={r.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <header className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-tint-md)] text-sm font-semibold text-[var(--accent)]">{initials(r.user.name)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900">{r.user.name}</p>
                    <p className="truncate text-xs text-slate-500">{r.user.email} · {roleName(r.user.role)}</p>
                  </div>
                  <span className="text-xs text-slate-500" title={new Date(r.createdAt).toLocaleString('en-IN')}>Sent {since(r.createdAt)}</span>
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">{diffs} change{diffs === 1 ? '' : 's'}</span>
                </header>

                <div className="flex flex-col gap-5 px-5 py-4 sm:flex-row">
                  {r.photoUrl && (
                    <div className="flex shrink-0 flex-col items-center gap-1.5 text-xs text-slate-500">
                      <PendingPhoto path={r.photoUrl} />
                      New photo
                    </div>
                  )}
                  <dl className="min-w-0 flex-1 divide-y divide-slate-100">
                    {FIELDS.map(([k, label]) => {
                      const before = r.current?.[k] || null
                      const after = r[k] || null
                      const diff = before !== after
                      return (
                        <div key={k} className="grid gap-1 py-2.5 text-sm sm:grid-cols-[120px_1fr] sm:items-center">
                          <dt className="font-medium text-slate-600">{label}</dt>
                          <dd className="flex min-w-0 flex-wrap items-center gap-2">
                            {diff ? (
                              <>
                                <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-500 line-through">{before ?? '—'}</span>
                                <ArrowRight size={14} className="text-slate-400" aria-label="changes to" />
                                <span className="rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">{after ?? '—'}</span>
                              </>
                            ) : <span className="text-slate-400">{after ?? '—'} <span className="text-xs">(unchanged)</span></span>}
                          </dd>
                        </div>
                      )
                    })}
                  </dl>
                </div>

                <footer className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
                  <button disabled={busy === r.id} onClick={() => setRejecting(r)} className={`${secondaryBtnCls} text-red-700!`}><X size={16} className="mr-1.5" />Reject</button>
                  <button disabled={busy === r.id} onClick={() => approve(r)} className={primaryBtnCls}><Check size={16} />{busy === r.id ? 'Approving…' : 'Approve'}</button>
                </footer>
              </li>
            )
          })}
        </ul>
      )}

      <Modal open={!!rejecting} onClose={() => setRejecting(null)} title={`Reject ${rejecting?.user.name ?? ''}'s request`} size="sm">
        <form onSubmit={reject} className="space-y-4">
          <Field id="profile-reject-reason" label="Reason (optional)" hint="Shown to the person who asked for the change.">
            <textarea id="profile-reject-reason" maxLength={300} rows={3} value={reason} onChange={e => setReason(e.target.value)} className={`${inputCls} h-auto py-2`} />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejecting(null)} className={secondaryBtnCls}>Cancel</button>
            <button type="submit" disabled={busy === rejecting?.id} className={`${primaryBtnCls} bg-red-600! hover:bg-red-700!`}>Reject</button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
