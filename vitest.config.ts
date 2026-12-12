import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  test: {
    globals: true,
    exclude: ['tests/e2e/**', '**/*.spec.ts'],
    include: ['tests/unit/**/*.test.ts'],
    testTimeout: 30_000,
    // The certificate renderer needs real fonts. They are committed under
    // tests/fixtures/fonts, so point the renderer at them instead of letting it
    // auto-detect whatever the developer machine happens to have (which made it
    // skip the render assertions entirely).
    env: {
      CERTIFICATE_FONT_DIR: path.resolve(import.meta.dirname, './tests/fixtures/fonts'),
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
})
