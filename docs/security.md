# Seguridad

| Riesgo | Control | Verificación |
|---|---|---|
| Suplantar al responsable | El actor sale del token validado; campos ajenos rechazados | CA-028 |
| Elevar privilegios | Permiso por endpoint, rol en `profiles`, nunca en metadatos | Matriz de roles automatizada |
| Token falsificado | Validación remota o JWKS (solo ES256/RS256) | `test_supabase_live.py` |
| Quedarse sin administradores | Bloqueo de filas y comprobación transaccional | CA-005, también simultáneo |
| Acceso directo por la Data API | Esquema privado sin permisos para `anon`/`authenticated` | CA-047 por SQL y por HTTP |
| Alterar bitácora o historial | El rol de la API no tiene UPDATE, DELETE ni TRUNCATE | CA-034 |
| Inyección SQL | Consultas parametrizadas, comodines LIKE escapados | Pruebas de búsqueda |
| XSS | React escapa el texto; CSP sin scripts en línea; no se usa HTML crudo | E2E contra contenedores |
| Imágenes maliciosas | Se decodifican y recodifican a WebP (sin EXIF ni GPS); SVG rechazado; bucket privado | CA-035 |
| Fórmulas en CSV | Prefijo `'` en celdas peligrosas | CA-036 |
| Redirección abierta | Solo rutas internas tras iniciar sesión | Prueba unitaria |
| Fuga en registros | Se registra la plantilla de ruta, sin URL, cuerpos, tokens ni mensajes de excepción | Revisión (CA-048) |
| Abuso | Límites por usuario e IP, por tamaño de cuerpo, lote y exportación | 413, 422, 429 |

## Límites conocidos

- La sesión del SDK de Supabase vive en `localStorage`: un XSS podría leerla. Se mitiga con CSP estricta. En equipos compartidos hay que cerrar sesión.
- Con validación remota, una sesión revocada puede seguir aceptándose hasta 30 s. La desactivación de una cuenta sí es inmediata.
- El dueño del esquema en PostgreSQL puede alterar la bitácora. Quién tiene esa credencial es una decisión de operación.
- Los intentos fallidos de inicio de sesión solo están en los logs de Supabase Auth.
- `style-src` admite estilos en línea porque los diálogos accesibles los inyectan.
- El límite de solicitudes es por proceso y se reinicia con él.
