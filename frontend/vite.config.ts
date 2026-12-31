import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import appearance from './vite-theme-plugin.ts'
import libraries from './vite-libraries-plugin.ts'

// Builds straight into the Python package so `uv run ziying` serves it.
export default defineConfig({
  plugins: [react(), appearance(), libraries()],
  worker: { plugins: () => [libraries(true)] },
  build: {
    outDir: '../src/ziying/static',
    emptyOutDir: true,
    // the libraries (React, Hanzi Writer, …) in their own file, so the app's code stays under the size warning; the Scene
    // editor's in another, loaded only where a scene is written
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'editor', test: /node_modules[\\/](@tiptap|prosemirror-|orderedmap|rope-sequence|w3c-keyname)/, priority: 2 },
            { name: 'vendor', test: /node_modules/, priority: 1 },
          ],
        },
      },
    },
  },
  // CHANGELOG.md, one folder up, is part of the What's new page
  server: { fs: { allow: ['..'] }, proxy: { '/api': 'http://127.0.0.1:8714', '/media': 'http://127.0.0.1:8714' } },
})
