import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      VitePWA({
        registerType: 'prompt',
        includeManifestIcons: false,
        manifestFilename: 'manifest.json',
        manifest: {
          id: './',
          name: 'MD Catálogos · Refacciones MD',
          short_name: 'MD Catálogos',
          description:
            'Catálogos técnicos interactivos offline de Refacciones MD: buscador instantáneo, diagramas HD, compatibilidades, reemplazos y kits.',
          theme_color: '#091E3A',
          background_color: '#091E3A',
          display: 'standalone',
          orientation: 'any',
          start_url: './',
          scope: './',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: [
            'assets/aistudio/**',
            'catalog-data/**',
            'assets/jspdf*.js',
            'assets/html2canvas*.js',
            'assets/purify*.js',
            'assets/index.es-*.js',
          ],
          navigateFallbackDenylist: [/\/catalog-data\//],
          runtimeCaching: [
            {
              urlPattern: /\/assets\/(jspdf|html2canvas|purify|index\.es).*\.js$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'md-lazy-export-chunks',
                expiration: {
                  maxEntries: 12,
                  maxAgeSeconds: 60 * 60 * 24 * 60,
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
            {
              urlPattern: /\/catalog-data\/.*\.json$/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'md-catalog-json-cache',
                networkTimeoutSeconds: 6,
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: process.env.ENABLE_PWA_DEV === 'true',
          type: 'module',
        },
      }),
      {
        name: 'optimize-dist-bundle',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          // Strip unreferenced raw uploaded PDFs from production build output (saves ~118 MB)
          const distAistudio = path.resolve(distDir, 'assets/aistudio');
          if (fs.existsSync(distAistudio)) {
            fs.rmSync(distAistudio, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 600,
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        '@capacitor/app',
        '@capacitor/core',
        '@capacitor/filesystem',
        '@capacitor/share',
        'jspdf',
        'workbox-window',
      ],
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
