# Referencia de RPC — backend Supabase de HortiNexo (nombre provisional)

Referencia para las tres apps (web del productor, app Offline-First, portal de empresas).
Implementación: `supabase/migrations/*.sql`. Pruebas: `supabase/tests` (`pnpm test:db`).
Errores: ver [`errors.md`](./errors.md). Ejemplos de lote: [`commands.example.json`](./commands.example.json),
[`conflict.example.json`](./conflict.example.json) (ambos se ejecutan en las pruebas).

## 0. Convenciones

- **Llamada**: `supabase.rpc('<nombre>', { <parámetros con nombre> })`. Las RPC con un solo objeto usan el
  parámetro `p` (jsonb): `supabase.rpc('submit_offer', { p: { … } })`.
- **Retorno**: todas devuelven `jsonb` (en supabase-js, `data` es el objeto). Errores → `error` (ver `errors.md`).
- **Autorización**: todas exigen sesión (`authenticated`) y validan dentro de la función `auth.uid()` +
  membresía **activa** con el rol adecuado. El cliente indica la organización activa; el servidor la verifica.
  `anon` no puede ejecutar ninguna RPC ni leer ninguna tabla.
- **Roles** (`memberships.role`): productor → `owner`, `collaborator`, `advisor` (solo lectura);
  comprador → `buyer_admin`, `buyer_member`. Abreviaturas abajo: **P-esc** = owner|collaborator;
  **P-lec** = owner|collaborator|advisor; **B** = buyer_admin|buyer_member; **B-adm** = buyer_admin.
- **Tipos**: UUID en texto; fechas comerciales `YYYY-MM-DD` (`date`, zona `America/Santiago`); eventos técnicos
  ISO 8601 UTC (`timestamptz`). **Importes CLP**: enteros (`bigint`, número JSON). **Cantidades y precios
  unitarios**: cadenas decimales con hasta 4 decimales (`"200.0000"`). Se aceptan números JSON en la entrada,
  pero se recomienda cadena.
- **Total de línea** = `round(cantidad × precio_unitario)` al peso (mitad hacia arriba). El servidor recalcula
  todos los totales; los del cliente son informativos (`warnings`).
- **Unidades** (`units`): `kg` (3 decimales), `unidad`, `cajon`, `saco`, `malla`, `atado`, `bandeja`, `docena`
  (0 decimales). Nunca se convierten implícitamente (CA17).
- **Escrituras**: `authenticated` no tiene INSERT/UPDATE/DELETE en ninguna tabla (salvo `profiles.full_name`
  propio). Todo pasa por RPC. Lecturas directas con `supabase.from(...).select()` están filtradas por RLS.
- **IDs generados en cliente**: `entity_id`/`operation_id` (sync), `submit_offer.p.id`, opcionales en
  `create_purchase_request.p.id`, `upsert_supplier_product.p.id`, `upsert_availability_listing.p.id`.
  Permiten reintentos idempotentes (doble clic seguro).

## 1. Identidad y organizaciones

### `my_context() → jsonb`
Usuario y organizaciones activas (para elegir la organización activa).
```json
{ "user": { "id": "…", "email": "…", "full_name": "…" },
  "organizations": [ { "organization_id": "…", "name": "…", "kind": "producer|buyer", "role": "owner",
    "region": "…", "comuna": "…", "timezone": "America/Santiago", "inventory_enabled": true, "is_demo": true,
    "supplier_profile_id": "…|null", "supplier_profile_status": "draft|published|withdrawn|null" } ] }
```

### `create_organization(p_name text, p_kind text, p_region text = null, p_comuna text = null) → jsonb`
Alta inicial (RF01). `p_kind` = `producer` (el usuario queda `owner`) o `buyer` (queda `buyer_admin`).
Máx. 5 organizaciones propias (`LIMIT_REACHED`). → `{ organization_id, kind, role }`.

### `create_packaging_conversion(p jsonb) → jsonb` — P-esc
Equivalencia explícita de presentación (CA17). `p = { organization_id, product_id, from_unit, to_unit, factor: "18", note? }`
→ `{ id, factor }`. No se usa automáticamente en ningún cálculo del servidor.

## 2. Cuaderno y sincronización (app y web del productor, D01)

### `sync_push(p_organization_id uuid, p_device_id uuid, p_operations jsonb) → jsonb` — P-esc, org productora
Lote de ≤ 100 operaciones (≤ 1 MB). Cada operación:
```json
{ "operation_id": "uuid", "schema_version": 1, "command": "…", "entity_id": "uuid",
  "base_version": 0, "depends_on": ["operation_id previo"], "payload": { … } }
```
Respuesta: `{ results: [ { operation_id, command, entity_id, status, server_version?, code?, message?, retryable?, … } ], server_time }`
(estados en `errors.md`). La web del productor usa esta misma RPC (generar `operation_id` en el cliente).

Idempotencia (D04): clave `(organization_id, operation_id)`; hash = md5 de `{command, entity_id, base_version, payload}`
(jsonb, orden de claves normalizado). Igual → resultado anterior (`duplicate`); distinto → `IDEMPOTENCY_KEY_REUSED`.
El dispositivo se registra en `devices` en el primer push; si está revocado → error de lote `DEVICE_REVOKED`.

| `command` | `entity_id` | `payload` | Resultado extra |
|---|---|---|---|
| `create_sale` | id del documento | `{ occurred_on, due_on?, contact_id?, counterparty_name?, tax_treatment?: included\|excluded\|not_specified (def.), source?: manual\|mobile (def.)\|web, notes?, crop_cycle_id?, replaces_id?, client_recorded_at?, total_clp? (informativo), lines: [ { id?, product_id?, concept?, quantity, unit (o unit_code), unit_price_clp, line_total_clp? (informativo), category? } ] }` (1–200 líneas, cada una con producto o concepto; `counterparty_name` ≤ 160, `notes` ≤ 1000, `concept` ≤ 200). Total del documento > 0, si no `TOTAL_NOT_POSITIVE`. `source='order'` está reservado a `complete_order` (`VALIDATION_ERROR`). `client_recorded_at` (ISO UTC) lo envía el dominio | `total_clp`, `warnings?` |
| `create_expense` | id del documento | igual que venta + `category` **obligatoria**, uno de `public.expense_categories` (≡ `EXPENSE_CATEGORIES` del dominio: `semillas_plantas`, `fertilizantes`, `otros_insumos`, `mano_obra`, `combustible_energia`, `transporte`, `mantenimiento`, `otros`); si falta o es desconocida → `CATEGORY_REQUIRED`. `lines[].category`, si viene, también debe ser del catálogo | `total_clp` |
| `create_settlement` | id del abono | `{ document_id, kind: receipt (sobre venta)\|payment (sobre gasto), occurred_on, amount_clp, method?: cash (def.)\|transfer\|other, notes?, client_recorded_at? }` | `settlement_status: applied`, `balance_clp` restante. Si excede el saldo → `status: conflict`, `code: SETTLEMENT_EXCEEDS_BALANCE`, `settlement_status: in_review`, `conflict_id` (CA06) |
| `reverse_document` | id del documento **reversa** (nuevo) | `{ document_id, reason, occurred_on? }` | `reversed_document_id`, `reversed_document_version`. Rechaza `SETTLEMENTS_PENDING` si hay abonos aplicados o en revisión |
| `reverse_settlement` | id de la reversa (nuevo) | `{ settlement_id, reason, occurred_on? }` (sirve también para descartar un abono `in_review` y resuelve su conflicto) | `reversed_settlement_id` |
| `upsert_contact` | id del contacto | `{ name, phone?, notes? }` + `base_version` (0 = crear) | `server_version`. Versión distinta → `conflict` `VERSION_CONFLICT` con `server_data` y `conflict_id` (CA08) |
| `delete_contact` | id del contacto | `{}` + `base_version` | tombstone (`deleted_at`) |
| `record_harvest` | id del lote | `{ product_id, quantity, unit, occurred_on, quality?, lot_code?, crop_cycle_id? }` | `movement_id` (entrada `harvest`) |
| `record_stock_movement` | id del movimiento | `{ product_id, kind: loss\|adjustment_in\|adjustment_out\|return, quantity, unit, occurred_on, note?, lot_id? }` | `inventory_discrepancy` |

Reglas: corrección de documento confirmado = `reverse_document` + `create_sale/expense` con `replaces_id`
(documento sustituto, `document_role='replacement'`). Con `inventory_enabled`, cada línea de venta con
`product_id` genera una salida `sale_out` (se conserva aunque falte stock → discrepancia visible; 9.5); la
reversa la compensa con `adjustment_in` enlazado.

Dependencias: si `depends_on` contiene una operación aún no procesada → `dependency_pending`; si fue
rechazada → `DEPENDENCY_FAILED`. Una dependencia que terminó en `conflict` **con `server_version`** (edición de
contacto en conflicto, abono guardado `in_review`) **no bloquea**: la entidad existe en el servidor y el comando
valida la referencia por sí mismo. Si una referencia (contacto, documento…) no existe y no se declaró
`depends_on` → `dependency_pending` (no se crean huérfanos).

Contrato con el dominio (`packages/domain/src/sync`): el teléfono declara en `depends_on` solo operaciones
pendientes, y la operación en revisión únicamente si el registro nunca llegó al servidor (alta rechazada); en ese
caso marca la dependiente `DEPENDENCY_FAILED` localmente sin enviarla. Un comando nuevo sobre un registro en
revisión (p. ej. `reverse_settlement` del abono `in_review`, o re-editar el contacto con la `base_version` vigente)
descarta la operación en conflicto en el outbox.

### `sync_pull(p_organization_id uuid, p_cursor text = null, p_limit int = 200) → jsonb` — P-lec
Feed incremental (D05). Solo entrega cambios de transacciones ya terminadas
(`txid < pg_snapshot_xmin(pg_current_snapshot())`), así un commit tardío nunca queda detrás del cursor (CA30).
```json
{ "changes": [ { "entity": "financial_documents", "entity_id": "…", "op": "upsert|delete", "data": { …fila vigente… } } ],
  "cursor": "opaco (base64)", "has_more": false, "server_time": "…" }
```
- Entidades: `contacts`, `financial_documents`, `document_lines`, `settlements`, `harvest_lots`, `stock_movements`, `crop_cycles`.
- `data` es la fila **actual** (decimales como cadena); aplicar como upsert idempotente por `id` y `version`.
  `harvest_lots` incluye `quantity` (cadena) tomada de su movimiento `harvest`.
  Contacto eliminado → `op: delete` con `data.deleted_at`. Dentro de una página se entrega la última versión por entidad.
- `p_limit` 1–1000. Seguir pidiendo mientras `has_more`. Aplicar página + cursor en una transacción local.
- Cursor de otra organización o ilegible → `INVALID_CURSOR`. Cursor anterior a la retención (180 días), a una
  purga o a un `demo_reset` → `{ resync_required: true, reason, message }` → llamar `sync_bootstrap`
  preservando la outbox.

### `sync_bootstrap(p_organization_id uuid) → jsonb` — P-lec
Instantánea consistente (una sola sentencia/snapshot) + cursor de corte:
```json
{ "organization": { "id", "name", "kind", "region", "comuna", "timezone", "inventory_enabled", "is_demo" },
  "snapshot": { "contacts": [], "financial_documents": [], "document_lines": [], "settlements": [],
                "harvest_lots": [], "stock_movements": [], "crop_cycles": [], "products": [], "units": [] },
  "cursor": "…", "server_time": "…" }
```
`contacts` excluye eliminados. Luego `sync_pull(cursor)` trae lo posterior (puede repetir filas ya
incluidas: aplicar idempotente).

### `resolve_sync_conflict(p_conflict_id uuid, p_resolution text) → jsonb` — P-esc
`p_resolution`: `kept_server | kept_local | merged | discarded | corrected`. Solo marca el conflicto; si se
conserva la versión local, enviar un `upsert_contact` NUEVO con `base_version = server_version`.

### `report_summary(p_organization_id uuid, p_from date, p_to date) → jsonb` — P-lec
```json
{ "sales_clp", "receipts_clp", "expenses_clp", "payments_clp", "receivable_clp", "payable_clp",
  "net_cash_flow_clp", "recorded_result_clp", "documents_count", "reversed_documents_count", "in_review_count",
  "expenses_by_category": { "fertilizantes": 35000 }, "formula": { …texto por concepto… }, "notes": [ … ],
  "organization_id", "from", "to", "currency": "CLP" }
```
- Ventas/gastos: documentos `confirmed` con rol `normal|replacement` y `occurred_on` en el período (excluye
  revertidos y reversas → no duplica, CA09).
- Cobros/pagos: abonos `settlement_role='normal'` y `status='applied'` del período (los `in_review` no suman).
- `receivable_clp`/`payable_clp`: **acumulado** de documentos vigentes con `occurred_on ≤ p_to` menos abonos
  aplicados hasta `p_to` (no solo del período).
- `net_cash_flow_clp = receipts − payments`; `recorded_result_clp = sales − expenses` (no es utilidad contable).

### `export_notebook(p_organization_id uuid, p_dataset text, p_offset int = 0, p_limit int = 1000) → jsonb` — **owner**, org productora
Exportación del cuaderno (RF17, CA28; spec §5 «el colaborador no exporta», §15 «autorizado y auditado»).
`p_dataset`: `documents | lines | settlements`; `p_limit` 1–1000. → `{ organization_id, dataset, rows: [fila…],
next_offset | null }`. Filas de la propia organización (`documents`/`settlements` sin `created_by`; `lines` con
`quantity`/`unit_price_clp` como cadena y `product_name`). La página con `p_offset = 0` deja un `audit_events`
`action='export'`, `reason=<dataset>`. Collaborator/advisor/otra organización → `FORBIDDEN`. La web del productor
arma el CSV con esto (`apps/productor-web/src/lib/data/export.ts`). Nota: la lectura RLS de estas tablas sigue
abierta a los miembros (el colaborador necesita ver el cuaderno para operar); lo que se restringe es la exportación.

### `inventory_balance(p_organization_id uuid) → jsonb` — P-lec
`{ organization_id, inventory_enabled, items: [ { product_id, product_name, unit_code, on_hand, reserved, available, discrepancy } ] }`
(cantidades como cadena, por producto **y unidad**; `discrepancy` si existencia o disponible < 0).

## 3. Perfil del proveedor (RF19–RF21) — P-esc, org productora

### `upsert_supplier_profile(p jsonb) → jsonb`
`p = { organization_id, trade_name?, description?, region?, comuna?, offers_pickup?, offers_delivery?, delivery_notes?, capacity_note?, base_version? }`.
Crea (estado `draft`; región/comuna por defecto de la organización) o actualiza solo las claves presentes.
`base_version` ≠ `version` → `VERSION_CONFLICT`. Audita. Devuelve la ficha + `products` + `availability` (todas).

### `publish_supplier_profile(p_organization_id uuid) → jsonb` — **solo owner** (desde 20261127000200)
Exige `trade_name`, `region`, `comuna` (`PROFILE_INCOMPLETE`). Idempotente. Audita.

### `withdraw_supplier_profile(p_organization_id uuid) → jsonb` — **solo owner** (desde 20261127000200)
Retira del directorio (CA33): deja de aparecer en búsquedas, `get_supplier` → `NOT_FOUND`, favoritos lo
muestran `available:false`. Pedidos previos conservan su evidencia. Idempotente. Audita.

### `upsert_supplier_product(p jsonb) → jsonb`
`p = { organization_id, id?, product_id, variety?, unit_codes: ["kg","cajon"], formats?, declared_quality?, status?: active|inactive }`
→ `{ supplier_product_id, product_id, product_name, variety, unit_codes, formats, declared_quality, status, updated_at }`.

### `upsert_availability_listing(p jsonb) → jsonb`
`p = { organization_id, id?, supplier_product_id, quantity, unit_code (∈ unit_codes), kind: in_stock|expected, available_from? (def. hoy), available_until?, note? }`.
`expected` = cosecha estimada (no aumenta existencia ni se presenta como stock, CA32).
→ objeto de publicación (ver `availability[]` en `search_suppliers`).

### `close_availability_listing(p_id uuid) → jsonb` → `{ listing_id, status: 'closed' }`.

Lectura propia directa (RLS): `supplier_profiles`, `supplier_products`, `availability_listings` de su organización (todos los estados).

## 4. Directorio y empresa compradora (RF20–RF24)

### `upsert_buyer_profile(p jsonb) → jsonb` — B-adm, org compradora
`p = { organization_id, trade_name?, business_type?, region?, comuna?, contact_person?, delivery_preferences? }` → fila de `buyer_profiles`.
Privado: los proveedores solo ven `trade_name` en solicitudes/pedidos.

### `search_suppliers(p_filters jsonb = '{}') → jsonb` — miembro activo de cualquier org compradora
Filtros (todos opcionales, combinables): `product_id`, `q` (texto: nombre comercial, producto, variedad o
sinónimo), `region`, `comuna` (ambos comparados con `private.zone_key`: sin mayúsculas, tildes, ñ ni espacios
extra; «vina del mar» = «Viña del Mar»), `logistics: pickup|delivery`, `available_from`, `available_to`, `unit_code`,
`min_quantity` (exige `unit_code`), `only_available` (bool), `limit` (1–50, def. 20), `offset`.
Solo fichas `published`. Si hay filtros de disponibilidad (`only_available`, fechas, unidad, cantidad) solo
aparecen fichas con una publicación vigente que cumpla; si no, fichas sin publicaciones aparecen con
`has_availability:false` (6.4).
```json
{ "items": [ {
    "supplier_profile_id", "organization_id", "trade_name", "description", "region", "comuna",
    "offers_pickup", "offers_delivery", "delivery_notes", "capacity_note", "verification_note",
    "status", "published_at", "updated_at", "version",
    "products": [ { "supplier_product_id", "product_id", "product_name", "variety", "unit_codes", "formats", "declared_quality", "status", "updated_at" } ],
    "availability": [ { "listing_id", "supplier_product_id", "product_id", "product_name", "variety",
        "quantity": "500.0000", "unit_code": "kg", "unit_name": "Kilogramo", "kind": "in_stock|expected",
        "kind_label": "Existencia declarada por el proveedor | Cosecha estimada (no es stock garantizado)",
        "is_estimate": false, "available_from", "available_until", "note", "status", "updated_at" } ],
    "has_availability": true, "has_in_stock": true, "is_favorite": false } ],
  "next_offset": 20 }
```
`next_offset` es `null` en la última página. Publicaciones vigentes: `status='active'`, producto activo y
`available_until` nulo o ≥ hoy (Chile). Nunca incluye datos del cuaderno, inventario, costos ni contactos.

### `get_supplier(p_supplier_profile_id uuid) → jsonb` — comprador (o miembro de la propia org productora)
Misma forma que un ítem de `search_suppliers`. No publicada → `NOT_FOUND`.

### `set_supplier_favorite(p_buyer_organization_id uuid, p_supplier_profile_id uuid, p_favorite boolean = true) → jsonb` — B
Idempotente (guardar repetido no duplica, CA34). Para agregar, la ficha debe estar publicada. → `{ supplier_profile_id, favorite }`.

### `list_supplier_favorites(p_buyer_organization_id uuid) → jsonb` — B
`{ items: [ {…ficha…, available: true, has_availability, favorited_at} | { supplier_profile_id, available: false, message, favorited_at } ] }`.

### `buyer_dashboard(p_buyer_organization_id uuid) → jsonb` — B
`{ organization_id, trade_name, requests: [solicitud+offers_count+orders_count], open_requests_count,
offers_received_count, orders_by_status: { confirmed: 1, … }, awaiting_supplier_overdue_count, recent_orders: [pedido] (20), favorites_count }`.
`offers_received_count` = ofertas con estado efectivo `submitted` (vigencia no vencida) de solicitudes efectivamente
`published`. `awaiting_supplier_overdue_count` = pedidos `awaiting_supplier` con `confirm_deadline` vencido (el
proveedor ya no puede confirmarlos: `CONFIRMATION_EXPIRED`).

## 5. Solicitudes y ofertas (RF10, RF11, RF23)

### `create_purchase_request(p jsonb) → jsonb` — B
`p = { buyer_organization_id, id?, product_id, variety?, quantity, unit_code, quality?, destination_region?,
destination_comuna?, window_start?, window_end?, expires_at (ISO, futuro, ≤ 90 días), payment_terms?,
logistics?: pickup|delivery|either (def.), notes?, audience: open (def.)|direct,
target_supplier_profile_id? | target_supplier_organization_id? | target_supplier_id? (= profile id), status?: published (def.)|draft }`.
`direct` exige objetivo con ficha publicada (`SUPPLIER_NOT_AVAILABLE`); `open` no admite objetivo
(`INVALID_AUDIENCE`). Reenviar el mismo `id` devuelve la existente con `duplicate:true`.
Objeto solicitud:
```json
{ "id", "buyer_organization_id", "buyer_trade_name", "product_id", "product_name", "variety",
  "quantity": "300.0000", "remaining_quantity": "300.0000", "unit_code", "quality", "destination_region",
  "destination_comuna", "window_start", "window_end", "expires_at", "payment_terms", "logistics", "notes",
  "audience", "target_supplier_organization_id", "target_supplier_trade_name",
  "status": "draft|published|closed|expired|cancelled", "published_at", "created_at", "updated_at",
  "offers_count", "orders_count" }
```
`status` es efectivo: una `published` con `expires_at` pasado se informa `expired`. `offers_count`/`orders_count` solo para el comprador.

### `publish_purchase_request(p_id uuid)` / `cancel_purchase_request(p_id uuid)` → solicitud — B
Cancelar rechaza las ofertas `draft|submitted`.

### `get_purchase_request(p_id uuid) → jsonb` — comprador titular o proveedor autorizado
Comprador → solicitud + `viewer:'buyer'`. Proveedor (abierta publicada, dirigida a él, o con oferta suya) →
solicitud + `viewer:'supplier'`, `viewer_organization_id`, `my_offer`. Otro → `NOT_FOUND` (CA35).

### `list_requests_for_supplier(p_organization_id uuid) → jsonb` — P-lec
Solicitudes `published` vigentes abiertas + dirigidas a esta organización (nunca dirigidas a otra):
`{ items: [ solicitud + is_direct_to_me + my_offer ] }`, ordenadas por vencimiento.

### `submit_offer(p jsonb) → jsonb` — P-esc
`p = { id (cliente, obligatorio), supplier_organization_id, request_id, quantity, unit_code? (= unidad de la solicitud),
unit_price_clp, includes_transport?: bool, tax_treatment?: included|excluded|not_specified, delivery_date?,
valid_until?, quality?, terms?, status?: submitted (def.)|draft }`.
Idempotente por `id` (oferta ya enviada → `duplicate:true`); un `draft` se puede volver a enviar con el mismo `id`.
Una oferta propia `submitted` cuya `valid_until` pasó se guarda como `expired` al enviar otra: no bloquea una nueva.
Errores: `REQUEST_EXPIRED` (conserva el borrador, CA16), `REQUEST_NOT_OPEN`, `NOT_FOUND` (dirigida a otro),
`UNIT_MISMATCH`, `REQUEST_QUANTITY_EXCEEDED`, `OFFER_ALREADY_EXISTS`.
Objeto oferta: `{ id, request_id, supplier_organization_id, supplier_profile_id, supplier_trade_name, quantity,
unit_code, unit_price_clp, total_clp, includes_transport, tax_treatment, delivery_date, valid_until, quality,
terms, status, submitted_at, created_at, updated_at, supplier_profile_status, supplier_available }`
(`supplier_available=false` → ficha retirada: no enlazar a `get_supplier`).

### `withdraw_offer(p_offer_id uuid) → oferta` — P-esc (solo `draft|submitted`).

### `list_offers_for_request(p_request_id uuid) → jsonb`
Comprador titular: `{ viewer:'buyer', request, items: [todas las ofertas no borrador], comparison_note }`.
Proveedor: `{ viewer:'supplier', items: [solo las suyas] }` (CA12). Otro → `NOT_FOUND`.

## 6. Pedidos y entregas (RF12)

Objeto pedido:
```json
{ "id", "request_id", "offer_id", "buyer_organization_id", "buyer_trade_name", "supplier_organization_id",
  "supplier_trade_name", "product_id", "product_name", "quantity", "unit_code", "unit_price_clp", "total_clp",
  "terms_snapshot": { …condiciones congeladas… }, "status": "awaiting_supplier|confirmed|delivered|completed|cancelled|disputed",
  "confirm_deadline", "confirmed_at", "delivered_at", "completed_at", "cancelled_at", "cancelled_reason", "cancelled_by",
  "created_at", "updated_at", "version", "delivery_events": [ { id, kind, actor_organization_id, actor_side, quantity_delivered, quantity_accepted, note, created_at } ],
  "reservation_status": "(solo proveedor)", "sale_document_id": "(solo proveedor)" }
```

| RPC | Quién | Efecto |
|---|---|---|
| `select_offer(p_offer_id uuid, p_confirm_hours int = 48) → pedido` | B (titular) | Oferta `selected`; pedido `awaiting_supplier` con `confirm_deadline` (1–168 h) y `terms_snapshot`. Idempotente (`duplicate:true`). |
| `confirm_order(p_order_id uuid) → pedido + stock_reserved` | P-esc | Bloquea solicitud (`for update`) y stock (advisory lock por org/producto/unidad); valida plazo (`CONFIRMATION_EXPIRED`), vigencia (`REQUEST_EXPIRED`) y saldo (`REQUEST_QUANTITY_EXCEEDED`); si `inventory_enabled` reserva (`INSUFFICIENT_STOCK`, `INVENTORY_DISCREPANCY`). Descuenta `remaining_quantity`; en 0 cierra la solicitud y rechaza ofertas `submitted`. Si no hay inventario habilitado solo registra el compromiso (`stock_reserved:false`). |
| `record_delivery_event(p_order_id uuid, p jsonb) → { event_id, order }` | parte | `p = { kind: delivered (proveedor) \| received (comprador) \| discrepancy \| note, quantity_delivered?, quantity_accepted?, note? }`. `delivered` (desde `confirmed\|delivered`) convierte la reserva en salida `order_out` (una vez) y pasa a `delivered`; `discrepancy` desde `confirmed\|delivered` → `disputed` (desde `disputed\|completed` solo queda el evento); `received` admite `confirmed\|delivered\|disputed\|completed`. |
| `complete_order(p_order_id uuid) → { order, document_id, duplicate }` | P-esc | Desde `delivered\|disputed` (≡ `ORDER_TRANSITIONS`; desde `confirmed` → `INVALID_STATE`: registrar antes la entrega). Convierte la reserva activa en `order_out` si aún no se hizo y genera **una sola** venta (`source='order'`) enlazada en `order_document_links`; reintentos devuelven el mismo `document_id` (CA15). |
| `cancel_order(p_order_id uuid, p_reason text) → pedido` | parte | Desde `awaiting_supplier\|confirmed\|disputed`; conserva autor, motivo y los `delivery_events`, libera reservas activas y, si no hubo entrega física (`delivered_at` nulo), devuelve el saldo a la solicitud. Una salida `order_out` ya registrada no se revierte (9.5). `delivered`/`completed` → `INVALID_STATE` (usar discrepancia). |
| `list_orders(p_organization_id uuid) → { items: [pedido] }` | miembro | Pedidos de la organización (lado proveedor o comprador). |
| `get_order(p_order_id uuid) → pedido` | miembro de una de las partes | Un pedido (vista de proveedor si el usuario es miembro de la org proveedora). Otro usuario o id inexistente → `NOT_FOUND` (CA11). |

«Entregado» no significa «cobrado»: el cobro se registra en el cuaderno con `create_settlement` sobre la venta generada.

## 7. Solo servidor (`service_role` o SQL Editor; sin EXECUTE para `authenticated`)

- `demo_reset() → { created: [...], skipped_users: [...], note }`: borra organizaciones `is_demo` y recrea las
  4 organizaciones DEMO por email (`productor1|productor2|empresa1|empresa2@demo.hortinexo.test`), **solo** si el
  usuario tiene `app_metadata.demo = true` (lo pone `scripts/create-demo-users.mjs` con la Admin API; un registro
  público no puede) y email confirmado. Si falta un usuario o no tiene la marca, omite su organización con NOTICE. Cambia la época del feed (cursores previos → `resync_required`).
- `prune_change_log(p_older_than interval = '180 days') → { deleted }`: retención del feed.
- `private.odepa_record_attempt(jsonb)`: registra un intento de descarga (`downloaded|unchanged|download_failed|
  checksum_mismatch`) en `import_attempts`; lo genera `scripts/odepa/fetch.mjs --attempt-sql <archivo>` (CA21).
- `private.odepa_begin(jsonb)`, `private.odepa_ingest(jsonb)`, `private.odepa_quarantine(jsonb)`,
  `private.odepa_finish(jsonb)`: importación ODEPA (migración `20261127000100_odepa_import.sql`). Las invoca
  **solo** el SQL generado por `scripts/odepa/import.mjs` (begin → odepa_begin → ingest/quarantine → odepa_finish →
  commit), ejecutado en el SQL Editor o con `service_role`. Idempotente por `sha256` del archivo y `obs_key`
  (CA20); cada ejecución deja una fila en `import_runs`. Un lote `rejected` no publica observaciones y un lote ya
  `published` nunca vuelve atrás (CA21). Un lote dividido en partes se publica solo cuando se aplicó la
  última (las anteriores quedan `outcome='partial'`; las apps no ven el lote a medias). Ver `data/odepa/ATRIBUCION.md`.

## 8. Lectura directa por Data API (RLS)

`supabase.from('<tabla>').select()` devuelve solo lo autorizado:

| Tabla / vista | Visible para |
|---|---|
| `profiles` | el propio usuario (puede actualizar `full_name`) |
| `organizations`, `memberships` (propias; owner/buyer_admin ven las de su org), `devices` (propios) | miembros |
| `units`, `products`, `expense_categories` | cualquier usuario autenticado |
| `contacts`, `financial_documents`, `document_lines`, `settlements`, `document_balances` (vista: `applied_clp`, `balance_clp`, `in_review_count`), `crop_cycles`, `cost_allocations`, `harvest_lots`, `stock_movements`, `reservations`, `packaging_conversions`, `sync_conflicts`, `order_document_links` | miembros de la organización |
| `audit_events` | owner / buyer_admin de la organización |
| `supplier_profiles`, `supplier_products`, `availability_listings` | la propia org (todo) y compradores (solo publicados/activos) |
| `buyer_profiles`, `supplier_favorites` | miembros de la org compradora |
| `purchase_requests` | comprador titular; proveedores: abiertas publicadas, dirigidas a ellos o con oferta suya |
| `offers` | proveedor autor; comprador titular (no borradores) |
| `orders`, `delivery_events` | ambas partes |
| `import_batches`, `price_observations` | autenticados (solo lotes `published`; sin datos si no se importó ODEPA real). Ver «Referencias ODEPA» abajo |
| `processed_operations`, `change_log`, `sync_state`, `import_quarantine`, `import_runs`, `price_observation_revisions`, `import_attempts` | nadie (solo servidor) |

**Columnas ocultas por la Data API** (privilegio por columna, D06/16.2): `supplier_profiles.created_by`,
`purchase_requests.created_by`, `offers.created_by`, `orders.created_by`, `orders.cancelled_by` y
`delivery_events.actor_user_id` (UUID de `auth.users` que permitirían correlacionar personas entre
organizaciones). En esas cinco tablas **no se puede usar `select('*')`**: hay que nombrar las columnas
(`select('id, status, …')`), o PostgREST responde 401/403 (`42501`). Las RPC (`order_json`, etc.) siguen entregando
lo autorizado. `authenticated` tampoco tiene `MAINTAIN` (PG17+) sobre ninguna tabla.

### Referencias ODEPA (spec 10.3, RF14, CA20–CA22)

`odepa_status() → jsonb` — cualquier autenticado (sin parámetros). Úsela para el encabezado de la sección de
referencias: `{ has_data, latest_batch: { id, source, source_url, resource_id, file_name, license, license_url,
downloaded_at, source_last_modified, published_at, observed_from, observed_to } | null, latest_observed_on,
last_import_at, last_import_outcome ('published'|'rejected'|'empty'|null), rejected_imports_since_latest, server_time }`.
Desde 20261127000200 agrega `import_in_progress: { parts_done, parts, started_at } | null` (lote cargándose por
partes, aún no visible), `last_check_at`, `last_check_outcome` (`downloaded|unchanged|download_failed|checksum_mismatch`)
y `last_check_message` (solo si falló). `has_data=false` → mostrar «Sin referencias importadas» (no inventar precios). `rejected_imports_since_latest > 0` →
aviso «La última actualización no pudo validarse; se muestran los datos válidos anteriores» (CA21).

`odepa_markets() → { items: [ { market, observations, last_observed_on } ] }` — cualquier autenticado: mercados
distintos de lotes publicados, ordenados (filtro «Mercado»; no depende de `max-rows`).

Lectura de observaciones (nombrar columnas: `select('*')` no falla aquí, pero trae `raw`, `values_hash`, `source_row` y `revision`, que son de linaje y no para la UI):

```ts
supabase.from('price_observations')
  .select('id, batch_id, observed_on, region, market, product_raw, product_id, variety, quality, unit_raw, kg_per_unit, origin, volume, price_min, price_max, price_avg')
  .eq('product_id', productId).gte('observed_on', desde).order('observed_on', { ascending: false }).limit(200)
supabase.from('import_batches')
  .select('id, source, source_url, resource_id, file_name, license, license_url, downloaded_at, source_last_modified, published_at, observed_from, observed_to')
  .eq('status', 'published')
```

- Precios en CLP **por unidad de comercialización** (`unit_raw`, p. ej. «$/caja 18 kilos», «$/docena de atados»),
  no por kg. `kg_per_unit` solo existe si la unidad declara kilos exactos; si es nulo **no** comparar con un precio
  por kg (CA17). `numeric` llega como cadena (`'27500.0000'`): usar el dominio, no `parseFloat` para dinero.
- `price_min`/`price_max`/`price_avg`/`volume` pueden ser `null` (faltante ≠ 0). `product_id` nulo = producto ODEPA
  sin mapear al catálogo (no se asigna al «más parecido»).
- Rotular siempre: fuente ODEPA, mercado (`market`), fecha (`observed_on`), unidad, calidad, licencia y fecha de
  descarga del lote; es referencia de mercado mayorista, no precio garantizado ni sugerencia de la plataforma.

## 9. IDs DEMO estables (creados por `demo_reset`)

| Recurso | ID |
|---|---|
| Huerta Demo Los Aromos (productor1, O'Higgins/Rengo, `inventory_enabled`, 500 kg tomate) | org `d0000000-0000-4000-8000-000000000001`, ficha `d1000000-0000-4000-8000-000000000001` |
| Hortalizas Demo El Peumo (productor2, Metropolitana/Buin, cuaderno vacío) | org `d0000000-0000-4000-8000-000000000002`, ficha `d1000000-0000-4000-8000-000000000002` |
| Distribuidora Demo Andes Verde (empresa1, Metropolitana/Santiago) | org `d0000000-0000-4000-8000-000000000011`; solicitud abierta `d2000000-0000-4000-8000-000000000001` (200 kg tomate, vence en 7 días) |
| Restaurante Demo Cocina de Barrio (empresa2, Valparaíso/Viña del Mar; favorito: Los Aromos) | org `d0000000-0000-4000-8000-000000000012` |
| Productos del catálogo | `10000000-0000-4000-8000-0000000000NN` (01 Tomate, 02 Lechuga, 03 Papa, 04 Cebolla, 05 Zanahoria, 06 Choclo, 07 Zapallo italiano, … 24 Apio) |

## 10. Agregar objetos nuevos

Toda tabla nueva en `public`: `enable row level security`, políticas `to authenticated`, y revocar
escrituras a `anon`/`authenticated` (los default privileges de Supabase otorgan ALL). Toda función nueva:
`security definer` + `set search_path = ''`, validar `auth.uid()`/membresía dentro, `revoke execute … from public, anon`
y `grant execute … to authenticated` solo si es pública. Ver `supabase/migrations/20261126000900_grants.sql`.
