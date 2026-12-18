import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// Base path only in production mode (build + preview), so local dev stays
// at http://localhost:5173/. Keyed on mode, not command, because
// `vite preview` runs with command 'serve' — a command check would leave
// preview serving assets under '/' while the built HTML asks for /gameya/.
export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? '/gameya/' : '/',
  plugins: [react()],
}))
