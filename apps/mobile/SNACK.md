# HortiNexo móvil (nombre provisional) — Expo Snack y prueba offline nativa

App Offline-First del productor (MVP 2), React Native + Expo **SDK 57** y TypeScript. Es
**autocontenida**: no importa nada fuera de `apps/mobile`. El dominio compartido está copiado en
`src/domain`. Esa copia se genera con `node ../../scripts/sync-mobile-domain.mjs` y no se edita a mano.

> Entorno de demostración con datos ficticios. No publiques nada en los servidores de Expo sin
> decidirlo antes: un Snack guardado puede quedar visible para terceros.

## 1. Configurar el servidor (Supabase)

La app necesita la URL del proyecto y la clave **publicable**. Nunca uses la clave secreta
(`service_role` o `sb_secret_…`) ni escribas contraseñas en el código.

- **Local (Expo CLI):** copia `.env.example` a `.env` y completa `EXPO_PUBLIC_SUPABASE_URL` y
  `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- **Snack** (no lee `.env`): edita `src/config.ts` y completa `MANUAL_SUPABASE_URL` y
  `MANUAL_SUPABASE_PUBLISHABLE_KEY`.

Sin configuración la app abre igual. Muestra «Servidor sin configurar: solo funciones locales»
y no puede iniciar sesión ni sincronizar.

Usuarios demo: `productor1@demo.hortinexo.test` (inventario activado) o
`productor2@demo.hortinexo.test`. Las contraseñas las define quien crea los usuarios demo
(`scripts/create-demo-users.mjs`) y no están en este repositorio.

## 2. Cargar la app en Expo Snack (snack.expo.dev)

Snack ejecuta el código en el navegador (vista web) o en un teléfono con Expo Go mediante QR.
Las dependencias que usa la app vienen incluidas en Snack o se resuelven desde npm al cargar
el proyecto: `@supabase/supabase-js`, `expo-sqlite`, `@react-native-community/netinfo`,
`@react-native-async-storage/async-storage`, `react-native-safe-area-context`, `expo-crypto`
y `@expo/vector-icons`. Las `devDependencies` (vitest, typescript) no se usan en Snack.

Opciones vigentes, de la más simple a la más técnica:

1. **Importar un repositorio git (interfaz de Snack).** En el editor, abre el menú del proyecto
   y elige *Import git repository*. Indica la URL de un repositorio **público** y la subcarpeta
   `apps/mobile`. Esto requiere subir el repositorio (o solo `apps/mobile`) a GitHub o GitLab.
   El nombre exacto del menú puede cambiar entre versiones de Snack: verifícalo en la interfaz.
2. **Subir archivos a mano.** Crea un Snack nuevo, elige SDK 57 en la barra inferior y arrastra
   al explorador de archivos `App.tsx`, `index.ts`, `app.json`, `package.json` y la carpeta
   `src/` completa. Snack lee las dependencias de `package.json`; si alguna no aparece, agrégala
   con el aviso «Add dependency».
3. **Parámetros de URL** (`https://snack.expo.dev/?files=…&dependencies=…&sdkVersion=57.0.0`).
   Están documentados en `github.com/expo/snack/blob/main/docs/url-query-parameters.md`. Sirve
   para pocos archivos; esta app tiene demasiados para una URL práctica.
4. **`snack-sdk`** (paquete npm, ver `github.com/expo/snack/blob/main/docs/snack-sdk.md`). Permite
   armar un Snack desde un script con `new Snack({ files, dependencies, sdkVersion })`, y
   `saveAsync()` lo **guarda en los servidores de Expo**. No se incluye un script que lo haga a
   propósito: publicar es una decisión del equipo. El antiguo `snack-cli` ya no se recomienda.

Qué esperar en Snack:

- **Vista web:** usa el adaptador de `localStorage` (SnapshotStore del dominio). La app lo
  rotula «Prueba acotada en navegador: no equivale a la base nativa del teléfono».
- **Expo Go (QR):** usa la base nativa SQLite (`expo-sqlite`) con transacciones reales
  (`withExclusiveTransactionAsync`) y un esquema versionado con `PRAGMA user_version`.

## 3. Ejecutar en tu emulador o teléfono (sin distribuir instaladores)

```bash
cd apps/mobile
npm install
npx expo start            # QR para Expo Go (SDK 57) en el mismo Wi-Fi; «a» abre el emulador Android
```

Instala **Expo Go compatible con SDK 57** desde la tienda oficial en tu propio teléfono.

### Prueba offline (CA: guardar sin señal, cerrar, reabrir y sincronizar sin duplicar)

1. Con conexión, en **Mi cuenta**, inicia sesión con un usuario productor. El primer acceso
   requiere conexión: vincula el teléfono a la organización y descarga el catálogo.
2. Activa el **modo avión**. La barra superior muestra «Sin señal: lo que anotes queda guardado
   en este teléfono».
3. En **Anotar**, registra una venta, un gasto (prueba «gasté 35 mil en fertilizante» en la
   entrada rápida) y un cobro. Después de cada guardado debe aparecer «Guardado en este
   teléfono». En **Inicio → Historial** los registros figuran como «Guardado en este teléfono» o
   «Pendiente de enviar».
4. **Cierra y reabre la app.** En Expo Go, el bundle se descarga desde Metro (tu computador):
   - *Reinicio de JavaScript:* menú de desarrollo (agitar el teléfono o `Ctrl+M` en el emulador)
     → *Reload*. La app vuelve a leer SQLite y los registros siguen ahí.
   - *Cierre completo sin internet:* deja el teléfono en una red local **sin salida a internet**
     (Metro alcanzable, Supabase no). Otra opción es el emulador Android con los datos móviles
     desactivados mientras el computador sigue conectado.
   - *Cierre completo en modo avión total:* necesita el bundle embebido. Compila una versión
     local en tu propio emulador o teléfono con `npx expo run:android --variant release` (requiere
     Android SDK; no se distribuye a nadie).
5. Desactiva el modo avión. La app comprueba que el servidor responde de verdad (NetInfo sola no
   basta) y sincroniza sola. También puedes tocar «Sincronizar ahora». Los registros pasan a
   «Respaldado» y las cifras no se duplican: el ID local es el mismo del servidor y reenviar una
   operación responde `duplicate`.
6. **CA10:** en **Mi cuenta → Herramientas de demostración**, toca «Simular falla en el próximo
   guardado» y anota algo. No debe aparecer «Guardado en este teléfono» y el formulario conserva
   lo escrito.
7. **Ofertas (CA13, CA16):** en **Comprar y vender**, abre una solicitud descargada y redacta la
   oferta en modo avión con «Guardar borrador en este teléfono». Si tocas «Publicar» sin conexión,
   aparece «Sin conexión: la oferta NO se envió». Con conexión se publica, y reintentar con el
   mismo ID no la duplica.

## 4. Verificaciones del código

```bash
npm run typecheck                                       # tsc --noEmit
npm test                                                # vitest: adaptador web + SyncEngine + transporte falso
npx expo export --platform web --output-dir dist        # empaquetado web (dist/ está en .gitignore)
```
