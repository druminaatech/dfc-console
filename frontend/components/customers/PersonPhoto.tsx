'use client'
import { useEffect, useState } from 'react'
import API_BASE_URL, { API_ENDPOINTS } from '@/lib/api'
import { useAuthStore } from '@/store/authStore'

/**
 * Photo from a signed link (`url`), or from a stored photo key (`storageKey`), which is swapped for a fresh
 * signed link first: the bucket is private, so a bare key cannot be rendered. Falls back to the initial.
 */
export function PersonPhoto({ url, storageKey, name, size = 96 }: { url?: string | null; storageKey?: string | null; name?: string; size?: number }) {
  const token = useAuthStore(s => s.token)
  const [src, setSrc] = useState<string | null>(url ?? null)
  const [failed, setFailed] = useState(false)

  useEffect(() => { setSrc(url ?? null); setFailed(false) }, [url])

  useEffect(() => {
    if (url || !storageKey || !token) return
    if (/^(https?:|blob:|data:)/.test(storageKey)) { setSrc(storageKey); return }
    let alive = true
    fetch(`${API_BASE_URL}${API_ENDPOINTS.PHOTOS}/url?key=${encodeURIComponent(storageKey)}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => { if (alive && d?.data?.url) setSrc(d.data.url) })
      .catch(() => {})
    return () => { alive = false }
  }, [url, storageKey, token])

  const box = { width: size, height: size }
  return src && !failed ? (
    <img src={src} alt={name ? `${name} photo` : 'Photo'} style={box} onError={() => setFailed(true)}
      className="rounded-2xl object-cover border-2 flex-shrink-0 [border-color:var(--accent)]" />
  ) : (
    <div style={{ ...box, fontSize: size / 3 }} aria-label="No photo"
      className="rounded-2xl flex items-center justify-center font-bold flex-shrink-0 [background:var(--accent-tint)] [color:var(--accent)]">
      {name?.charAt(0)?.toUpperCase() || '?'}
    </div>
  )
}
