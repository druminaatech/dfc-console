'use client'
import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import LoanDocumentsHub from '@/components/loan-documents/LoanDocumentsHub'

function DocumentsContent() {
  const params = useSearchParams()
  const loanId = params.get('loanId') ?? ''
  return <LoanDocumentsHub loanId={loanId} />
}

export default function DocumentsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-slate-500">Loading…</div>}>
      <DocumentsContent />
    </Suspense>
  )
}
