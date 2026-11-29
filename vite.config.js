import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The Python ADAS service (adas-dashboard/app.py) listens on :5000.
// Proxying it under /adas-api keeps the browser on a single origin, so fetch,
// POST, SSE and the MJPEG video feed all work without CORS headers. The prefix
// is intentionally separate from the /adas page route.
const adasProxy = {
  '/adas-api': {
    target: 'http://127.0.0.1:5000',
    changeOrigin: true,
    ws: false,
    rewrite: (path) => path.replace(/^\/adas-api/, ''),
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: adasProxy },
  preview: { proxy: adasProxy },
})
