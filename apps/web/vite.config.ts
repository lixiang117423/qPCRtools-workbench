import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

/** 本地开发期零 CORS AI 代理（仅在 Vite dev server 生效，不进入生产打包） */
function aiDevProxyPlugin(): Plugin {
  return {
    name: 'qpcrtools-ai-dev-proxy',
    configureServer(server) {
      server.middlewares.use('/__ai_proxy', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Method Not Allowed' }));
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        req.on('end', async () => {
          try {
            const raw = Buffer.concat(chunks).toString('utf8');
            const payload = JSON.parse(raw) as {
              url?: string;
              method?: 'GET' | 'POST';
              headers?: Record<string, string>;
              body?: string;
              timeoutMs?: number;
            };
            const targetUrl = String(payload.url ?? '').trim();
            if (!/^https?:\/\//i.test(targetUrl)) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Only http/https URLs are supported.' }));
              return;
            }
            const timeoutMs = Math.max(1000, Math.min(120_000, Number(payload.timeoutMs ?? 60_000)));
            const upstream = await fetch(targetUrl, {
              method: payload.method === 'POST' ? 'POST' : 'GET',
              headers: payload.headers ?? {},
              body: payload.method === 'POST' ? payload.body : undefined,
              signal: AbortSignal.timeout(timeoutMs),
            });
            const bodyText = await upstream.text();
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                status: upstream.status,
                ok: upstream.ok,
                body: bodyText,
              })
            );
          } catch (err) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : String(err),
              })
            );
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), aiDevProxyPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      buffer: 'buffer',
    },
  },
  define: {
    global: 'globalThis',
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});
