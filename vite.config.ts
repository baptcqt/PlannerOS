import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

// Middleware local (dev & preview) pour contourner CORS et supporter webcal://
function icsProxyMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
  if (!req.url?.startsWith('/api/ics-proxy')) {
    next();
    return;
  }

  const parsedReq = new URL(req.url, 'http://localhost');
  const rawTarget = parsedReq.searchParams.get('url');
  if (!rawTarget) {
    res.statusCode = 400;
    res.end('Paramètre url manquant');
    return;
  }

  const normalizedUrl = rawTarget.trim().replace(/^webcal:\/\//i, 'https://');
  let targetUrl: URL;
  try {
    targetUrl = new URL(normalizedUrl);
    if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
      res.statusCode = 400;
      res.end('Protocole non supporté');
      return;
    }
  } catch {
    res.statusCode = 400;
    res.end('URL invalide');
    return;
  }

  fetch(targetUrl.toString(), {
    headers: {
      'User-Agent': 'PlannerOS/1.0 CalendarSync',
      'Accept': 'text/calendar, text/plain, */*',
    },
  })
    .then(async (upstream) => {
      if (!upstream.ok) {
        res.statusCode = upstream.status;
        res.end(`Erreur distante: ${upstream.statusText}`);
        return;
      }
      const body = await upstream.text();
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(body);
    })
    .catch((err: unknown) => {
      res.statusCode = 502;
      res.end(err instanceof Error ? err.message : 'Erreur proxy calendrier');
    });
}

function icsProxyPlugin(): Plugin {
  return {
    name: 'ics-proxy-plugin',
    configureServer(server) {
      server.middlewares.use(icsProxyMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(icsProxyMiddleware);
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    icsProxyPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'icons/*.svg', 'push-sw.js'],
      manifest: {
        name: 'PlannerOS',
        short_name: 'PlannerOS',
        description: 'Ton agenda visuel, ton sport et ton budget au même endroit',
        theme_color: '#000000',
        background_color: '#000000',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Gestion des événements push / clic sur notification
        importScripts: ['push-sw.js'],
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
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
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
});
