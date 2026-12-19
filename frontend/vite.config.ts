import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const nodeEnv = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env;
  const base = nodeEnv?.VITE_BASE_PATH || env.VITE_BASE_PATH || './';

  return {
    base,
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      fs: {
        allow: ['..'],
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('turkey-map-react')) return 'turkey-map-svg';
            if (id.includes('provinces_tr.json')) return 'provinces-data';
            if (id.includes('node_modules')) return 'vendor';
          },
        },
      },
    },
  };
});
