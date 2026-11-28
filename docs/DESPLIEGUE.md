# Despliegue paso a paso — HortiNexo (nombre provisional) · GAMAC

Objetivo de la entrega académica (spec 6.6): **dos webs en Vercel y una app en Expo Snack, las tres conectadas al
mismo proyecto Supabase**, con datos ficticios.

> **Estado actual: no se ha desplegado nada.** No existe todavía el proyecto Supabase hosted, ni los dos proyectos
> de Vercel, ni un Snack. Todo lo que sigue lo debes hacer tú, a mano, con tus cuentas. El código ya está probado en
> local (ver [`ESTADO_ENTREGA.md`](ESTADO_ENTREGA.md)), pero **ninguna prueba se ha ejecutado contra un Supabase real**:
> después de desplegar, haz las comprobaciones del final de cada sección.

Resumen de lo que haces a mano (marca cada punto):

- [ ] 1. Crear el proyecto Supabase (plan Free) y aplicar el SQL.
- [ ] 2. **Desactivar el registro público** y configurar las URL de Auth.
- [ ] 3. Crear los usuarios demo en tu máquina con la clave secreta y ejecutar `demo_reset()`.
- [ ] 4. (Opcional, recomendado) Importar las referencias ODEPA.
- [ ] 5. Crear dos proyectos en Vercel (Hobby) con sus variables `NEXT_PUBLIC_*`.
- [ ] 6. Volver a Supabase y registrar las URL de Vercel en Auth.
- [ ] 7. Cargar la app en Expo Snack con la URL y la clave publicable.
- [ ] 8. (Opcional) Prueba nativa offline en tu emulador o teléfono.
- [ ] 9. Ensayar el guion ([`GUION_DEMO.md`](GUION_DEMO.md)) y abrir el proyecto Supabase el día anterior (pausa por inactividad).

Claves: el panel de Supabase entrega una clave **publicable** (`sb_publishable_…`, antes «anon») y una **secreta**
(`sb_secret_…`, antes «service_role»). Las apps usan **solo la publicable**. La secreta solo se usa en tu terminal
para crear los usuarios demo y no se guarda en ningún archivo del repositorio, en Vercel ni en Snack.

---

## 1. Supabase (plan Free)

### 1.1 Crear el proyecto

1. Entra a <https://supabase.com/dashboard> → **New project**.
2. Organización: la tuya (plan Free). Nombre: por ejemplo `hortinexo-demo`. Región: la más cercana a Chile que
   ofrezca el panel (p. ej. São Paulo). Guarda la contraseña de la base de datos en tu gestor de contraseñas.
3. Espera a que el proyecto quede activo.
4. En **Project Settings → API Keys** (o **API**) anota:
   - **Project URL** (`https://<ref>.supabase.co`),
   - la **publishable key** (para las apps),
   - la **secret key** o la `service_role` heredada (solo para el paso 3, en tu máquina).

### 1.2 Aplicar el esquema, RLS, funciones y catálogo

Opción A — **SQL Editor** (no requiere instalar nada):

```sh
pnpm install
pnpm db:bundle        # genera supabase/dist/hortinexo_all.sql (11 migraciones + seed)
```

1. En el panel: **SQL Editor → New query**.
2. Pega el contenido completo de `supabase/dist/hortinexo_all.sql` (≈ 280 KB) y ejecuta (**Run**).
3. Debe terminar sin errores. Al final ejecuta `select public.demo_reset();`: como aún no hay usuarios demo,
   responde con avisos (NOTICE) y no crea organizaciones. Es lo esperado.

Este archivo es para un proyecto **nuevo**: no es idempotente sobre una base ya migrada. Si te equivocas, lo más
simple es borrar el proyecto y crear otro.

Opción B — **Supabase CLI** (si la tienes instalada): `supabase link --project-ref <ref>` y luego
`supabase db push`. Aplica `supabase/migrations/*.sql` en orden; **no** ejecuta `seed.sql` (no hace falta: el
catálogo viene en la migración 0150 y `demo_reset()` lo ejecutas en el paso 3).

Comprobación (SQL Editor):

```sql
select count(*) as productos from public.products;            -- 24
select count(*) as categorias from public.expense_categories; -- 8
select proname from pg_proc where pronamespace = 'public'::regnamespace
  and proname in ('sync_push', 'search_suppliers', 'get_order', 'export_notebook', 'odepa_markets');  -- 5 filas
```

### 1.3 Autenticación: desactivar el registro público y configurar URL

1. **Authentication → Sign In / Providers** (o **Providers → Email**): deja habilitado el inicio de sesión con
   email y contraseña y **desactiva «Allow new users to sign up»** (registro público). La demo solo usa las cuentas
   creadas por el script; además `demo_reset()` ignora cualquier cuenta autorregistrada con un email demo.
2. **Authentication → URL Configuration**:
   - **Site URL**: por ahora `http://localhost:3000`; en el paso 6 la cambias por la URL de Vercel de la web del
     productor.
   - **Redirect URLs**: `http://localhost:3000/**` y `http://localhost:3001/**` (luego agregas las de Vercel).
   Las webs usan contraseña (no enlaces mágicos), así que estas URL solo importan para correos de Auth; aun así
   conviene dejarlas correctas.

### 1.4 Aviso del plan Free

- Un proyecto Free **se pausa tras un período de inactividad** (del orden de una semana; revisa la política
  vigente en la documentación de Supabase). Pausado, las tres apps fallan al iniciar sesión.
- **El día anterior a la presentación** entra al panel, confirma que el proyecto está activo (o restáuralo con
  **Restore project**) y prueba un inicio de sesión.
- Hay límites de tamaño (base de datos y transferencia). Los datos demo y las 13 573 observaciones ODEPA caben
  holgadamente.

---

## 2. Usuarios demo y datos iniciales (en tu máquina)

```sh
pnpm install   # instala @supabase/supabase-js en la raíz, que usa el script
SUPABASE_URL=https://<ref>.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=<clave secreta> \
DEMO_PASSWORD='<elige una contraseña para la demo>' \
node scripts/create-demo-users.mjs --reset
```

- Crea `productor1@`, `productor2@`, `empresa1@` y `empresa2@demo.hortinexo.test` con email confirmado y la marca
  `app_metadata.demo = true`, y con `--reset` ejecuta `public.demo_reset()`.
- Si no defines `DEMO_PASSWORD`, usa la contraseña por defecto escrita en el script. Si el repositorio será público,
  define la tuya.
- Ejecuta esto **solo en tu computador**: no pegues la clave secreta en archivos, chats ni en Vercel/Snack. Al
  terminar, cierra la terminal (o borra la variable del historial).
- Si una cuenta demo existe sin la marca (alguien se registró con ese email), el script lo avisa y no la usa:
  elimínala en **Authentication → Users** y vuelve a ejecutar.

Sin `--reset`, ejecuta en el SQL Editor:

```sql
select public.demo_reset();
```

Comprobación:

```sql
select name, kind, region, comuna, inventory_enabled from public.organizations order by name;  -- 4 organizaciones DEMO
select status, trade_name from public.supplier_profiles;                                       -- 2 fichas published
```

**Reiniciar la demo** en cualquier momento: `select public.demo_reset();` (borra y recrea solo las organizaciones
DEMO; los teléfonos ya vinculados harán una resincronización completa la próxima vez).

---

## 3. Referencias ODEPA (opcional, recomendado)

El repositorio trae un recorte **real** de precios mayoristas ODEPA (CC BY; 2026-09-28 a 2026-11-20, 24 hortalizas,
13 573 observaciones) ya convertido a SQL. Sin esto, la web muestra «Sin referencias importadas» (no se inventan
precios).

1. En el SQL Editor ejecuta, **en orden**, `data/odepa/sql/odepa_f9433fc3_part01.sql` … `part06.sql`
   (≈ 820 KB cada uno; ábrelos, copia y ejecuta uno por vez). También puedes usar `psql` con la cadena de conexión
   del proyecto: `psql "<connection string>" -f data/odepa/sql/odepa_f9433fc3_part01.sql` (y así con cada parte).
2. El lote se publica **al aplicar la parte 6**. Antes, las apps siguen sin verlo y la web informa «actualización en
   curso». Reejecutar una parte no duplica (CA20).
3. Comprobación: `select status, rows_valid, observed_from, observed_to from public.import_batches;` → `published`.

Actualizar con una descarga nueva (reproducible): ver [`data/odepa/ATRIBUCION.md`](../data/odepa/ATRIBUCION.md)
(`pnpm odepa:fetch --attempt-sql …` → `pnpm odepa:import …` → aplicar el SQL generado). La revisión diaria
automática no está implementada: es un paso manual.

---

## 4. Vercel (plan Hobby): dos proyectos

Requisito: el repositorio en GitHub, GitLab o Bitbucket (puede ser privado). Las dos webs dependen de
`packages/domain` (`"@hortinexo/domain": "workspace:*"`), así que Vercel debe instalar el **monorepo pnpm** completo.

Para **cada** web (primero `apps/productor-web`, luego `apps/empresas-web`):

1. <https://vercel.com/new> → importa el repositorio.
2. **Root Directory**: `apps/productor-web` (o `apps/empresas-web`). Deja activada la opción de incluir archivos
   fuera del Root Directory (la necesita `packages/domain`).
3. **Framework Preset**: Next.js (lo detecta solo). Build Command `next build` y Output por defecto.
4. **Install Command**: por defecto. Vercel detecta pnpm por `pnpm-lock.yaml` (lockfile v9) en la raíz e instala el
   workspace. El `package.json` raíz fija `packageManager: pnpm@12.15.0`; si el log de build muestra un error de
   versión de pnpm, agrega la variable `ENABLE_EXPERIMENTAL_COREPACK=1` para que Vercel use esa versión.
5. **Node.js Version** (Settings → General): 22.x o superior.
6. **Environment Variables** (Production y Preview):
   - `NEXT_PUBLIC_SUPABASE_URL` = Project URL de Supabase
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = publishable key
   Estas variables se incorporan al compilar: si las cambias, vuelve a desplegar (**Redeploy**).
7. **Deploy**. Anota la URL (p. ej. `https://hortinexo-productor.vercel.app` y `https://hortinexo-empresas.vercel.app`).

Comprobación de cada web:

- `/login` carga y muestra el banner «Entorno de demostración — datos ficticios».
- Productor: entra con `productor1@demo.hortinexo.test` → **Inicio** muestra el resumen del cuaderno DEMO.
- Empresas: entra con `empresa1@demo.hortinexo.test` → **Inicio de compras** muestra la solicitud de 200 kg de tomate.
- Una cuenta de productor en el portal de empresas ve «Esta cuenta pertenece a un productor; usa la web del
  productor» y una cuenta de empresa en la web del productor ve «Esta cuenta pertenece a una empresa compradora;
  usa el portal empresarial».

## 5. Volver a Supabase: URL definitivas de Auth

**Authentication → URL Configuration**:

- **Site URL**: la URL de Vercel de la web del productor.
- **Redirect URLs**: agrega `https://<productor>.vercel.app/**` y `https://<empresas>.vercel.app/**` (conserva las
  de localhost si seguirás probando en local).

---

## 6. Expo Snack (app móvil)

Las instrucciones detalladas están en [`apps/mobile/SNACK.md`](../apps/mobile/SNACK.md). En resumen:

1. En `apps/mobile/src/config.ts` completa `MANUAL_SUPABASE_URL` y `MANUAL_SUPABASE_PUBLISHABLE_KEY` (Snack no lee
   `.env`). Solo la clave **publicable**; la app rechaza una clave secreta.
2. Carga `apps/mobile` en <https://snack.expo.dev> (importar desde un repositorio git público o subir los archivos a
   mano), con **SDK 57**.
3. Prueba en la vista web del Snack y, si quieres, en tu teléfono con Expo Go (QR).
4. Decide si guardas el Snack y con qué visibilidad: un Snack guardado queda en los servidores de Expo.

Qué decir en la presentación: en la vista **web** de Snack el almacenamiento local es `localStorage`, rotulado
«Prueba acotada en navegador»; **no** acredita por sí solo el offline nativo (spec 6.2). La prueba nativa es la
del punto 7.

## 7. Prueba nativa offline (emulador o teléfono propio, sin distribuir instaladores)

```sh
cd apps/mobile
npm install
cp .env.example .env        # completa EXPO_PUBLIC_SUPABASE_URL y EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
npx expo start              # Expo Go (SDK 57) por QR en el mismo Wi-Fi, o «a» para el emulador Android
# Cierre completo en modo avión total (bundle embebido, requiere Android SDK):
npx expo run:android --variant release
```

Recorrido (detalle en `SNACK.md` §3): iniciar sesión con conexión → modo avión → anotar venta y gasto → cerrar y
reabrir → los registros siguen «Guardado en este teléfono / Pendiente de enviar» → quitar modo avión →
«Sincronizar ahora» → «Respaldado» → en la web del productor aparecen una sola vez.

Esta ruta (expo-sqlite) **no se ha ejecutado** en un emulador ni teléfono durante el desarrollo (no había Android
SDK): hazla y anota el resultado antes de presentarla como real (ver `ESTADO_ENTREGA.md`).

---

## 8. Problemas frecuentes

| Síntoma | Causa probable |
|---|---|
| Las apps no inician sesión y el panel de Supabase dice «Paused» | Pausa por inactividad del plan Free: **Restore project**. |
| «Invalid API key» o 401 en todas las llamadas | Variable mal copiada; en Vercel, falta redeploy tras cambiarla. |
| La web compila pero muestra datos vacíos | Falta `demo_reset()` o los usuarios se crearon sin el script (sin `app_metadata.demo`). |
| `/referencias` dice «Sin referencias importadas» | No se aplicaron las 6 partes ODEPA (o falta la última). |
| La empresa no encuentra al proveedor | La ficha fue retirada en un ensayo: `demo_reset()` o «Publicar» en **Perfil comercial**. |
| El teléfono pide resincronizar después de un reinicio de la demo | Esperado: `demo_reset()` cambia la época del feed (`resync_required`). |
