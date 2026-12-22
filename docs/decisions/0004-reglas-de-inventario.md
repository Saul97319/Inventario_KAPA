# ADR 0004 — Reglas de inventario adoptadas

**Estado:** aceptada (los puntos marcados * deben confirmarse con el responsable)

- **Existencia** = unidades `AVAILABLE`. No existe ningún contador editable.
- **Folio**: `MOV-000001`, de una secuencia. Un movimiento cancelado puede dejar huecos en la numeración; no implica borrado.
- **Un origen y un destino por movimiento.** Devolver unidades que salieron a edificios distintos requiere un movimiento por edificio.
- **Referencia desactivada***: bloquea entradas, permite salidas (agotar existencias) y devoluciones, con aviso en pantalla.
- **Entrada revertida**: las unidades quedan en `QUARANTINED`, no se borran. Solo una liberación explícita de un ADMIN las rehabilita.
- **Reversión**: una sola vez, solo si es el último movimiento de todas sus unidades. Una reversión no se revierte.
- **Destino de salida**: edificio, piso o área; nunca un almacén.
- **Modelo de impresora opcional** en la salida: se guarda en `movements.target_printer_model_id` (columna añadida al contrato lógico). Si se indica, la compatibilidad es obligatoria.
- **Corrección de serie***: bloqueada en el piloto. Procedimiento: baja con motivo y nueva entrada con la serie correcta.
- **Número de parte**: editable solo mientras la referencia no tenga unidades.
- **Indicadores de entradas/salidas**: cuentan unidades y excluyen los movimientos que fueron revertidos.
- **Idempotencia**: candado consultivo por actor+clave al inicio de la transacción, de modo que dos envíos simultáneos con la misma clave devuelven el mismo folio.
