import type { Metadata } from 'next'
import NotFoundView from '@/components/NotFoundView'

// Next.js serves this for every unmatched URL (and notFound()) with HTTP 404,
// and adds <meta name="robots" content="noindex"> to 404 responses itself
export const metadata: Metadata = {
  title: 'Page not found · Dada Finance',
}

export default function NotFound() {
  return <NotFoundView />
}
