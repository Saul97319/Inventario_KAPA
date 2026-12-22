import { defineConfig } from '@playwright/test'
import { API_ENV, BACKEND, PYTHON, VIDEO } from './e2e/env'
import { writeVideo } from './e2e/video'

const PART = 'E2ETONER1'
writeVideo(VIDEO, [`P${PART}`, 'SCABE2E0001'])

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/setup.ts',
  workers: 3,
  // Las pantallas se revisan en paralelo, con los datos que deja el flujo.
  projects: [
    { name: 'flujo', testMatch: 'flow.spec.ts' },
    { name: 'pantallas', testMatch: 'screens.spec.ts', dependencies: ['flujo'], fullyParallel: true },
    // Contra los contenedores: E2E_BASE_URL=https://localhost:8443 npx playwright test
    ...(process.env.E2E_BASE_URL
      ? [{ name: 'despliegue', testMatch: 'deploy.spec.ts', dependencies: ['flujo'], use: { baseURL: process.env.E2E_BASE_URL, ignoreHTTPSErrors: true } }]
      : []),
  ],
  timeout: 40_000,
  expect: { timeout: 8_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    channel: 'chrome',
    locale: 'es-MX',
    screenshot: 'only-on-failure',
    permissions: ['camera'],
    launchOptions: {
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${VIDEO}`],
    },
  },
  webServer: [
    {
      command: `"${PYTHON}" -m uvicorn --factory app.main:create_app --port 8020`,
      cwd: BACKEND,
      env: API_ENV,
      url: 'http://127.0.0.1:8020/healthz',
    },
    { command: 'npx vite preview', env: { API_PROXY: 'http://127.0.0.1:8020' }, url: 'http://localhost:4173' },
  ],
})
