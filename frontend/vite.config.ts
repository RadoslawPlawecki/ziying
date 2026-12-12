import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import appearance from './vite-theme-plugin.ts'

// Builds straight into the Python package so `uv run ziying` serves it.
export default defineConfig({
  plugins: [react(), appearance()],
  build: {
    outDir: '../src/ziying/static', emptyOutDir: true,
    // the libraries (React, Hanzi Writer, …) in their own file, so the app's code stays under the size warning
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'vendor', test: /node_modules/ }] } } },
  },
  server: { proxy: { '/api': 'http://127.0.0.1:8714', '/media': 'http://127.0.0.1:8714' } },
})
