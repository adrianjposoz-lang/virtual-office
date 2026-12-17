import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
import { TEST_KEYS } from './worker/test/keys.js';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'shared', include: ['test/**/*.test.js', 'src/**/*.test.js'], environment: 'node' } },
      {
        plugins: [cloudflareTest({ wrangler: { configPath: './worker/wrangler.toml' }, miniflare: { bindings: { KEYS: JSON.stringify(TEST_KEYS) } } })],
        test: { name: 'worker', include: ['worker/test/**/*.test.js'] },
      },
      { test: { name: 'presence', include: ['worker/presence/**/*.test.js'], environment: 'node' } },
    ],
  },
});
