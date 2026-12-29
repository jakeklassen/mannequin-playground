import { defineConfig } from 'vite-plus'
import react from '@vitejs/plugin-react'
export default defineConfig({
  // Serve the same build at localhost or under a GitHub Pages project path.
  base: './',
  // Pages builds run on GitHub Actions. Embed the revision in the bundle so
  // even an older cached tab identifies the code it actually loaded.
  define: {
    'import.meta.env.VITE_BUILD_ID': JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) || 'local'),
  },
  plugins: [react()],
  fmt: { semi: false, singleQuote: true },
  lint: {},
})
