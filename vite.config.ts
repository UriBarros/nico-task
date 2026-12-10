import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = `http://127.0.0.1:${process.env.PORT || '4190'}`;

// O servidor só aceita POST/PATCH/DELETE cuja origem seja o próprio endereço dele (trava contra
// CSRF em server/auth.mjs). Em desenvolvimento a página está no Vite (5176) e a API no 4190;
// o proxy troca a origem pela da API, mas só quando ela é a do próprio Vite.
const proxyDaApi = {
  target: apiTarget,
  changeOrigin: true,
  configure: (proxy: any) => {
    proxy.on('proxyReq', (proxyReq: any, req: any) => {
      const origem = req.headers.origin;
      const host = req.headers.host;
      if (origem && host && (origem === `http://${host}` || origem === `https://${host}`)) {
        proxyReq.setHeader('origin', apiTarget);
      }
    });
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5176,
    proxy: { '/api': proxyDaApi },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
