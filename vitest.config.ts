import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Balance tests replay whole levels over several seeds: seconds of CPU time each, more on a busy machine.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30_000 },
});
