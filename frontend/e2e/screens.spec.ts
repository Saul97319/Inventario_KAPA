import { expect, test } from '@playwright/test'
import { ADMIN } from './env'
import { accessible, login, noOverflow, SHOTS } from './helpers'

const SCREENS = ['/', '/inventario', '/escanear', '/movimientos', '/movimientos/entrada', '/movimientos/salida', '/movimientos/ajuste', '/reportes', '/bitacora', '/usuarios', '/modelos', '/ubicaciones', '/perfil']
for (const width of [360, 390, 768, 1024, 1440]) {
  test(`sin desbordes a ${width} px (CA-040)`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 700 ? 800 : 900 })
    await login(page, ADMIN)
    for (const path of SCREENS) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page.getByRole('status', { name: 'Cargando' })).toHaveCount(0)
      await noOverflow(page)
      if (width === 390 || width === 1440) {
        await accessible(page)
        if (['/', '/inventario', '/bitacora', '/movimientos'].includes(path)) {
          await page.screenshot({ path: `${SHOTS}/${width === 390 ? 'movil' : 'escritorio'}-${path.slice(1) || 'inicio'}.png` })
        }
      }
    }
  })
}
