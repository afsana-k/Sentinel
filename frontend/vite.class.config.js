import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The finished website for the class demo (built by class_demo.py, served by the backend).
export default defineConfig({
  plugins: [react()],
  define: { 'import.meta.env.VITE_CLASS_DEMO': '"1"', 'import.meta.env.VITE_API_URL': '"/api"' },
  build: { outDir: '../class-demo/site', emptyOutDir: true, copyPublicDir: false, sourcemap: false },
});
