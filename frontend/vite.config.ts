import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const target = loadEnv(mode, '.', 'DJANGO_PROXY_TARGET').DJANGO_PROXY_TARGET ?? 'http://127.0.0.1:8000'
  const django = { target, changeOrigin: false }
  const proxy = { '/api': django, '/media': django }
  return { plugins: [react()], server: { port: 5173, proxy }, preview: { proxy } }
})

