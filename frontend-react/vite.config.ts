import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// backend_v2's dev server. `CRM_BACKEND` points the proxy elsewhere (another port or host)
// without editing this file.
const backend = process.env.CRM_BACKEND ?? 'http://127.0.0.1:8001'

// The paths backend_v2 serves (`backend_v2/config/urls.py`, `config/routing.py`): the API
// under `/api/v1/`, stored files at `/files/` and `/private/files/` (call recordings
// included), and the realtime socket at `/ws/realtime`. The Vue app's dev proxy
// (`frontend/vite.config.js`) also forwards `/login`, `/desk`, `/app` and `/assets`;
// `/login` is a React route here and backend_v2 serves none of the other three.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  server: {
    // Explicitly IPv4: on this machine Vite's default `localhost` bound only to [::1],
    // and Chrome resolves localhost to 127.0.0.1 first, so the page never loaded.
    host: '127.0.0.1',
    port: 5174, // 5173 is the Vue app's; both must be able to run at once
    // Fail rather than drift to 5175 if the port is taken — a silently moved dev server
    // sends the verification script at a stale build.
    strictPort: true,
    proxy: {
      '/api': { target: backend, changeOrigin: true },
      '/files': { target: backend, changeOrigin: true },
      '/private': { target: backend, changeOrigin: true },
      // A raw WebSocket at `/ws/realtime` (Django Channels), not Frappe's `/socket.io`.
      '/ws': { target: backend, ws: true },
    },
  },
})
