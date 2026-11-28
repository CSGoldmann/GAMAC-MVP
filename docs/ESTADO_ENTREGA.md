# Estado de la entrega — HortiNexo (nombre provisional) · GAMAC

Fecha de corte: 2026-11-28. Este documento dice **qué se comprobó y cómo**, sin adornos. Úsalo para decidir qué
presentar como real y qué rotular como pendiente (spec 6.5 y 6.6).

## Leyenda de estados

| Estado | Significado |
|---|---|
| **Probado en PGlite** | Prueba automática que ejecuta el SQL real (migraciones, RLS, RPC) en Postgres WASM con un stub de Supabase (roles `anon`/`authenticated`/`service_role`, `auth.uid()`). Incluye las pruebas de contrato que llaman al **código real** de las apps contra ese SQL. |
| **Probado en unidad (dominio/app)** | Prueba automática de `packages/domain` o de `apps/mobile` (adaptador web, motor de sincronización con transporte falso). |
| **Implementado, sin prueba automática** | Existe en el código y compila, pero ninguna prueba lo ejercita. |
| **Pendiente de verificar en Supabase hosted o dispositivo** | Depende de un proyecto Supabase real, de Vercel/Snack o de un emulador/teléfono, que aún no existen o no se usaron. |
| **Fuera de alcance** | No forma parte de esta entrega académica. |

Ningún criterio se ha probado contra **Supabase hosted** ni en un **emulador o teléfono**: nada está desplegado.

## Verificación ejecutada (salida real, 2026-11-28)

| Comando | Resultado |
|---|---|
| `pnpm -r test` | dominio: 8 archivos, **117 pruebas** OK · base de datos + contratos de apps: 15 archivos, **229 pruebas** OK |
| `pnpm --filter productor-web typecheck && build` (env de relleno) | sin errores; 21 rutas + Proxy |
| `pnpm --filter empresas-web typecheck && build` (env de relleno) | sin errores; 14 rutas + Proxy |
| `apps/mobile`: `npx tsc --noEmit` · `npx vitest run` | 0 errores · 2 archivos, **26 pruebas** OK |
| `apps/mobile`: `npx expo export --platform web` | bundle web de 1,4 MB exportado (salida borrada después) |
| `node scripts/sync-mobile-domain.mjs --check` | 14 archivos con imports válidos |
| `node scripts/bundle-sql.mjs` | `supabase/dist/hortinexo_all.sql` con **11 migraciones + seed**; `test/bundle.test.ts` lo aplica como un solo script sobre una base vacía y comprueba que el archivo en disco está al día |

Archivos de prueba principales (todas las rutas relativas a la raíz):

- `supabase/tests/test/` — `setup`, `security`, `sync`, `feed`, `marketplace`, `odepa`, `contracts`, `bundle`, `integration`.
- `supabase/tests/review/` — regresiones de la revisión adversarial (`business`, `security`, `sync-integration`).
- `supabase/tests/apps/` — contratos ejecutados de `productor-web`, `empresas-web` y `mobile`.
- `packages/domain/tests/` — dinero, finanzas, precios, unidades, estados, reglas, sincronización.
- `apps/mobile/tests/` — `offline-web.test.ts`, `review-fixes.test.ts`.

## Checklist de exposición (spec 6.6)

| Comprobación | Estado | Evidencia / qué falta |
|---|---|---|
| Acceso a los tres MVP | Pendiente de verificar en Supabase hosted o dispositivo | Las dos webs compilan; la app exporta para web. Falta desplegar en Vercel y cargar el Snack ([`DESPLIEGUE.md`](DESPLIEGUE.md)). |
| Base compartida (registro de la app visible en la web) | Probado en PGlite · Pendiente en hosted | `supabase/tests/apps/mobile.contract.test.ts` (sync real → `financial_documents` una vez; venta web → teléfono por `sync_pull`); `review/sync-integration.review.test.ts`. |
| Descubrimiento empresarial | Probado en PGlite | `test/marketplace.test.ts` (CA31), `apps/empresas-web.contract.test.ts` (guion 6.5 pasos 1–2). |
| Cotización (empresa solicita, productor responde, empresa ve la respuesta) | Probado en PGlite | `apps/empresas-web.contract.test.ts` (pasos 4–7), `apps/productor-web.contract.test.ts` (ofertas y pedidos). |
| Separación de información | Probado en PGlite | `test/security.test.ts` (CA12), `review/security.review.test.ts`, `apps/empresas-web.contract.test.ts` («seguridad del portal»). |
| Alcance offline | Probado en unidad (adaptador web) · **Pendiente en dispositivo** | `apps/mobile/tests/offline-web.test.ts` (guardar sin red → reinicio → sincronizar sin duplicar). La ruta nativa `expo-sqlite` no se ejecutó en emulador ni teléfono. |
| Datos de prueba reiniciables | Probado en PGlite · Pendiente en hosted | `demo_reset()` en `test/setup.test.ts` y en el arranque de cada suite; `scripts/create-demo-users.mjs` no se ejecutó contra un proyecto real. |

## Matriz de criterios de aceptación (spec 17.2)

| CA | Criterio (resumen) | Estado | Evidencia |
|---|---|---|---|
| CA01 | Venta en modo avión persiste tras reiniciar; resumen local coincide | Probado en unidad (dominio/app) · Pendiente en dispositivo | `packages/domain/tests/sync.test.ts` («CA01 simulado»), `apps/mobile/tests/offline-web.test.ts`, `review/sync-integration.review.test.ts`. Nativo (SQLite + cierre real): sin ejecutar. |
| CA02 | Gasto offline se confirma al volver la red y aparece una vez en web | Probado en PGlite · Pendiente en dispositivo/hosted | `review/sync-integration.review.test.ts` («CA01/CA02»), `apps/mobile.contract.test.ts`. |
| CA03 | Respuesta perdida + 10 reintentos → un documento | Probado en PGlite | `test/sync.test.ts`, `review/sync-integration.review.test.ts`, `packages/domain/tests/sync.test.ts`. |
| CA04 | Misma clave, payload distinto → rechazo | Probado en PGlite | `test/sync.test.ts` (`IDEMPOTENCY_KEY_REUSED`). |
| CA05 | Venta 120.000, cobros 50.000 y 20.000 | Probado en PGlite | `test/sync.test.ts`, `packages/domain/tests/finance.test.ts`. |
| CA06 | Abonos que exceden el saldo desde dos dispositivos | Probado en PGlite (secuencial) | `test/sync.test.ts`, `review/sync-integration.review.test.ts`. Concurrencia real no probada (PGlite es una sola conexión). |
| CA07 | Gasto 35.000 con pago 10.000 | Probado en PGlite | `test/sync.test.ts`, `packages/domain/tests/finance.test.ts`. |
| CA08 | Conflicto de edición de contacto | Probado en PGlite | `test/sync.test.ts`, `packages/domain/tests/sync.test.ts`, `apps/productor-web.contract.test.ts` (resolución en «Requiere revisión»). |
| CA09 | Corrección de venta: reversa trazable, sin duplicar efecto | Probado en PGlite | `test/sync.test.ts`, `packages/domain/tests/finance.test.ts`. |
| CA10 | Falla de almacenamiento local → sin éxito falso | Probado en unidad (dominio/app) · Pendiente en dispositivo | `apps/mobile/tests/offline-web.test.ts`, `review-fixes.test.ts`. En SQLite nativo: sin ejecutar. |
| CA11 | Acceso cruzado a ID, exportación o cursor de otra cuenta | Probado en PGlite | `test/security.test.ts`, `test/feed.test.ts` (cursor), `test/integration.test.ts` (`get_order`, `export_notebook`). |
| CA12 | Comprador no lee costos ni ofertas ajenas | Probado en PGlite | `test/security.test.ts`, `test/marketplace.test.ts`. |
| CA13 | Móvil sin señal intenta confirmar pedido | Implementado, sin prueba automática | La app muestra pedidos en solo lectura con «Confirmar pedido requiere conexión»; confirmar solo existe como RPC online (`confirm_order`). Las ofertas sin red: `apps/mobile.contract.test.ts` («sin red: submit_offer no envía y lo dice»). |
| CA14 | Dos confirmaciones compiten por la misma existencia | Probado en PGlite (secuencial) | `test/marketplace.test.ts` (`INSUFFICIENT_STOCK`). El bloqueo (advisory lock) no se probó con conexiones concurrentes. |
| CA15 | Entrega/venta repetida → un vínculo, una salida de stock | Probado en PGlite | `test/marketplace.test.ts`, `apps/productor-web.contract.test.ts`. |
| CA16 | Solicitud vence con oferta offline → rechazo, conserva borrador | Probado en PGlite | `test/marketplace.test.ts`, `review/business.review.test.ts`. |
| CA17 | Sin conversión implícita cajón ↔ kg | Probado en PGlite | `test/marketplace.test.ts` (`UNIT_MISMATCH`), `test/odepa.test.ts` (`kg_per_unit`), `packages/domain/tests/units.test.ts`. |
| CA18 | Calculadora: costo 500/kg, recargo 600, margen 625 | Probado en unidad (dominio/app) | `packages/domain/tests/pricing.test.ts`. |
| CA19 | Cantidad cero o costos incompletos → explica, sin división por cero | Probado en unidad (dominio/app) | `packages/domain/tests/pricing.test.ts`, `review.business.test.ts`. |
| CA20 | Reimportar ODEPA no duplica; deja historial | Probado en PGlite | `test/odepa.test.ts` (fixtures y datos reales), `test/integration.test.ts` (por partes). |
| CA21 | ODEPA cambia columnas o falla descarga → retiene versión válida, avisa, alerta | Probado en PGlite | `test/odepa.test.ts` (rechazo por columnas, licencia, codificación); `test/integration.test.ts` (intento fallido registrado y visible en `odepa_status`). La revisión diaria programada no existe (manual). |
| CA22 | Sin señal, referencia ODEPA descargada muestra fecha original | Web: Probado en PGlite · App: no implementado | La web del productor muestra fecha de observación, mercado, unidad y fecha de descarga (`apps/productor-web.contract.test.ts`). La app **no** descarga referencias ODEPA (diferido). |
| CA23 | Propuesta ambigua → pide revisión, no confirma sola | Probado en unidad (dominio/app) | `packages/domain/tests/assist.test.ts` (reglas). Aplica a reglas: no hay modelo ML. |
| CA24 | Modelo corrupto o incompatible no se activa | Fuera de alcance | No se liberó ML (no hay modelo que instalar). |
| CA25 | Cursor vencido con pendientes → bootstrap conserva cola | Probado en PGlite | `test/feed.test.ts`, `packages/domain/tests/sync.test.ts`. |
| CA26 | Membresía revocada → operaciones bloqueadas al reconectar | Probado en PGlite · Pendiente en dispositivo | `test/sync.test.ts` (servidor). Política de datos locales en la app (detener la cola ante 403): sin prueba en dispositivo. |
| CA27 | Restauración desde respaldo con integridad verificada | Fuera de alcance | No se ensayó un simulacro de restauración (el plan Free no ofrece restauración a un punto en el tiempo). |
| CA28 | Exportación del cuaderno: CSV documentado, solo datos autorizados | Probado en PGlite | `test/integration.test.ts` (`export_notebook`: solo owner, auditado, paginado), `apps/productor-web.contract.test.ts` (CSV con BOM y columnas). |
| CA29 | Pruebas de usabilidad con participantes | Pendiente de verificar en Supabase hosted o dispositivo | Requiere sesiones con personas; no se ejecutaron. |
| CA30 | Commit tardío no queda detrás del cursor | Probado en PGlite (simulado) | `test/feed.test.ts` (PGlite no tiene transacciones concurrentes reales: se simula con el snapshot). |
| CA31 | Ficha + disponibilidad; empresa filtra por producto y comuna | Probado en PGlite | `test/marketplace.test.ts`, `test/integration.test.ts` (comuna sin tildes/mayúsculas), `apps/empresas-web.contract.test.ts`. |
| CA32 | Cosecha estimada no se presenta como stock | Probado en PGlite | `test/marketplace.test.ts`, `apps/empresas-web.contract.test.ts`. |
| CA33 | Ficha retirada: fuera de búsquedas, favorito «no disponible», pedidos intactos | Probado en PGlite | `test/marketplace.test.ts`, `review/security.review.test.ts`, `test/integration.test.ts` (`supplier_available=false` en ofertas). |
| CA34 | Favoritos aislados y sin duplicados | Probado en PGlite | `test/marketplace.test.ts`, `review/security.review.test.ts`. |
| CA35 | Cotización dirigida solo para comprador y proveedor objetivo | Probado en PGlite | `test/marketplace.test.ts`, `review/security.review.test.ts`. |
| CA36 | Tablero y ficha solo con datos propios/comerciales | Probado en PGlite | `test/marketplace.test.ts`, `review/security.review.test.ts`, `apps/empresas-web.contract.test.ts`. |
| CA37 | Demostración integrada de los tres MVP con backend compartido | Pendiente de verificar en Supabase hosted o dispositivo | Los contratos de las tres apps se ejecutan contra el mismo SQL en PGlite, pero la demo real requiere el despliegue. Si solo se muestra una demo visual, este criterio queda pendiente (spec). |
| CA38 | Actualizar la app en emulador/teléfono con pendientes | Pendiente de verificar en Supabase hosted o dispositivo | Implementado: esquema local versionado con `PRAGMA user_version` (`apps/mobile/src/storage/sqliteStore.ts`). No se ejecutó en dispositivo. |

## Prioridades P1 (spec 6.1)

| Componente P1 | Estado |
|---|---|
| Cosechas e inventario transaccional simple | **Liberado** en forma mínima: cosechas, movimientos, reservas al confirmar y salida al entregar, solo si la organización tiene `inventory_enabled` (productor1 sí, productor2 no). |
| Referencias ODEPA descargables | **Liberado en la web del productor** con datos reales (8 semanas, 24 hortalizas, licencia CC BY). En la app: **diferido** (no descarga referencias). Importación manual reproducible; revisión diaria automática: diferida. |
| Calculadora de costos y precio | **Liberado** (dominio + web del productor). |
| Sugerencias locales por reglas | **Liberado**: categorías de gasto y entrada rápida «gasté 35 mil en fertilizante», rotuladas «Sugerencia por reglas», en web y app. |
| Experimento de clasificador ML local | **No liberado.** No hay modelo; se entrega la alternativa de reglas (spec 6.1: «no se liberó ML productivo»). |

P2 (voz, OCR, pronósticos, pagos, logística, mensajería), cifrado de la base local (SQLCipher) y publicación en
tiendas: fuera de alcance.

## Cambios de la integración final (migración `20261127000200_integration.sql`)

Huecos de backend que reportaron las apps y se implementaron, con prueba en `supabase/tests/test/integration.test.ts`
y adaptación de las apps:

- `get_order(p_order_id)`: detalle de pedido sin descargar `list_orders` (ambas webs).
- `submit_offer`: una oferta propia vencida ya no bloquea enviar otra (la web del productor dejó de exigir retirarla).
- `offer_json` con `supplier_profile_status`/`supplier_available` (el portal marca «Proveedor retirado del directorio»).
- `buyer_dashboard`: «Respuestas por revisar» cuenta solo ofertas vigentes de solicitudes vigentes;
  `awaiting_supplier_overdue_count` (el inicio del portal ya no descarga todos los pedidos).
- `search_suppliers`: región y comuna sin distinguir mayúsculas, tildes ni espacios (`private.zone_key`).
- `publish/withdraw_supplier_profile`: solo owner (el colaborador no administra la ficha, spec §5).
- `export_notebook`: exportación solo para owner y auditada (la web del productor exporta con esta RPC).
- `odepa_markets()` + índice: el filtro «Mercado» en una sola llamada.
- ODEPA por partes: el lote se publica al aplicar la última parte; `odepa_status` informa la carga en curso.
- `import_attempts` + `private.odepa_record_attempt` + `fetch.mjs --attempt-sql`: una descarga fallida queda
  registrada y la web lo avisa (CA21).
- Dominio: `delete_contact` agregado a `CommandName` (copia móvil regenerada).

Huecos descartados y por qué:

- Lista paginada de solicitudes del comprador: `buyer_dashboard.requests` no tiene tope, así que no se pierden
  solicitudes; a escala de demo no hace falta paginar.
- Equivalencias de presentación (`packaging_conversions`) visibles al comprador: son datos privados del proveedor y
  CA17 prohíbe convertir implícitamente; la comparación advierte «No comparable».
- «Aplicar el abono por el saldo real» en un conflicto: el flujo soportado (revertir el abono en revisión y
  registrar uno nuevo) conserva la trazabilidad (9.3); un ajuste automático la ocultaría.
- RPC `ping()`: la app usa `/auth/v1/health` y exige JSON; queda como verificación en hosted.
- Catálogo incremental por `sync_pull`: el catálogo es compartido y casi estático; se renueva en el bootstrap.
- Sesión offline de 30 días aplicada en servidor: depende de la configuración de sesiones de Supabase Auth; queda
  como aviso del cliente.
- Comando compuesto venta+abono y `invalidate()` en el `SnapshotStore` del dominio: la app ya lo resuelve con una
  transacción conjunta probada; cambiar el dominio no aporta a esta entrega.
- Revisión ODEPA diaria programada, `odepa_series` y rango del archivo en `odepa_status`: mejoras posteriores; la
  importación manual es reproducible (D10).
- Vista de productos del proveedor con conteo de publicaciones: la web lo une en el cliente con dos lecturas.
- Confirmar/entregar/completar pedidos desde la app: decisión de alcance (spec 6.2: confirmar requiere conexión);
  se hace en la web.

## Limitaciones conocidas

- **Sin Supabase hosted:** ninguna llamada real a Auth (sesión, cookies, `getClaims`, refresco de token), PostgREST
  (filtros `.in/.is/.ilike`, recursos embebidos, `max-rows`) ni a las RPC desde un navegador. Las pruebas de contrato
  emulan supabase-js sobre PGlite.
- **Sin dispositivo:** la ruta nativa (`expo-sqlite`, transacciones exclusivas, migración local, cierre completo en
  modo avión, `NetInfo`) no se ejecutó. Solo se probó el adaptador web (`localStorage`) en Node y en un navegador
  headless.
- **Concurrencia solo secuencial:** PGlite es una sola conexión; CA06, CA14 y CA30 se prueban en orden o simulando
  el snapshot, no con transacciones simultáneas reales.
- **Sin auditoría WCAG con herramientas** ni pruebas de interfaz automatizadas (Playwright) en las webs.
- La lectura RLS del cuaderno sigue abierta a todos los miembros de la organización (el colaborador la necesita
  para operar): lo que se restringe y audita es la **exportación**.
- Las referencias ODEPA terminan el 2026-11-20 (última publicación de la fuente al descargar); no se actualizan solas.
- El registro público de Supabase debe desactivarse **a mano** en el panel ([`DESPLIEGUE.md`](DESPLIEGUE.md) §1.3).
- El plan Free de Supabase pausa el proyecto por inactividad: revisarlo antes de la exposición.
