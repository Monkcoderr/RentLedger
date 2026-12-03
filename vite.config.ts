import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    cloudflare({ viteEnvironment: { name: 'worker' } }),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['flatledger.svg', 'badge-72.png'],
      manifest: {
        name: 'FlatLedger',
        short_name: 'FlatLedger',
        description: 'Private, smartphone-first flat rent management.',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        theme_color: '#F5F6FA',
        background_color: '#F5F6FA',
        icons: [
          { src: '/flatledger-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/flatledger-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/flatledger-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/flatledger-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        importScripts: ['/push-sw.js'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  environments: {
    worker: { build: { sourcemap: true } },
  },
})
