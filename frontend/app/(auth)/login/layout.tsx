import { manrope } from '@/lib/fonts'

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return <div className={manrope.className}>{children}</div>
}
