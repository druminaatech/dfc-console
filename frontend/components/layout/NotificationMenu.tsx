'use client'

import React, { useState, useEffect, useRef } from 'react'
import { Bell, Check, CheckCheck, Clock, FileText, Info, Loader2, X } from 'lucide-react'
import { AnimatePresence, motion } from 'framer-motion'
import { useRouter } from 'next/navigation'
import { notificationsApi, customerDraftsApi } from '@/lib/apiService'
import { useToast } from '@/components/feedback/useToast'

export function NotificationMenu() {
  const [isOpen, setIsOpen]             = useState(false)
  const [notifications, setNotifications] = useState<any[]>([])
  const [drafts, setDrafts]             = useState<any[]>([])
  const [loading, setLoading]           = useState(false)
  const router    = useRouter()
  const menuRef   = useRef<HTMLDivElement>(null)
  const backoffRef = useRef(60000)
  const toast     = useToast()

  const fetchNotifications = async () => {
    if (document.visibilityState === 'hidden') return
    const { token } = (await import('@/store/authStore')).useAuthStore.getState()
    if (!token) return
    try {
      setLoading(true)
      const data  = await notificationsApi.getMyNotifications()
      const items = Array.isArray(data) ? data : data?.notifications ?? []
      setNotifications(items)
      // Unfinished customer applications (needs customer-create permission; other users just get none)
      const dr: any = await customerDraftsApi.list().catch(() => [])
      setDrafts(Array.isArray(dr) ? dr : [])
      backoffRef.current = 60000
    } catch {
      backoffRef.current = Math.min(backoffRef.current * 2, 300000)
    } finally { setLoading(false) }
  }

  useEffect(() => {
    fetchNotifications()
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => { timer = setTimeout(() => { fetchNotifications().finally(schedule) }, backoffRef.current) }
    schedule()
    const onVisible = () => { if (document.visibilityState === 'visible') fetchNotifications() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setIsOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // Live reminders: one per unfinished application, with the time left before it is auto-deleted
  const draftItems = drafts
    .map(d => ({ d, m: Math.ceil((new Date(d.expiresAt).getTime() - Date.now()) / 60000) }))
    .filter(x => x.m > 0)
    .map(({ d, m }) => ({
      id: `draft-${d.id}`, isDraft: true, readAt: null, createdAt: new Date().toISOString(),
      subject: 'Unfinished customer application',
      body: `${d.name || d.draftNo} — ${m} min left before it is deleted. Tap to continue.`,
    }))
  const allItems = [...draftItems, ...notifications]
  const unread = notifications.filter(n => !n.readAt).length + draftItems.length

  const markRead = async (id: string) => {
    setNotifications(p => p.map(n => n.id === id ? { ...n, readAt: new Date().toISOString() } : n))
    try { await notificationsApi.markRead(id) }
    catch { fetchNotifications(); toast.error('Failed to mark as read') }
  }

  const markAllRead = async () => {
    setNotifications(p => p.map(n => ({ ...n, readAt: new Date().toISOString() })))
    try { await notificationsApi.markAllRead() }
    catch { fetchNotifications(); toast.error('Failed to mark all as read') }
  }

  const timeAgo = (iso: string) => {
    const diff = Date.now() - new Date(iso).getTime()
    const m = Math.floor(diff / 60000)
    if (m < 60) return `${m}m ago`
    const h = Math.floor(m / 60)
    if (h < 24) return `${h}h ago`
    return `${Math.floor(h / 24)}d ago`
  }

  const getIcon = (type?: string) => {
    if (type === 'loan') return <FileText size={14} className="[color:var(--accent)]" />
    if (type === 'emi')  return <Clock size={14} className="[color:var(--warning)]" />
    return <Info size={14} className="[color:var(--accent2)]" />
  }

  return (
    <div ref={menuRef} className="relative flex items-center">
      {/* Bell button */}
      <button
        onClick={() => setIsOpen(o => !o)}
        className="relative flex items-center justify-center w-9 h-9 rounded-xl transition-colors cursor-pointer [color:var(--text-secondary)]"
        
        onMouseEnter={e => (e.currentTarget.style.background = 'var(--hover)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
        aria-label="Notifications"
      >
        <Bell size={18} />
        {unread > 0 && (
          <span
            className="absolute top-1.5 right-1.5 flex items-center justify-center rounded-full text-white font-bold [height:14px] [font-size:9px] [background:var(--error)] [line-height:1] [padding:0_3px]"
            style={{ minWidth: unread > 9 ? 16 : 14 }}
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {/* Dropdown */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="notif-panel"
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
            // Phones: span the screen (inset 16px) instead of hanging off the bell, which pushed it off the left edge
            className="fixed inset-x-4 top-16 sm:absolute sm:inset-x-auto sm:top-11 sm:right-0 sm:[width:360px] flex flex-col rounded-xl overflow-hidden z-50 [max-height:80vh] [background:var(--surface)] [border:1px_solid_var(--border)] [box-shadow:var(--shadow-lg)]"
            
          >
            {/* Header */}
            <div
              className="flex items-center justify-between px-4 py-3 shrink-0 [border-bottom:1px_solid_var(--border)]"
              
            >
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold [color:var(--text-primary)]" >
                  Notifications
                </span>
                {unread > 0 && (
                  <span
                    className="text-[10px] font-bold px-1.5 py-0.5 rounded-full [background:var(--accent-tint)] [color:var(--accent)]"
                    
                  >
                    {unread} new
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                {unread > 0 && (
                  <button
                    onClick={markAllRead}
                    className="flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-lg transition-colors cursor-pointer [color:var(--accent)]"
                    
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--accent-tint)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <CheckCheck size={13} /> Mark all read
                  </button>
                )}
                <button
                  onClick={() => setIsOpen(false)}
                  className="flex items-center justify-center w-7 h-7 rounded-lg transition-colors cursor-pointer [color:var(--text-muted)]"
                  
                  onMouseEnter={e => (e.currentTarget.style.background = 'var(--hover)')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto [scrollbar-width:thin]" >
              {loading && allItems.length === 0 ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 size={20} className="animate-spin [color:var(--text-muted)]"  />
                </div>
              ) : allItems.length > 0 ? (
                <ul>
                  {allItems.map((n: any, i) => (
                    <li
                      key={n.id}
                      className={`flex gap-3 px-4 py-3 transition-colors ${n.isDraft ? 'cursor-pointer' : ''}`}
                      onClick={n.isDraft ? () => { setIsOpen(false); router.push('/customers/add') } : undefined}
                      style={{
                        background: !n.readAt ? 'var(--accent-tint)' : 'transparent',
                        borderBottom: i < allItems.length - 1 ? '1px solid var(--border-light)' : 'none',
                      }}
                      onMouseEnter={e => { if (n.readAt) e.currentTarget.style.background = 'var(--hover)' }}
                      onMouseLeave={e => { if (n.readAt) e.currentTarget.style.background = 'transparent' }}
                    >
                      {/* Icon */}
                      <div
                        className="flex items-center justify-center rounded-xl shrink-0 mt-0.5 [width:34px] [height:34px] [background:var(--hover)] [border:1px_solid_var(--border)]"
                        
                      >
                        {n.isDraft ? <Clock size={14} className="[color:var(--warning)]" /> : getIcon(n.metadata?.type || n.channel)}
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        <p
                          className="text-sm leading-snug truncate [color:var(--text-primary)]"
                          style={{ fontWeight: n.readAt ? 400 : 600 }}
                        >
                          {n.subject || 'Notification'}
                        </p>
                        <p className="text-xs mt-0.5 line-clamp-2 [color:var(--text-secondary)]" >
                          {n.body}
                        </p>
                        <p className="text-[11px] mt-1 [color:var(--text-muted)]" >
                          {n.isDraft ? 'Unfinished application' : timeAgo(n.createdAt)}
                        </p>
                      </div>

                      {/* Mark read */}
                      {!n.readAt && !n.isDraft && (
                        <button
                          onClick={() => markRead(n.id)}
                          className="shrink-0 flex items-center justify-center w-7 h-7 rounded-lg transition-colors cursor-pointer mt-0.5 [color:var(--text-muted)]"
                          
                          onMouseEnter={e => { e.currentTarget.style.background = 'var(--hover)'; e.currentTarget.style.color = 'var(--accent)' }}
                          onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)' }}
                          title="Mark as read"
                        >
                          <Check size={14} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                  <div
                    className="flex items-center justify-center w-12 h-12 rounded-2xl mb-3 [background:var(--hover)]"
                    
                  >
                    <Bell size={22} className="[color:var(--text-muted)]" />
                  </div>
                  <p className="text-sm font-medium [color:var(--text-primary)]" >All caught up!</p>
                  <p className="text-xs mt-1 [color:var(--text-muted)]" >No new notifications</p>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="[border-top:1px_solid_var(--border)] [padding:8px]">
              <button
                className="w-full py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer [color:var(--text-secondary)]"
                
                onMouseEnter={e => { e.currentTarget.style.background = 'var(--hover)'; e.currentTarget.style.color = 'var(--text-primary)' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-secondary)' }}
              >
                View all notifications
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
