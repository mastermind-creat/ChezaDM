import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const pkgPath = path.resolve(__dirname, 'package.json');
let appVersion = '0.0.0';
try {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (typeof pkg.version === 'string' && pkg.version.trim()) {
    appVersion = pkg.version.trim();
  }
} catch {
  // ignore fallback
}

const gitCommit = (process.env.RENDER_GIT_COMMIT || process.env.SOURCE_VERSION || '')
  .trim()
  .slice(0, 8);
const builtAt = Date.now();
const buildId =
  process.env.CHEZADM_DEV_BUILD_ID ||
  `${appVersion}${gitCommit ? `-${gitCommit}` : ''}-${builtAt.toString(36)}`;

function buildInfoPlugin(): Plugin {
  return {
    name: 'chezadm-build-info',
    closeBundle() {
      const outDir = path.resolve(__dirname, 'dist');
      if (!fs.existsSync(outDir)) return;
      const payload = {
        buildId,
        builtAt,
        version: appVersion,
        commit: gitCommit || null,
      };
      fs.writeFileSync(path.join(outDir, 'build-info.json'), JSON.stringify(payload, null, 2));
    },
  };
}

export default defineConfig(() => {
  return {
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
      __APP_BUILT_AT__: JSON.stringify(builtAt),
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    plugins: [
      react(),
      buildInfoPlugin(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'pwa-monochrome-48x48.png',
          'pwa-monochrome-96x96.png',
          'push-sw.js',
        ],
        manifest: {
          id: '/',
          name: 'ChezaDM',
          short_name: 'ChezaDM',
          description:
            'A lightweight, mobile-first Kenyan PWA for private and group chats with AI-powered bots.',
          lang: 'en',
          theme_color: '#0B111E',
          background_color: '#0B111E',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/',
          scope: '/',
          categories: ['social', 'communication'],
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
            {
              src: '/pwa-monochrome-48x48.png',
              sizes: '48x48',
              type: 'image/png',
              purpose: 'monochrome',
            },
            {
              src: '/icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          importScripts: ['/push-sw.js'],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,webmanifest}'],
          // Offline fallback for navigations is the precached app shell.
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/auth\//, /^\/admin(\/|$)/, /^\/ws/, /^\/\.well-known\//],
          runtimeCaching: [
            {
              urlPattern: /^\/api\/avatars\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'avatar-proxy-cache',
                expiration: {
                  maxEntries: 250,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/api\.dicebear\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'dicebear-avatars-cache',
                expiration: {
                  maxEntries: 250,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^\/api\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^\/auth\//i,
              handler: 'NetworkOnly',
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
          type: 'classic',
        },
      }),
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-motion': ['framer-motion'],
            'vendor-livekit': ['livekit-client'],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        '@shared': path.resolve(__dirname, 'shared'),
      },
    },
  };
});
