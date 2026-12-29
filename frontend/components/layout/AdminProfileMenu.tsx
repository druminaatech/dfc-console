'use client'

import React, { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { LogOut, User, Settings, Shield, ChevronDown } from 'lucide-react'
import { AnimatePresence, motion } from 'framer-motion'
import { useAuthStore } from '@/store/authStore'
import Link from 'next/link'

const ROLE_COLORS: Record<string, { bg: string; text: string }> = {
  SUPER_ADMIN:      { bg: 'var(--accent-tint)',                    text: 'var(--accent)' },
  ADMIN:            { bg: 'var(--accent-tint)',                    text: 'var(--accent)' },
  BRANCH_MANAGER:   { bg: 'var(--success-tint)',                   text: 'var(--success)' },
  LOAN_OFFICER:     { bg: 'var(--info-tint)',                      text: 'var(--info)' },
  ACCOUNTANT:       { bg: 'var(--warning-tint)',                   text: 'var(--warning)' },
  COLLECTION_AGENT: { bg: 'rgba(147,51,234,0.10)',                 text: '#9333EA' },
  VIEWER:           { bg: 'var(--hover)',                          text: 'var(--text-secondary)' },
}

function getInitials(name: string) {
  return (name || 'A').split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
}

function Avatar({ name, size = 34 }: { name: string; size?: number }) {
  return (
    <div
      className="flex items-center justify-center rounded-full font-semibold text-white shrink-0 select-none [background:linear-gradient(135deg,_#4F46E5,_#6366F1)] [box-shadow:0_2px_8px_rgba(79,70,229,0.3)]"
      style={{ width: size, height: size, fontSize: size * 0.35 }}
    >
      {getInitials(name)}
    </div>
  )
}

const MENU_ITEMS = [
  { label: 'My Profile',        icon: User,     path: '/settings?tab=profile' }, // there is no /profile page
  { label: 'Account Settings',  icon: Settings, path: '/settings' },
  { label: 'Security',          icon: Shield,   path: '/settings?tab=security' },
]

export function AdminProfileMenu() {
  const [isOpen, setIsOpen] = useState(false)
  const menuRef  = useRef<HTMLDivElement>(null)
  const router   = useRouter()
  const { user, logout } = useAuthStore()

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setIsOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const handleLogout = () => { logout(); router.push('/login') }

  const roleStyle = ROLE_COLORS[user?.role ?? ''] ?? { bg: 'var(--hover)', text: 'var(--text-secondary)' }
  const displayName = user?.name || 'Administrator'

  return (
    <div ref={menuRef} className="relative flex items-center">
      {/* Trigger */}
      <button
        onClick={() => setIsOpen(o => !o)}
        className="flex items-center gap-2 rounded-xl px-2 py-1.5 transition-colors cursor-pointer [color:var(--text-secondary)]"
        
        onMouseEnter={e => (e.currentTarget.style.background = 'var(--hover)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
        aria-label="Profile menu"
      >
        <Avatar name={displayName} size={32} />
        <div className="hidden sm:flex flex-col items-start leading-none">
          <span className="text-xs font-semibold max-w-[100px] truncate [color:var(--text-primary)]" >
            {displayName.split(' ')[0]}
          </span>
          <span className="text-[10px] mt-0.5 max-w-[100px] truncate [color:var(--text-muted)]" >
            {user?.role?.replace(/_/g, ' ') ?? 'Admin'}
          </span>
        </div>
        <ChevronDown
          size={13}
          className="hidden sm:block transition-transform duration-200 [color:var(--text-muted)]"
          style={{ transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}
        />
      </button>

      {/* Dropdown */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="profile-menu"
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
            className="absolute top-11 right-0 rounded-xl overflow-hidden z-50 [width:240px] [background:var(--surface)] [border:1px_solid_var(--border)] [box-shadow:var(--shadow-lg)]"
            
          >
            {/* User info */}
            <div className="px-4 py-3 [border-bottom:1px_solid_var(--border)]" >
              <div className="flex items-center gap-3">
                <Avatar name={displayName} size={38} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate [color:var(--text-primary)]" >
                    {displayName}
                  </p>
                  <p className="text-xs truncate mt-0.5 [color:var(--text-muted)]" >
                    {user?.email ?? ''}
                  </p>
                </div>
              </div>
              {user?.role && (
                <span
                  className="inline-block mt-2.5 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider"
                  style={{ background: roleStyle.bg, color: roleStyle.text }}
                >
                  {user.role.replace(/_/g, ' ')}
                </span>
              )}
            </div>

            {/* Menu items */}
            <div className="py-1">
              {MENU_ITEMS.map(item => (
                <Link
                  key={item.label}
                  href={item.path}
                  onClick={() => setIsOpen(false)}
                  className="flex items-center gap-3 px-4 py-2.5 text-sm transition-colors [color:var(--text-secondary)]"
                  
                  onMouseEnter={e => { e.currentTarget.style.background = 'var(--hover)'; e.currentTarget.style.color = 'var(--text-primary)' }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-secondary)' }}
                >
                  <item.icon size={15} className="[color:var(--text-muted)] [flex-shrink:0]" />
                  {item.label}
                </Link>
              ))}
            </div>

            {/* Logout */}
            <div className="[border-top:1px_solid_var(--border)] [padding:4px]">
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer [color:var(--error)]"
                
                onMouseEnter={e => (e.currentTarget.style.background = 'var(--error-tint)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              >
                <LogOut size={15} className="[flex-shrink:0]" />
                Sign out
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
