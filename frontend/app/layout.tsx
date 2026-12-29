import type { Metadata, Viewport } from 'next'
import { PwaProvider } from '@/components/pwa/PwaProvider'
import { CookieNotice } from '@/components/pwa/CookieNotice'
import { ThemeProvider } from 'next-themes'
import localFont from 'next/font/local'
import { ToastProvider } from '@/components/feedback/ToastProvider'
import { TopLoader } from '@/components/ui/TopLoader'
import './globals.css'

// Self-hosted so the build doesn't need to reach fonts.googleapis.com
const inter = localFont({
  src: './fonts/Inter-latin.woff2',
  weight: '100 900',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Dada Finance & Corporation',
  description: 'Dada Finance & Corporation',
  manifest: '/manifest.json',
  icons: {
    icon: [{ url: '/LOGO.png', type: 'image/png' }],
    shortcut: '/LOGO.png',
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: { capable: true, title: 'Dada Finance', statusBarStyle: 'default' },
}

export const viewport: Viewport = {
  themeColor: '#462C7D',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="icon" href="/LOGO.png" type="image/png" />
      </head>
      <body className={inter.className} suppressHydrationWarning>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
          <TopLoader />
          <ToastProvider>
            {children}
            <PwaProvider />
            <CookieNotice />
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
