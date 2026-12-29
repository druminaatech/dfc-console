'use client'
import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { apiClient } from '@/lib/apiClient'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { toast } from '@/store/toastStore'

function ResetPasswordForm() {
  const token = useSearchParams().get('token')
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)

  const mismatch = confirm.length > 0 && password !== confirm

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password !== confirm) return
    setLoading(true)
    try {
      await apiClient.post('/auth/reset-password', { token, newPassword: password })
      toast.success('Password Reset', 'Please log in with your new password.')
      router.push('/login')
    } catch (err: any) {
      toast.error('Reset Failed', err?.message || 'Invalid or expired reset link.')
    } finally {
      setLoading(false)
    }
  }

  if (!token) {
    return (
      <p className="text-sm mt-4 [color:var(--error)]">
        This reset link is invalid. <Link href="/forgot-password" className="underline">Request a new one</Link>.
      </p>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4 mt-6">
      <Input label="New Password" type="password" value={password} onChange={e => setPassword(e.target.value)}
        minLength={8} maxLength={100} autoComplete="new-password" required />
      <Input label="Confirm Password" type="password" value={confirm} onChange={e => setConfirm(e.target.value)}
        autoComplete="new-password" error={mismatch ? 'Passwords do not match' : undefined} required />
      <Button type="submit" loading={loading} disabled={mismatch} className="w-full" size="lg">Reset Password</Button>
    </form>
  )
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 [background:var(--bg)]">
      <div className="w-full max-w-sm rounded-2xl shadow-sm p-8 [background:var(--surface)] [border:1px_solid_var(--border)]">
        <h1 className="text-xl font-bold mb-1 [color:var(--text-primary)]">Reset Password</h1>
        <p className="text-sm [color:var(--text-secondary)]">Minimum 8 characters.</p>
        <Suspense fallback={null}>
          <ResetPasswordForm />
        </Suspense>
        <Link href="/login" className="block text-center text-sm mt-6 [color:var(--accent)]">Back to login</Link>
      </div>
    </div>
  )
}
