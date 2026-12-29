'use client'
import { useState } from 'react'
import Link from 'next/link'
import { apiClient } from '@/lib/apiClient'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { toast } from '@/store/toastStore'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      await apiClient.post('/auth/forgot-password', { email })
      setSent(true)
    } catch (err: any) {
      toast.error('Request Failed', err?.message || 'Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 [background:var(--bg)]">
      <div className="w-full max-w-sm rounded-2xl shadow-sm p-8 [background:var(--surface)] [border:1px_solid_var(--border)]">
        <h1 className="text-xl font-bold mb-1 [color:var(--text-primary)]">Forgot Password</h1>
        {sent ? (
          <p className="text-sm mt-4 [color:var(--text-secondary)]">
            If an account exists for <strong>{email}</strong>, a reset link has been sent. It expires in 15 minutes.
          </p>
        ) : (
          <>
            <p className="text-sm mb-6 [color:var(--text-secondary)]">Enter your email and we&apos;ll send you a reset link.</p>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <Input label="Email" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Enter email" required />
              <Button type="submit" loading={loading} className="w-full" size="lg">Send Reset Link</Button>
            </form>
          </>
        )}
        <Link href="/login" className="block text-center text-sm mt-6 [color:var(--accent)]">Back to login</Link>
      </div>
    </div>
  )
}
