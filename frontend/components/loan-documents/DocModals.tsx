'use client'
import { useEffect, useState } from 'react'
import { MapPin } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { PhotoCapture } from '@/components/ui/PhotoCapture'
import { loanDocumentsApi, loansApi } from '@/lib/apiService'
import { documentEditPayload, goldDetails, isGoldLoan } from '@/lib/loanDocuments'
import { toast } from '@/store/toastStore'
import { IFSC_RE, IFSC_HINT } from '@/lib/ifsc'

const FIELD_GROUPS: { title: string; fields: { key: string; label: string; type?: string }[] }[] = [
  { title: 'General', fields: [{ key: 'notes', label: 'Notes / Remarks' }] },
  { title: 'Receiver', fields: [
    { key: 'receiverName', label: 'Receiver Name' },
    { key: 'receiverMobile', label: 'Receiver Mobile' },
    { key: 'receiverBank', label: 'Receiver Bank' },
    { key: 'receiverAccount', label: 'Receiver Account No' },
    { key: 'receiverIfsc', label: 'Receiver IFSC' },
  ] },
  { title: 'Security', fields: [
    { key: 'securityDesc', label: 'Security Description' },
    { key: 'securityValue', label: 'Security Value (₹)', type: 'number' },
  ] },
  { title: 'Security cheques (printed on the promissory note)', fields: [
    { key: 'cheque1No', label: 'Cheque 1 No' },
    { key: 'cheque2No', label: 'Cheque 2 No' },
    { key: 'cheque3No', label: 'Cheque 3 No' },
    { key: 'chequeBank', label: 'Bank and account of the cheques' },
  ] },
]
const CHEQUE_KEYS = ['cheque1No', 'cheque2No', 'cheque3No']
const GOLD_GROUP = { title: 'Gold', fields: [
  { key: 'goldDescription', label: 'Gold Item Description' },
  { key: 'netWeightGrams', label: 'Net Weight (grams)', type: 'number' },
  { key: 'itemCount', label: 'Number of Items', type: 'number' },
] }

/** The loan fields printed on the documents. Amount, rate and customer are edited on the loan and customer pages. */
export function EditDocFieldsModal({ open, loan, onClose, onSaved }: { open: boolean; loan: any; onClose: () => void; onSaved: () => void }) {
  const [values, setValues] = useState<Record<string, any>>({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    const gold = goldDetails(loan)
    setValues({
      notes: loan?.notes ?? '',
      // Not pre-filled with the customer's name: saving would then record a receiver nobody chose
      receiverName: loan?.receiverName ?? '',
      receiverMobile: loan?.receiverMobile ?? '',
      receiverBank: loan?.receiverBank ?? '',
      receiverAccount: loan?.receiverAccount ?? '',
      receiverIfsc: loan?.receiverIfsc ?? '',
      securityDesc: loan?.securityDesc ?? '',
      securityValue: loan?.securityValue ?? '',
      goldDescription: gold.item ?? '',
      netWeightGrams: gold.netWeight ?? '',
      itemCount: gold.pieces ?? '',
      cheque1No: loan?.securityData?.cheque1No ?? '',
      cheque2No: loan?.securityData?.cheque2No ?? '',
      cheque3No: loan?.securityData?.cheque3No ?? '',
      chequeBank: loan?.securityData?.chequeBank ?? '',
    })
  }, [open, loan])

  const [errors, setErrors] = useState<Record<string, string>>({})
  useEffect(() => { if (open) setErrors({}) }, [open])

  /** These values are printed on legal papers, so a typo is caught before saving */
  const problems = () => {
    const e: Record<string, string> = {}
    const v = (k: string) => String(values[k] ?? '').trim()
    const changed = (k: string) => v(k) !== String(loan?.[k] ?? '').trim()
    if (v('receiverMobile') && changed('receiverMobile') && !/^[6-9]\d{9}$/.test(v('receiverMobile'))) e.receiverMobile = 'Enter a valid 10-digit mobile number'
    if (v('receiverIfsc') && changed('receiverIfsc') && !IFSC_RE.test(v('receiverIfsc').toUpperCase())) e.receiverIfsc = IFSC_HINT
    if (v('receiverAccount') && changed('receiverAccount') && !/^\d{9,18}$/.test(v('receiverAccount'))) e.receiverAccount = 'Account number must be 9 to 18 digits'
    for (const k of ['securityValue', 'netWeightGrams']) if (v(k) && !(Number(v(k)) >= 0)) e[k] = 'Enter a number of 0 or more'
    if (v('itemCount') && !/^\d+$/.test(v('itemCount'))) e.itemCount = 'Enter a whole number'
    for (const k of CHEQUE_KEYS) if (v(k) && !/^\d{6}$/.test(v(k))) e[k] = 'A cheque number is 6 digits'
    const nos = CHEQUE_KEYS.map(v).filter(Boolean)
    if (new Set(nos).size < nos.length) e.cheque3No = 'The same cheque is entered twice'
    if (nos.length && !v('chequeBank')) e.chequeBank = 'Enter the bank the cheques are drawn on'
    return e
  }

  const save = async () => {
    const e = problems()
    setErrors(e)
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      await loansApi.update(loan.id, documentEditPayload({ ...values, receiverIfsc: String(values.receiverIfsc ?? '').toUpperCase() }, loan))
      toast.success('Saved', 'Document details updated.')
      onSaved()
    } catch (e: any) {
      toast.error('Could not save', e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} size="lg" title="Edit document details"
      subtitle={loan?.status === 'APPROVED'
        ? 'These update the loan record and its documents. Saving sends this approved loan back for re-review.'
        : 'These update the loan record and appear on its documents.'}
      footer={(
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" loading={saving} onClick={save}>Save changes</Button>
        </div>
      )}>
      <div className="flex flex-col gap-6">
        {(isGoldLoan(loan) ? [...FIELD_GROUPS, GOLD_GROUP] : FIELD_GROUPS).map(g => (
          <fieldset key={g.title}>
            <legend className="mb-3 text-xs font-bold uppercase tracking-wide [color:var(--text-secondary)]">{g.title}</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {g.fields.map(f => (
                <Input key={f.key} label={f.label} type={f.type ?? 'text'} autoComplete="off" value={values[f.key] ?? ''}
                  placeholder={f.key === 'receiverName' ? `Defaults to ${loan?.customer?.name ?? 'the customer'}` : undefined}
                  min={f.type === 'number' ? 0 : undefined} error={errors[f.key] || undefined}
                  onChange={e => { setValues(p => ({ ...p, [f.key]: e.target.value })); setErrors(p => ({ ...p, [f.key]: '' })) }} />
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    </Modal>
  )
}

// Local date (en-CA is YYYY-MM-DD): toISOString is UTC, which is still yesterday in India before 5:30 am
const today = () => new Date().toLocaleDateString('en-CA')

/** The staff visit to the customer's home (the Verification Report). The server records whoever saves it as the verifier. */
export function VerificationModal({ open, loan, onClose, onSaved }: { open: boolean; loan: any; onClose: () => void; onSaved: () => void }) {
  const [values, setValues] = useState<Record<string, any>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [locating, setLocating] = useState(false)

  useEffect(() => {
    if (!open) return
    const v = loan?.fieldVerification ?? {}
    setErrors({})
    setValues({
      visitedAt: v.visitedAt ? String(v.visitedAt).slice(0, 10) : today(),
      residenceType: v.residenceType ?? '',
      landlordName: v.landlordName ?? '',
      landlordAddress: v.landlordAddress ?? '',
      neighbourFeedback: v.neighbourFeedback ?? '',
      remarks: v.remarks ?? '',
      latitude: v.latitude ?? null,
      longitude: v.longitude ?? null,
      photoPath: v.photoPath ?? '',
    })
  }, [open, loan])

  const set = (k: string, val: any) => { setValues(p => ({ ...p, [k]: val })); setErrors(p => ({ ...p, [k]: '' })) }

  // Taken on the spot by the phone at the customer's door, so the location is where the visit happened
  const locate = () => {
    if (!navigator.geolocation) { toast.error('Location not available', 'This device or browser cannot give a location.'); return }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      pos => { setValues(p => ({ ...p, latitude: Number(pos.coords.latitude.toFixed(6)), longitude: Number(pos.coords.longitude.toFixed(6)) })); setLocating(false) },
      err => { toast.error('Could not get the location', err.code === err.PERMISSION_DENIED ? 'Allow location access for this site, then try again.' : err.message); setLocating(false) },
      { enableHighAccuracy: true, timeout: 15000 },
    )
  }

  const save = async () => {
    const e: Record<string, string> = {}
    if (!values.visitedAt) e.visitedAt = 'Enter the visit date'
    else if (values.visitedAt > today()) e.visitedAt = 'The visit date cannot be in the future'
    if (!values.residenceType) e.residenceType = 'Choose owned or rented'
    if (values.residenceType === 'RENTED' && !String(values.landlordName).trim()) e.landlordName = 'Enter the landlord’s name'
    setErrors(e)
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      await loanDocumentsApi.saveVerification(loan.id, values)
      toast.success('Saved', 'Home visit recorded.')
      onSaved()
    } catch (err: any) {
      toast.error('Could not save', err.message)
    } finally {
      setSaving(false)
    }
  }

  const hasGps = values.latitude != null && values.longitude != null
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Home visit (verification)"
      subtitle="Fill this in at the customer's home. You will be recorded as the staff member who verified it."
      footer={(
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" loading={saving} onClick={save}>Save visit</Button>
        </div>
      )}>
      <div className="flex flex-col sm:flex-row gap-5">
        <div className="flex justify-center sm:block shrink-0">
          {/* keepStored: removing the photo here must not delete the saved file until Save is pressed */}
          <PhotoCapture compact keepStored label="House photo (outside, with name plate)" value={values.photoPath || null}
            onChange={key => set('photoPath', key ?? '')} />
        </div>
        <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-4 content-start">
          <Input label="Visit date" type="date" required max={today()} value={values.visitedAt ?? ''} error={errors.visitedAt || undefined}
            onChange={e => set('visitedAt', e.target.value)} />
          <Select label="Home" required placeholder="Select" value={values.residenceType ?? ''} error={errors.residenceType || undefined}
            options={[{ value: 'OWNED', label: 'Own house' }, { value: 'RENTED', label: 'Rented' }]}
            onChange={e => set('residenceType', e.target.value)} />
          {values.residenceType === 'RENTED' && <>
            <Input label="Landlord name" required autoComplete="off" maxLength={100} value={values.landlordName ?? ''} error={errors.landlordName || undefined}
              onChange={e => set('landlordName', e.target.value)} />
            <Input label="Landlord address" autoComplete="off" maxLength={300} value={values.landlordAddress ?? ''}
              onChange={e => set('landlordAddress', e.target.value)} />
          </>}
          <div className="sm:col-span-2">
            <Input label="Neighbours' feedback" autoComplete="off" maxLength={1000} value={values.neighbourFeedback ?? ''}
              onChange={e => set('neighbourFeedback', e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Input label="Remarks" autoComplete="off" maxLength={1000} value={values.remarks ?? ''}
              onChange={e => set('remarks', e.target.value)} />
          </div>
          <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
            <Button variant="ghost" size="sm" loading={locating} onClick={locate}>
              <MapPin size={14} /> {hasGps ? 'Update location' : 'Use my current location'}
            </Button>
            {hasGps ? (
              <a className="text-sm underline [color:var(--accent)]" target="_blank" rel="noopener noreferrer"
                href={`https://maps.google.com/?q=${values.latitude},${values.longitude}`}>
                {values.latitude}, {values.longitude}
              </a>
            ) : <span className="text-xs [color:var(--text-secondary)]">No location saved</span>}
            {hasGps && <Button variant="ghost" size="sm" onClick={() => setValues(p => ({ ...p, latitude: null, longitude: null }))}>Clear</Button>}
          </div>
        </div>
      </div>
    </Modal>
  )
}

// What each logged action really means: the app only knows a window was opened, not that paper was printed or a message sent
const ACTION_LABEL: Record<string, string> = {
  VIEW: 'Viewed',
  PRINT: 'Opened print / PDF',
  DOWNLOAD_PDF: 'Opened print / PDF',
  EMAIL: 'Opened email note',
  WHATSAPP: 'Opened WhatsApp note',
  VAULT_SAVE: 'Marked as issued',
}

/** Who opened, printed or shared this loan's documents. */
export function DocHistoryModal({ open, loanId, labelFor, onClose }: { open: boolean; loanId: string; labelFor: (docType?: string) => string; onClose: () => void }) {
  const [rows, setRows] = useState<any[] | null>(null)

  useEffect(() => {
    if (!open) return
    setRows(null)
    loanDocumentsApi.getHistory(loanId).then((h: any) => setRows(h ?? [])).catch(() => setRows([]))
  }, [open, loanId])

  return (
    <Modal open={open} onClose={onClose} size="2xl" title="Document history">
      {!rows ? (
        <p role="status" className="py-10 text-center text-sm [color:var(--text-secondary)]">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="py-10 text-center text-sm [color:var(--text-secondary)]">Nothing has been printed, downloaded or shared yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="[border-bottom:1px_solid_var(--border)]">
                {['Action', 'Document', 'Language', 'By', 'Date'].map(h => (
                  <th key={h} scope="col" className="px-3 py-2 text-left text-xs font-semibold whitespace-nowrap [color:var(--text-secondary)]">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((h: any) => (
                <tr key={h.id} className="[border-bottom:1px_solid_var(--border)] [color:var(--text-primary)]">
                  <td className="px-3 py-2 whitespace-nowrap">{ACTION_LABEL[h.action] ?? String(h.action ?? '—').replace(/_/g, ' ')}</td>
                  <td className="px-3 py-2">{labelFor(h.newValues?.docType)}</td>
                  <td className="px-3 py-2">{h.newValues?.language?.toUpperCase() ?? '—'}</td>
                  <td className="px-3 py-2">{h.user?.name ?? '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{h.createdAt ? new Date(h.createdAt).toLocaleString('en-IN') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}
