'use client'
import { useRef, useState, useEffect } from 'react'
import { Camera, Upload, X, RefreshCw, CheckCircle, AlertCircle, ZoomIn, FlipHorizontal, Loader2 } from 'lucide-react'
import { API_ENDPOINTS } from '@/lib/api'
import API_BASE_URL from '@/lib/api'
import { useAuthStore } from '@/store/authStore'

interface PhotoCaptureProps {
  label?: string
  required?: boolean
  value?: string | null
  onChange: (url: string | null) => void
  /** 150px column, 120×150 photo box and tighter buttons */
  compact?: boolean | 'lg'
  /** The value belongs to a saved record: removing it here must not delete the file, the edit may still be cancelled */
  keepStored?: boolean
}

type Mode = 'idle' | 'camera' | 'preview' | 'uploading' | 'done' | 'error'

export function PhotoCapture({ label = 'Photo', required, value, onChange, compact, keepStored }: PhotoCaptureProps) {
  const colW = compact ? 150 : 160
  const big = compact === 'lg' // 150×180 preview, 40px buttons, 8px gaps
  const boxW = big ? 150 : compact ? 120 : 160
  const boxH = big ? 180 : compact ? 150 : 200
  const token = useAuthStore(s => s.token)
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const capturedBlobRef = useRef<Blob | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const [mode, setMode] = useState<Mode>(value ? 'done' : 'idle')
  const [photoUrl, setPhotoUrl] = useState<string | null>(value || null)
  const [localPreview, setLocalPreview] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const [errorMsg, setErrorMsg] = useState('')
  const [lightbox, setLightbox] = useState(false)
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user')
  const [isBlob, setIsBlob] = useState(false)
  const [confirmAction, setConfirmAction] = useState<'retake' | 'remove' | null>(null)

  useEffect(() => {
    if (value && mode === 'idle') { setPhotoUrl(value); setMode('done') }
  }, [value])

  // A stored value is an S3 key, not a renderable URL: swap it for a fresh signed URL
  useEffect(() => {
    if (!value || /^(https?:|blob:|data:)/.test(value) || !token) return
    fetch(`${API_BASE_URL}${API_ENDPOINTS.PHOTOS}/url?key=${encodeURIComponent(value)}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => { if (d?.data?.url) setPhotoUrl(d.data.url) })
      .catch(() => {})
  }, [value, token])

  // The <video> only exists once mode === 'camera', so attach the stream after that render
  useEffect(() => {
    if (mode === 'camera' && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current
      videoRef.current.play().catch(() => {})
    }
  }, [mode])

  useEffect(() => () => stopCamera(), [])

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
  }

  const startCamera = async (facing: 'user' | 'environment' = facingMode) => {
    stopCamera()
    setErrorMsg('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } },
      })
      streamRef.current = stream
      setMode('camera')
    } catch {
      setErrorMsg('Camera access denied. Use upload instead.')
      setMode('error')
    }
  }

  const flipCamera = async () => {
    const next = facingMode === 'user' ? 'environment' : 'user'
    setFacingMode(next)
    await startCamera(next)
  }

  const capturePhoto = () => {
    const video = videoRef.current
    if (!video) return
    const vw = video.videoWidth
    const vh = video.videoHeight
    if (!vw || !vh) return
    const targetW = Math.round(vh * 0.75)
    const targetH = vh
    const sx = Math.round((vw - targetW) / 2)
    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')!
    if (facingMode === 'user') {
      ctx.translate(targetW, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(video, sx, 0, targetW, targetH, 0, 0, targetW, targetH)
    canvas.toBlob(blob => {
      if (!blob) return
      capturedBlobRef.current = blob
      setLocalPreview(URL.createObjectURL(blob))
      setIsBlob(false)
      stopCamera()
      setMode('preview')
    }, 'image/png')
  }

  const uploadBlob = (blob: Blob, fileName: string) => {
    setMode('uploading')
    setProgress(0)
    setErrorMsg('')
    const fd = new FormData()
    fd.append('photo', blob, fileName)
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE_URL}${API_ENDPOINTS.PHOTOS}/upload`)
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.upload.onprogress = e => {
      if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100))
    }
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText)
        if (xhr.status >= 200 && xhr.status < 300) {
          // url is a full S3 URL — use it directly
          const url: string = data.data.url
          const key: string = data.data.key
          setPhotoUrl(url); setMode('done'); onChange(key)
        } else { setErrorMsg(data.message || 'Upload failed'); setMode('error') }
      } catch { setErrorMsg('Upload failed'); setMode('error') }
    }
    xhr.onerror = () => { setErrorMsg('Network error'); setMode('error') }
    xhr.send(fd)
  }

  const confirmPhoto = () => {
    const blob = capturedBlobRef.current
    if (blob) uploadBlob(blob, blob instanceof File ? blob.name : `photo-${Date.now()}.png`)
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    stopCamera()
    if (localPreview) URL.revokeObjectURL(localPreview)
    capturedBlobRef.current = file
    setLocalPreview(URL.createObjectURL(file))
    setIsBlob(true)
    setMode('preview')
    e.target.value = ''
  }

  // Delete the stored file from S3 (best effort); only real keys, never blob/http URLs
  const deleteStored = () => {
    if (keepStored || !value || /^(https?:|blob:|data:)/.test(value)) return
    fetch(`${API_BASE_URL}${API_ENDPOINTS.PHOTOS}/${encodeURI(value)}`, {
      method: 'DELETE', headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).catch(() => {})
  }

  const handleRemove = () => {
    deleteStored()
    stopCamera()
    if (localPreview) URL.revokeObjectURL(localPreview)
    capturedBlobRef.current = null
    setPhotoUrl(null); setLocalPreview(null)
    setProgress(0); setErrorMsg(''); setMode('idle'); onChange(null)
  }

  const retake = () => {
    if (localPreview) URL.revokeObjectURL(localPreview)
    capturedBlobRef.current = null
    setLocalPreview(null); setErrorMsg(''); startCamera()
  }

  // border color by state
  const borderColor =
    mode === 'done' ? 'var(--success)' :
    mode === 'error' ? 'var(--error)' :
    mode === 'camera' ? 'var(--accent)' :
    'var(--border)'

  return (
    <div className="flex flex-col items-center gap-0" style={{ width: colW }}>

      {/* Label */}
      <p className="text-xs font-semibold mb-2 text-center [color:var(--text-secondary)]" >
        {label}{required && <span className="[color:var(--error)]"> *</span>}
      </p>

      {/* ── Passport-size photo box (3:4 ratio) ── */}
      <div
        className="relative overflow-hidden rounded-xl group [background:var(--hover)] [transition:border-color_0.2s]"
        style={{ width: boxW, height: boxH, border: `2px solid ${borderColor}`, cursor: mode === 'done' ? 'zoom-in' : 'default' }}
        onClick={() => mode === 'done' && photoUrl && setLightbox(true)}
      >
        {/* IDLE */}
        {mode === 'idle' && (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 [color:var(--text-secondary)]"
            >
            <div className="w-14 h-14 rounded-full flex items-center justify-center [background:var(--accent-tint)]"
              >
              <Camera size={26} className="[color:var(--accent)]" />
            </div>
            <span className="text-[11px] font-medium text-center px-2 [color:var(--text-secondary)]" >
              Passport Size<br />Photo
            </span>
          </div>
        )}

        {/* CAMERA live feed */}
        {mode === 'camera' && (
          <>
            <video
              ref={videoRef}
              className="absolute inset-0 w-full h-full object-cover"
              muted playsInline
              style={{ transform: facingMode === 'user' ? 'scaleX(-1)' : 'none' }}
            />
            {/* LIVE badge */}
            <div className="absolute top-2 left-2 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold [background:rgba(239,68,68,0.9)] [color:#fff]"
              >
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              LIVE
            </div>
            {/* Guide overlay — face outline */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="rounded-full border-2 border-dashed border-white/60 [width:80px] [height:100px] [margin-top:-20px]"
                 />
            </div>
          </>
        )}

        {/* PREVIEW */}
        {mode === 'preview' && localPreview && (
          <img src={localPreview} alt="Preview" className="w-full h-full object-cover" />
        )}

        {/* UPLOADING */}
        {mode === 'uploading' && (
          <div className="w-full h-full flex flex-col items-center justify-center gap-3 px-4">
            <Loader2 size={28} className="animate-spin [color:var(--accent)]"  />
            <div className="w-full">
              <div className="flex justify-between text-[10px] font-semibold mb-1 [color:var(--text-secondary)]"
                >
                <span>Uploading</span><span>{progress}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full overflow-hidden [background:var(--border)]" >
                <div className="h-full rounded-full transition-all duration-150 [background:linear-gradient(90deg,_var(--accent),_var(--accent-light))]"
                  style={{ width: `${progress}%` }} />
              </div>
            </div>
          </div>
        )}

        {/* DONE */}
        {mode === 'done' && photoUrl && (
          <>
            <img src={photoUrl} alt="Photo" className="w-full h-full object-cover" />
            {/* Hover zoom hint */}
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <ZoomIn size={24} className="text-white" />
            </div>
            {/* Success badge */}
            <div className="absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center shadow [background:var(--success)]"
              >
              <CheckCircle size={14} className="text-white" />
            </div>
          </>
        )}

        {/* ERROR */}
        {mode === 'error' && (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 px-3 text-center">
            <AlertCircle size={24} className="[color:var(--error)]" />
            <span className="text-[10px] leading-tight [color:var(--error)]" >{errorMsg}</span>
          </div>
        )}
      </div>

      {/* ── Buttons below photo ── */}
      <div className={`flex flex-col gap-1.5 mt-2 ${big ? '!gap-2 [&_button]:!h-10 [&_button]:!py-0 [&_button]:!text-xs' : compact ? '[&_button]:!py-1.5 [&_button]:!text-[11px]' : 'w-full'}`}
        style={compact ? { width: boxW } : undefined}>

        {/* IDLE */}
        {mode === 'idle' && (
          <>
            <button type="button" onClick={() => startCamera()}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold border transition-all [border-color:var(--border)] [color:var(--text-secondary)] [background:var(--hover)]"
              >
              <Camera size={13} /> Take Photo
            </button>
            <button type="button" onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold border transition-all [border-color:var(--border)] [color:var(--text-secondary)] [background:var(--hover)]"
              >
              <Upload size={13} /> Upload Photo
            </button>
          </>
        )}

        {/* CAMERA */}
        {mode === 'camera' && (
          <>
            <button type="button" onClick={capturePhoto}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold text-white [background:var(--success)]"
              >
              <Camera size={13} /> Capture
            </button>
            <div className="flex gap-1.5">
              <button type="button" onClick={flipCamera}
                className="flex-1 flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold border [border-color:var(--border)] [color:var(--text-secondary)] [background:var(--hover)]"
                >
                <FlipHorizontal size={13} /> Flip
              </button>
              <button type="button" onClick={() => { stopCamera(); setMode('idle') }}
                className="flex-1 flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold [color:var(--error)] [background:var(--error-tint)]"
                >
                <X size={13} /> Cancel
              </button>
            </div>
          </>
        )}

        {/* PREVIEW */}
        {mode === 'preview' && (
          <>
            <button type="button" onClick={confirmPhoto}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold text-white [background:var(--success)]"
              >
              <CheckCircle size={13} /> Use This Photo
            </button>
            <div className="flex gap-1.5">
              <button type="button" onClick={retake}
                className="flex-1 flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold border [border-color:var(--border)] [color:var(--text-secondary)] [background:var(--hover)]"
                >
                <RefreshCw size={13} /> Retake
              </button>
              <button type="button" onClick={() => fileInputRef.current?.click()}
                className="flex-1 flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold border [border-color:var(--border)] [color:var(--text-secondary)] [background:var(--hover)]"
                >
                <Upload size={13} /> Upload
              </button>
            </div>
          </>
        )}

        {/* UPLOADING */}
        {mode === 'uploading' && (
          <div className="w-full py-2 rounded-lg text-xs font-semibold text-center [background:var(--hover)] [color:var(--text-secondary)]"
            >
            Uploading {progress}%…
          </div>
        )}

        {/* DONE */}
        {mode === 'done' && (
          <>
            <button type="button" onClick={() => setConfirmAction('retake')}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold border [border-color:var(--border)] [color:var(--text-secondary)] [background:var(--hover)]"
              >
              <RefreshCw size={13} /> Retake
            </button>
            <button type="button" onClick={() => setConfirmAction('remove')}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold [color:var(--error)] [background:var(--error-tint)]"
              >
              <X size={13} /> Remove
            </button>
          </>
        )}

        {/* ERROR */}
        {mode === 'error' && (
          <>
            <button type="button" onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold border [border-color:var(--border)] [color:var(--text-secondary)] [background:var(--hover)]"
              >
              <Upload size={13} /> Upload Instead
            </button>
            <button type="button" onClick={() => setMode('idle')}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold [color:var(--error)] [background:var(--error-tint)]"
              >
              <X size={13} /> Dismiss
            </button>
          </>
        )}
      </div>

      {/* Hidden elements */}
      <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleFileChange} />

      {/* Retake confirmation */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setConfirmAction(null)}>
          <div className="w-[320px] rounded-2xl p-5 shadow-2xl [background:var(--card,#fff)] [color:var(--text-primary,inherit)]" onClick={e => e.stopPropagation()}>
            <p className="text-sm font-semibold mb-1">{confirmAction === 'retake' ? 'Retake photo?' : 'Remove photo?'}</p>
            <p className="text-xs mb-4 [color:var(--text-secondary)]">
              {confirmAction === 'retake' ? 'Are you sure you want to retake? The old photo will be deleted.' : 'Are you sure you want to remove this photo? It will be deleted.'}
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setConfirmAction(null)}
                className="flex-1 py-2 rounded-lg text-xs font-semibold border [border-color:var(--border)] [color:var(--text-secondary)] [background:var(--hover)]">
                Cancel
              </button>
              <button type="button"
                onClick={() => {
                  const action = confirmAction
                  setConfirmAction(null)
                  if (action === 'remove') return handleRemove()
                  deleteStored(); setMode('idle'); setPhotoUrl(null); onChange(null); startCamera()
                }}
                className="flex-1 py-2 rounded-lg text-xs font-semibold text-white [background:var(--error)]">
                {confirmAction === 'retake' ? 'Yes, Retake' : 'Yes, Remove'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox */}
      {lightbox && photoUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
          onClick={() => setLightbox(false)}>
          <img src={photoUrl} alt="Full photo"
            className="max-w-[90vw] max-h-[90vh] rounded-2xl shadow-2xl object-contain" />
          <button className="absolute top-4 right-4 p-2 rounded-full bg-white/20 text-white hover:bg-white/30"
            onClick={() => setLightbox(false)}>
            <X size={20} />
          </button>
        </div>
      )}
    </div>
  )
}
