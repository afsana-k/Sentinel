import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    // Cloudflare tunnel addresses (https://….trycloudflare.com) may open the site
    allowedHosts: ['.trycloudflare.com'],
    // phones and tunnel visitors reach the backend through this same address
    proxy: {
      '/api': { target: 'http://localhost:5000', changeOrigin: false },
    },
  },
});
