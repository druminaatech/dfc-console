'use client'
import { useEffect, useState } from 'react'
import { Clock, Trash2 } from 'lucide-react'
import { customerDraftsApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'

interface Unfinished { id: string; draftNo: string; name: string | null; currentStep: number; expiresAt: string }

export function minutesLeft(expiresAt: string) {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 60000))
}

export default function UnfinishedApplications({ onResume }: { onResume: (id: string) => void }) {
  const [items, setItems] = useState<Unfinished[]>([])
  const [, tick] = useState(0)
  const [toDelete, setToDelete] = useState<Unfinished | null>(null)

  useEffect(() => {
    customerDraftsApi.list().then((d: any) => setItems(Array.isArray(d) ? d : [])).catch(() => {})
    const t = setInterval(() => tick(n => n + 1), 30000) // re-render so the countdown stays current
    return () => clearInterval(t)
  }, [])

  const remove = async (id: string) => {
    try {
      await customerDraftsApi.remove(id)
      setItems(p => p.filter(i => i.id !== id))
      toast.success('Unfinished profile deleted')
    } catch (err: any) { toast.error('Could not delete', err.message) }
    setToDelete(null)
  }

  const live = items.filter(i => minutesLeft(i.expiresAt) > 0)
  if (!live.length) return null

  return (
    <div className="mt-6 rounded-2xl overflow-hidden border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex items-center gap-2 px-5 py-3 border-b border-[var(--border)] bg-[var(--hover)]">
        <Clock size={15} className="text-[var(--accent)]" />
        <p className="text-sm font-bold text-[var(--text-primary)]">Unfinished Applications</p>
        <span className="text-xs text-[var(--text-secondary)]">— deleted automatically 1 hour after the last save</span>
      </div>
      <ul>
        {live.map(i => {
          const m = minutesLeft(i.expiresAt)
          return (
            <li key={i.id} className="flex items-center gap-3 px-5 py-3 border-b border-[var(--border)] last:border-b-0">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate text-[var(--text-primary)]">{i.name || 'Unnamed customer'} <span className="font-normal text-[var(--text-secondary)]">· {i.draftNo}</span></p>
                <p className="text-xs text-[var(--text-secondary)]">Saved up to step {Math.min(i.currentStep, 5)} of 5</p>
              </div>
              <span className={`text-xs font-semibold px-2 py-1 rounded-full ${m <= 10 ? 'bg-red-500/10 text-[var(--error)]' : 'bg-[var(--accent-tint)] text-[var(--accent)]'}`}>
                {m} min left
              </span>
              <button type="button" onClick={() => onResume(i.id)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[var(--accent-fill)]">Continue</button>
              <button type="button" onClick={() => setToDelete(i)} title="Delete"
                className="p-1.5 rounded-lg text-[var(--error)] bg-[var(--error-tint)]"><Trash2 size={14} /></button>
            </li>
          )
        })}
      </ul>

      {toDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setToDelete(null)}>
          <div className="w-[340px] rounded-2xl p-5 shadow-2xl bg-[var(--surface)] text-[var(--text-primary)]" onClick={e => e.stopPropagation()}>
            <p className="text-sm font-semibold mb-1">Delete unfinished profile?</p>
            <p className="text-xs mb-4 text-[var(--text-secondary)]">
              Do you want to delete {toDelete.name || 'this profile'} ({toDelete.draftNo})? All the details entered so far will be lost.
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setToDelete(null)}
                className="flex-1 py-2 rounded-lg text-xs font-semibold border border-[var(--border)] text-[var(--text-secondary)] bg-[var(--hover)]">Cancel</button>
              <button type="button" onClick={() => remove(toDelete.id)}
                className="flex-1 py-2 rounded-lg text-xs font-semibold text-white bg-[var(--error)]">Yes, Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
