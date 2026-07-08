import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  css: { postcss: { plugins: [] } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/unit/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['tests/e2e/**', 'node_modules/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      thresholds: { branches: 75, lines: 90, functions: 90, statements: 90 },
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/app/**',
        'src/**/*.d.ts',
        'src/lib/types/**',
        'src/components/ui/**',
        'src/components/nav/**',
      ],
    },
  },
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
})
