import type { NextConfig } from 'next'

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5000'

const nextConfig: NextConfig = {
  // Docker: `next build` emits .next/standalone (server.js + only the node_modules it needs)
  output: 'standalone',
  devIndicators: false,
  experimental: {
    agentUpgrade: 'security',
  },
  turbopack: {
    root: __dirname,
  },
  // The service worker file must never be cached, or devices would not pick up new versions
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ]
  },
  // There is no reports overview page; old links and bookmarks land on the first report
  async redirects() {
    return [{ source: '/reports', destination: '/reports/transaction-history', permanent: false }]
  },
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${BACKEND_URL}/api/v1/:path*`,
      },
      {
        source: '/uploads/:path*',
        destination: `${BACKEND_URL}/uploads/:path*`,
      },
    ]
  },
}

export default nextConfig
