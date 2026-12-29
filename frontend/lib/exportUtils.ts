import { toast } from '@/store/toastStore'
import { format } from 'date-fns'
import { csvSafe } from '@/lib/reportHelpers'
import { ADDRESS, COMPANY, LOGO_PATH, REG_NO, generatedAt, prepareTable, printDocument, recordCount, splitHeading } from '@/lib/printDocument'

export const exportToCSV = (data: any[], filename: string) => {
  try {
    if (!data?.length) { toast.error('No data to export'); return }
    const headers = Object.keys(data[0])
    const csvContent = [
      headers.join(','),
      ...data.map(row =>
        headers.map(h => {
          const v = csvSafe(row[h])
          let str = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '')
          str = str.replace(/"/g, '""')
          return str.includes(',') || str.includes('"') || str.includes('\n') ? `"${str}"` : str
        }).join(',')
      ),
    ].join('\n')

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' })
    triggerDownload(blob, `${filename}_${format(new Date(), 'yyyy-MM-dd')}.csv`)
    toast.success('CSV exported successfully')
  } catch (err) {
    console.error('CSV export error:', err)
    toast.error('Failed to export CSV', 'Please try again.')
  }
}

export const exportToExcel = async (data: any[], filename: string) => {
  try {
    if (!data?.length) { toast.error('No data to export'); return }
    const XLSX = await import('xlsx')
    const ws = XLSX.utils.json_to_sheet(data)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1')
    XLSX.writeFile(wb, `${filename}_${format(new Date(), 'yyyy-MM-dd')}.xlsx`)
    toast.success('Excel exported successfully')
  } catch (err) {
    console.error('Excel export error:', err)
    toast.error('Failed to export Excel', 'Please try again.')
  }
}

const LOGO_RATIO = 113 / 126 // width / height of LOGO.png

export const exportToPDF = async (
  headers: string[],
  data: any[][],
  title: string,
  filename: string,
  totals?: (number | null)[],
) => {
  try {
    if (!data?.length) { toast.error('No data to export'); return }
    const [{ jsPDF }, autoTableMod] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ])
    const autoTable = autoTableMod.default ?? autoTableMod
    const { numeric, body, foot } = prepareTable(data, totals)
    const doc = new jsPDF('landscape', 'mm', 'a4')
    const pageW = doc.internal.pageSize.getWidth()
    const pageH = doc.internal.pageSize.getHeight()
    const margin = 10

    // A missing logo must not cost the user their export
    let textX = margin
    try {
      const res = await fetch(LOGO_PATH)
      if (res.ok) {
        doc.addImage(new Uint8Array(await res.arrayBuffer()), 'PNG', margin, 8, 14 * LOGO_RATIO, 14)
        textX = margin + 14 * LOGO_RATIO + 3
      }
    } catch (err) {
      console.warn('Export logo unavailable:', err)
    }

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(15)
    doc.setTextColor(0, 0, 0)
    doc.text(COMPANY, textX, 14)
    doc.setFontSize(8)
    doc.setTextColor(30, 41, 59)
    doc.text(REG_NO, textX, 19)
    doc.setFont('helvetica', 'normal')
    ADDRESS.forEach((line, i) => doc.text(line, pageW - margin, 11 + i * 4, { align: 'right' }))
    doc.setDrawColor(0, 0, 0)
    doc.setLineWidth(0.6)
    doc.line(margin, 24, pageW - margin, 24)

    const heading = splitHeading(title)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(0, 0, 0)
    doc.text(heading.title, margin, 31)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(71, 85, 105)
    doc.text(`Generated ${generatedAt()}  |  ${recordCount(data.length)}`, pageW - margin, 31, { align: 'right' })
    // On its own line: a long period and filter list would run into the text above
    if (heading.details) doc.text(heading.details, margin, 35.5, { maxWidth: pageW - margin * 2 })

    autoTable(doc, {
      head: [['S.No', ...headers]],
      // shortcut: built-in PDF fonts are Latin-only, so ₹ becomes "Rs." and Hindi/Marathi text will not render; embed a Unicode font if such names are stored
      body: body.map(r => r.map(c => c.replace(/₹\s?/g, 'Rs. '))),
      foot: foot && [foot],
      showFoot: 'lastPage',
      startY: heading.details ? 39 : 35,
      margin: { left: margin, right: margin, top: 12, bottom: 14 },
      theme: 'plain',
      styles: {
        fontSize: headers.length > 8 ? 8 : 9,
        cellPadding: 1.8,
        valign: 'middle',
        textColor: [30, 41, 59],
        lineColor: [148, 163, 184],
        lineWidth: 0.15,
      },
      headStyles: { fillColor: [226, 232, 240], textColor: [0, 0, 0], fontStyle: 'bold' },
      footStyles: { fillColor: [226, 232, 240], textColor: [0, 0, 0], fontStyle: 'bold' },
      didParseCell: (data: any) => { if (numeric[data.column.index]) data.cell.styles.halign = 'right' },
    })

    const pages = doc.getNumberOfPages()
    for (let p = 1; p <= pages; p++) {
      doc.setPage(p)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8)
      doc.setTextColor(100, 116, 139)
      doc.text(`${COMPANY} | Confidential`, margin, pageH - 7)
      doc.text(`Page ${p} of ${pages}`, pageW - margin, pageH - 7, { align: 'right' })
    }
    doc.save(`${filename}_${format(new Date(), 'yyyy-MM-dd')}.pdf`)
    toast.success('PDF exported successfully')
  } catch (err) {
    console.error('PDF export error:', err)
    toast.error('Failed to export PDF', 'Please try again.')
  }
}

/**
 * Opens a clean print window with only the table — no sidebar, topbar, or other UI.
 */
export const printTable = (
  headers: string[],
  rows: any[][],
  title: string,
  totals?: (number | null)[],
) => {
  try {
    if (!rows?.length) { toast.error('No data to print'); return }
    const html = printDocument({ headers, rows, title, totals, origin: window.location.origin })

    const win = window.open('', '_blank', 'width=1100,height=700')
    if (!win) { toast.error('Print blocked', 'Allow pop-ups for this site and try again.'); return }
    win.document.write(html)
    win.document.close()
  } catch (err) {
    console.error('Print error:', err)
    toast.error('Failed to print', 'Please try again.')
  }
}

// ── Internal helpers ──────────────────────────────────────────────────────────
function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
