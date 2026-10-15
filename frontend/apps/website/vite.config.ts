import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { previewOrigin, validatePreviewPair } from './dev/preview-proxy';

const pair = validatePreviewPair({ developmentPort: Number(process.env.METAONTOOS_WEBSITE_PORT || 5174), platformOrigin: process.env.METAONTOOS_WEBSITE_PLATFORM_ORIGIN || 'http://127.0.0.1:3101' });

export default defineConfig({
  base: '/website/', plugins: [react()],
  server: { port: pair.developmentPort, proxy: { '/metaontoos-platform': { target: pair.platformOrigin, changeOrigin: true,
    configure(proxy) { proxy.on('proxyReq', (request, incoming) => {
      const origin = previewOrigin(incoming.headers, pair);
      if (origin !== undefined) request.setHeader('origin', origin);
      else request.removeHeader('origin');
    }); } } } },
  build: { target: 'es2022', sourcemap: false }
});
