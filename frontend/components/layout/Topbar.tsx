'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { Menu, Sparkles } from 'lucide-react'
import { AssistantDrawer } from './AssistantDrawer'
import { DynamicPageTitle } from './DynamicPageTitle'
import { GlobalSearch } from './GlobalSearch'
import { NotificationMenu } from './NotificationMenu'
import { AdminProfileMenu } from './AdminProfileMenu'
import { ThemeToggle } from '@/components/ui/ThemeToggle'
import { usePathname } from 'next/navigation'
import { findCrumb } from './Sidebar'

interface TopbarProps {
  onMenuToggle: () => void
}

export function Topbar({ onMenuToggle }: TopbarProps) {
  const [assistantOpen, setAssistantOpen] = useState(false)
  const closeAssistant = useCallback(() => setAssistantOpen(false), [])
  // Other pages (Help & Support) open the assistant with window.dispatchEvent(new Event('open-chatbot'))
  useEffect(() => {
    const open = () => setAssistantOpen(true)
    window.addEventListener('open-chatbot', open)
    return () => window.removeEventListener('open-chatbot', open)
  }, [])
  const crumb = findCrumb(usePathname() || '/')

  return (
    <header
      className="sticky top-0 z-30 flex items-center w-full h-[60px] md:h-16 [background:var(--topbar-bg,_rgba(255,255,255,0.85))] [backdrop-filter:blur(20px)] [-webkit-backdrop-filter:blur(20px)] [border-bottom:1px_solid_var(--border)] [box-shadow:0_1px_0_var(--border)]"
      
    >
      <div className="flex items-center justify-between w-full px-4 sm:px-6 gap-3">

        {/* ── Left ── */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {/* Drawer toggle — mobile only (tablet/desktop use the sidebar rail) */}
          <button
            onClick={onMenuToggle}
            className="md:hidden flex items-center justify-center w-11 h-11 -ml-1.5 rounded-xl transition-colors shrink-0 cursor-pointer [color:var(--text-primary)] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--hover)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
            aria-label="Open menu"
          >
            <Menu size={24} />
          </button>

          {/* Breadcrumb (tablet/desktop) · page title (mobile, or pages outside the sidebar) */}
          {crumb && (
            <nav aria-label="Breadcrumb" className="hidden md:flex items-center gap-2 min-w-0 text-sm [color:var(--text-secondary)]">
              <span className="truncate">{crumb.parent}</span>
              <span aria-hidden>/</span>
              <span aria-current="page" className="font-bold truncate [color:var(--text-primary)]">{crumb.label}</span>
            </nav>
          )}
          <div className={crumb ? 'md:hidden min-w-0' : 'min-w-0'}>
            <DynamicPageTitle />
          </div>
        </div>

        {/* ── Right ── */}
        <div className="flex items-center gap-1 shrink-0">
          <GlobalSearch />

          {/* AI assistant */}
          <button
            onClick={() => setAssistantOpen(true)}
            className="flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-xl text-[13px] font-medium transition-colors shrink-0 cursor-pointer text-blue-600"
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--hover)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
            aria-label="Ask AI"
            title="Ask AI"
          >
            <Sparkles size={16} />
            <span className="hidden sm:inline">Ask AI</span>
          </button>
          <AssistantDrawer open={assistantOpen} onClose={closeAssistant} />

          {/* Divider */}
          <div
            className="hidden sm:block mx-1 [width:1px] [height:24px] [background:var(--border)]"
            
          />

          <ThemeToggle />

          {/* Divider */}
          <div
            className="hidden sm:block mx-1 [width:1px] [height:24px] [background:var(--border)]"
            
          />

          <NotificationMenu />

          {/* Divider */}
          <div
            className="hidden sm:block mx-1 [width:1px] [height:24px] [background:var(--border)]"
            
          />

          <AdminProfileMenu />
        </div>
      </div>
    </header>
  )
}
