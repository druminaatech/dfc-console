import { useState, useEffect, useCallback } from 'react'
import { useRouter, useSearchParams, usePathname } from 'next/navigation'

export function useTableFilters(initialFilters = {}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const [searchValue, setSearchValue] = useState(searchParams.get('search') || '')
  const [debouncedSearch, setDebouncedSearch] = useState(searchValue)
  
  const [filters, setFilters] = useState<Record<string, any>>(() => {
    const defaultFilters: Record<string, any> = { ...initialFilters }
    searchParams.forEach((val, key) => {
      if (key !== 'search' && key !== 'page' && key !== 'limit') {
        defaultFilters[key] = val
      }
    })
    return defaultFilters
  })

  // Debounce search
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchValue)
    }, 500)
    return () => clearTimeout(handler)
  }, [searchValue])

  // Sync with URL
  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString())
    
    if (debouncedSearch) {
      params.set('search', debouncedSearch)
    } else {
      params.delete('search')
    }

    Object.entries(filters).forEach(([key, value]) => {
      if (value) {
        params.set(key, String(value))
      } else {
        params.delete(key)
      }
    })

    // Reset page to 1 when filters change (except on initial load if page is already in URL)
    if (params.get('page') && (debouncedSearch !== searchParams.get('search') || Object.keys(filters).some(k => params.get(k) !== searchParams.get(k)))) {
       params.set('page', '1')
    }

    const newUrl = `${pathname}?${params.toString()}`
    
    // Only push if changed to avoid loops
    if (newUrl !== `${pathname}?${searchParams.toString()}`) {
      router.push(newUrl, { scroll: false })
    }
  }, [debouncedSearch, filters, pathname, router, searchParams])

  const handleSearchChange = useCallback((val: string) => {
    setSearchValue(val)
  }, [])

  const handleFilterChange = useCallback((key: string, value: any) => {
    setFilters(prev => ({ ...prev, [key]: value }))
  }, [])

  const clearFilters = useCallback(() => {
    setFilters({})
    setSearchValue('')
  }, [])

  const getActiveFilterCount = useCallback(() => {
    return Object.values(filters).filter(Boolean).length + (searchValue ? 1 : 0)
  }, [filters, searchValue])

  return {
    searchValue,
    debouncedSearch,
    filters,
    handleSearchChange,
    handleFilterChange,
    clearFilters,
    activeFilterCount: getActiveFilterCount(),
  }
}
