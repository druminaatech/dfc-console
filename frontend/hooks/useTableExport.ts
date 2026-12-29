import { useState } from 'react'
import { toast } from '@/store/toastStore'
import { exportToCSV, exportToExcel, exportToPDF, printTable } from '@/lib/exportUtils'

interface ExportOptions {
  fileName: string
  title: string
  /** `total` adds the column to the totals row in PDF / print. Only for values that can be added up. */
  columns: { header: string; key: string; total?: boolean }[]
  fetchData?: () => Promise<any[]>
}

export function useTableExport({ fileName, title, columns, fetchData }: ExportOptions) {
  const [isExporting, setIsExporting] = useState(false)

  const handleExport = async (
    fmt: 'pdf' | 'csv' | 'excel' | 'print',
    data: any[],
    scope: 'current' | 'selected' | 'all' = 'current',
  ) => {
    try {
      setIsExporting(true)

      let rows = data
      if (scope === 'all' && fetchData) {
        toast.info('Fetching all records…')
        rows = await fetchData()
      }

      if (!rows?.length) {
        toast.error('No data to export')
        return
      }

      // Map raw rows → { [Header]: value } for CSV/Excel
      const formatted = rows.map(row => {
        const out: Record<string, any> = {}
        columns.forEach(c => { out[c.header] = row[c.key] ?? '' })
        return out
      })

      // Raw values for PDF / print, which format and align them by type
      const headers  = columns.map(c => c.header)
      const pdfRows  = rows.map(row => columns.map(c => row[c.key]))
      const totals   = columns.some(c => c.total)
        ? columns.map(c => (c.total ? rows.reduce((sum, row) => sum + (Number(row[c.key]) || 0), 0) : null))
        : undefined

      switch (fmt) {
        case 'csv':
          exportToCSV(formatted, fileName)
          break
        case 'excel':
          await exportToExcel(formatted, fileName)
          break
        case 'pdf':
          await exportToPDF(headers, pdfRows, title, fileName, totals)
          break
        case 'print':
          printTable(headers, pdfRows, title, totals)
          break
      }
    } catch (err: any) {
      console.error('Export failed:', err)
      toast.error('Export failed', err?.message || 'Please try again.')
    } finally {
      setIsExporting(false)
    }
  }

  return { isExporting, handleExport }
}
