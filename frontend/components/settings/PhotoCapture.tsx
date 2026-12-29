'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Camera, RotateCcw, Upload, X } from 'lucide-react'
import { secondaryBtnCls, primaryBtnCls } from './ui'

const MAX = 2 * 1024 * 1024
const TYPES = ['image/jpeg', 'image/png', 'image/webp']
const smallBtn = `${secondaryBtnCls} h-9! px-3! gap-1.5`

// Captures from the webcam (or picks a file as a fallback) and returns a File.
// `current` is shown in the circle until a new photo is chosen; `children` sits beside it, above the buttons.
export default function PhotoCapture({
  onChange, current, disabled, children,
}: { onChange: (file: File | null) => void; current: ReactNode; disabled?: boolean; children?: ReactNode }) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const [live, setLive] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState('')

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setLive(false) }
  useEffect(() => () => { stop() }, [])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const accept = (file: File) => {
    if (!TYPES.includes(file.type)) return setError('Use a JPEG, PNG or WebP image')
    if (file.size > MAX) return setError('Photo must be under 2 MB')
    setError('')
    setPreview(URL.createObjectURL(file))
    onChange(file)
  }

  const start = async () => {
    setError('')
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 640 } })
      setLive(true)
      requestAnimationFrame(() => { if (video.current) video.current.srcObject = stream.current })
    } catch {
      setError('Camera unavailable. Allow camera access or upload a photo instead.')
    }
  }

  const snap = () => {
    const v = video.current
    if (!v?.videoWidth) return
    const size = Math.min(v.videoWidth, v.videoHeight) // centre square crop
    const c = document.createElement('canvas')
    c.width = c.height = 480
    c.getContext('2d')?.drawImage(v, (v.videoWidth - size) / 2, (v.videoHeight - size) / 2, size, size, 0, 0, 480, 480)
    c.toBlob((b) => { if (b) accept(new File([b], 'photo.jpg', { type: 'image/jpeg' })); stop() }, 'image/jpeg', 0.85)
  }

  const clear = () => { setPreview(null); onChange(null) }

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-end sm:gap-6">
      <div className="relative shrink-0">
        <div className="w-28 h-28 overflow-hidden rounded-full ring-4 ring-white bg-slate-100 shadow-sm flex items-center justify-center">
          {live ? (
            <video ref={video} autoPlay playsInline muted className="w-full h-full object-cover" />
          ) : preview ? (
             
            <img src={preview} alt="New profile photo preview" className="w-full h-full object-cover" />
          ) : current}
        </div>
        {preview && !live && (
          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">New photo</span>
        )}
      </div>

      <div className="min-w-0 flex-1 text-center sm:text-left sm:pb-1">
        {children}
        <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
          {live ? (
            <>
              <button type="button" onClick={snap} className={`${primaryBtnCls} h-9! px-3!`}><Camera size={15} /> Capture</button>
              <button type="button" onClick={stop} className={smallBtn}><X size={15} /> Cancel</button>
            </>
          ) : (
            <>
              <button type="button" onClick={start} disabled={disabled} className={smallBtn}>
                {preview ? <RotateCcw size={15} /> : <Camera size={15} />}{preview ? 'Retake' : 'Take photo'}
              </button>
              <label className={`${smallBtn} ${disabled ? 'pointer-events-none opacity-60' : 'cursor-pointer'}`}>
                <Upload size={15} /> Upload
                <input type="file" accept={TYPES.join(',')} disabled={disabled} className="sr-only"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) accept(f); e.target.value = '' }} />
              </label>
              {preview && <button type="button" onClick={clear} className={smallBtn}>Remove</button>}
            </>
          )}
        </div>
        {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
      </div>
    </div>
  )
}
