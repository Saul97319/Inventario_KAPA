# Estado del proyecto

Leer primero al retomar el trabajo. Especificación: [specification.md](specification.md). Actualizado: 2026-12-21.

| Fase | Estado |
|---|---|
| 0 Diseño | Completa |
| 1 Bases técnicas | Completa en local; falta el proyecto Supabase remoto |
| 2 Catálogos y perfiles | Completa |
| 3 Motor de inventario | Completa |
| 4 Escáner | Completa con video simulado; **falta la prueba con teléfono y cajas reales (CA-039)** |
| 5 Visualización y reportes | Completa |
| 6 Endurecimiento | Completa en local |
| 7 Documentación y piloto | Documentación completa; el piloto no ha comenzado |

**No está listo para producción.** Resultados y pendientes de prueba: [test-plan.md](test-plan.md). Lista del piloto: [deployment.md](deployment.md#6-lista-para-el-piloto).

## Valores supuestos que alguien debe confirmar

| Valor | Supuesto actual |
|---|---|
| Nombre y logotipo | "Inventario TI", provisional |
| Edificios | XA, XB, XC, XD, X1, X2, X3, X4 y X6; solo se cargan con `--with-buildings` |
| Almacén | Uno: `ALM-PRINCIPAL` |
| Modelos | MX632, MS632 y MX822 |
| Números de parte | Solo 66S4X00 (tóner, MX632/MS632), sin existencias; se carga con `--with-reference`. Ninguna unidad de imagen |
| Roles | ADMIN, TECHNICIAN y VIEWER; falta decidir quién tiene cada uno |
| Quien recibe | No se registra; solo el destino y quien entrega |
| Recuperación | Propuesta: RPO 24 h, RTO 8 h |
| Retención de la bitácora | Sin definir; no se borra nada |

## Siguientes pasos

1. Obtener la autorización para alojar datos en Supabase.
2. Crear el proyecto remoto de pruebas y desplegar con HTTPS.
3. Completar CA-039 con ambos tipos de caja.
4. Recorrer la lista del piloto.

El inventario de impresoras físicas está fuera de alcance; su extensión se describe en [data-model.md](data-model.md).
