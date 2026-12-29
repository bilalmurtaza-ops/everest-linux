import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@everest-linux/protocol': path.resolve(__dirname, 'packages/protocol/src/index.ts'),
      '@everest-linux/hid': path.resolve(__dirname, 'packages/hid/src/index.ts'),
      '@everest-linux/daemon': path.resolve(__dirname, 'packages/daemon/src/index.ts'),
      '@everest-linux/cli': path.resolve(__dirname, 'packages/cli/src/index.ts'),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.{ts,tsx}'],
    globals: false,
    environment: 'node',
    testTimeout: 15000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['packages/*/src/**/*.{ts,tsx}'],
      exclude: ['**/index.ts', '**/bin.ts', 'packages/ui/src/main.tsx'],
    },
  },
});
