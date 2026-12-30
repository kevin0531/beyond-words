import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'pwa-icon.svg'],
      manifest: {
        name: '言之外 Beyond Words — 深度心理對話卡牌',
        short_name: '言之外',
        description: '適合 2～8 人的手機心理對話卡牌，支援單機同屏與 QR Code 多機即時同步。',
        theme_color: '#141923',
        background_color: '#141923',
        display: 'standalone',
        orientation: 'portrait',
        lang: 'zh-Hant',
        icons: [
          {
            src: 'pwa-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-sync': ['peerjs', 'qrcode'],
          'vendor-icons': ['lucide-react'],
        },
      },
    },
  },
  server: {
    host: true,
    port: 5173,
  },
});
