import { expect, test, type Page } from '@playwright/test'
import { ADMIN, MAIL, TECH } from './env'
import { accessible, login, noOverflow, SHOTS } from './helpers'

const PART = 'E2ETONER1'
test.describe.configure({ mode: 'serial' })

async function manual(page: Page, value: string) {
  await page.getByRole('button', { name: 'Teclado o lector' }).click()
  const field = page.getByRole('textbox', { name: /^Número de (parte|serie)$/ })
  await field.fill(value)
  await field.press('Enter')
}

test('una ruta protegida lleva al inicio de sesión y vuelve (CA-001)', async ({ page }) => {
  await page.goto('/movimientos')
  await expect(page).toHaveURL(/ingresar\?volver=%2Fmovimientos/)
  await accessible(page)
  await page.getByLabel('Correo').fill(ADMIN.email)
  await page.getByLabel('Contraseña', { exact: true }).fill('incorrecta')
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()
  await expect(page.getByText('El correo o la contraseña no son correctos.')).toBeVisible()
  await page.getByLabel('Contraseña', { exact: true }).fill(ADMIN.password)
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()
  await expect(page.getByRole('heading', { name: 'Movimientos' })).toBeVisible()
})

test('ADMIN crea ambos tipos de consumible e invita a un técnico (CA-003, CA-011, CA-012)', async ({ page }) => {
  await login(page, ADMIN)
  await expect(page.getByText('El inventario está vacío')).toBeVisible()
  await page.goto('/inventario')
  for (const [type, part, name, models] of [
    ['Tóner', PART, 'Tóner ficticio', ['MX632', 'MS632']],
    ['Unidad de imagen', 'E2EDRUM1', 'Unidad de imagen ficticia', ['MX822']],
  ] as const) {
    await page.getByRole('button', { name: 'Nuevo consumible' }).click()
    const form = page.getByRole('dialog')
    await form.getByRole('button', { name: type }).click()
    await form.getByLabel('Número de parte').fill(part)
    await form.getByLabel('Nombre').fill(name)
    for (const m of models) await form.getByRole('button', { name: m }).click()
    await form.getByRole('button', { name: 'Crear referencia' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Crear referencia' }).click()
    await expect(page.getByRole('link', { name, exact: true }).first()).toBeVisible()
  }
  await page.getByRole('link', { name: 'Tóner ficticio' }).first().click()
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC', 'base64')
  await page.getByLabel('Imagen de referencia').setInputFiles({ name: 'caja.png', mimeType: 'image/png', buffer: png })
  await page.getByRole('button', { name: 'Subir imagen' }).last().click()
  const image = page.getByAltText('Empaque de Tóner ficticio')
  await expect(image).toBeVisible()
  expect(await image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)

  await page.goto('/usuarios')
  await page.getByRole('button', { name: 'Invitar usuario' }).click()
  await page.getByLabel('Nombre visible').fill(TECH.name)
  await page.getByLabel('Correo autorizado').fill(TECH.email)
  await page.getByRole('button', { name: 'Enviar invitación' }).click()
  await expect(page.getByText(`Invitación enviada a ${TECH.email}.`).first()).toBeVisible()
})

test('el técnico acepta la invitación y solo ve lo permitido (CA-003, CA-032, CA-049)', async ({ page }) => {
  const list = (await (await fetch(`${MAIL}/api/v1/search?query=to:${TECH.email}`)).json()) as { messages: { ID: string }[] }
  const mail = (await (await fetch(`${MAIL}/api/v1/message/${list.messages[0]!.ID}`)).json()) as { HTML: string }
  const link = /href="([^"]+)"/.exec(mail.HTML)![1]!.replaceAll('&amp;', '&')
  await page.goto(link)
  await page.getByLabel('Nueva contraseña').fill(TECH.password)
  await page.getByLabel('Repite la contraseña').fill(TECH.password)
  await page.getByRole('button', { name: 'Guardar contraseña' }).click()
  await expect(page.getByRole('heading', { name: 'Hola, Teo' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Bitácora' })).toHaveCount(0)
  await page.goto('/bitacora')
  await expect(page.getByText('No tienes permiso para ver esta sección')).toBeVisible()
})

test('entrada con la cámara: P, luego S, de video real (CA-006, CA-007, CA-010, CA-013)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page, TECH)
  await page.goto('/movimientos/entrada')
  await page.getByRole('button', { name: 'Comenzar captura' }).click()
  await page.getByRole('button', { name: /Abrir cámara/ }).click()
  await expect(page.getByText('Ahora captura la serie de esta caja.')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('CABE2E0001')).toBeVisible({ timeout: 15_000 })
  await noOverflow(page)
  await page.screenshot({ path: `${SHOTS}/movil-escaneo.png` })
  await page.getByLabel('Mantener este producto').check()
  await page.getByRole('button', { name: 'Agregar a la lista' }).click()
  // El video sigue mostrando la misma serie: se avisa y no se duplica.
  await expect(page.getByText('ya está en tu lista')).toBeVisible({ timeout: 15_000 })
  for (const serial of ['SABE2E0002', '000E2E0003']) {
    await manual(page, serial)
    await page.getByRole('button', { name: 'Agregar a la lista' }).click()
  }
  await expect(page.getByText('3 unidades', { exact: true })).toBeVisible()
  await expect(page.getByText('SABE2E0002')).toBeVisible() // conserva la S inicial (CA-008)
  await page.getByRole('button', { name: 'Revisar' }).click()
  await page.getByRole('button', { name: 'Registrar 3 unidades' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Registrar entrada' }).click()
  await expect(page.getByText('Guardado en inventario')).toBeVisible()
  await expect(page.getByText('MOV-000001')).toBeVisible()
})

test('la cámara se apaga al salir de la pantalla (CA-038)', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { tracks: MediaStreamTrack[] }
    w.tracks = []
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await original(c)
      w.tracks.push(...s.getTracks())
      return s
    }
  })
  await login(page, TECH)
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Escanear' }).click()
  await page.getByRole('button', { name: /Abrir cámara/ }).click()
  await expect(page.getByRole('button', { name: 'Cerrar cámara' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Inventario' }).click()
  const states = await page.evaluate(() => (window as unknown as { tracks: MediaStreamTrack[] }).tracks.map((t) => t.readyState))
  expect(states.length).toBeGreaterThan(0)
  expect(states.every((s) => s === 'ended')).toBe(true)
})

test('cancelar un borrador no cambia nada; unidad de imagen por el mismo flujo (CA-012, CA-015)', async ({ page }) => {
  await login(page, TECH)
  await page.goto('/movimientos/entrada')
  await page.getByRole('button', { name: 'Comenzar captura' }).click()
  await manual(page, 'NOEXISTE')
  await expect(page.getByText('no está en el catálogo')).toBeVisible()
  await manual(page, 'E2EDRUM1')
  await manual(page, 'DRUM0001')
  await page.getByRole('button', { name: 'Agregar a la lista' }).click()
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Inventario' }).click()
  await expect(page.getByRole('heading', { name: '¿Descartar la captura?' })).toBeVisible()
  await page.getByRole('button', { name: 'Seguir capturando' }).click()
  await page.getByRole('button', { name: 'Revisar' }).click()
  await page.getByRole('button', { name: 'Registrar 1 unidad' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Registrar entrada' }).click()
  await expect(page.getByText('MOV-000002')).toBeVisible()
})

test('salida a un edificio, con la respuesta del servidor perdida (CA-016, CA-041, CA-043)', async ({ page }) => {
  await login(page, TECH)
  await page.goto('/movimientos/salida')
  await page.getByLabel('Destino').selectOption({ label: 'Edificio X1 · Edificio' })
  await page.getByLabel('Motivo').fill('Reposición de prueba')
  await page.getByLabel('Modelo de la impresora').selectOption({ label: 'Lexmark MX632' })
  await page.getByRole('button', { name: 'Comenzar captura' }).click()
  await manual(page, 'DRUM0001')
  await expect(page.getByText('no es compatible con MX632')).toBeVisible()
  await manual(page, 'CABE2E0001')
  await page.getByRole('button', { name: 'Agregar a la lista' }).click()
  await page.getByRole('button', { name: 'Revisar' }).click()
  await expect(page.getByText('3 → 2')).toBeVisible()
  await page.getByRole('button', { name: 'Entregar 1 unidad' }).click()
  // El servidor confirma, pero la respuesta nunca llega al navegador.
  await page.route('**/movements/issues', async (route) => { await route.fetch(); await route.abort() })
  await page.getByRole('button', { name: 'Confirmar entrega' }).click()
  await expect(page.getByText('Guardado en inventario')).toBeVisible()
  await expect(page.getByText('MOV-000003')).toBeVisible()
  await page.goto('/movimientos')
  await expect(page.getByText('MOV-000003')).toBeVisible()
  await expect(page.getByText('MOV-000004')).toHaveCount(0)
})

test('segunda salida rechazada, devolución e historial de la unidad (CA-017, CA-024, CA-031)', async ({ page }) => {
  await login(page, TECH)
  await page.goto('/movimientos/salida')
  await page.getByLabel('Destino').selectOption({ label: 'Edificio X2 · Edificio' })
  await page.getByLabel('Motivo').fill('Otra entrega')
  await page.getByRole('button', { name: 'Comenzar captura' }).click()
  await manual(page, 'CABE2E0001')
  await expect(page.getByText(/está entregada\. Último movimiento: Salida MOV-000003/)).toBeVisible()
  await page.goto('/movimientos/devolucion')
  await page.getByRole('button', { name: /^Aptas/ }).click()
  await page.getByLabel('Motivo').fill('No se utilizó')
  await page.getByRole('button', { name: 'Comenzar captura' }).click()
  await manual(page, 'CABE2E0001')
  await page.getByRole('button', { name: 'Agregar a la lista' }).click()
  await page.getByRole('button', { name: 'Revisar' }).click()
  await page.getByRole('button', { name: 'Registrar devolución de 1 unidad' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Registrar devolución' }).click()
  await expect(page.getByText('MOV-000004')).toBeVisible()
  await page.goto('/inventario?q=CABE2E0001')
  await page.getByRole('link', { name: 'Tóner ficticio' }).first().click()
  await page.getByRole('link', { name: 'CABE2E0001' }).click()
  await expect(page.getByRole('heading', { name: 'Serie CABE2E0001' })).toBeVisible()
  await expect(page.locator('ol > li')).toHaveCount(3)
})

test('sin conexión no finge guardar y conserva el borrador (CA-042)', async ({ page, context }) => {
  await login(page, TECH)
  await page.goto('/movimientos/entrada')
  await page.getByRole('button', { name: 'Comenzar captura' }).click()
  await manual(page, PART)
  await manual(page, 'OFFLINE01')
  await page.getByRole('button', { name: 'Agregar a la lista' }).click()
  await page.getByRole('button', { name: 'Revisar' }).click()
  await page.getByRole('button', { name: 'Registrar 1 unidad' }).click()
  await context.setOffline(true)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Registrar entrada' }).click()
  await expect(page.getByText('Aún no sabemos si se registró')).toBeVisible()
  await context.setOffline(false)
  await page.getByRole('button', { name: 'Comprobar de nuevo' }).click()
  await expect(page.getByText('La operación no aparece registrada')).toBeVisible()
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByText('MOV-000005')).toBeVisible()
})

test('ADMIN revierte y revisa la bitácora (CA-026, CA-033)', async ({ page }) => {
  await login(page, ADMIN)
  await page.goto('/movimientos?q=MOV-000005')
  await page.getByRole('link', { name: /MOV-000005/ }).click()
  await page.getByRole('button', { name: 'Revertir' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByRole('button', { name: 'Revertir movimiento' })).toBeDisabled()
  await dialog.getByLabel('Motivo de la reversión').fill('Captura de prueba')
  await dialog.getByRole('button', { name: 'Revertir movimiento' }).click()
  await expect(page.getByRole('heading', { name: 'MOV-000006' })).toBeVisible()
  await page.goto('/bitacora?q=MOV-000003')
  await page.getByRole('button', { name: /Salida registrada/ }).click()
  await expect(page.getByRole('dialog').getByText('Teo Técnico')).toBeVisible()
  await expect(page.getByRole('dialog').getByText('CABE2E0001')).toBeVisible()
  await page.keyboard.press('Escape')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar CSV' }).click()
  expect((await download).suggestedFilename()).toMatch(/^bitacora-.*\.csv$/)
})

test('si la API falla se muestra un error, nunca ceros (CA-045)', async ({ page }) => {
  await login(page, ADMIN)
  await page.route('**/reports/dashboard*', (r) => r.fulfill({ status: 500, json: { code: 'INTERNAL_ERROR', message: 'Ocurrió un error interno.' } }))
  await page.reload()
  await expect(page.getByText('No se pudo completar')).toBeVisible()
  await expect(page.getByText('Tóner disponible')).toHaveCount(0)
})

test('cerrar sesión protege las rutas (CA-044)', async ({ page }) => {
  await login(page, TECH)
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page).toHaveURL(/ingresar/)
  await page.goto('/inventario')
  await expect(page).toHaveURL(/ingresar/)
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('auth-token')))).toEqual([])
})

test('recuperar la contraseña con el enlace del correo', async ({ page }) => {
  await page.goto('/recuperar')
  await page.getByLabel('Correo').fill(TECH.email)
  await page.getByRole('button', { name: 'Enviar enlace' }).click()
  await expect(page.getByText('Si la cuenta existe, recibirás un enlace')).toBeVisible()
  const list = (await (await fetch(`${MAIL}/api/v1/search?query=to:${TECH.email}`)).json()) as { messages: { ID: string }[] }
  expect(list.messages).toHaveLength(2) // invitación y recuperación; la más reciente va primero
  const mail = (await (await fetch(`${MAIL}/api/v1/message/${list.messages[0]!.ID}`)).json()) as { HTML: string }
  await page.goto(/href="([^"]+)"/.exec(mail.HTML)![1]!.replaceAll('&amp;', '&'))
  const password = `${TECH.password}-nueva`
  await page.getByLabel('Nueva contraseña').fill(password)
  await page.getByLabel('Repite la contraseña').fill('distinta-de-la-otra')
  await page.getByRole('button', { name: 'Guardar contraseña' }).click()
  await expect(page.getByText('Las contraseñas no coinciden.')).toBeVisible()
  await page.getByLabel('Repite la contraseña').fill(password)
  await page.getByRole('button', { name: 'Guardar contraseña' }).click()
  await expect(page.getByRole('heading', { name: 'Hola, Teo' })).toBeVisible()
  await page.evaluate(() => localStorage.clear())
  await login(page, { ...TECH, password })
})
