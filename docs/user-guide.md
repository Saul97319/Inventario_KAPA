# Guía de uso

## Las dos etiquetas de la caja

- **Código superior (P):** número de parte. Dice qué producto es y se repite entre cajas.
- **Código inferior (S):** número de serie. Identifica esa caja y nunca se repite.

## Recibir cajas

1. **Registrar entrada** → almacén y, si la hay, referencia de entrega → **Comenzar captura**.
2. **Abrir cámara** y permite el acceso. Apunta al código superior; después, al inferior de la misma caja.
3. Comprueba parte y serie y pulsa **Agregar a la lista**.
4. Si todas las cajas son iguales, marca **Mantener este producto** y escanea solo las series.
5. **Revisar** → **Registrar**. Hasta ver el folio (`MOV-…`), nada está guardado.

![Captura desde el teléfono](screenshots/movil-escaneo.png)

## Entregar

**Registrar salida** → destino y motivo → escanea solo la **serie** de cada caja → revisa → confirma. Si indicas el modelo de impresora, el sistema rechaza los consumibles incompatibles. Una salida significa entrega, no instalación.

## Devolver

**Registrar devolución**: las unidades aptas vuelven a estar disponibles; las dudosas quedan en cuarentena. No las registres como entrada nueva.

## Consultar

**Escanear** abre la referencia o el historial de la unidad sin modificar nada.

## Si algo falla

| Mensaje | Qué hacer |
|---|---|
| La cámara no está disponible | Usa **Teclado o lector** y revisa el permiso del navegador |
| La serie ya está registrada | Abre su ficha; quizá corresponde una devolución |
| No está en el catálogo | Pide a un administrador que dé de alta el número de parte |
| Aún no sabemos si se registró | No captures de nuevo. Pulsa **Comprobar de nuevo** al recuperar la red |
| Otra persona acaba de entregar la unidad | Quítala de la lista y confirma el resto |

## Administración

- **Revertir** un movimiento solo es posible si es el último de todas sus unidades. Una entrada revertida deja las unidades en cuarentena.
- **Cuarentena y bajas** corrige unidades concretas; no se puede escribir una cantidad.
- **Serie mal capturada:** da de baja la unidad con el motivo y registra una entrada con la serie correcta.
- **Caja con etiqueta ilegible:** mantenla fuera del sistema hasta identificarla. No inventes una serie.
- **Bitácora** muestra quién hizo cada cambio; **Reportes** descarga CSV. Excel puede quitar los ceros iniciales de una serie: impórtala como texto.
