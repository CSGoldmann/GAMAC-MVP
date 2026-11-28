# HortiNexo (provisional) — Plan y contrato de implementación del MVP académico

Fuente de verdad funcional: `GAMAC_MVP_Web_Movil_Offline_First.md` (v1.3). Este archivo fija las
**decisiones de implementación** que el documento deja abiertas, para que los tres MVP y el backend
compartido sean coherentes. Si algo aquí contradice la especificación, gana la especificación y se
corrige este archivo.

Fecha: 2026-11-26. Todos los datos de demostración son **ficticios** y se rotulan «DEMO».

## 1. Estructura del repositorio

```text
apps/productor-web/     Next.js (App Router) + TS + Tailwind — MVP 1 (pnpm workspace)
apps/empresas-web/      Next.js (App Router) + TS + Tailwind — MVP 3 (pnpm workspace)
apps/mobile/            Expo / React Native + TS — MVP 2. FUERA del workspace, autocontenido (npm),
                        importable en Expo Snack. Copia de packages/domain en apps/mobile/src/domain
                        generada por `pnpm sync:mobile-domain` (no editar a mano).
packages/domain/        TypeScript puro, sin dependencias de runtime, solo imports relativos:
                        dinero exacto, resumen financiero, calculadora, unidades, estados,
                        reglas de categorías, motor de sincronización (outbox) agnóstico de storage.
supabase/migrations/    SQL versionado: tablas, RLS, funciones RPC, triggers de change_log.
supabase/seed.sql       Catálogo (productos, unidades) + `select demo_reset();`.
supabase/tests/         Paquete `@hortinexo/db-tests`: PGlite (Postgres WASM) + stub de Supabase
                        (schema auth, roles anon/authenticated/service_role, auth.uid(), auth.jwt()),
                        aplica migraciones y prueba RLS/RPC contra los criterios CA.
scripts/                bundle-sql.mjs (concatena migraciones+seed para el SQL Editor),
                        sync-mobile-domain.mjs, create-demo-users.mjs (Admin API, solo local),
                        odepa/ (importación reproducible).
contracts/              Ejemplos JSON de comandos/resultados (15.3/15.4) y openapi.yaml lógico.
docs/                   Este archivo, guía de despliegue y guion de demostración.
```

Gestor: pnpm (workspace) para webs/paquetes/tests; npm dentro de `apps/mobile`.
Node ≥ 22. No hay Docker disponible en la máquina de desarrollo: las pruebas de base usan PGlite.

## 2. Decisiones fijadas

| ID | Decisión |
|---|---|
| D01 | Toda escritura financiera (ventas, gastos, abonos, reversas, contactos, cosechas) pasa por la RPC `sync_push`, tanto desde la app como desde la web del productor (misma capa de dominio, 15.1). La web genera `operation_id` en cliente → doble clic idempotente. |
| D02 | Tablas privadas: RLS habilitado, `select` para miembros; **sin** `insert/update/delete` para `authenticated` en tablas financieras. Escrituras solo vía funciones `SECURITY DEFINER` con `set search_path = ''` (o `public, pg_temp`) que validan `auth.uid()` + membresía. |
| D03 | Importes CLP `bigint`; cantidades y precios unitarios `numeric(18,4)`; JSON con decimales como cadenas. Total de línea = `round_half_up(cantidad × precio_unitario)` al peso. El servidor recalcula y no confía en totales del cliente. |
| D04 | Idempotencia: `processed_operations(organization_id, operation_id)` + `payload_hash` = `md5(payload::jsonb::text || command)`. Mismo id+hash → resultado anterior (`duplicate`); id igual con hash distinto → `rejected` con código `IDEMPOTENCY_KEY_REUSED`. |
| D05 | Feed de cambios: tabla `change_log` alimentada por triggers con `txid = pg_current_xact_id()`. `sync_pull` solo entrega filas con `txid < pg_snapshot_xmin(pg_current_snapshot())` (transacciones ya terminadas), cursor opaco = base64 de `{txid, id}`. Así una transacción tardía nunca queda detrás del cursor (CA30). Retención 180 días → `resync_required`. |
| D06 | Directorio: `supplier_profiles` publicados visibles a miembros de organizaciones compradoras. La búsqueda usa RPC `search_suppliers` (SECURITY DEFINER) que devuelve solo la proyección comercial. Nunca lee tablas financieras. |
| D07 | Solicitudes `direct`: visibles solo al comprador y a la organización proveedora objetivo, en RLS **y** en RPC. |
| D08 | Inventario (P1) incluido en forma mínima: `stock_movements` (cosecha, salida por venta, merma, ajustes) + `reservations`. Si la organización tiene `inventory_enabled = true`, confirmar pedido reserva stock con bloqueo; si no, el pedido solo registra el compromiso comercial y la UI no muestra «stock reservado». |
| D09 | Asistencia: solo **reglas** deterministas (categorías por diccionario, extracción «gasté 35 mil en fertilizante» → borrador). Rotulado «Sugerencia por reglas». **No se libera ML** (se documenta como experimento pendiente). |
| D10 | ODEPA: importación manual reproducible (`scripts/odepa/`) con checksum, licencia, cuarentena y deduplicación por clave dimensional. Si no se obtiene el CSV real, no se inventan precios: la UI muestra «Sin referencias importadas». |
| D11 | App: almacenamiento local con interfaz única `LocalStore`. Nativo: `expo-sqlite` con transacciones. Web/Snack-web: adaptador `localStorage` (escritura atómica de un snapshot JSON) rotulado como prueba acotada (12.6). |
| D12 | Usuarios demo: creados con `scripts/create-demo-users.mjs` (Admin API con `SUPABASE_SERVICE_ROLE_KEY` local, nunca en clientes, con `app_metadata.demo = true`); `demo_reset()` construye organizaciones/membresías por email **solo** para usuarios con esa marca y email confirmado (una cuenta autorregistrada con el email demo se ignora). En PGlite se insertan en el stub `auth.users`. |
| D13 | Webs: páginas privadas dinámicas (`force-dynamic`, sin caché compartida), sesión con `@supabase/ssr` por cookies, middleware/proxy de refresco. Solo clave publicable (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`). |
| D14 | Zona horaria de presentación `America/Santiago`; fechas comerciales `date`; eventos técnicos `timestamptz` UTC. |

## 3. Modelo de datos (schema `public`)

Campos comunes en entidades privadas: `id uuid pk`, `organization_id uuid not null`, `created_by uuid`,
`created_at_server timestamptz default now()`, `updated_at_server timestamptz`, `version int not null default 1`.
Captura: `device_id uuid`, `occurred_on date`, `client_recorded_at timestamptz`.

Identidad y organizaciones
- `profiles(id → auth.users, full_name, created_at)`
- `organizations(id, name, kind 'producer'|'buyer', region, comuna, timezone default 'America/Santiago', inventory_enabled bool default false, is_demo bool default false)`
- `memberships(id, user_id, organization_id, role 'owner'|'collaborator'|'buyer_admin'|'buyer_member'|'advisor', status 'active'|'revoked', unique(user_id, organization_id))`
- `devices(id uuid cliente, user_id, organization_id, label, last_seen_at, revoked_at)`

Catálogo compartido
- `units(code pk: kg, unidad, cajon, saco, malla, atado, bandeja, docena; name, dimension 'mass'|'count'|'package', decimals)` — `atado` es `package` (8.2), igual que `UNITS` del dominio.
- `expense_categories(code pk, label, sort_order)` — mismo catálogo que `EXPENSE_CATEGORIES` del dominio; los gastos solo aceptan estos códigos.
- `products(id, name, synonyms text[], category, active)` — ~20 hortalizas comunes.
- `packaging_conversions(id, organization_id, product_id, from_unit, to_unit, factor numeric(18,4), created_by, created_at)` — sin conversión implícita (CA17).

Cuaderno (privado por organización)
- `contacts(id, organization_id, name, phone, notes, version, deleted_at)`
- `financial_documents(id, organization_id, kind 'sale'|'expense', contact_id, counterparty_name, occurred_on, due_on, currency 'CLP', total_clp bigint, status 'confirmed'|'reversed', document_role 'normal'|'reversal'|'replacement', reverses_id, replaces_id, tax_treatment 'included'|'excluded'|'not_specified', category (gastos), crop_cycle_id, notes, source 'manual'|'mobile'|'web'|'order', device_id, client_recorded_at, …comunes)`
  - Una reversa es un documento `document_role='reversal'` con el mismo `kind`, `reverses_id` = original y total igual; el original pasa a `status='reversed'`. Los reportes cuentan originales `confirmed` + `replacement` y excluyen pares revertidos (no duplican efecto, CA09).
- `document_lines(id, document_id, organization_id, product_id, concept, quantity numeric(18,4), unit_code, unit_price_clp numeric(18,4), line_total_clp bigint, category)`
- `settlements(id, organization_id, document_id, kind 'receipt'|'payment', occurred_on, amount_clp bigint >0, method 'cash'|'transfer'|'other', status 'applied'|'in_review'|'reversed', reverses_id, review_reason)`
  - `receipt` solo sobre `sale`, `payment` solo sobre `expense`. Si excede el saldo → `in_review` (no cuenta en saldos) (CA06).
- `crop_cycles(id, organization_id, product_id, name, started_on, ended_on, status)`; `cost_allocations(id, organization_id, document_line_id, crop_cycle_id, amount_clp)`.

Inventario (P1 mínimo)
- `harvest_lots(id, organization_id, product_id, crop_cycle_id, harvested_on, quality, unit_code, lot_code)`
- `stock_movements(id, organization_id, product_id, lot_id, kind 'harvest'|'sale_out'|'order_out'|'loss'|'return'|'adjustment_in'|'adjustment_out', quantity numeric>0, unit_code, source_type, source_id, reverses_id, occurred_on, unique(source_type, source_id, kind) where source_id not null)`
- `reservations(id, organization_id, order_id, product_id, quantity, unit_code, status 'active'|'consumed'|'released')`
- Vista/función `inventory_balance(org)` → existencia, reservas activas, disponible por producto/unidad.

Marketplace
- `supplier_profiles(id, organization_id unique, trade_name, description, region, comuna, offers_pickup, offers_delivery, delivery_notes, capacity_note, verification_note (texto «declarado por el proveedor» por defecto), status 'draft'|'published'|'withdrawn', published_at, updated_at, version)`
- `supplier_products(id, organization_id, supplier_profile_id, product_id, variety, unit_codes text[], formats, declared_quality, status 'active'|'inactive', updated_at)`
- `availability_listings(id, organization_id, supplier_product_id, quantity numeric, unit_code, kind 'in_stock'|'expected', available_from, available_until, status 'active'|'closed', updated_at)`
- `buyer_profiles(organization_id pk, trade_name, business_type, region, comuna, contact_person, delivery_preferences, updated_at)`
- `supplier_favorites(buyer_organization_id, supplier_profile_id, created_by, created_at, pk(buyer_organization_id, supplier_profile_id))`
- `purchase_requests(id, buyer_organization_id, product_id, variety, quantity, remaining_quantity, unit_code, quality, destination_region, destination_comuna, window_start, window_end, expires_at, payment_terms, logistics 'pickup'|'delivery'|'either', notes, audience 'open'|'direct', target_supplier_organization_id, status 'draft'|'published'|'closed'|'expired'|'cancelled', created_by, created_at, updated_at)`
  - check: `audience='direct'` ⇔ `target_supplier_organization_id is not null`.
- `offers(id, request_id, supplier_organization_id, quantity, unit_code, unit_price_clp numeric(18,4), includes_transport bool, tax_treatment, delivery_date, valid_until, quality, terms, status 'draft'|'submitted'|'selected'|'rejected'|'withdrawn'|'expired', created_by, created_at, updated_at)`
- `orders(id, request_id, offer_id unique, buyer_organization_id, supplier_organization_id, product_id, quantity, unit_code, unit_price_clp, total_clp, terms_snapshot jsonb, status 'awaiting_supplier'|'confirmed'|'delivered'|'completed'|'cancelled'|'disputed', confirm_deadline, confirmed_at, cancelled_reason, cancelled_by, created_at, updated_at, version)`
- `delivery_events(id, order_id, actor_organization_id, actor_user_id, kind 'delivered'|'received'|'discrepancy'|'note', quantity_delivered, quantity_accepted, note, created_at)`
- `order_document_links(id, order_id, organization_id, document_id, origin 'order_sale', unique(order_id, organization_id, origin))` (CA15)

ODEPA
- `import_batches(id, source_url, resource_id, file_name, sha256, license, downloaded_at, imported_at, status 'validated'|'published'|'rejected', rows_total, rows_valid, rows_quarantined, errors jsonb)`
- `price_observations(id, batch_id, observed_on, region, market, product_raw, product_id, variety, quality, unit_raw, origin, volume, price_min, price_max, price_avg, obs_key text unique)` — lectura para `authenticated`.

Técnicas
- `processed_operations(organization_id, operation_id, command, payload_hash, result jsonb, created_at, pk(organization_id, operation_id))`
- `change_log(id bigserial, txid xid8, organization_id, entity, entity_id, op 'upsert'|'delete', created_at)` — sin datos; `sync_pull` lee la fila vigente con RLS de miembro.
- `sync_conflicts(id, organization_id, operation_id, entity, entity_id, base_version, server_version, local_payload jsonb, status 'open'|'resolved', resolution, resolved_by, created_at)`
- `audit_events(id, organization_id, actor_user_id, resource, resource_id, action, reason, changed_fields jsonb, created_at)` — sin secretos; lectura solo owner.

## 4. Funciones RPC (contrato)

Todas `SECURITY DEFINER`, `search_path` fijado, `revoke execute from public, anon`, `grant execute to authenticated`;
validan `auth.uid()` y membresía activa con el rol adecuado; errores de negocio con `raise exception using errcode='P0001', message='CODIGO: mensaje en español'` **o** respuesta jsonb `{ok:false, code, message}` (elegir una convención y usarla en todas; documentarla en `contracts/`).

Cuaderno y sync
- `sync_push(p_organization_id uuid, p_device_id uuid, p_operations jsonb) → jsonb` Formato 15.3. Resultados por operación: `accepted | duplicate | conflict | rejected | dependency_pending`, con `entity_id`, `server_version`, `code`, `message`, `retryable`. Máx. 100 operaciones por lote. Comandos:
  - `create_sale`, `create_expense` — `{occurred_on, due_on?, contact_id?, counterparty_name?, category? (gasto), tax_treatment, source, notes?, lines:[{product_id?, concept?, quantity:"200.0000", unit:"kg", unit_price_clp:"600.0000"}]}`
  - `create_settlement` — `{document_id, kind:'receipt'|'payment', occurred_on, amount_clp, method}` (dependencia: documento debe existir; si no y `depends_on` pendiente → `dependency_pending`)
  - `reverse_document` — `{document_id, reason}` → rechaza `SETTLEMENTS_PENDING` si tiene abonos aplicados no revertidos.
  - `reverse_settlement` — `{settlement_id, reason}`
  - `upsert_contact` — `{name, phone?, notes?}` + `base_version` (0 = crear); versión distinta → `conflict` `VERSION_CONFLICT` + fila en `sync_conflicts`.
  - `record_harvest` — `{product_id, quantity, unit, occurred_on, quality?, lot_code?}`; `record_stock_movement` — `{product_id, kind:'loss'|'adjustment_in'|'adjustment_out'|'return', quantity, unit, occurred_on, note?}`
- `sync_pull(p_organization_id uuid, p_cursor text default null, p_limit int default 200) → jsonb {changes:[{entity, entity_id, op, data}], cursor, has_more}` o `{resync_required:true}`.
- `sync_bootstrap(p_organization_id uuid) → jsonb {snapshot:{contacts, financial_documents, document_lines, settlements, products, units}, cursor}`.
- `report_summary(p_organization_id uuid, p_from date, p_to date) → jsonb {sales_clp, receipts_clp, expenses_clp, payments_clp, receivable_clp, payable_clp, net_cash_flow_clp, recorded_result_clp, documents_count, in_review_count, formula}` (por cobrar/pagar consideran todo lo exigible hasta `p_to`).
- `price_calculator` vive en el dominio TS (no requiere servidor).

Marketplace
- `upsert_supplier_profile(p jsonb)`, `publish_supplier_profile(p_organization_id)`, `withdraw_supplier_profile(p_organization_id)` (auditan).
- `upsert_supplier_product(p jsonb)`, `upsert_availability_listing(p jsonb)` / `close_availability_listing(p_id)`.
- `search_suppliers(p_filters jsonb) → jsonb {items:[…], next_offset}` — filtros `product_id, region, comuna, available_from, available_to, unit_code, min_quantity, logistics ('pickup'|'delivery'), only_available bool, limit ≤ 50, offset`. Solo `status='published'`. Perfil sin publicaciones vigentes aparece con `has_availability=false` salvo `only_available=true` (6.4). Llamante debe ser miembro de una organización `buyer`.
- `get_supplier(p_supplier_profile_id uuid) → jsonb` ficha + productos activos + publicaciones vigentes; error `NOT_FOUND` si no publicado.
- `set_supplier_favorite(p_buyer_organization_id, p_supplier_profile_id, p_favorite bool)` idempotente; `list_supplier_favorites(p_buyer_organization_id)` → perfiles retirados aparecen como `{available:false}` sin datos comerciales (CA33).
- `create_purchase_request(p jsonb)` valida audiencia/objetivo (objetivo debe tener perfil publicado), estado `published` directo o `draft`.
- `cancel_purchase_request(p_id)`.
- `list_requests_for_supplier(p_organization_id)` — solicitudes `published` vigentes: abiertas + dirigidas a esta organización; nunca dirigidas a otro.
- `submit_offer(p jsonb)` — id generado en cliente (idempotente), solicitud vigente (`expires_at > now()`, `status='published'`), audiencia válida, una oferta activa por proveedor/solicitud; rechazo `REQUEST_EXPIRED` (CA16).
- `withdraw_offer(p_offer_id)`.
- `list_offers_for_request(p_request_id)` — comprador titular ve todas; proveedor solo la suya (CA12).
- `select_offer(p_offer_id) → order` — crea pedido `awaiting_supplier` con `confirm_deadline` (por defecto 48 h, configurable) y `terms_snapshot`.
- `confirm_order(p_order_id)` — bloquea solicitud (`for update`), valida plazo y `remaining_quantity`, reserva inventario si `inventory_enabled` (bloqueo por producto), descuenta `remaining_quantity`, cierra solicitud si llega a 0 y marca el resto de ofertas `rejected`. Error `INSUFFICIENT_STOCK` / `REQUEST_QUANTITY_EXCEEDED` / `CONFIRMATION_EXPIRED` (CA14).
- `record_delivery_event(p_order_id, p jsonb)`; `complete_order(p_order_id)` — genera **una sola** venta (`order_document_links` único) y convierte la reserva en `order_out` (CA15). Reintentos devuelven el mismo documento.
- `cancel_order(p_order_id, p_reason)` — conserva autor y motivo; libera reservas.
- `buyer_dashboard(p_buyer_organization_id) → jsonb` solicitudes, ofertas recibidas (conteo), pedidos por estado.
- `my_context() → jsonb` usuario, organizaciones y roles (para seleccionar organización activa).

Demo
- `demo_reset()` — solo `service_role`/`postgres` (revocado a `authenticated`): borra datos de organizaciones `is_demo` y recrea: 2 productores, 2 empresas, perfiles, productos, disponibilidad (incluida una cosecha **estimada**), una solicitud abierta y un cuaderno inicial pequeño. Usuarios por email:
  - `productor1@demo.hortinexo.test` → «Huerta Demo Los Aromos» (O'Higgins, Rengo), `inventory_enabled=true`, 500 kg tomate cosechado.
  - `productor2@demo.hortinexo.test` → «Hortalizas Demo El Peumo» (Metropolitana, Buin).
  - `empresa1@demo.hortinexo.test` → «Distribuidora Demo Andes Verde» (Metropolitana, Santiago).
  - `empresa2@demo.hortinexo.test` → «Restaurante Demo Cocina de Barrio» (Valparaíso, Viña del Mar).
  - Contraseña demo común: `HortiNexo-Demo-2026` (solo en script de usuarios/seed local; nunca en código cliente).

## 5. Protocolo de sincronización en la app

Ver sección 14 de la especificación. Implementación (`packages/domain/src/sync/`):
- `LocalStore` (interfaz): `transaction(fn)`, documentos locales + outbox + meta (cursor, device_id, organización).
- Guardado: en **una** transacción local, crear proyección local (estado `local`) + fila de outbox `{operation_id, command, entity_id, base_version, schema_version:1, depends_on, payload, status:'pending', attempts, next_attempt_at, last_error}`. Mostrar «Guardado en este teléfono» solo tras confirmar.
- Estados visibles: «Guardado en este teléfono», «Pendiente de enviar», «Respaldado», «Requiere revisión» (texto + icono).
- `SyncEngine.syncNow()`: ordena por dependencias, lotes ≤ 100 ops / 512 KB, `Transport.push()`; marca confirmado solo tras persistir el acuse; `duplicate` = confirmado; `conflict`/`rejected` = «Requiere revisión» con mensaje; `dependency_pending` = reintentar luego; errores de red/429/5xx → backoff exponencial con jitter; 401 → pausa y pide sesión; 403 → detener operación. Luego `pull` con cursor; aplica página + cursor en una transacción; `resync_required` → bootstrap preservando outbox.
- Disparadores: al abrir, al recuperar conectividad (NetInfo) **y** comprobar alcance real del backend, al guardar con conexión, botón «Sincronizar ahora».

## 6. Matriz de alcance para la exposición (6.6) — estado real al 2026-11-28

Detalle por criterio, con el archivo de prueba que lo respalda: [`ESTADO_ENTREGA.md`](ESTADO_ENTREGA.md). Nada está
desplegado todavía (sin Supabase hosted, Vercel ni Snack): ver [`DESPLIEGUE.md`](DESPLIEGUE.md).

| Capacidad | Estado real |
|---|---|
| Tres MVP conectados al mismo Supabase | Implementado. Los contratos de las tres apps se ejecutan contra el mismo SQL en PGlite (`supabase/tests/apps/`). **Pendiente**: crear el proyecto Supabase, desplegar en Vercel y cargar el Snack. |
| Directorio, ficha, favoritos, cotización dirigida/abierta, ofertas, pedidos | Implementado y probado en PGlite (CA12, CA14–CA16, CA31–CA36). |
| Cuaderno: ventas, gastos, cobros/pagos parciales, reversas, resumen | Implementado y probado en PGlite y en el dominio (CA03–CA09). |
| Offline real en app | Adaptador web (`localStorage`) probado en unidad y en navegador headless. Nativo con `expo-sqlite`: implementado, **sin ejecutar** en emulador o teléfono. |
| Inventario P1 mínimo y reservas | Implementado si `inventory_enabled`; probado en PGlite (CA14, CA15). |
| ODEPA | Datos reales importados por SQL reproducible (13 573 observaciones, CC BY); publicación al aplicar la última parte; intentos fallidos registrados (CA20, CA21). App móvil: sin referencias (diferido). |
| Calculadora de precio | Implementada (dominio + web del productor); CA18/CA19 en unidad. |
| Exportación | `export_notebook`: solo owner, auditada (CA28). |
| Asistencia | Reglas deterministas («Sugerencia por reglas»); **ML no liberado**. |
| Cifrado de base local (SQLCipher), voz, OCR, pagos, revisión ODEPA programada | Pendiente / fuera de alcance. |

## 7. Ajustes tras la revisión adversarial (2026-11-26)

Cambios justificados respecto de lo anterior. Las pruebas de regresión están en `supabase/tests/review/` (incluidas
en `pnpm test:db`) y en `packages/domain/tests/review.business.test.ts`.

- **Dependencias tras un conflicto (contrato dominio ↔ SQL).** Un `conflict` con `server_version` significa que
  la entidad existe en el servidor (contacto editado en otro dispositivo, abono guardado `in_review`). El SQL ya no
  responde `DEPENDENCY_FAILED` a quien depende de esa operación. El dominio no la declara en `depends_on`
  (solo las pendientes, y la operación en revisión solo si el registro nunca llegó al servidor). Un comando nuevo
  sobre un registro en revisión descarta la operación en conflicto (`discarded`) y fija `server_version` con la
  versión que informó el conflicto.
- **CA06 desde el teléfono.** `reverseSettlementCommand` admite abonos `in_review` (igual que
  `cmd_reverse_settlement`). `reverseDocumentCommand` bloquea con `SETTLEMENTS_PENDING` también si hay abonos en
  revisión (regla del SQL, 9.3: hay que resolverlos antes de corregir).
- **Validaciones iguales en ambos canales (D01, 15.1).** Total del documento > 0 (`TOTAL_NOT_POSITIVE`, más
  `check (total_clp > 0)`); categoría de gasto obligatoria y del catálogo (`CATEGORY_REQUIRED`); `source` del
  cliente solo `manual|mobile|web`; `counterparty_name` ≤ 160 (`TEXT_LIMITS` del dominio). Los datos DEMO y los
  ejemplos de `contracts/` usan `fertilizantes` en vez de `insumos`.
- **Proyección local.** El payload de venta, gasto y abono incluye `client_recorded_at`; el JSON de
  `harvest_lots` incluye `quantity` (desde su movimiento `harvest`).
- **Estados del pedido ≡ `ORDER_TRANSITIONS`.** `complete_order` solo desde `delivered|disputed` (antes también
  desde `confirmed`); `cancel_order` también desde `disputed`, conservando los eventos y liberando la reserva
  activa; devuelve saldo a la solicitud solo si no hubo entrega física.
- **Calculadora (CA18/CA19).** Los costos aceptan formato es-CL (`«300.000»` = 300.000 pesos, `«$300.000»`,
  `«300 mil»`). Una cantidad o porcentaje como `«1.200»` es ambiguo y se rechaza con `AMBIGUOUS_NUMBER`.
- **Privilegios.** Se revoca `MAINTAIN` (PG17+) a `authenticated`/`anon`. En `supplier_profiles`,
  `purchase_requests`, `offers`, `orders` y `delivery_events` la Data API solo entrega columnas comerciales (sin
  `created_by`, `cancelled_by`, `actor_user_id`); en esas tablas el cliente debe nombrar columnas (no `select('*')`).

## 8. Integración final (2026-11-28, migración `20261127000200_integration.sql`)

Huecos que reportaron las apps al construirse y revisarse, resueltos en el backend (sin editar migraciones
anteriores; pruebas en `supabase/tests/test/integration.test.ts`):

- `get_order(p_order_id)`; `export_notebook(...)` (owner + `audit_events`); `odepa_markets()`.
- `submit_offer` persiste `expired` en la oferta propia vencida antes de validar (ya no bloquea otra).
- `offer_json` + `supplier_profile_status`/`supplier_available`; `buyer_dashboard` con conteo efectivo de ofertas
  y `awaiting_supplier_overdue_count`.
- `search_suppliers` compara región/comuna con `private.zone_key` (sin mayúsculas, tildes ni espacios extra).
- `publish/withdraw_supplier_profile` solo `owner`.
- ODEPA: `odepa_finish` publica solo con todas las partes (`outcome='partial'` mientras tanto); `import_attempts` +
  `private.odepa_record_attempt` (generado por `scripts/odepa/fetch.mjs --attempt-sql`); `odepa_status` agrega
  `import_in_progress` y `last_check_*`.
- Dominio: `CommandName` incluye `delete_contact`.

Los huecos descartados, con su justificación, están en [`ESTADO_ENTREGA.md`](ESTADO_ENTREGA.md).
