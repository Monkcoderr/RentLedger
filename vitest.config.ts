import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      const migrations = await readD1Migrations(
        path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations'),
      )
      return {
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            SESSION_SECRET: 'flatledger-test-secret-at-least-32-bytes-long',
            TEST_MIGRATIONS: migrations,
          },
        },
      }
    }),
  ],
  test: {
    fileParallelism: false,
    setupFiles: ['./test/apply-migrations.ts'],
  },
})
