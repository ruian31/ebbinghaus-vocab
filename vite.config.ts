import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  server: {
    // 监听 0.0.0.0，便于局域网手机调试
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // 改为在 src/main.tsx 中按平台条件注册：Web 端保留完整 PWA，Capacitor 原生 App 端禁止 SW 拦截本地静态包，避免覆盖升级 APK 后命中旧缓存
      injectRegister: false,
      includeAssets: ['icon.svg'],
      workbox: {
        // 仅预缓存应用壳层，不把几十本词书一次性打包进首屏预缓存
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/dicts/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'ebbinghaus-dicts-cache',
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
            },
          },
        ],
      },
      manifest: {
        name: '艾宾浩斯背单词',
        short_name: '艾宾浩斯',
        description: '基于艾宾浩斯遗忘曲线与会话内巩固的跨端背单词应用',
        theme_color: '#f6f7f9',
        background_color: '#f6f7f9',
        display: 'standalone',
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
    }),
  ],
});
