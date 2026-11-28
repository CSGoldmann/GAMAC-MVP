# HortiNexo (nombre provisional) · GAMAC

MVP académico de GAMAC formado por **tres experiencias conectadas al mismo backend Supabase**:

| MVP | Carpeta | Para quién | Tecnología |
|---|---|---|---|
| 1. Web del productor | `apps/productor-web` | Horticultor o administrador de su organización: cuaderno (ventas, gastos, cobros y pagos), cuentas pendientes, cosechas e inventario, ficha comercial, oportunidades, pedidos, referencias ODEPA, calculadora de precio y exportación | Next.js 16 (App Router) + Tailwind 4 |
| 2. App Offline-First | `apps/mobile` | Productor en terreno: anota sin señal, conserva lo anotado al cerrar la app y sincroniza sin duplicar | Expo SDK 57 / React Native (Expo Snack o emulador) |
| 3. Portal de empresas | `apps/empresas-web` | Verdulería, distribuidora o restaurante: busca proveedores, ve su ficha, guarda favoritos, pide cotización, compara ofertas y sigue pedidos | Next.js 16 (App Router) + Tailwind 4 |

> **Entorno de demostración con datos ficticios.** Las organizaciones, usuarios, montos y solicitudes de la demo
> son inventados y llevan el rótulo «DEMO». Los precios de referencia ODEPA son datos públicos reales (CC BY),
> con su fecha y fuente. «HortiNexo» es un nombre provisional.

**Estado:** el código está completo y verificado en local. **Nada está desplegado todavía:** no hay un proyecto Supabase
hosted, ni sitios en Vercel, ni un Snack publicado. Ver [`docs/DESPLIEGUE.md`](docs/DESPLIEGUE.md) para hacerlo y
[`docs/ESTADO_ENTREGA.md`](docs/ESTADO_ENTREGA.md) para el estado honesto de cada criterio.

## Estructura

```text
apps/productor-web/   MVP 1 — Next.js (workspace pnpm)
apps/empresas-web/    MVP 3 — Next.js (workspace pnpm)
apps/mobile/          MVP 2 — Expo. FUERA del workspace (npm), autocontenido para Snack.
                      src/domain/ es una COPIA generada de packages/domain (no editar a mano).
packages/domain/      Reglas compartidas en TypeScript puro: dinero CLP exacto, resumen financiero,
                      unidades, estados, calculadora, sugerencias por reglas y motor de sincronización.
supabase/migrations/  Esquema, RLS, funciones RPC y datos DEMO (fuente de verdad del backend).
supabase/seed.sql     Llama a public.demo_reset().
supabase/tests/       Pruebas de base de datos en PGlite (Postgres en WASM) con un stub de Supabase,
                      más pruebas de contrato que ejecutan el código real de las apps contra ese SQL.
supabase/dist/        (generado, no versionado) hortinexo_all.sql = migraciones + seed para el SQL Editor.
scripts/              bundle-sql.mjs, create-demo-users.mjs, sync-mobile-domain.mjs, odepa/ (fetch + import).
data/odepa/           Recorte real de precios mayoristas ODEPA (8 semanas, 24 hortalizas) + SQL de importación.
contracts/            Contrato de RPC (rpc.md), convención de errores (errors.md) y ejemplos JSON.
docs/                 Implementación, despliegue, guion de demo y estado de entrega.
```

## Requisitos

- Node.js ≥ 22 (probado con 22.23) y pnpm 12 (`corepack enable` o instalación global).
- Para la app: npm (viene con Node). Para la prueba nativa: Android Studio con un emulador o un teléfono propio.
- Para desplegar: cuentas gratuitas de Supabase, Vercel y Expo (Snack).
- No hace falta Docker ni la Supabase CLI: las pruebas de base de datos corren en PGlite.

## Comandos

```sh
pnpm setup:all                     # pnpm install + npm ci en apps/mobile (la app está fuera del workspace)
pnpm test                          # dominio (vitest) + base de datos y contratos de las apps (PGlite)
                                   # (la prueba de contrato móvil necesita apps/mobile/node_modules: usa setup:all)
pnpm test:domain | pnpm test:db    # por separado
pnpm --filter productor-web dev    # http://localhost:3000 (copiar .env.example a .env.local antes)
pnpm --filter empresas-web dev     # http://localhost:3001
pnpm --filter productor-web typecheck && pnpm --filter productor-web build
pnpm --filter empresas-web typecheck && pnpm --filter empresas-web build
pnpm db:bundle                     # genera supabase/dist/hortinexo_all.sql
pnpm sync:mobile-domain            # copia packages/domain → apps/mobile/src/domain (tras cambiar el dominio)
pnpm check:mobile-domain           # valida los imports de la copia
pnpm odepa:fetch / pnpm odepa:import   # descarga controlada e importación reproducible de ODEPA

cd apps/mobile
npm install
npx tsc --noEmit && npx vitest run # tipos y pruebas propias de la app
npx expo start                     # Expo Go / emulador / web (copiar .env.example a .env)
```

Para compilar las webs sin backend real basta con valores de relleno:
`NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_placeholder`
(el build no usa la red).

## Variables de entorno

| Dónde | Variables | Nota |
|---|---|---|
| `apps/productor-web/.env.local`, `apps/empresas-web/.env.local`, Vercel | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Solo la clave **publicable** (`sb_publishable_…`). Se incorporan al compilar. |
| `apps/mobile/.env` (Expo CLI) | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | En Snack se completan en `src/config.ts` (Snack no lee `.env`). |
| Solo tu máquina, al crear usuarios | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DEMO_PASSWORD` (opcional) | La clave secreta **nunca** va en un cliente ni en el repositorio. |

## Cuentas demo

Las crea `scripts/create-demo-users.mjs` (Admin API, email confirmado y marca `app_metadata.demo = true`), y
`public.demo_reset()` arma sus organizaciones. Contraseña: la de `DEMO_PASSWORD`; si no la defines, el script usa la
contraseña por defecto escrita en él. Si el repositorio va a ser público, define tu propia `DEMO_PASSWORD`.

| Cuenta | Organización DEMO | Rol | Usar en |
|---|---|---|---|
| `productor1@demo.hortinexo.test` | Huerta Demo Los Aromos (O'Higgins, Rengo) — inventario activado, 500 kg de tomate | owner | Web del productor y app |
| `productor2@demo.hortinexo.test` | Hortalizas Demo El Peumo (Metropolitana, Buin) — sin inventario | owner | Web del productor y app |
| `empresa1@demo.hortinexo.test` | Distribuidora Demo Andes Verde (Metropolitana, Santiago) — tiene una solicitud abierta de 200 kg de tomate | buyer_admin | Portal de empresas |
| `empresa2@demo.hortinexo.test` | Restaurante Demo Cocina de Barrio (Valparaíso, Viña del Mar) — favorito: Los Aromos | buyer_admin | Portal de empresas |

Para volver al escenario inicial: `select public.demo_reset();` en el SQL Editor (ver
[`docs/GUION_DEMO.md`](docs/GUION_DEMO.md)).

## Documentación

- [`docs/DESPLIEGUE.md`](docs/DESPLIEGUE.md) — Supabase Free, Vercel Hobby, Expo Snack y prueba nativa offline, paso a paso.
- [`docs/GUION_DEMO.md`](docs/GUION_DEMO.md) — guion de la presentación conjunta (spec 6.5) con cuentas, clics y qué decir.
- [`docs/ESTADO_ENTREGA.md`](docs/ESTADO_ENTREGA.md) — checklist 6.6, matriz CA01–CA38 con evidencia, P1 y limitaciones.
- [`docs/IMPLEMENTACION.md`](docs/IMPLEMENTACION.md) — decisiones D01–D14, modelo de datos y ajustes posteriores.
- [`contracts/rpc.md`](contracts/rpc.md) y [`contracts/errors.md`](contracts/errors.md) — contrato del backend.
- [`apps/mobile/SNACK.md`](apps/mobile/SNACK.md) — cargar la app en Expo Snack y probarla sin red.
- [`data/odepa/ATRIBUCION.md`](data/odepa/ATRIBUCION.md) — origen, licencia e importación de los datos ODEPA.
- Especificación funcional: [`GAMAC_MVP_Web_Movil_Offline_First.md`](GAMAC_MVP_Web_Movil_Offline_First.md).

## Reglas que el producto respeta

- Toda escritura financiera pasa por la RPC `sync_push` (también desde la web), con identificadores generados en el
  cliente: un reintento o doble clic no duplica.
- «Entregado» no significa «cobrado»; una cosecha estimada no es existencia; «Resultado registrado» no es utilidad.
- Las sugerencias son **«Sugerencia por reglas»** (diccionario determinista). **No se liberó aprendizaje automático.**
- El comprador nunca ve costos, gastos, deudas ni contactos del proveedor (RLS + RPC con proyección comercial).
- No se muestra «stock reservado» si la organización no tiene inventario activado.
- No se inventan datos de mercado: sin un lote ODEPA importado se muestra «Sin referencias importadas».

Empresa: GAMAC. Proyecto académico; no es un servicio en producción.
