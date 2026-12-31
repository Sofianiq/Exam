import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  // مسار نسبي حتى يعمل التطبيق على GitHub Pages أو أي استضافة ثابتة
  base: './',
  // رقم الإصدار الظاهر في الواجهة (src/lib/version.ts)
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.png', 'logo.png'],
      includeManifestIcons: false,
      manifest: {
        name: 'نظام اللجنة الامتحانية — كلية التقنيات الصحية والطبية',
        short_name: 'اللجنة الامتحانية',
        description: 'إدخال وتدقيق واعتماد درجات الطلبة — جامعة السراج الأهلية',
        lang: 'ar',
        dir: 'rtl',
        start_url: './',
        scope: './',
        display: 'standalone',
        theme_color: '#0b4a31',
        background_color: '#f6f5f0',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        // أيقونات التثبيت يجلبها نظام التشغيل عند الحاجة، فلا تُنزَّل مع كل إصدار على كل جهاز؛
        // وخط القوائم الرسمية البديل (Amiri) يُنزَّل عند أول فتح لها ثم يُحفظ
        globIgnores: ['**/icon-*.png', '**/amiri-*.woff2'],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/amiri-[^/]+\.woff2$/,
            handler: 'CacheFirst',
            options: { cacheName: 'print-fonts', expiration: { maxEntries: 8 } },
          },
        ],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
        // لا يُخزَّن أي طلب لقاعدة البيانات مؤقتاً
        navigateFallbackDenylist: [/^\/rest\//, /^\/auth\//],
      },
    }),
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'supabase/functions/**/*.test.ts'],
  },
})
