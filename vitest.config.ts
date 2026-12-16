import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

const testFiles = '**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: [`src/${testFiles}`, `plugins/${testFiles}`, `scripts/${testFiles}`],
  },
  resolve: {
    alias: {
      '@': '/src',
    },
  },
})
