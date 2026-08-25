import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// The host fetches one HTML document, so everything must be inlined.
export default defineConfig({
  plugins: [viteSingleFile()],
  build: { outDir: 'dist', assetsInlineLimit: 1e9, cssCodeSplit: false, rollupOptions: { input: 'mcp-app.html' } },
})
