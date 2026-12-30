import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
const target = process.env.API_URL ?? 'http://localhost:4000';
const proxy = { '/api': target, '/socket.io': { target, ws: true } };
export default defineConfig({ plugins: [react()], server: { port: 5173, strictPort: true, proxy }, preview: { port: 5173, strictPort: true, proxy } });
