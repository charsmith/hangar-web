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
    // Unit tests share process-wide env/module mocks and filesystem fixtures.
    // Running files concurrently makes otherwise isolated suites order-sensitive;
    // keep deterministic single-file execution in CI and local default runs.
    fileParallelism: false,
    setupFiles: ['./vitest.polyfills.ts', './tests/setup.ts'],
    include: ['tests/unit/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['tests/e2e/**', 'node_modules/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      thresholds: { branches: 90, lines: 90, functions: 90, statements: 90 },
      // Keep the enforced gate focused on behavior-heavy modules while explicitly
      // measuring every runtime implementation module introduced by this task.
      include: [
        'src/lib/data/{runs,charters,cleanup}.ts',
        'src/lib/utils/timeScale.ts',
        'src/lib/utils/etaCalc.ts',
        'src/lib/utils/retryChains.ts',
        'src/lib/utils/interpolatedProgress.ts',
        'src/components/runs/ChainSteps.tsx',
        'src/components/runs/ComsTimeline.tsx',
        'src/components/runs/MessageModal.tsx',
        'src/components/runs/TaskProgress.tsx',
        'src/components/runs/RunProgressBar.tsx',
        'src/components/runs/RunsPageContent.tsx',
        'src/components/runs/RecentRunsTable.tsx',
        'src/components/charters/DeleteCharterDialog.tsx',
        'src/components/ui/OutcomeBadge.tsx',
        'src/lib/data/sessions.ts',
        'src/components/runs/ChatMessage.tsx',
        'src/components/runs/AgentChatView.tsx',
        'src/components/runs/AgentChatTabs.tsx',
        'src/lib/data/models.ts',
        'src/lib/utils/normalizeModel.ts',
        'src/lib/api.ts',
        'src/lib/runtime/charterBuilder.ts',
        'src/lib/types/runtime.ts',
        'src/components/runtime/CharterBuilderLaunch.tsx',
        'src/components/runtime/CharterBuilderLaunchGate.tsx',
        'src/app/api/v0/runtime/charter-builder/**/route.ts',
        'src/app/api/v0/runs/[charter]/[run_id]/route.ts',
      ],
    },
  },
  resolve: { alias: { '@': path.resolve(__dirname, './src'), 'server-only': path.resolve(__dirname, './src/lib/runtime/serverOnlyTestStub.ts') } },
})
