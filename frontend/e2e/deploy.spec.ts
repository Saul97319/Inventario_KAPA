import { expect, test } from '@playwright/test'
import { ADMIN } from './env'
import { login } from './helpers'

test('contenedores con HTTPS: CSP, imagen firmada y cámara', async ({ page }) => {
  const problems: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()) })
  page.on('pageerror', (e) => problems.push(e.message))
  await login(page, ADMIN)
  await expect(page.locator('.recharts-bar').first()).toBeVisible()
  await page.goto('/inventario')
  const image = page.getByAltText('Empaque de Tóner ficticio').first()
  await expect(image).toBeVisible()
  expect(await image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  await page.goto('/escanear')
  expect(await page.evaluate(() => window.isSecureContext)).toBe(true)
  await page.getByRole('button', { name: /Abrir cámara/ }).click()
  await expect(page.getByText(/unidades en almacén|Ver historial de la unidad/).first()).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Siguiente código' }).click()
  await expect(page.getByRole('button', { name: 'Cerrar cámara' })).toBeVisible()
  expect(problems).toEqual([])
})
