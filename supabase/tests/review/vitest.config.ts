import { defineConfig } from 'vitest/config';

// Configuración aparte para las pruebas de revisión (no altera vitest.config.ts del paquete).
// Uso: cd supabase/tests && npx vitest run --config review/vitest.config.ts
export default defineConfig({
  test: {
    root: import.meta.dirname + '/..',
    include: ['review/**/*.review.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    maxWorkers: 2,
  },
});
