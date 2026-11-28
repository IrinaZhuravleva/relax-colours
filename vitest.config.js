import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // unit tests only; browser tests in e2e/ are run by Playwright
    include: ['src/**/*.test.js'],
    environment: 'node',
  },
});
