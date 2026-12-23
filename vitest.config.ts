import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/**/*.test.ts', 'packages/**/*.test.ts'],
    coverage: {
      include: ['apps/api/src/modules/crypto/*.ts', 'apps/api/src/modules/projects/authorize.ts', 'packages/shared/src/rules.ts'],
      thresholds: { branches: 100 },
    },
    // Las contraseñas son caras de calcular a propósito, y las máquinas de CI son lentas.
    testTimeout: 30_000,
    globalSetup: 'apps/api/test/global-setup.ts',
  },
});
