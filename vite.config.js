import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Backend en Render
// Backend en Render
const esApi = (url) => url.hostname.includes('onrender.com') && url.pathname.startsWith('/api/');

// Datos públicos: los mismos para cualquier usuario
const esPublico = (url) =>
  url.pathname.startsWith('/api/productos') || url.pathname.startsWith('/api/resenas');

// Nunca se guardan: inicio de sesión, registro y tokens
const esAuth = (url) => url.pathname.startsWith('/api/auth');

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'favicon.ico'],
      manifest: {
        name: 'Sneaker Store',
        short_name: 'Sneaker',
        description: 'Tienda de tenis con reseñas reales de clientes',
        lang: 'es-MX',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#ffffff',
        theme_color: '#C8431F',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // 1. Catálogo y reseñas (público): primero la red; sin internet o si tarda más de 5 s, usa lo guardado
            urlPattern: ({ url, request }) => request.method === 'GET' && esApi(url) && esPublico(url),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-catalogo',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // 2. Datos de la cuenta (pedidos, perfil, favoritos, panel admin): solo lectura.
            //    Se borra al cerrar sesión para que otra persona no vea esta información.
            urlPattern: ({ url, request }) =>
              request.method === 'GET' && esApi(url) && !esPublico(url) && !esAuth(url),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-usuario',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // 3. Fotos de productos y reseñas
            urlPattern: ({ url }) => url.hostname === 'res.cloudinary.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'fotos',
              expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
});