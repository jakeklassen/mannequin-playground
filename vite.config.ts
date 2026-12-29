import { defineConfig } from 'vite-plus'
import react from '@vitejs/plugin-react'
export default defineConfig({
  // Serve the same build at localhost or under a GitHub Pages project path.
  base: './',
  plugins: [react()],
  fmt: { semi: false, singleQuote: true },
  lint: {},
})
