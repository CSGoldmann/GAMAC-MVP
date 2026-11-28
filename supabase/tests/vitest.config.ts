import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // test/: suite base; review/: pruebas de regresión de la revisión adversarial (permanentes).
    include: ['test/**/*.test.ts', 'review/**/*.review.test.ts', 'apps/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    // Cada archivo crea su propia instancia PGlite; se limitan los workers para no saturar memoria.
    maxWorkers: 4,
  },
});
