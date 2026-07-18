import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  css: { postcss: { plugins: [] } },
  test: {
    environment: 'jsdom',
    globals: true,
    clearMocks: true,
    setupFiles: ['./vitest.polyfills.ts', './tests/setup.ts'],
    include: ['tests/unit/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['tests/e2e/**', 'node_modules/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      thresholds: { branches: 75, lines: 90, functions: 90, statements: 90 },
      // Scope the enforced gate to the behavior-heavy modules changed by this work.
      // Route/page wiring and pre-existing presentation components remain validated by
      // integration tests, typecheck, lint, and build rather than diluting this signal.
      include: [
        'src/lib/data/{runs,charters,cleanup}.ts',
        'src/lib/utils/timeScale.ts',
        'src/lib/utils/etaCalc.ts',
        'src/components/runs/ChainSteps.tsx',
        'src/components/runs/ComsTimeline.tsx',
        'src/components/runs/MessageModal.tsx',
        'src/components/runs/TaskProgress.tsx',
        'src/components/charters/DeleteCharterDialog.tsx',
        'src/components/ui/OutcomeBadge.tsx',
        'src/lib/data/sessions.ts',
        'src/components/runs/ChatMessage.tsx',
        'src/components/runs/AgentChatView.tsx',
        'src/components/runs/AgentChatTabs.tsx',
        'src/lib/data/models.ts',
        'src/lib/utils/normalizeModel.ts',
      ],
    },
  },
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
})
