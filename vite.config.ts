import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH is set to "/theology-assistant/" by the GitHub Pages workflow.
// Locally and inside the Android app it stays "./".
const base = process.env.BASE_PATH || './';

export default defineConfig({
  // Same 'isolation' headers the apps use, so the offline brain can use several cores when testing locally.
  preview: { headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } },
  base,
  // Two pages: the app itself, and the private chat page for invited teachers.
  build: { rollupOptions: { input: { main: 'index.html', chat: 'chat.html', admin: 'admin.html' } } },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png', 'robots.txt'],
      manifest: {
        name: 'Theo AI',
        short_name: 'Theo AI',
        description: 'A study assistant for theology and philosophy',
        theme_color: '#000000',
        background_color: '#000000',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,txt}'],
        globIgnores: ['library/**', 'minipaint/**', 'assets/pdf*.js', 'assets/mammoth*.js'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/\/library\//, /\/minipaint\//, /\/chat\.html/, /\/admin\.html/],
        runtimeCaching: [
          {
            // Fonts for the PDF maker: only downloaded when the first PDF is made.
            urlPattern: /\/fonts\/[^/]+\.ttf$/,
            handler: 'CacheFirst',
            options: { cacheName: 'pdf-fonts', expiration: { maxEntries: 8 } },
          },
          {
            // PDF reader/maker and Word reader: only downloaded when they are used.
            urlPattern: /\/assets\/(pdf|mammoth)[^/]*\.m?js$/,
            handler: 'CacheFirst',
            options: { cacheName: 'file-readers', expiration: { maxEntries: 8 } },
          },
          {
            // The offline brain's engine: saved the first time it is used.
            urlPattern: /\/assets\/.*\.wasm$/,
            handler: 'CacheFirst',
            options: { cacheName: 'offline-engine', expiration: { maxEntries: 3 } },
          },
          {
            // Library files have a version in their address, so a saved copy is always right.
            urlPattern: /\/library\/(index\.json|refs\.json|shards\/)/,
            handler: 'CacheFirst',
            options: { cacheName: 'library', expiration: { maxEntries: 150 } },
          },
          {
            urlPattern: /\/library\/meta\.json/,
            handler: 'NetworkFirst',
            options: { cacheName: 'library-meta', networkTimeoutSeconds: 4 },
          },
        ],
      },
    }),
  ],
});
