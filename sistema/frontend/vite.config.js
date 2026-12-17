import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: ['.', '../api/src/lib/terreno.mjs', '../api/src/lib/negocio.mjs'] }, port: 5271, proxy: { '/api': 'http://localhost:8090', '/uploads': 'http://localhost:8090', '/apresentacao': 'http://localhost:8090', '^/inteligencia/[0-9]+': 'http://localhost:8090', '^/proposta/[0-9]+': 'http://localhost:8090' } },
});
