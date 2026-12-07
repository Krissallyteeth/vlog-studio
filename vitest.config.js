import { defineConfig } from 'vitest/config';

// Kept separate from vite.config.js so tests don't load the PWA / Tailwind plugins.
export default defineConfig({
  define: { __APP_VERSION__: '"test"', __APP_BUILD__: '{"id":"test","built":"2026-01-01T00:00:00.000Z","version":"0.0.0"}' },
  test: {
    include: ['tests/**/*.test.js'],
    environment: 'node',
    setupFiles: ['tests/setup.js'],
  },
});
