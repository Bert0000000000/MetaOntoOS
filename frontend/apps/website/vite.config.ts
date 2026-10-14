import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { previewOrigin } from './dev/preview-proxy';

export default defineConfig({
  base: '/website/', plugins: [react()],
  server: { proxy: { '/metaontoos-platform': { target: 'http://127.0.0.1:3101', changeOrigin: true,
    configure(proxy) { proxy.on('proxyReq', (request, incoming) => {
      const origin = previewOrigin(incoming.headers);
      if (origin !== undefined) request.setHeader('origin', origin);
      else request.removeHeader('origin');
    }); } } } },
  build: { target: 'es2022', sourcemap: false }
});
