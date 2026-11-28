# Guion de la demostración conjunta (spec 6.5) — HortiNexo (nombre provisional) · GAMAC

**Escenario ficticio:** una empresa busca 200 kg de tomates para una fecha de entrega. Hay una cuenta empresarial y
dos proveedores de demostración, todos rotulados «DEMO». Duración aproximada: 12–15 minutos.

## 0. Antes de empezar (el día anterior y 15 minutos antes)

1. **Supabase activo:** abre el panel del proyecto (el plan Free se pausa por inactividad) y, si hace falta,
   **Restore project**.
2. **Datos limpios:** en el SQL Editor ejecuta `select public.demo_reset();` (ver §8).
3. **Teléfono / Snack sin pendientes de ensayos:** en la app, **Mi cuenta → Sin respaldar** debe ser `0`
   (si no, «Sincronizar ahora» antes del reset). Un `demo_reset()` con operaciones pendientes en el teléfono haría
   que esas operaciones se vuelvan a enviar después.
4. Abre tres ventanas (o perfiles de navegador distintos, porque cada web guarda su propia sesión):
   - **A** Web del productor → `productor1@demo.hortinexo.test`
   - **B** Portal de empresas → `empresa1@demo.hortinexo.test`
   - **C** App: Expo Go en tu teléfono / emulador (recomendado para el offline) o la vista de teléfono de Snack.
     Inicia sesión con `productor1@demo.hortinexo.test` **con conexión** (vincula el teléfono y descarga el catálogo).
5. Ten a mano la contraseña demo (la definida con `DEMO_PASSWORD` al crear los usuarios).

Frase de apertura: «Todo lo que verán son datos ficticios, rotulados DEMO, salvo los precios de referencia ODEPA,
que son datos públicos reales con su fecha. HortiNexo es un nombre provisional.»

## 1. El productor y su oferta publicada (ventana A)

1. **Perfil comercial**: muestra la ficha «Huerta Demo Los Aromos» (O'Higgins, Rengo), estado **Publicada**,
   productos (Tomate «Larga vida», Lechuga, Choclo) y la disponibilidad:
   - Tomate: **500 kg — Existencia declarada por el proveedor** (hasta dentro de 14 días).
   - Lechuga: **300 unidades — Cosecha estimada (no es stock garantizado)**.
2. Qué decir: «La ficha es voluntaria. Publicarla no abre el cuaderno financiero: la empresa solo ve estos datos
   comerciales. Una cosecha estimada se rotula como estimación, no como stock.»
3. (Opcional) **Cosechas e inventario**: existencia de tomate; con inventario activado, confirmar un pedido reservará
   stock.

## 2. La empresa busca, conoce, guarda y cotiza (ventana B)

1. **Buscar proveedores**: Producto **Tomate**, Región **O'Higgins** (o comuna «rengo»: da igual mayúsculas o
   tildes) → **Buscar**. Aparece «Huerta Demo Los Aromos» con su disponibilidad y fecha de actualización.
2. Abre la ficha. Señala: zona, productos, formatos («Cajón de 18 kg (declarado)»), «declarado por el proveedor»,
   condiciones de retiro/despacho. **No** aparecen costos, gastos, deudas ni contactos.
3. **Guardar en favoritos** → vuelve a **Favoritos** y muéstralo (guardar dos veces no lo duplica).
4. En la ficha: **Solicitar cotización de Tomate** → completa 200 kg, calidad, comuna de destino, ventana de
   entrega y vigencia → **Enviar cotización al proveedor**. Es una **cotización dirigida**: solo la empresa y ese
   proveedor la ven.
5. Muestra también la otra opción: **Solicitudes** → la solicitud **abierta** DEMO de 200 kg de tomate (visible para
   cualquier productor) y el botón **Nueva solicitud abierta** en Inicio.

## 3. El productor responde, la empresa selecciona, el productor confirma online

1. **Ventana A → Oportunidades**: aparece la cotización en la sección «Dirigida a tu organización». Ábrela →
   **Enviar oferta**: 200 kg, precio unitario (p. ej. $650 por kg), incluye o no transporte, tratamiento de impuestos
   (incluido / no incluido / no informado), fecha de entrega y vigencia.
2. **Ventana B → Solicitudes →** la cotización: tabla de ofertas con precio, unidad, cantidad, calidad, entrega,
   vigencia e impuestos. Qué decir: «Si las condiciones no son comparables (otra unidad, impuestos distintos) el
   portal lo advierte; no recomienda una oferta.» → **Seleccionar oferta** con plazo de confirmación de 48 h.
   Se crea un pedido **Esperando proveedor**.
3. **Ventana A → Pedidos →** el pedido → **Confirmar pedido**. Con inventario activado se informa la reserva de stock
   (si la organización no tuviera inventario, no se muestra «stock reservado»). La confirmación es **solo online**:
   el servidor valida plazo, saldo de la solicitud y existencia.

## 4. La app sin señal (ventana C)

1. Activa el **modo avión** (en el teléfono o, en el emulador, sin datos). La barra superior indica que lo anotado
   queda en el teléfono.
2. **Anotar → Venta**: una **venta externa ficticia**, p. ej. «Feria DEMO», 30 kg de tomate a $700 → $21.000 →
   **Guardar venta**. Aparece **«Guardado en este teléfono»**.
3. **Anotar → Entrada rápida**: escribe «gasté 35 mil en fertilizante» → **Armar borrador** → **Revisar como gasto**:
   formulario prellenado con **«Sugerencia por reglas»** (categoría Fertilizantes). Revísalo y **Guardar gasto**. Qué decir: «Son reglas
   deterministas, no inteligencia artificial; nunca confirman solas.»
4. **Inicio → Historial**: ambos registros como «Guardado en este teléfono / Pendiente de enviar».
5. **Cierra la app por completo y vuelve a abrirla** (sigue en modo avión): los registros y el resumen local siguen
   ahí.

Rotulado obligatorio (spec 6.5): si usas la **vista web de Snack**, di «esto es una prueba acotada en el navegador
(localStorage); no equivale a la base nativa del teléfono». Si el cierre completo en modo avión no se pudo hacer
(Expo Go necesita Metro; el cierre total requiere `expo run:android --variant release`), dilo así y muestra solo lo
que se comprobó. **No presentes como real un paso que no se ejecutó.**

## 5. Reconectar y verlo en la web (ventanas C y A)

1. Quita el modo avión → en la pantalla de sincronización, **Sincronizar ahora** (o espera la sincronización automática, que comprueba que el servidor
   responde de verdad). Los registros pasan a **«Respaldado»**.
2. **Ventana A → Ventas y gastos**: la venta de $21.000 y el gasto de $35.000 aparecen **una sola vez** (el ID se
   genera en el teléfono; un reenvío responde «duplicado»).
3. Abre la venta: total $21.000, **cobrado $0 / por cobrar $21.000**. Qué decir: «Una venta no es un cobro; el cobro
   se registra aparte (Registrar cobro).» Esta venta externa **no** se vincula al pedido de la demostración.
4. (Opcional) **Cuentas pendientes** e **Inicio**: resumen con ventas, cobros, gastos, pagos, por cobrar y por pagar;
   «Resultado registrado» no es utilidad contable.

## 6. Seguimiento del pedido y separación de información (ventanas A y B)

1. (Opcional, si hay tiempo) **Ventana A → Pedidos →** el pedido → **Registrar entrega o novedad** (entregado) →
   **Completar y generar venta**: genera **una** venta enlazada al pedido. Qué decir: «Entregado no significa
   cobrado.»
2. **Ventana B → Pedidos →** el pedido: estado, condiciones congeladas al seleccionar, eventos de entrega.
   **Registrar recepción o discrepancia** muestra que ambas partes dejan evidencia.
3. Separación: el portal no tiene ninguna sección de gastos, costos ni deudas del proveedor. Qué decir: «No es solo
   que no haya un botón: la base de datos lo impide (RLS); hay pruebas automáticas que intentan leer el cuaderno del
   proveedor con la cuenta de la empresa y reciben cero filas.»

## 7. Cierre (30 segundos)

- Tres experiencias, un backend; offline con cola de operaciones idempotente; directorio y cotización dirigida;
  referencias ODEPA reales con fecha y licencia; calculadora de precio.
- Qué **no** está: aprendizaje automático (no se liberó; hay reglas), cifrado de la base local, voz/OCR, pagos,
  publicación en tiendas. Pruebas contra Supabase hosted y en dispositivo: las de este ensayo (ver
  `ESTADO_ENTREGA.md`).

## 8. Reiniciar los datos de la demo

```sql
select public.demo_reset();   -- SQL Editor de Supabase (rol postgres) o con la clave secreta
```

- Borra y recrea **solo** las 4 organizaciones DEMO (perfiles, productos, disponibilidad con una cosecha estimada,
  la solicitud abierta de 200 kg, el favorito de empresa2 y el pequeño cuaderno inicial de productor1: una venta de
  $30.000 con un cobro de $10.000 y un gasto de $35.000). No toca el catálogo ni las referencias ODEPA.
- Requiere que los usuarios demo existan con la marca del script (`scripts/create-demo-users.mjs`); si falta alguno,
  omite su organización con un aviso.
- Cambia la «época» del feed: un teléfono ya vinculado hará una resincronización completa (esperado).
- Antes del reset, deja el teléfono sin pendientes (§0.3) o cierra la sesión en **Mi cuenta** y, en la vista web de
  Snack, borra los datos del sitio.

## 9. Qué se rotula como simulación o demostración

| Elemento | Rótulo / cómo presentarlo |
|---|---|
| Todas las organizaciones, personas, montos, solicitudes y pedidos | Ficticios, «DEMO»; banner permanente «Entorno de demostración — datos ficticios». |
| Precios ODEPA | Reales (CC BY), de mercados mayoristas, con fecha de observación y de descarga; no son precio sugerido ni en predio. |
| Offline en vista web de Snack | «Prueba acotada en navegador»; no acredita el offline nativo. |
| Offline nativo (expo-sqlite) | Real solo si se ejecutó en el emulador/teléfono en el ensayo; si no, decir «pendiente de verificar». |
| «Simular falla en el próximo guardado» (Mi cuenta → Herramientas de demostración) | Simulación explícita de CA10 (falla local sin éxito falso). |
| Sugerencias de categoría / entrada rápida | «Sugerencia por reglas». **No es ML.** |
| Verificación del proveedor | «Declarado por el proveedor»; no es una certificación. |
