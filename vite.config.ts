import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icon.svg',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'pwa-maskable-512x512.png',
      ],
      manifest: {
        id: '/',
        name: 'Koçum — 2027 ALES & MEB-AGS Sınav Koçu',
        short_name: 'Koçum',
        description:
          '2027 ALES ve MEB-AGS-P1 sınavları için kişisel çalışma koçu: günlük program, haftalık plan, yol haritası, PDF soru çözümü ve performans analizi.',
        theme_color: '#121110',
        background_color: '#121110',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        lang: 'tr',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,mjs}'],
        navigateFallbackDenylist: [/^\/api\//, /^\/pdfjs\//, /^\/ocr\//],
        runtimeCaching: [
          {
            urlPattern: /\/pdfjs\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'pdfjs-decoders-cache',
              expiration: {
                maxEntries: 260,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /\/ocr\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'local-ocr-assets-cache',
              expiration: {
                maxEntries: 32,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'gstatic-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
    {
      name: 'copy-pdf-and-ocr-assets',
      apply: 'build',
      closeBundle(error?: Error): void {
        if (error) return;
        const distDir = path.resolve(__dirname, 'dist');
        const pdfjsSource = path.resolve(__dirname, 'node_modules/pdfjs-dist');
        const pdfjsDest = path.resolve(distDir, 'pdfjs');
        if (fs.existsSync(distDir) && fs.existsSync(pdfjsSource)) {
          for (const sub of ['wasm', 'cmaps', 'standard_fonts', 'iccs']) {
            const from = path.join(pdfjsSource, sub);
            const to = path.join(pdfjsDest, sub);
            if (fs.existsSync(from)) {
              fs.cpSync(from, to, { recursive: true, force: true });
            }
          }
        }
        const ocrCopies: Array<[string, string]> = [
          [path.resolve(__dirname, 'node_modules/tesseract.js/dist'), path.resolve(distDir, 'ocr/worker')],
          [path.resolve(__dirname, 'node_modules/tesseract.js-core'), path.resolve(distDir, 'ocr/core')],
          [path.resolve(__dirname, 'node_modules/@tesseract.js-data/tur/4.0.0_best_int'), path.resolve(distDir, 'ocr/lang')],
        ];
        for (const [from, to] of ocrCopies) {
          if (fs.existsSync(distDir) && fs.existsSync(from)) {
            fs.cpSync(from, to, { recursive: true, force: true });
          }
        }
      },
    },
  ],
  worker: {
    format: 'es',
  },
});
