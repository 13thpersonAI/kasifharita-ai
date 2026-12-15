import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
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
});
