import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: { NODE_ENV: 'test' },
    coverage: { include: ['src/**'], reporter: ['text', 'html'] },
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['tests/unit/**/*.test.js'] },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.js'],
          globalSetup: ['tests/integration/globalSetup.js'],
          setupFiles: ['tests/integration/setup.js'],
          // Payments go to the in-process mock Paystack (tests/mocks/paystack.js).
          env: {
            NODE_ENV: 'test',
            PAYSTACK_BASE_URL: 'http://127.0.0.1:4198',
            PAYSTACK_SECRET_KEY: 'sk_test_mock',
            // VTpass goes to the in-process mock (tests/mocks/vtpass.js), never the real API.
            VTPASS_BASE_URL: 'http://127.0.0.1:4197/api/',
            VTPASS_API_KEY: 'vt_api_mock_key_0001',
            VTPASS_PUBLIC_KEY: 'PK_mock_public_0002',
            VTPASS_SECRET_KEY: 'SK_mock_secret_0003',
            VTPASS_TIMEOUT_MS: '1500',
          },
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
