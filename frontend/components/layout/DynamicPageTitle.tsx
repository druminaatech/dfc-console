'use client'

import React from 'react'
import { usePathname } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { getPageTitle } from '@/config/pageTitles'

function buildBreadcrumbs(pathname: string) {
  const segments = pathname.split('/').filter(Boolean)
  const crumbs: { label: string; path: string }[] = []

  let accumulated = ''
  for (const seg of segments) {
    accumulated += '/' + seg
    const label = getPageTitle(accumulated)
    // skip UUIDs
    if (/^[0-9a-f-]{36}$/i.test(seg)) continue
    crumbs.push({ label, path: accumulated })
  }
  return crumbs
}

export function DynamicPageTitle() {
  const pathname = usePathname() || '/'
  const title    = getPageTitle(pathname)
  const crumbs   = buildBreadcrumbs(pathname)

  return (
    <div className="flex flex-col justify-center min-w-0">
      {/* Breadcrumb — desktop only, only when depth > 1 */}
      {crumbs.length > 1 && (
        <div className="hidden sm:flex items-center gap-1 mb-0.5">
          {crumbs.slice(0, -1).map((c, i) => (
            <React.Fragment key={c.path}>
              {i > 0 && (
                <ChevronRight size={11} className="[color:var(--text-muted)] [flex-shrink:0]" />
              )}
              <span
                className="text-[11px] font-medium truncate max-w-[120px] [color:var(--text-muted)]"
                
              >
                {c.label}
              </span>
            </React.Fragment>
          ))}
          <ChevronRight size={11} className="[color:var(--text-muted)] [flex-shrink:0]" />
        </div>
      )}

      {/* Page title */}
      <h1
        className="text-base sm:text-[17px] font-semibold leading-tight truncate [color:var(--text-primary)]"
        
      >
        {title}
      </h1>
    </div>
  )
}
