# Plan de pruebas y resultados

Última ejecución: 2026-12-21, en Windows 11 con Supabase local (Docker). **No se ha probado nada contra un proyecto Supabase remoto ni con teléfonos o cajas reales.**

## Resumen

| Conjunto | Resultado |
|---|---|
| Backend: unitarias e integración con PostgreSQL, Auth y Storage locales | 96 correctas |
| Frontend: unitarias | 49 correctas |
| E2E de flujo, en Chrome | 13 correctas |
| E2E de pantallas: 360, 390, 768, 1024 y 1440 px | 5 correctas |
| E2E contra contenedores con HTTPS y CSP | 1 correcta |
| Ruff, mypy, TypeScript y ESLint | Sin errores |
| `npm audit --omit=dev` | 0 vulnerabilidades |
| `pip-audit` | Solo señaló `pip` 24.3.1, herramienta de instalación; se actualizó en el entorno local |

Los comandos están en el [README](../README.md#pruebas).

## Criterios de aceptación

Abreviaturas: **Acc** `test_access.py`, **Inv** `test_inventory.py`, **Uni** `test_unit.py`, **Sup** `test_supabase_live.py` (backend); **Esc** `BarcodeScanner.test.tsx`, **Env** `useSubmit.test.tsx` (frontend); **E2E** `flow.spec.ts`, **Pant** `screens.spec.ts`.

| ID | Criterio | Evidencia | Estado |
|---|---|---|---|
| CA-001 | Ruta o API sin sesión | Acc, E2E | Cumple |
| CA-002 | Técnico intenta cambiar un rol | Acc | Cumple |
| CA-003 | Invitación e inicio de sesión | Acc, Sup, E2E (correo local) | Cumple en local |
| CA-004 | Perfil desactivado con token vigente | Acc | Cumple |
| CA-005 | Último administrador protegido | Acc | Cumple |
| CA-006 | `P66S4X00` se lee como parte | Uni, E2E | Cumple |
| CA-007 | `S` + serie se lee como serie | Uni, E2E | Cumple |
| CA-008 | Serie manual que empieza por S | Uni, E2E | Cumple |
| CA-009 | Código inválido, vacío o P en salida | Uni, Esc | Cumple |
| CA-010 | Ráfaga del mismo código | Esc, E2E | Cumple |
| CA-011 | Tóner con dos compatibilidades | Inv, E2E | Cumple |
| CA-012 | Unidad de imagen por el mismo flujo | Inv, E2E | Cumple |
| CA-013 | Entrada de 3 unidades | Inv, E2E | Cumple |
| CA-014 | Serie existente o repetida en el lote | Inv | Cumple |
| CA-015 | Cancelar un borrador | E2E | Cumple |
| CA-016 | Salida a un edificio | Inv, E2E | Cumple |
| CA-017 | Salida de serie desconocida o no disponible | Inv, E2E | Cumple |
| CA-018 | Dos salidas simultáneas de la misma unidad | Inv | Cumple |
| CA-019 | Dos altas simultáneas de la misma serie | Inv | Cumple |
| CA-020 | Lote con una unidad ya no disponible | Inv | Cumple |
| CA-021 | Misma clave y mismo contenido | Inv | Cumple |
| CA-022 | Misma clave y distinto contenido | Inv | Cumple |
| CA-023 | Falla la escritura de auditoría | Inv | Cumple |
| CA-024 | Devolución apta | Inv, E2E | Cumple |
| CA-025 | Devolución dañada | Inv | Cumple |
| CA-026 | Reversión con motivo | Inv, E2E | Cumple |
| CA-027 | Reversión tras un movimiento posterior | Inv | Cumple |
| CA-028 | `actor_id` ajeno | Inv | Cumple |
| CA-029 | Sin doble conteo por compatibilidad | Inv | Cumple |
| CA-030 | Aviso de mínimo y de agotado | Acc, Uni | Cumple |
| CA-031 | Historial de una serie | Inv, E2E | Cumple |
| CA-032 | Técnico sin acceso a la bitácora | Acc, E2E | Cumple |
| CA-033 | Filtros, paginación y exportación de la bitácora | Acc, E2E | Cumple |
| CA-034 | Bitácora inalterable para el rol de la API | Acc | Cumple |
| CA-035 | Imagen inválida o URL no autorizada | Acc, Sup | Cumple |
| CA-036 | Fórmulas en CSV | Acc, Uni | Cumple |
| CA-037 | Cámara denegada o ausente | Esc | Cumple |
| CA-038 | Cámara liberada al salir | Esc, E2E | Cumple |
| **CA-039** | **Cámara en Android real por HTTPS** | Solo se probó con video simulado | **PENDIENTE** |
| CA-040 | Móvil 360/390 y escritorio 1440 | Pant (axe WCAG AA a 390 y 1440) | Cumple |
| CA-041 | Respuesta perdida tras guardar | Inv, Env, E2E | Cumple |
| CA-042 | Sin conexión antes de confirmar | Env, E2E | Cumple |
| CA-043 | Modelo incompatible en la salida | Inv, E2E | Cumple |
| CA-044 | Cerrar sesión | E2E | Cumple |
| CA-045 | Base vacía frente a API caída | Acc, E2E | Cumple |
| CA-046 | Bitácora con antes y después | Acc | Cumple |
| CA-047 | Data API sin acceso al esquema privado | Acc, Sup | Cumple en local |
| CA-048 | Sin secretos en build, logs ni repositorio | Revisión manual, abajo | Cumple |
| CA-049 | Permisos coherentes entre pantallas y API | Acc, E2E | Cumple |
| CA-050 | Migraciones desde una base vacía | Acc | Cumple |

## Comprobaciones manuales

- **Secretos (CA-048).** Se buscó la clave secreta local en el JavaScript servido por el contenedor y en el índice de Git: 0 coincidencias. En 46 líneas de log de la API no aparecieron tokens, claves ni series. El texto `sb_secret_` sí aparece en el build: es una comprobación de prefijo de `supabase-js`, no una clave.
- **Respaldo.** Se siguió el procedimiento de [deployment.md](deployment.md#5-respaldo-y-recuperación) con la base de prueba local. Coincidieron el número de filas de cinco tablas y los permisos, y el rol de la API siguió sin poder alterar bitácora ni movimientos. No cubre Auth, Storage ni un proyecto remoto.

## Rendimiento

10 000 unidades, 100 000 detalles de movimiento y 100 000 eventos de auditoría, todos ficticios, con 10 consultas simultáneas. El p95 de todas las consultas medidas quedó por debajo de 1 s:

| Consulta | p95 |
|---|---|
| Inicio | 583 ms |
| Búsqueda de movimientos | 690 ms |
| Búsqueda en la bitácora | 961 ms |

La medición es dentro del proceso: **no incluye la red ni la validación remota del token**. La búsqueda en la bitácora queda cerca del límite y debe volver a medirse en el servidor real.

## Pendientes y cómo completarlos

| Pendiente | Qué hacer |
|---|---|
| CA-039, y Safari en iOS | Desplegar con HTTPS, abrir **Escanear** en el teléfono y leer P y S de una caja de tóner y otra de unidad de imagen, con la luz del almacén. Anotar teléfono, navegador, distancia y resultado. No publicar fotos con series reales. |
| Supabase remoto | Seguir [deployment.md](deployment.md) y repetir inicio de sesión, invitación, recuperación, imágenes y CA-047. |
| Correo real | Configurar SMTP y comprobar que llegan la invitación y la recuperación. |
| Integración continua | El flujo de GitHub Actions está escrito, pero nunca se ha ejecutado. |
| Restauración completa | Restaurar un respaldo del proyecto remoto en otro aislado, incluidas las cuentas e imágenes. |
