import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/vacancy-events/vacancy-consumer.integration.spec.ts'],
  },
});
