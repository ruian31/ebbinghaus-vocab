import fs from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
// @ts-expect-error worker/ai-proxy.mjs 为 Cloudflare Worker 与 Vite 共用的纯 ESM 模块
import { handleAiProxyRequest } from './worker/ai-proxy.mjs';
// @ts-expect-error worker/tts-proxy.mjs 为 Cloudflare Worker 与 Vite 共用的纯 ESM 模块
import { handleTtsProxyRequest } from './worker/tts-proxy.mjs';
// @ts-expect-error worker/release-proxy.mjs 为 Cloudflare Worker 与 Vite 共用的纯 ESM 模块
import { handleReleaseProxyRequest } from './worker/release-proxy.mjs';
// @ts-expect-error worker/admin-api.mjs 为 Cloudflare Worker 与 Vite 共用的纯 ESM 模块
import { handleAdminApiRequest } from './worker/admin-api.mjs';

interface AdminServerEnv {
  supabaseUrl: string;
  serviceRoleKey: string;
  adminUserIds: string;
  adminUsernames: string;
}

function aiProxyDevPlugin(adminServerEnv: AdminServerEnv): Plugin {
  const attachMiddleware = (
    middlewares: {
      use: (
        route: string,
        handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void
      ) => void;
    }
  ) => {
    middlewares.use('/api/ai-proxy', (req, res) => {
      void (async () => {
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
          }
          const rawBody = Buffer.concat(chunks).toString('utf8');
          const reqHost = String(req.headers.host || 'localhost:5173');
          const forwardedHeaders = new Headers({
            'Content-Type': String(req.headers['content-type'] || 'application/json'),
          });
          for (const key of ['origin', 'referer', 'sec-fetch-site', 'x-forwarded-for'] as const) {
            const val = req.headers[key];
            if (typeof val === 'string' && val.trim()) {
              forwardedHeaders.set(key, val);
            }
          }
          const webReq = new Request(`http://${reqHost}/api/ai-proxy`, {
            method: req.method || 'POST',
            headers: forwardedHeaders,
            body: req.method === 'POST' ? rawBody : undefined,
          });
          const webRes: Response = await handleAiProxyRequest(webReq, {
            allowLocalhost: true,
          });
          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          res.end(await webRes.text());
        } catch {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: { message: '本地代理服务异常' } }));
        }
      })();
    });

    middlewares.use('/api/tts', (req, res) => {
      void (async () => {
        try {
          const reqHost = String(req.headers.host || 'localhost:5173');
          const reqUrl = String(req.url || '');
          const queryPart = reqUrl.includes('?') ? reqUrl.slice(reqUrl.indexOf('?')) : '';
          const forwardedHeaders = new Headers();
          for (const key of ['origin', 'referer', 'sec-fetch-site', 'x-forwarded-for', 'range'] as const) {
            const val = req.headers[key];
            if (typeof val === 'string' && val.trim()) {
              forwardedHeaders.set(key, val);
            }
          }
          const webReq = new Request(`http://${reqHost}/api/tts${queryPart}`, {
            method: req.method || 'GET',
            headers: forwardedHeaders,
          });
          const webRes: Response = await handleTtsProxyRequest(webReq, {
            allowLocalhost: true,
          });
          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const buf = Buffer.from(await webRes.arrayBuffer());
          res.end(buf);
        } catch {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: { message: '本地语音代理服务异常' } }));
        }
      })();
    });

    middlewares.use('/api/releases/latest', (req, res) => {
      void (async () => {
        try {
          const reqHost = String(req.headers.host || 'localhost:5173');
          const reqUrl = String(req.url || '');
          const queryPart = reqUrl.includes('?') ? reqUrl.slice(reqUrl.indexOf('?')) : '';
          const forwardedHeaders = new Headers();
          for (const key of ['origin', 'referer', 'x-forwarded-for'] as const) {
            const val = req.headers[key];
            if (typeof val === 'string' && val.trim()) {
              forwardedHeaders.set(key, val);
            }
          }
          const webReq = new Request(`http://${reqHost}/api/releases/latest${queryPart}`, {
            method: req.method || 'GET',
            headers: forwardedHeaders,
          });
          const webRes: Response = await handleReleaseProxyRequest(webReq, {
            allowLocalhost: true,
          });
          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          res.end(await webRes.text());
        } catch {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: { message: '本地版本检查服务异常' } }));
        }
      })();
    });

    middlewares.use('/api/admin', (req, res) => {
      void (async () => {
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
          }
          const rawBody = Buffer.concat(chunks).toString('utf8');
          const reqHost = String(req.headers.host || 'localhost:5173');
          const subUrl = String(req.url || '');
          const forwardedHeaders = new Headers();
          for (const key of [
            'authorization',
            'content-type',
            'origin',
            'referer',
            'sec-fetch-site',
            'x-forwarded-for',
          ] as const) {
            const val = req.headers[key];
            if (typeof val === 'string' && val.trim()) {
              forwardedHeaders.set(key, val);
            }
          }
          const method = (req.method || 'GET').toUpperCase();
          const webReq = new Request(`http://${reqHost}/api/admin${subUrl}`, {
            method,
            headers: forwardedHeaders,
            body: method !== 'GET' && method !== 'HEAD' ? rawBody : undefined,
          });
          const webRes: Response = await handleAdminApiRequest(webReq, {
            allowLocalhost: true,
            supabaseUrl: adminServerEnv.supabaseUrl,
            serviceRoleKey: adminServerEnv.serviceRoleKey,
            adminUserIds: adminServerEnv.adminUserIds,
            adminUsernames: adminServerEnv.adminUsernames,
          });
          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          res.end(await webRes.text());
        } catch {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: { message: '本地后台管理服务异常' } }));
        }
      })();
    });

    // 本地 dev/preview 将 /admin 及子路由重写到独立入口 admin.html
    middlewares.use('/', (req, _res, next) => {
      const rawUrl = String(req.url || '');
      const pathname = rawUrl.split('?')[0] || '';
      if (pathname === '/admin' || pathname.startsWith('/admin/')) {
        const query = rawUrl.includes('?') ? rawUrl.slice(rawUrl.indexOf('?')) : '';
        req.url = `/admin.html${query}`;
      }
      next();
    });
  };

  return {
    name: 'ebbinghaus-ai-proxy',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

const DEFAULT_PUBLIC_SITE_URL = 'https://app.ebbinghaus-vocab.workers.dev';
const APP_VERSION = (() => {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')
    ) as { version?: string };
    return pkg.version || '1.0.0';
  } catch {
    return '1.0.0';
  }
})();

const OTA_NATIVE_API_VERSION = (() => {
  try {
    const otaCfg = JSON.parse(
      fs.readFileSync(new URL('./ota.config.json', import.meta.url), 'utf8')
    ) as { nativeApiVersion?: number };
    const parsed = Number(otaCfg.nativeApiVersion);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
  } catch {
    return 1;
  }
})();

function siteMetaUrlPlugin(siteUrl: string): Plugin {
  const normalizedUrl = siteUrl.replace(/\/+$/, '') || DEFAULT_PUBLIC_SITE_URL;
  return {
    name: 'ebbinghaus-site-meta-url',
    transformIndexHtml(html) {
      return html.replace(/__SITE_URL__/g, normalizedUrl);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  // 仅用于本地开发/预览服务端中间件（不注入浏览器代码），线上由 Cloudflare Workers Secrets 注入
  const serverOnlyEnv = loadEnv(mode, process.cwd(), '');
  const excludeAdmin = process.env.EBBINGHAUS_EXCLUDE_ADMIN === '1';
  const adminServerEnv: AdminServerEnv = {
    supabaseUrl: (serverOnlyEnv.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim(),
    serviceRoleKey: (serverOnlyEnv.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    adminUserIds: (serverOnlyEnv.ADMIN_USER_IDS || '').trim(),
    adminUsernames: (serverOnlyEnv.ADMIN_USERNAMES || '').trim(),
  };
  const siteUrl = (
    env.VITE_SITE_URL ||
    env.VITE_DICT_REMOTE_BASE_URL ||
    DEFAULT_PUBLIC_SITE_URL
  ).trim();

  const rollupInputs: Record<string, string> = {
    main: fileURLToPath(new URL('./index.html', import.meta.url)),
  };
  if (!excludeAdmin) {
    rollupInputs.admin = fileURLToPath(new URL('./admin.html', import.meta.url));
  }

  return {
    define: {
      __APP_VERSION__: JSON.stringify(APP_VERSION),
      __APP_NATIVE_API_VERSION__: JSON.stringify(OTA_NATIVE_API_VERSION),
    },
    build: {
      rollupOptions: {
        input: rollupInputs,
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-')) {
              return 'admin-charts';
            }
            return undefined;
          },
        },
      },
    },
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
      siteMetaUrlPlugin(siteUrl),
      aiProxyDevPlugin(adminServerEnv),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        // 改为在 src/main.tsx 中按平台条件注册：Web 端保留完整 PWA，Capacitor 原生 App 端禁止 SW 拦截本地静态包，避免覆盖升级 APK 后命中旧缓存
        injectRegister: false,
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        workbox: {
          // 仅预缓存主站应用壳层，排除后台入口/图表块、词书与分享封面图
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          globIgnores: [
            'og-cover.png',
            'admin.html',
            '**/admin-*.js',
            '**/admin-*.css',
            'ota/**',
            'ota-meta.json',
          ],
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          navigateFallbackDenylist: [/^\/api\//, /^\/admin(?:\/|$)/, /^\/ota(?:\/|$)/],
          // 配合手动注册策略（injectRegister: false），确保新版本 SW 立即接管而非永久停留在 waiting
          skipWaiting: true,
          clientsClaim: true,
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
          id: '/',
          start_url: '/',
          scope: '/',
          lang: 'zh-CN',
          name: '艾宾浩斯背单词',
          short_name: '艾宾浩斯',
          description: '基于艾宾浩斯遗忘曲线与会话内巩固的跨端背单词应用',
          theme_color: '#f6f7f9',
          background_color: '#f6f7f9',
          display: 'standalone',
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
              src: '/icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any',
            },
          ],
        },
      }),
    ],
  };
});
