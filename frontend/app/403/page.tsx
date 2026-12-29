'use client'
import { useRouter } from 'next/navigation'
import { ShieldOff } from 'lucide-react'

export default function ForbiddenPage() {
  const router = useRouter()

  return (
    <div
      className="min-h-screen flex items-center justify-center [background:var(--bg)]"
      
    >
      <div className="text-center max-w-md px-6">
        <div
          className="w-20 h-20 rounded-2xl flex items-center justify-center mx-auto mb-6 [background:rgba(239,68,68,0.1)]"
          
        >
          <ShieldOff size={40} className="[color:#EF4444]" />
        </div>
        <h1 className="text-4xl font-bold mb-2 [color:var(--text-primary)]" >
          403
        </h1>
        <h2 className="text-xl font-semibold mb-3 [color:var(--text-primary)]" >
          Access Denied
        </h2>
        <p className="text-sm mb-8 [color:var(--text-secondary)]" >
          You do not have permission to view this page. Contact your administrator if you believe this is a mistake.
        </p>
        <div className="flex gap-3 justify-center">
          <button
            onClick={() => router.back()}
            className="px-5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer [background:var(--surface)] [border:1px_solid_var(--border)] [color:var(--text-primary)]"
            
          >
            Go Back
          </button>
          <button
            onClick={() => router.push('/dashboard')}
            className="px-5 py-2.5 rounded-xl text-sm font-medium text-white transition-colors cursor-pointer [background:linear-gradient(135deg,_#462C7D,_#831C91)]"
            
          >
            Dashboard
          </button>
        </div>
      </div>
    </div>
  )
}
