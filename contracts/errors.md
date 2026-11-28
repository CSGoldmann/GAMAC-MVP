# Convención de errores — backend HortiNexo (nombre provisional)

Fuente: `supabase/migrations/*.sql`. Verificado por `supabase/tests` (PGlite).

## 1. Dos canales, según el tipo de RPC

| Canal | Cuándo | Forma |
|---|---|---|
| **Excepción de Postgres** | Todas las RPC salvo los resultados por operación de `sync_push`. También errores de **lote** de `sync_push` (autenticación, permisos, formato, tamaño). | `raise exception using errcode = 'P0001' \| '42501', message = 'CODIGO: mensaje en español', hint = 'CODIGO'` |
| **Resultado por operación** | Cada elemento de `sync_push(...).results[]`. Un lote nunca falla completo por una operación (14.6). | `{ operation_id, command, entity_id, status, code?, message?, retryable, … }` |

Se eligió **excepción** (y no `{ok:false}`) para el resto de RPC porque:
- PostgREST la traduce a HTTP (400 para `P0001`, 401/403 para `42501`) y supabase-js la entrega en `error`.
- La transacción se revierte completa: nunca queda una escritura parcial.

### Cómo leerla en el cliente (supabase-js)

```ts
const { data, error } = await supabase.rpc('confirm_order', { p_order_id });
if (error) {
  const code = error.hint ?? error.message.split(':')[0];   // p. ej. 'INSUFFICIENT_STOCK'
  const message = error.message.replace(/^[A-Z_]+: /, '');  // texto en español para el usuario
  // error.code = SQLSTATE: 'P0001' (negocio) | '42501' (sesión/permisos)
}
```

Mapeo HTTP de PostgREST: `P0001` → **400**; `42501` → **401** sin sesión / **403** con sesión;
falta de EXECUTE (p. ej. `anon` llamando una RPC) también es `42501`.

### Resultado por operación de `sync_push`

| `status` | Significado | Acción del cliente (D05/§5 de IMPLEMENTACION.md) |
|---|---|---|
| `accepted` | Efecto aplicado y registrado. | Marcar «Respaldado». |
| `duplicate` | Misma `operation_id` + mismo contenido ya procesado. Devuelve el resultado original (`original_status: 'accepted'`). | Igual que `accepted`. |
| `conflict` | `VERSION_CONFLICT` o `SETTLEMENT_EXCEEDS_BALANCE`. Queda fila en `sync_conflicts`. | «Requiere revisión»; conservar la entrada local. |
| `rejected` | Regla de negocio o validación. Si `retryable=false` el resultado queda guardado (reintentar devuelve lo mismo con `replayed: true`). | «Requiere revisión» con `message`; corregir con un comando NUEVO (ID nuevo). |
| `dependency_pending` | Falta una operación previa o la referencia aún no llega. **No** se guarda. | Reintentar más tarde con el mismo `operation_id`. |

`retryable: true` (solo `dependency_pending` e `INTERNAL_ERROR`) indica que el servidor no guardó el resultado.

## 2. Códigos

### Sesión y permisos (SQLSTATE `42501`)
| Código | Dónde | Mensaje típico |
|---|---|---|
| `UNAUTHENTICATED` | Todas | Debes iniciar sesión. |
| `FORBIDDEN` | Todas | No tienes acceso a esta organización. / Tu rol no permite esta acción. / Esta acción es solo para organizaciones productoras/compradoras. |
| `DEVICE_REVOKED` | `sync_push` (lote) | Este dispositivo fue revocado. |
| `DEVICE_MISMATCH` | `sync_push` (lote) | Este dispositivo está registrado para otro usuario. |

### Formato de lote y feed (SQLSTATE `P0001`)
| Código | Dónde |
|---|---|
| `ORGANIZATION_REQUIRED` | Falta `p_organization_id`. |
| `INVALID_BATCH` | `sync_push`: falta `device_id` u `operations` no es arreglo. |
| `BATCH_TOO_LARGE` | `sync_push`: más de 100 operaciones o más de 1 MB. |
| `INVALID_CURSOR` | `sync_pull`: cursor ilegible o de otra organización (CA11). |

`sync_pull` **no** usa error para cursores vencidos: responde `{ resync_required: true, reason: 'CURSOR_EXPIRED' | 'EPOCH_CHANGED' | 'BOOTSTRAP_REQUIRED', message }`.

### Por operación de `sync_push` (campo `code`)
| Código | `status` | Significado |
|---|---|---|
| `IDEMPOTENCY_KEY_REUSED` | rejected | Misma `operation_id` con contenido distinto (CA04). No modifica la primera. No se guarda. |
| `INVALID_OPERATION` | rejected | `operation_id` ausente/inválido o `depends_on` inválido. |
| `UNKNOWN_COMMAND` | rejected | Comando no soportado. |
| `UNSUPPORTED_SCHEMA_VERSION` | rejected | `schema_version` ≠ 1. No se guarda (permite reintento tras actualizar). |
| `DEPENDENCY_PENDING` | dependency_pending | Operación previa no procesada, o referencia (contacto, documento, abono, lote, ciclo) aún no existe y no se declaró `depends_on`. |
| `DEPENDENCY_FAILED` | rejected | Una operación de `depends_on` fue rechazada, o quedó en conflicto **sin** `server_version` (la entidad no existe en el servidor). Un `conflict` con `server_version` (contacto en conflicto, abono `in_review`) no bloquea. El dominio usa el mismo código localmente cuando la dependencia es un alta rechazada o descartada (no envía la operación). |
| `VERSION_CONFLICT` | conflict | `base_version` ≠ versión del servidor (contactos). Incluye `server_data`, `conflict_id`. |
| `SETTLEMENT_EXCEEDS_BALANCE` | conflict | El abono supera el saldo: se guarda con `status='in_review'`, no suma a saldos (CA06). |
| `VALIDATION_ERROR` | rejected | Campo faltante o inválido (fecha, texto largo, línea sin producto/concepto, `source='order'`, etc.). |
| `TOTAL_NOT_POSITIVE` | rejected | `create_sale`/`create_expense` cuyo total (suma de líneas redondeadas) es ≤ 0. Mismo código que el dominio. |
| `CATEGORY_REQUIRED` | rejected | `create_expense` sin categoría o con una que no está en `expense_categories`; o una línea con categoría inválida. Mismo código que el dominio. |
| `INVALID_DECIMAL` | rejected | Decimal no válido (negativo, > 4 decimales, tipo incorrecto). |
| `INVALID_QUANTITY` | rejected | Cantidad ≤ 0 o con más decimales que la unidad (`units.decimals`). |
| `UNKNOWN_UNIT` | rejected | Unidad no existe en `units`. |
| `UNKNOWN_PRODUCT` | rejected | Producto no existe o está inactivo. |
| `UNSUPPORTED_CURRENCY` | rejected | Moneda distinta de CLP. |
| `ENTITY_ID_CONFLICT` | rejected | `entity_id` (o id de línea) ya existe para otra entidad u organización. |
| `NOT_FOUND` | rejected | Referencia inexistente habiendo declarado `depends_on` aceptadas; contacto inexistente con `base_version>0`. |
| `SETTLEMENT_KIND_MISMATCH` | rejected | Cobro sobre gasto o pago sobre venta. |
| `DOCUMENT_NOT_OPEN` | rejected | Abono sobre documento revertido o sobre una reversa. |
| `SETTLEMENTS_PENDING` | rejected | `reverse_document` con abonos aplicados o en revisión. |
| `ALREADY_REVERSED` | rejected | Documento o abono ya revertido. |
| `REPLACEMENT_INVALID` | rejected | `replaces_id` no es un documento revertido del mismo tipo, o ya tiene sustituto. |
| `ENTITY_DELETED` | rejected | Edición de un contacto eliminado (no se resucita). |
| `INTERNAL_ERROR` | rejected (`retryable: true`) | Error inesperado; reintentar con backoff. |

### Marketplace y otras RPC (SQLSTATE `P0001`)
| Código | RPC |
|---|---|
| `NOT_FOUND` | Recurso inexistente **o no autorizado** (no revela existencia): fichas no publicadas, solicitudes dirigidas a otro, pedidos ajenos (CA35). |
| `VALIDATION_ERROR` | Cualquier RPC: campos inválidos. |
| `VERSION_CONFLICT` | `upsert_supplier_profile` con `base_version` desactualizada. |
| `PROFILE_INCOMPLETE` | `publish_supplier_profile` sin nombre, región o comuna. |
| `UNIT_MISMATCH` | `upsert_availability_listing` con unidad fuera de `unit_codes`; `submit_offer` con unidad distinta a la solicitud (sin conversión implícita, CA17). |
| `UNKNOWN_UNIT`, `UNKNOWN_PRODUCT`, `INVALID_DECIMAL`, `INVALID_QUANTITY` | Igual que arriba. |
| `INVALID_FILTER` | `search_suppliers`: `limit` fuera de 1–50, `min_quantity` sin `unit_code`, `logistics` inválido. |
| `INVALID_AUDIENCE` | `create_purchase_request`: `direct` sin objetivo u `open` con objetivo. |
| `SUPPLIER_NOT_AVAILABLE` | Proveedor objetivo sin ficha publicada. |
| `ENTITY_ID_CONFLICT` | Id cliente ya usado por otra organización. |
| `REQUEST_EXPIRED` | Oferta, selección o confirmación sobre solicitud vencida (CA16). |
| `REQUEST_NOT_OPEN` | Solicitud cerrada/cancelada. |
| `REQUEST_QUANTITY_EXCEEDED` | Oferta o confirmación que supera `remaining_quantity` (CA14). |
| `OFFER_ALREADY_EXISTS` | Ya hay una oferta activa del proveedor para la solicitud. |
| `OFFER_NOT_AVAILABLE` | `select_offer` sobre oferta no `submitted`. |
| `OFFER_EXPIRED` | `select_offer` con `valid_until` pasado. |
| `INVALID_STATE` | Transición de estado no permitida (retirar, cancelar, entregar, completar). `complete_order` solo desde `delivered\|disputed`; `cancel_order` solo desde `awaiting_supplier\|confirmed\|disputed` (≡ `ORDER_TRANSITIONS` del dominio). |
| `CONFIRMATION_EXPIRED` | `confirm_order` después de `confirm_deadline`; no reserva retroactivamente. |
| `INSUFFICIENT_STOCK` | `confirm_order`: disponible < cantidad (con `inventory_enabled`) (CA14). |
| `INVENTORY_DISCREPANCY` | `confirm_order`: existencia o disponible negativos; bloquea reservas hasta resolver (9.5). |
| `LIMIT_REACHED` | `create_organization`: más de 5 organizaciones propias. |
| `ALLOCATION_EXCEEDS_EXPENSE` | Inserción (servidor) en `cost_allocations` que supera el gasto. |

### Códigos solo del dominio (validación local antes de encolar; `CommandValidationError.code`)
Alineados con el servidor para que lo que el teléfono guarda como «Guardado en este teléfono» no termine en
«Requiere revisión» por una regla distinta:

| Código | Equivalente en el servidor |
|---|---|
| `TOTAL_NOT_POSITIVE`, `CATEGORY_REQUIRED` | mismos códigos |
| `TOO_LONG` (límites en `TEXT_LIMITS`, p. ej. `counterparty_name` 160) | `VALIDATION_ERROR` |
| `INVALID_FIELD` (`source` distinto de manual/mobile/web) | `VALIDATION_ERROR` |
| `SETTLEMENTS_PENDING` (abonos aplicados **o en revisión**) | `SETTLEMENTS_PENDING` |
| `SETTLEMENT_NOT_APPLIED` (solo se revierten abonos `applied` o `in_review`) | `ALREADY_REVERSED` / `VALIDATION_ERROR` |
| `AMBIGUOUS_NUMBER` (calculadora: «1.200» puede ser miles o decimal) | — (solo cliente) |
