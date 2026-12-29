'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/store/authStore'
import { useStore } from '@/store/appStore'
import { Sidebar } from '@/components/layout/Sidebar'
import { Topbar } from '@/components/layout/Topbar'
import { Footer } from '@/components/layout/Footer'
import { migrateStripPhotos } from '@/lib/storageUtils'
import {
  employeesApi, branchesApi, masterApi,
} from '@/lib/apiService'
import { SessionGuard } from '@/components/auth/SessionGuard'

interface DashboardLayoutProps {
  children: React.ReactNode
}

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const hasHydrated = useAuthStore((state) => state.hasHydrated)
  const mustSetUp2fa = useAuthStore((state) => !!state.user?.twoFactorSetupRequired)
  const router = useRouter()

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false)
  const [sidebarPinned, setSidebarPinned] = useState<boolean>(true)

  const { setEmployees, setBranches, setBanks, setLoanTypes } = useStore()

  useEffect(() => {
    migrateStripPhotos()
  }, [])

  useEffect(() => {
    if (!isAuthenticated || mustSetUp2fa) return

    const loadCritical = async () => {
      const [branches, employees, loanTypes, banks] = await Promise.allSettled([
        branchesApi.getAll(),
        employeesApi.getEvery(),
        masterApi.getLoanTypes(),
        masterApi.getBanks(),
      ])
      if (branches.status === 'fulfilled' && branches.value) setBranches(branches.value?.branches ?? branches.value ?? [])
      if (employees.status === 'fulfilled' && employees.value) setEmployees(employees.value)
      if (loanTypes.status === 'fulfilled' && loanTypes.value) setLoanTypes(loanTypes.value?.loanTypes ?? loanTypes.value ?? [])
      if (banks.status === 'fulfilled' && banks.value) setBanks(banks.value?.banks ?? banks.value ?? [])
    }

    // Loans, customers, EMIs and states/cities/areas are fetched by the pages that use them, so they are not preloaded.
    loadCritical().catch(() => {})
  }, [isAuthenticated, mustSetUp2fa])

  useEffect(() => {
    if (hasHydrated && !isAuthenticated) {
      router.replace('/login')
    } else if (hasHydrated && mustSetUp2fa) {
      router.replace('/setup-2fa')
    }
  }, [hasHydrated, isAuthenticated, mustSetUp2fa, router])

  if (!hasHydrated || !isAuthenticated || mustSetUp2fa) {
    return (
      <div
        className="min-h-screen [background:var(--surface)]"
        
      />
    )
  }

  return (
    <>
      <div
        className="flex h-screen overflow-hidden [background:var(--bg)]"
        
      >
        <Sidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          pinned={sidebarPinned}
          onTogglePin={() => setSidebarPinned(p => !p)}
        />

        <div className="flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden">
          {/* Menu button only shows <768px (drawer); desktop collapses from the sidebar's own button */}
          <Topbar onMenuToggle={() => setSidebarOpen(prev => !prev)} />

          <main className="flex-1 min-h-0 overflow-y-auto dashboard-scroll px-3 py-4 sm:px-5 sm:py-5 lg:px-6 lg:py-6">
            {children}
          </main>

          <Footer />
        </div>
      </div>

      <SessionGuard />
    </>
  )
}
