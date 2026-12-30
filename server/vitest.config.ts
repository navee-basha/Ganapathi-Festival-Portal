import { defineConfig } from 'vitest/config';
// Every test file gets its own database, so files run side by side without touching each other.
export default defineConfig({ test: { setupFiles: ['test/setup.ts'], maxWorkers: 4, testTimeout: 20000, hookTimeout: 60000, fileParallelism: true } });
