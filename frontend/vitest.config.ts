import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  // CHANGELOG.md, one folder up, is part of the What's new page (vite.config.ts allows it for the dev server)
  server: { fs: { allow: ['..'] } },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/testSetup.ts'],
    env: { LANG: 'pl_PL.UTF-8', TZ: 'Europe/Warsaw' },
    // the page tests render whole pages: a few seconds each while every file runs at once, never 15
    testTimeout: 15_000,
    // Motion is hundreds of small modules: bundled once for the tests, so each test file loads it quickly
    deps: { optimizer: { client: { enabled: true, include: ['motion', 'motion/react', 'framer-motion', 'motion-dom', 'motion-utils'] } } },
  },
})
