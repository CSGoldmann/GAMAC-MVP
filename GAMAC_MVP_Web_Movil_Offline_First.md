# GAMAC — Tres MVP conectados: web del productor, app Offline-First y portal de empresas compradoras

**Producto: HortiNexo — NOMBRE PROVISIONAL, pendiente de validación comercial y marcaria.**

| Campo | Valor |
|---|---|
| Empresa impulsora | GAMAC |
| Versión del documento | 1.3 — Vercel + Supabase + Expo Snack |
| Fecha de elaboración y consulta de fuentes | 26 de noviembre de 2026 |
| País y segmento inicial | Chile; pequeños horticultores con producción comercial y compradores B2B locales |
| Estado | Proyecto académico para mostrar tres MVP; sin distribución a terceros ni operación comercial; no implementado en este documento |
| Alcance | MVP 1: web del productor; MVP 2: app móvil Offline-First; MVP 3: web de empresas compradoras y descubrimiento de proveedores; presentación con datos ficticios; backend compartido como arquitectura objetivo |
| Moneda y presentación | Pesos chilenos (CLP), español de Chile |
| Principio rector | Offline-First, Mobile-First y asistencia inteligente opcional, en ese orden |

> GAMAC propone ayudar a pequeños horticultores a registrar sus operaciones sin señal, entender sus ventas, gastos y cobros pendientes, y responder a necesidades reales de compradores mayoristas. La viabilidad comercial y el impacto económico deben demostrarse mediante un piloto.

**Alcance actual confirmado:** mostrar un proyecto académico, gratuito y no comercial. Se presentarán la web del productor, la app y la web de empresas compradoras. El stack acordado es **Vercel Hobby + Supabase Free** para las webs y los datos compartidos, y **React Native con Expo**, mostrado mediante **Expo Snack**, para la app. Snack es un entorno para cargar/editar código y visualizar la aplicación en modo de teléfono, conectado al mismo proyecto Supabase. No se requiere distribuir instaladores, invitar usuarios externos, contratar planes empresariales ni publicar en tiendas.

**Cómo leer la especificación:** las reglas de negocio, datos, API y sincronización describen el sistema objetivo. Las entrevistas, monetización, piloto territorial, operación productiva y presupuestos comerciales se conservan como propuestas futuras para la presentación del proyecto; no son tareas del alcance académico actual. La sección 6.6 define qué se demostrará ahora y qué debe identificarse como simulación.

## Índice

1. Resumen ejecutivo y propuesta de valor
2. Cómo interpretar este documento
3. Investigación, evidencia y problema prioritario
4. Identidad y propuestas de nombre
5. Usuarios, negocio y validación comercial
6. Alcance y prioridades del MVP
7. Experiencia de usuario y recorridos
8. Requisitos funcionales y reglas de negocio
9. Gestión financiera, producción e inventario
10. ODEPA e inteligencia comercial
11. Asistencia inteligente y ML local
12. Arquitectura y decisiones técnicas
13. Modelo de datos
14. Protocolo de sincronización
15. Contratos de API
16. Seguridad, privacidad y operación
17. Requisitos no funcionales y aceptación
18. Roadmap, equipo y presupuesto
19. Riesgos y funcionalidades futuras
20. Entrega, uso con IA generativa y decisiones pendientes
21. Fuentes y trazabilidad de la conversación

## 1. Resumen ejecutivo y propuesta de valor

### 1.1. Problema que se pretende resolver

La hipótesis central es que parte de los pequeños horticultores necesita **mayor continuidad comercial y mejor información para tomar decisiones**, pero enfrenta dificultades para acceder a compradores, comparar condiciones y mantener registros utilizables. La conectividad intermitente y la complejidad de algunas herramientas pueden dificultar su adopción.

No se ha demostrado que este sea el mayor dolor de todos los agricultores chilenos. Agua, clima, mano de obra, financiamiento y transporte pueden ser más determinantes según el territorio y el cultivo. GAMAC selecciona un problema comercial y administrativo sobre el que puede intervenir de manera directa.

### 1.2. Solución propuesta

- **Cuaderno móvil sin conexión:** registrar ventas, gastos, cobros, pagos y cosechas; consultar datos previamente guardados; sincronizar posteriormente.
- **Marketplace B2B inverso:** el comprador publica qué necesita, dónde y cuándo; los productores presentan ofertas; ambas partes documentan el acuerdo y su cumplimiento.
- **MVP 1 — Web del productor:** revisar registros, administrar su perfil comercial, publicar disponibilidad y cosechas estimadas, responder cotizaciones y consultar reportes.
- **MVP 2 — App móvil del productor:** trabajar en terreno sin señal y sincronizar el cuaderno con la web.
- **MVP 3 — Web de empresas compradoras:** descubrir horticultores y productores, conocer su oferta, guardar proveedores, solicitar cotizaciones, comparar condiciones y dar seguimiento a compras.
- **Información comercial:** mostrar referencias ODEPA con fecha, mercado, unidad y calidad, sin confundirlas con precios en predio.
- **Asistencia local:** sugerir categorías e interpretar entradas acotadas; los cálculos se ejecutan mediante reglas y consultas verificables.

### 1.3. Valor para cada participante

| Participante | Beneficio que se busca validar |
|---|---|
| Productor | Menor esfuerzo de registro, claridad sobre lo vendido y cobrado, y alternativas comerciales pertinentes |
| Comprador | Descubrir y conocer proveedores, consultar productos y cosechas, solicitar cotizaciones y seguir su abastecimiento local |
| Cooperativa o entidad de apoyo | Acompañamiento a productores con permisos explícitos y datos agregados cuando corresponda |
| GAMAC | Negocio sostenible sustentado en uso recurrente y disposición real a pagar |

La gestión debe aportar valor aunque no haya compradores activos. El marketplace debe ofrecer algo útil a compradores sin exigirles administrar toda su operación dentro de GAMAC.

### 1.4. Qué se solicita aprobar como proyecto

La entrega actual es una presentación académica de tres MVP con datos ficticios y un recorrido común. La arquitectura propone conectar los tres mediante un backend compartido; la demo debe declarar qué partes están implementadas y cuáles son simuladas. Un piloto territorial, validación comercial y lanzamiento quedan como evolución futura, fuera de esta entrega.

**Propuesta de presentación breve:** GAMAC desarrolla HortiNexo —nombre provisional—, una herramienta para que pequeños horticultores lleven su cuaderno comercial incluso sin señal y respondan a solicitudes de compradores a granel. Su primera prueba combinará registros financieros simples, sincronización confiable, acuerdos comerciales trazables y precios mayoristas referenciales. El éxito se medirá en uso sostenido, compras repetidas y reducción del esfuerzo operativo.

## 2. Cómo interpretar este documento

### 2.1. Etiquetas de certeza

| Etiqueta | Significado |
|---|---|
| **Evidencia verificada** | Información consultada en una fuente identificable; se indica su alcance |
| **Antecedente pendiente** | Afirmación de la conversación anterior que no se revalidó suficientemente |
| **Hipótesis** | Supuesto que debe contrastarse con productores, compradores o datos del piloto |
| **Decisión propuesta** | Especificación de diseño para desarrollar y estimar; puede cambiar con evidencia |
| **Meta propuesta** | Umbral de aceptación o negocio aún no medido |
| **Ejemplo ficticio** | Datos ilustrativos; no representan usuarios, precios vigentes ni resultados reales |

Salvo indicación contraria, las secciones de producto, arquitectura, APIs, plazos y métricas contienen **decisiones o metas propuestas**, no resultados de investigación. Los nombres de entidades y campos de código son contratos de diseño, no servicios existentes.

### 2.2. Procedencia y límites

Se recuperaron los tres turnos de la conversación «Investigación plataforma agrícola». La respuesta sobre arquitectura móvil se obtuvo completa; la primera respuesta de investigación llegó truncada al final por el límite de lectura. Sus referencias internas no son citas transferibles a este documento. Se verificaron fuentes externas para los puntos utilizados como evidencia y se reconstruyó el diseño solicitado sin atribuir contenido al tramo no recuperado.

No se recibieron entrevistas, encuestas propias, presupuesto, código, contratos, datos de usuarios ni un estudio de disposición a pagar. Por tanto, este documento no declara validación comercial, tamaño de mercado comprobado ni precisión de modelos entrenados.

La versión 1.3 incorpora la preferencia explícita por Vercel + Supabase y propone Expo Snack para mostrar la app con código React Native/Expo. Sustituye la propuesta Flutter y el backend Django/Render por un stack coherente con esa presentación. La distribución de instaladores sigue fuera de alcance; no se han creado cuentas ni desplegado los MVP.

## 3. Investigación, evidencia y problema prioritario

### 3.1. Evidencia disponible

| ID | Hallazgo verificado | Alcance y límite | Implicación para GAMAC |
|---|---|---|---|
| E01 | Un estudio publicado en 2019 encuestó a 165 agricultores de diez comunas de O’Higgins y reportó escaso uso de TIC, excepto el celular, y que la mayoría no registraba sus operaciones | Muestra regional e histórica; no describe automáticamente a Chile en 2026 | Justifica investigar registros simples y diseño móvil |
| E02 | INDAP identifica el acceso y permanencia en canales comerciales formales y estables como una brecha de la Agricultura Familiar Campesina | Diagnóstico institucional; no demuestra demanda por una app específica | Validar necesidades de comercialización y continuidad |
| E03 | ODEPA publica precios y volúmenes mayoristas, con dimensiones como producto, variedad, calidad, unidad y origen | Información mayorista; no equivale al precio recibido en cada predio | Referencias comparables y contextualizadas |
| E04 | Agrapp anuncia control de costos, reportes, uso sin señal y sincronización | Declaración pública del proveedor; no prueba independiente de funcionamiento | Offline-First no puede presentarse como exclusividad |
| E05 | Carretera de la Fruta anuncia compraventa mayorista y gestión de pedidos, pagos y comunicación | Oferta declarada, no evaluación de usuarios activos o desempeño | Existe competencia comercial que debe estudiarse en terreno |

Fuentes de los hallazgos: [estudio regional E01](https://www.scielo.cl/article_plus.php?lng=es&pid=S0719-38902019000100057&tlng=es), [cuenta pública INDAP E02](https://www.indap.gob.cl/sites/default/files/2026-10/Informe%20Cuenta%20P%C3%BAblica%20Participativa%20INDAP%202026.pdf), [información mayorista ODEPA E03](https://www.odepa.gob.cl/precios/mayoristas-frutas-y-hortalizas), [Agrapp E04](https://www.agrapp.cl/) y [Carretera de la Fruta E05](https://www.carreteradelafruta.cl/).

### 3.2. Priorización del problema

**Hipótesis prioritaria:** vender con mayor continuidad y conocer el resultado de las operaciones registradas ofrece una razón concreta para adoptar la herramienta.

| Dolor a investigar | Respuesta propuesta | Qué no puede resolver por sí sola |
|---|---|---|
| Pocos compradores o condiciones poco claras | Solicitudes de compra, ofertas comparables y acuerdos documentados | Garantizar demanda o mejorar todos los precios |
| No saber cuánto se ha vendido, cobrado o gastado | Cuaderno y reportes sencillos | Reconstruir costos nunca registrados |
| Dificultad para registrar en terreno | Operación móvil local y pocos pasos | Recuperar datos locales si el teléfono se pierde antes de respaldarlos |
| Incertidumbre de precios | Información histórica contextualizada | Predecir con certeza el precio futuro |
| Excedentes perecibles | Publicaciones de disponibilidad y fecha de cosecha | Asegurar transporte o comprador oportuno |
| Volúmenes insuficientes para grandes pedidos | Coordinación manual inicial y agrupación futura | Resolver automáticamente calidad, reparto y responsabilidad colectiva |

El intermediario puede aportar transporte, agregación, financiamiento y compradores. La propuesta consiste en ampliar alternativas y transparencia; no presupone que eliminar intermediarios mejore siempre el resultado neto del productor.

### 3.3. Cifras de la conversación que no se usarán como evidencia confirmada

Quedan pendientes de validación documental exacta las cifras sobre proporción de pequeños productores, unidades menores de cinco hectáreas, concentración regional, superficie hortícola de 2026, variaciones de precios de 2025 y alcance de problemas de señal. También queda pendiente la metodología de cualquier estimación de mercado derivada de ellas.

No se construye un TAM multiplicando unidades productivas históricas por porcentajes provenientes de otra población. Para dimensionar el mercado se debe documentar año, unidad de análisis, universo, filtros comerciales y duplicados.

### 3.4. Competencia y alternativas

Además de Agrapp y Carretera de la Fruta, la conversación identificó CampoClick, MercaSantiago, Buscador Agrícola y AgroVíncula. Se conservan como **lista de investigación pendiente**, no como comparación vigente de funcionalidades. No se verificaron actividad, tarifas, cobertura ni desempeño de todos ellos.

La comparación del piloto también debe incluir cuadernos, planillas, llamadas, WhatsApp y relaciones con compradores conocidos. Estas alternativas pueden ser suficientes para algunos usuarios.

Evaluar con demostraciones y tareas comunes: tiempo para registrar una venta, operación sin señal, recuperación, costos de uso, calidad de compradores, registro de abonos, exportación y acompañamiento. No afirmar «única plataforma», «sin competencia» o «mejora ingresos» antes de demostrarlo.

## 4. Identidad y propuestas de nombre

### 4.1. Marca de empresa y producto

- Empresa: **GAMAC**, nombre proporcionado por el usuario.
- Nombre de trabajo: **HortiNexo — provisional**.
- Descriptor propuesto: **Tu cuaderno y conexión comercial del campo**.
- Mensaje funcional propuesto: **Anota sin señal. Ordena tus cuentas. Conecta con compradores.**

### 4.2. Opciones de nombre

| Nombre propuesto | Asociación | Consideración |
|---|---|---|
| HortiNexo | Hortalizas + conexión digital | Específico al segmento inicial; opción provisional recomendada |
| HortiData | Horticultura + datos | Claro para gestión; menos explícito sobre comercio |
| HortiLink | Horticultura + enlace | Tecnológico; comprobar pronunciación con usuarios |
| AgroNexo | Agricultura + red | Permite ampliar rubros; más genérico |
| AgroBit | Agricultura + tecnología digital | Corto; explicar utilidad sin tecnicismos |
| AgroNodo | Agricultura + nodo de red | Sugiere colaboración y conexiones |
| HuertaConecta | Huerta + conexión | Descriptivo y cercano |
| HuertaDigital | Hortalizas + digitalización | Fácil de entender; revisar distintividad |
| CultivaLink | Cultivar + enlace | Amplio, con componente tecnológico |
| SurcoData | Campo + datos | Orientado a información y gestión |
| CosechaNet | Cosecha + red | Refuerza comercialización |
| CampoSincronía | Campo + sincronización | Vinculado al funcionamiento entre dispositivos |

Ningún nombre implica disponibilidad de marca, dominio, redes sociales o tienda móvil. Antes de adoptarlo: revisar INAPI y dominios, buscar productos homónimos, comprobar pronunciación y recuerdo, y consultar a productores y compradores. No se ha realizado una búsqueda marcaria en este trabajo.

## 5. Usuarios, negocio y validación comercial

### 5.1. Segmento de entrada

**Propuesta:** un territorio piloto acotado, elegido por acceso real del equipo a productores y compradores, con pocos productos y entregas locales. Las regiones Metropolitana, O’Higgins, Maule y Valparaíso son candidatas de la conversación; no se ha seleccionado ninguna ni demostrado cuál tiene mejor oportunidad.

Incluir horticultores que venden regularmente, tienen acceso a un teléfono compatible y desean registrar operaciones; no exigir pertenecer a INDAP como condición general del producto. Registrar prácticas, uso compartido del teléfono y barreras de lectura antes de definir requisitos finales.

Compradores iniciales: verdulerías, feriantes, distribuidores locales y restaurantes con compras recurrentes. Supermercados, exportación y consumidor final quedan fuera del primer piloto por alcance.

### 5.2. Roles y permisos de negocio

| Rol | Acciones principales | Restricciones |
|---|---|---|
| Propietario productor | Administrar su organización, registros, ofertas, pedidos y miembros | Sin acceso a datos privados de otros productores |
| Colaborador productor | Registrar operaciones según permiso | No exportar ni administrar usuarios si no está autorizado |
| Comprador | Buscar proveedores, guardar favoritos, solicitar cotizaciones, comparar ofertas y gestionar acuerdos | No consultar costos, deudas o reportes financieros del proveedor |
| Asesor autorizado | Lectura o apoyo limitado, con permiso explícito y revocable | Sin acceso global por pertenecer a una institución |
| Operador GAMAC | Soporte y moderación con alcance controlado | Acceso a información privada excepcional, justificado y auditado |

Una persona puede pertenecer a más de una organización. La interfaz siempre debe indicar en cuál está trabajando; el primer piloto puede limitar esta capacidad visible sin omitir el aislamiento en el backend.

### 5.3. Hipótesis y experimentos

Todos los tamaños y umbrales de esta tabla son **metas propuestas de aprendizaje**, no estadísticas del mercado ni una muestra representativa.

| ID | Hipótesis | Prueba | Señal inicial propuesta |
|---|---|---|---|
| H01 | El cuaderno tiene utilidad recurrente | Observar 15–20 productores y acompañar un piloto de cuatro semanas | Al menos 60% de activados registra operaciones en la semana 4 |
| H02 | Existe demanda repetida de compra local | Entrevistar 8–12 compradores y coordinar pedidos reales | Al menos tres compradores repiten una compra durante el piloto |
| H03 | El flujo inverso facilita abastecimiento | Comparar solicitudes completas con contactos habituales | Al menos 50% de solicitudes elegibles recibe una oferta válida dentro del plazo acordado |
| H04 | La interfaz se puede usar con autonomía | Pruebas observadas con 8–10 participantes diversos | Al menos 80% completa venta, gasto y consulta de deuda sin ayuda tras una introducción |
| H05 | La falta de señal afecta tareas relevantes | Registrar incidentes y probar modo avión con consentimiento | Identificar dónde aporta valor offline; medir fallos y recuperación |
| H06 | Existe disposición a pagar | Ofrecer una prueba de pago explícita después de demostrar uso | Obtener compromisos verificables y, al habilitar cobro, pagos reales; no contar solo interés verbal |
| H07 | La asistencia reduce esfuerzo | Comparar entrada manual con sugerencias revisadas | Menor tiempo sin aumentar errores financieros confirmados |

**Activación productor:** guardar tres operaciones reales y completar una sincronización. **Oferta válida:** corresponde al producto, unidad, cantidad, zona, calidad y ventana requeridos, con condiciones completas. La definición se congela antes de medir.

### 5.4. Entrevistas y observación

Preguntar por la última venta real: cómo encontró al comprador, qué precio acordó, quién transportó, cuándo cobró, qué quedó registrado y qué salió mal. Pedir que muestre su procedimiento habitual, sin exigir documentos sensibles.

Al comprador: última compra incompleta, frecuencia, volumen, formato, criterios de calidad, recepción, facturación necesaria, pago y razones para cambiar de proveedor. Evitar preguntas sugestivas como «¿usaría una app que le haga ganar más?».

Reclutar también personas que abandonen el piloto. Registrar resultados anonimizados, fecha y contexto; no usar testimonios como prueba de causalidad económica.

### 5.5. Modelo de ingresos a validar

1. Cuaderno básico gratuito o subsidiado para reducir fricción inicial.
2. Suscripción por herramientas comerciales del comprador o reportes avanzados, si existe disposición a pagar.
3. Licencias de acompañamiento para cooperativas o instituciones, con permisos individuales claros.
4. Comisión transaccional futura solo cuando GAMAC pueda atribuir, verificar y aportar valor al cierre.

No se fija una tarifa ni se promete gratuidad permanente. El MVP no custodiará dinero ni procesará créditos. Una comisión sobre simples contactos es difícil de sostener cuando los acuerdos terminan fuera de la plataforma.

### 5.6. Métricas y economía del piloto

- Retención por cohorte y semana; mostrar numerador y denominador.
- Solicitudes publicadas, ofertas válidas, acuerdos confirmados, entregas declaradas y compras repetidas.
- Tiempo hasta primera oferta válida y hasta confirmación comercial.
- Minutos de acompañamiento por usuario activo y costo de adquisición por canal.
- Abandonos, errores de registro, conflictos de sincronización y tiempo de resolución.
- Margen de contribución GAMAC = ingresos efectivamente cobrados − costos variables atribuibles.
- GMV confirmado = suma del valor de operaciones concretadas según regla documentada; no sumar solicitudes, ofertas rechazadas y pedidos cancelados.

Separar acuerdos reportados por una parte de entregas confirmadas por ambas. No usar GMV como ingreso de GAMAC. Para estudiar beneficio del productor, comparar resultado neto tras transporte, mermas, comisiones y condiciones de pago; explicitar que un piloto pequeño no permite generalización causal.

## 6. Alcance y prioridades del MVP

### 6.1. Entrega mínima comprometida para el piloto

| Prioridad | Capacidades |
|---|---|
| P0: necesarias | Identidad y roles; web del productor; app offline; portal de empresas con directorio, fichas comerciales, productos, disponibilidad/cosecha futura informativa, favoritos y cotización dirigida; ventas, gastos, cobros y pagos parciales; sincronización; solicitudes B2B y ofertas; confirmación online; pedidos; auditoría; exportación; respaldo y recuperación |
| P1: dentro de la primera versión si se cumplen las puertas técnicas | Cosechas e inventario transaccional simple; referencias ODEPA descargables; calculadora de costos; sugerencias locales por reglas; experimento de clasificador ML local |
| P2: posteriores al piloto | Voz offline, OCR, pronósticos, agrupación contractual de productores, pagos integrados, logística optimizada y automatización de mensajería |

La evaluación completa del MVP incluye P0 y los componentes P1 de ODEPA, cálculo e inventario que se acuerden al cerrar descubrimiento. Si un experimento ML no supera sus pruebas, se entrega la alternativa manual/reglas y se documenta expresamente que **no se liberó ML productivo**. Nunca llamar aprendizaje automático a un catálogo de reglas.

### 6.2. Canales y cobertura offline

| Función | Móvil sin internet | Móvil conectado | Web inicial |
|---|---|---|---|
| Consultar registros descargados | Sí | Sí | Con conexión |
| Crear ventas, gastos, cobros y pagos propios | Sí, provisional hasta sincronizar | Sí | Sí |
| Consultar resultado y deuda local | Sí, con aviso de cobertura | Sí | Sí |
| Cosechas y movimientos de inventario | Sí, con validación posterior | Sí | Sí |
| Catálogo, contactos y precios descargados | Sí, con fecha de actualización | Sí | Sí |
| Redactar oferta y disponibilidad | Borrador | Publicar y actualizar | Sí |
| Ver nuevas solicitudes y ofertas | No; solo copia descargada | Sí | Sí |
| Confirmar pedido o reservar stock comercial | No | Sí, validación del servidor | Sí |
| Crear cuenta, recuperar credenciales y revocar permisos | No | Sí | Sí |
| Instalar o actualizar modelo local | No, salvo paquete ya instalado | Sí, descarga controlada | Administración |
| Usar reglas o clasificador instalado | Sí | Sí | Reglas equivalentes cuando aplique |

**Para mostrar la app se propone Expo Snack en navegador, con código React Native/Expo y conexión a Supabase.** Una ejecución Android en emulador local o en un dispositivo propio permite demostrar capacidades nativas si están implementadas, sin distribuir la app a terceros. Android/iOS publicados en tiendas quedan fuera de la entrega académica. La versión web requiere comprobar compatibilidad de sus dependencias y no acredita por sí sola las capacidades offline nativas.

Si P1 de inventario no está liberado, un pedido solo registra el compromiso comercial confirmado por el proveedor; no muestra «stock reservado automáticamente». Las publicaciones informativas de disponibilidad y cosecha futura sí pertenecen a P0 y siempre indican su fecha y carácter estimado.

### 6.3. Los tres MVP que se deben poder presentar

| Entregable | Usuario y propósito | Pantallas mínimas | Demostración exigida |
|---|---|---|---|
| **MVP 1 — Web del productor** | Horticultor o administrador de su organización | Inicio; ventas/gastos/cobros/pagos; perfil comercial; productos; disponibilidad y cosechas próximas; solicitudes/ofertas; pedidos | Publicar una ficha comercial, recibir una solicitud y responder; ver una venta sincronizada desde el celular |
| **MVP 2 — App móvil Offline-First** | Productor en terreno | Inicio; anotar operación; historial; cuentas pendientes; estado de sincronización; consulta de oportunidades descargadas | En modo avión, guardar venta y gasto; cerrar y reabrir; reconectar y comprobar que aparecen una sola vez en la web |
| **MVP 3 — Web de empresas compradoras** | Verdulería, distribuidor, restaurante u otra empresa compradora | Inicio de compras; buscar proveedores; ficha de proveedor; favoritos; crear solicitud; comparar ofertas; pedidos; cuenta empresarial | Buscar un proveedor por producto/zona, conocer su oferta, guardarlo y solicitar cotización; comparar y seleccionar una respuesta |

Las tres experiencias son entregables de producto. No requieren tres bases de datos ni tres sistemas de identidad independientes. Se proponen dos proyectos Next.js desplegables por separado y una aplicación React Native/Expo, con contratos y Supabase compartidos. Las webs pueden compartir componentes React entre sí; compartir lógica TypeScript con la app no significa reutilizar sin cambios todos sus componentes visuales.

### 6.4. Portal empresarial: descubrir y conocer proveedores

El portal debe servir a una empresa que todavía no conoce al productor. El flujo es **buscar → conocer → consultar disponibilidad → cotizar → comparar → acordar → seguir la entrega**. El marketplace inverso sigue disponible para empresas que prefieren publicar una necesidad abierta.

| Función P0 | Especificación |
|---|---|
| Cuenta empresarial | Nombre comercial, rubro, comuna, responsable autorizado y preferencias de entrega; RUT solo cuando corresponda a una finalidad documentada |
| Buscador | Filtros por producto, región/comuna, ventana de disponibilidad, unidad, cantidad declarada y retiro/despacho; sin inventar disponibilidad no publicada |
| Ficha de proveedor | Nombre comercial, descripción, zona, productos, formatos, capacidad declarada, condiciones logísticas y fecha de actualización |
| Productos y cosechas | Producto/variedad, calidad declarada, unidad, volumen informado y fecha; distinguir existencia declarada de cosecha futura estimada |
| Verificación | Mostrar «declarado por el proveedor» o verificación concreta con fecha y alcance; no convertir una descripción en certificación |
| Favoritos | Guardar y quitar proveedores dentro de la cuenta empresarial; no suscribir a publicidad automáticamente |
| Cotización dirigida | Crear una solicitud visible solo para el proveedor elegido y el comprador; utiliza el mismo flujo de ofertas que una solicitud abierta |
| Comparación | Ver precio, unidad, calidad, cantidad, entrega, vigencia e impuestos informados; advertir condiciones no comparables |
| Seguimiento | Solicitudes pendientes, respuestas, pedidos confirmados, entregas y controversias propias |

El perfil comercial se publica voluntariamente desde la web del productor. El directorio inicial será visible a empresas autenticadas; no se indexarán fichas personales públicamente por defecto. Publicar una ficha no abre acceso al cuaderno financiero, inventario interno completo, dirección exacta o lista privada de clientes. Los volúmenes visibles proceden de publicaciones seleccionadas por el productor.

Un perfil sin productos vigentes puede aparecer si el comprador busca proveedores en general, con aviso «Sin disponibilidad publicada». Un filtro de disponibilidad debe excluirlo. Retirar una ficha la elimina de búsquedas y favoritos visibles en la siguiente consulta, conservando solo lo necesario de acuerdos anteriores. No se promete borrar copias ya descargadas por terceros.

### 6.5. Guion de presentación conjunta

**Escenario ficticio:** una empresa busca 200 kg de tomates para una fecha de entrega. Se preparan una cuenta empresarial y dos proveedores de demostración, claramente identificados como ficticios.

1. En la web del productor, mostrar perfil, producto y disponibilidad publicada.
2. En la web empresarial, filtrar por tomate y zona, abrir la ficha, guardarla como favorita y enviar una cotización dirigida. Mostrar también la opción de solicitud abierta.
3. En la web del productor, responder con condiciones. En el portal empresarial, revisar y seleccionar la oferta. El productor confirma online.
4. En la app, mostrar por separado una venta externa ficticia y un gasto guardados en modo avión; cerrar/reabrir para demostrar persistencia.
5. Reconectar y abrir la web del productor: comprobar aparición de ambos registros sin duplicados y separación entre venta y cobro. No registrar esa venta externa como si perteneciera también al pedido de la demostración.
6. Volver al portal empresarial para mostrar seguimiento del pedido y ausencia de acceso a los gastos del proveedor.

La presentación académica puede ejecutar este recorrido con datos ficticios. Los pasos de persistencia y sincronización solo se presentan como reales cuando se comprueban; si se simulan, deben rotularse expresamente. Una prueba nativa puede hacerse en emulador o dispositivo propio, sin compartir instaladores. Los datos de demostración deben poder reiniciarse.

### 6.6. Entrega académica actual y comprobaciones

El objetivo inmediato es mostrar **dos webs en Vercel y una app en Expo Snack, las tres conectadas a Supabase**, con datos ficticios. No incluye distribuir la app ni lanzar un negocio.

| Comprobación de exposición | Resultado esperado |
|---|---|
| Acceso a los tres MVP | Abrir las dos webs y el Snack con su vista de teléfono |
| Base compartida | Crear un registro desde la app y verlo al consultar la web correspondiente |
| Descubrimiento empresarial | Publicar ficha ficticia de productor, buscarla desde empresas y abrir su oferta |
| Cotización | Empresa crea solicitud; productor la consulta y responde; empresa ve la respuesta |
| Separación de información | Comprador no puede leer gastos ni deudas privadas del proveedor |
| Alcance offline | Mostrar prueba real de guardado/reinicio/reenvío si está implementada; de lo contrario indicarla como pendiente |
| Datos de prueba | Reiniciar el escenario sin usar datos o compras reales |

La visualización móvil de Snack no convierte en implementadas las funcionalidades futuras de ML o sincronización avanzada. El resto del documento conserva sus contratos y criterios como guía de desarrollo; se debe registrar cuáles se ejecutaron efectivamente antes de la exposición.

## 7. Experiencia de usuario y recorridos

### 7.1. Navegación móvil

Cuatro áreas: **Inicio**, **Anotar**, **Comprar y vender**, **Mi cuenta**. Inicio muestra ventas, cobros, gastos, pagos, por cobrar y estado de respaldo. «Anotar» abre acciones grandes: venta, gasto, cobro, pago o cosecha.

Mostrar «Guardado en este teléfono», «Pendiente de enviar», «Respaldado» y «Requiere revisión» con texto e iconos, no solo colores. No mostrar «Respaldado» por haber detectado Wi-Fi.

Entrada con teclado numérico, unidades visibles y contactos recientes; el usuario puede escribir una contraparte libre si no existe. Autoguardar borradores. Las sugerencias no sustituyen el botón de confirmación.

### 7.2. Navegación web

- Productor: resumen, registros, cuentas pendientes, cultivos e inventario, oportunidades, pedidos y exportación.
- Portal empresarial: inicio de compras, buscar proveedores, fichas, favoritos, cotización dirigida o solicitud abierta, comparación de ofertas, pedidos y cuenta empresarial.
- Administración: usuarios autorizados, moderación, problemas de sincronización sin contenido innecesario y estado de importaciones.

### 7.3. Recorrido A: registrar y cobrar sin señal

**Ejemplo ficticio:** el productor vende 200 kg de tomates a CLP 600/kg. Guarda una venta de CLP 120.000 y un cobro parcial de CLP 50.000, ambos locales. El saldo es CLP 70.000. Al recuperar conexión se envían venta y cobro en ese orden, se confirma la recepción y aparecen en la web. Un reintento no duplica ninguno.

### 7.4. Recorrido B: marketplace inverso

1. Comprador publica una solicitud con producto, unidad, cantidad, calidad, lugar, fecha, condiciones de pago y modalidad logística.
2. Productor ve las solicitudes pertinentes por filtros explícitos; prepara una oferta.
3. El servidor publica la oferta si la solicitud sigue vigente. Un borrador offline no se considera enviado.
4. Comprador selecciona una oferta; productor confirma disponibilidad y condiciones online.
5. El servidor crea el pedido y reserva las cantidades en una única transacción válida.
6. Las partes registran entrega, diferencias y cierre. El pedido no se marca pagado sin un registro de pago correspondiente.

El MVP admite una línea de producto y un proveedor por pedido. Una solicitud puede originar varios pedidos parciales separados; cada uno tiene cantidad, responsable y condiciones propias. La interfaz no los presenta como una oferta conjunta con responsabilidad compartida.

### 7.5. Recorrido C: referencias y costo propio

El productor consulta una observación ODEPA con sus dimensiones originales y fecha. Solo compara con su costo por kg si la equivalencia de unidades es conocida. Si faltan costos o rendimiento, ve «Información insuficiente» y puede completar datos; no aparece una rentabilidad inventada.

### 7.6. Accesibilidad y acompañamiento

Diseñar controles táctiles amplios, contraste suficiente, etiquetas para lector de pantalla, escalado de texto y mensajes cotidianos. Probar con usuarios de distintos niveles de alfabetización digital, considerando luz solar, manos ocupadas y conectividad débil.

El acompañamiento inicial puede incluir una sesión guiada y material breve. Compartir un enlace por WhatsApp será una acción explícita del usuario; no implica integración automatizada, lectura de mensajes ni envío masivo.

## 8. Requisitos funcionales y reglas de negocio

| ID | Requisito | Regla principal |
|---|---|---|
| RF01 | Alta, autenticación y organizaciones | Alta inicial online; acceso aislado por membresía |
| RF02 | Catálogo hortícola | Producto, variedad opcional, unidad, calidad y sinónimos controlados |
| RF03 | Contactos privados | No publicar teléfonos o direcciones por defecto |
| RF04 | Ventas | Partidas, cantidad, precio, fecha, contraparte y estado del documento |
| RF05 | Gastos | Categoría, importe, fecha, cultivo opcional y contraparte |
| RF06 | Cobros y pagos | Abonos vinculados a una venta o gasto; saldo calculado |
| RF07 | Cosechas e inventario | Movimientos trazables; unidades compatibles |
| RF08 | Resumen financiero | Separar ventas, cobros, gastos, pagos y resultado registrado |
| RF09 | Disponibilidad | Diferenciar cosecha estimada de stock existente |
| RF10 | Solicitudes de compra | Una línea por solicitud inicial; vencimiento y condiciones completas |
| RF11 | Ofertas | Respuesta privada al comprador de la solicitud; sin subasta pública de precios |
| RF12 | Pedidos y entregas | Confirmación online bilateral; cambios relevantes requieren aceptación |
| RF13 | Sincronización | Persistencia local, reintentos idempotentes, descarga incremental y conflictos visibles |
| RF14 | ODEPA | Datos originales trazables, normalización y fecha de observación |
| RF15 | Calculadora de costos | Fórmulas deterministas, supuestos editables y advertencia de datos faltantes |
| RF16 | Asistencia local | Sugerencias revisables; ninguna escritura financiera autónoma |
| RF17 | Exportación y recuperación | CSV legible y recuperación de datos confirmados del servidor |
| RF18 | Soporte y moderación | Reportar incidentes y limitar usuarios con trazabilidad |
| RF19 | Perfil comercial del proveedor | Crear, revisar, publicar y retirar campos seleccionados sin exponer registros privados |
| RF20 | Directorio y búsqueda empresarial | Filtros combinables y paginación; solo perfiles publicados y autorizados |
| RF21 | Ficha de productos y cosechas | Disponibilidad declarada con unidad, vigencia y distinción entre existente y estimada |
| RF22 | Favoritos de empresa | Lista privada de la organización compradora; guardado idempotente |
| RF23 | Cotización dirigida a proveedor | Solicitud restringida al comprador y proveedor objetivo, con expiración y respuesta trazable |
| RF24 | Cuenta y tablero empresarial | Perfil de empresa y resumen de sus solicitudes, ofertas y pedidos autorizados |

### 8.1. Estados comerciales

- Solicitud: `draft → published → closed | expired | cancelled`. El estado `published` significa enviada a su audiencia autorizada: `open` para el mercado habilitado o `direct` para un proveedor objetivo; no implica publicación abierta en internet.
- Oferta: `draft → submitted → selected | rejected | withdrawn | expired`.
- Pedido: `awaiting_supplier → confirmed → delivered → completed`; también `cancelled` o `disputed` según transición autorizada.
- Pago y entrega son dimensiones independientes del pedido. «Entregado» no significa «cobrado».

La selección del comprador crea un pedido pendiente; la confirmación del proveedor reserva cantidades y comprueba vigencia y saldo de la solicitud. El plazo de confirmación se muestra y es configurable. Al vencer, no se hace una reserva retroactiva.

Una cancelación posterior a confirmación conserva autor, motivo y aceptación o controversia. No borra el historial. El MVP coordina y registra acuerdos; debe explicar responsabilidades de calidad, retiro, recepción y diferencias de peso en sus condiciones de uso.

### 8.2. Reglas transversales

- Todas las cantidades deben ser positivas en documentos normales; ajustes usan tipos explícitos, no signos ambiguos.
- No convertir automáticamente un cajón, saco, malla o atado a kg. La equivalencia debe constar por producto/presentación o lote y conservarse en la operación.
- Conservar precio, unidad, condiciones y descripción como instantánea del acuerdo, aunque el catálogo cambie.
- El precio ofertado indica si incluye transporte y su tratamiento de impuestos: incluido, excluido o no informado. No comparar como equivalentes condiciones distintas.
- Una venta financiera se genera una sola vez desde el cumplimiento del pedido cuando el productor la confirma, no al recibir una oferta.
- Se puede registrar ventas externas al marketplace. Una coincidencia probable genera revisión, nunca borrado automático.
- No registrar datos ficticios en cuentas reales. El modo demostración usa un entorno separado y rotulado.

## 9. Gestión financiera, producción e inventario

### 9.1. Conceptos que la interfaz debe distinguir

| Concepto | Definición operativa del MVP |
|---|---|
| Ventas registradas | Valor de ventas confirmadas en el cuaderno, descontando anulaciones y ajustes aplicables |
| Cobros registrados | Dinero recibido y aplicado a ventas; no se suma otra vez como venta |
| Gastos registrados | Costos o compras anotadas, aunque estén pendientes de pago |
| Pagos registrados | Dinero entregado y aplicado a gastos |
| Por cobrar | Total exigible de ventas menos cobros netos aplicados |
| Por pagar | Total exigible de gastos menos pagos netos aplicados |
| Flujo neto registrado | Cobros menos pagos del período, excluyendo aportes o retiros de capital si se incorporan después |
| Resultado registrado | Ventas menos gastos del período según las fechas de registro económico elegidas |
| Margen estimado por cultivo | Ventas y costos asignados a un ciclo productivo, con cobertura e incompletitud visibles |

«Resultado registrado» no equivale a utilidad contable, tributaria ni económica completa. Una compra de insumos puede beneficiar varios períodos; si faltan asignaciones, depreciación o trabajo familiar, debe indicarse. No ofrecer asesoría tributaria automática.

### 9.2. Precisión, fechas e impuestos

Guardar importes totales en pesos enteros y precios unitarios/cantidades como decimales exactos, no flotantes binarios. Propuesta: `numeric(18,4)` para cantidad y precio unitario, y `bigint` para totales CLP. En SQLite, usar enteros escalados o cadenas decimales con aritmética decimal probada.

El total de cada línea se redondea al peso mediante regla explícita y consistente; el total del documento suma líneas, descuentos y ajustes. Registrar diferencias de redondeo. No calcular un impuesto por defecto a partir de una tasa no configurada y validada. El cuaderno no emite documentos tributarios electrónicos en el MVP.

Separar fecha de operación, vencimiento y fecha de registro. Guardar eventos técnicos en UTC y conservar la fecha comercial local; visualizar en `America/Santiago` con reglas horarias actualizadas. La fecha del teléfono nunca decide quién gana un conflicto.

### 9.3. Cobros, pagos y correcciones

Una venta admite varios cobros y un gasto varios pagos. Cada abono tiene ID propio, método, fecha, monto y documento vinculado. No permitir exceder el saldo confirmado mediante aceptación concurrente. Si dos dispositivos registran abonos que lo exceden, conservar el segundo en revisión; el usuario puede corregir un duplicado o dejar constancia de un excedente real por resolver, sin asignarlo silenciosamente.

Un documento ya confirmado se corrige mediante reversa y documento sustituto enlazado, conservando el original. Si tiene abonos aplicados, el flujo exige resolverlos mediante reversas o reasignación auditada antes de cerrar la corrección. Los borradores sí se pueden editar o descartar.

### 9.4. Calculadora de precio

Definiciones propuestas:

```text
cantidad_vendible = cantidad_cosechada_estimada × (1 − fraccion_merma)
costo_por_unidad = costos_totales_asignados / cantidad_vendible
precio_objetivo_con_recargo = costo_por_unidad × (1 + recargo_sobre_costo)
precio_objetivo_con_margen = costo_por_unidad / (1 − margen_sobre_venta)
```

Validaciones: cantidad vendible mayor que cero; merma entre 0 y menos de 1; margen menor que 1. No confundir recargo con margen. El usuario debe elegir la modalidad. Costos propuestos a revisar: semillas, insumos, mano de obra, agua/energía, arriendo, transporte, envases, comisiones y depreciación cuando corresponda.

**Ejemplo ficticio, sin impuestos ni comisiones:** costos de CLP 300.000 y 600 kg vendibles dan CLP 500/kg. Un recargo de 20% produce CLP 600/kg; un margen sobre venta de 20% produce CLP 625/kg. Si el precio calculado tiene fracciones, el objetivo comercial se redondea hacia arriba al peso. No es un precio de mercado ni una recomendación garantizada.

### 9.5. Inventario simple

Usar movimientos de cosecha, salida por venta, merma, devolución y ajuste, con lote y unidad. El saldo es una proyección de movimientos, no una cifra editable sin historial. Las reservas de pedidos se registran aparte.

```text
existencia = entradas − salidas
disponible_para_reservar = existencia − reservas_activas
```

Las ventas reales anotadas offline pueden revelar faltantes al sincronizar. Preservar el hecho registrado y marcar discrepancia de inventario; bloquear nuevas reservas hasta resolverla. No borrar una venta histórica para hacer cuadrar stock. Las cosechas futuras son estimaciones y no aumentan existencia. Las reservas anticipadas de producción no cosechada quedan para una fase posterior.

Al registrar la salida física de un pedido, convertir la reserva correspondiente en movimiento de salida y liberarla en la misma transacción; no descontar simultáneamente salida y reserva por las mismas unidades. La venta financiera vinculada reutiliza ese movimiento, sin generar otra salida. Las entregas parciales conservan la reserva pendiente o la liberan mediante una decisión explícita; cualquier cambio en cantidad acordada actualiza también el saldo de la solicitud bajo las mismas reglas de concurrencia. Cancelar libera reservas aplicables, pero no revierte automáticamente entregas o pagos ya realizados.

## 10. ODEPA e inteligencia comercial

### 10.1. Fuente comprobada y límites

ODEPA dispone del [conjunto de precios mayoristas de frutas y hortalizas](https://datos.odepa.gob.cl/dataset/precios-mayoristas-de-frutas-y-hortalizas). El [recurso 2026 consultado](https://datos.odepa.gob.cl/dataset/precios-mayoristas-de-frutas-y-hortalizas/resource/580beca0-e87e-4dd4-9e8a-0bd92773f4a6) ofrece CSV, declara DataStore activo y licencia CC BY; sus metadatos mostraban actualización al 20 de noviembre de 2026. El diccionario incluye fecha, región, mercado, producto, variedad, calidad, unidad, origen, volumen y precios mínimo, máximo y promedio.

Esto acredita un recurso disponible, no un SLA, disponibilidad continua ni una prueba de su API. La integración inicial usará recursos publicados y verificados. El acceso programático a CKAN/DataStore debe probarse antes de incorporarlo como dependencia; no se inventa aquí un endpoint operativo de ODEPA.

### 10.2. Pipeline propuesto

```text
Descubrimiento de recurso publicado
  → descarga controlada y archivo original
  → checksum + fecha de descarga + metadatos de licencia
  → validación de esquema y tipos
  → normalización reversible
  → filas válidas / filas en cuarentena
  → publicación de versión validada
  → API GAMAC de consulta
  → paquete móvil filtrado y fechado
```

- Ejecutar una revisión programada diaria como decisión operativa; no asumir que cada revisión encontrará datos nuevos.
- Conservar archivo original y procedencia para reproducir cada importación.
- Detectar cambios de columnas, codificación, separador, unidades y nombres de productos. Un cambio no reconocido detiene la publicación del lote afectado y alerta a operación.
- Validar que precios y volúmenes sean interpretables, que no haya fechas imposibles y que mínimo ≤ promedio ≤ máximo cuando los tres valores existan.
- Mantener los valores originales y un mapeo explícito hacia el catálogo GAMAC. Los valores desconocidos no se asignan al producto «más parecido» sin revisión.
- No convertir datos faltantes en cero ni rellenar días sin observación como si hubiera transacciones.
- Definir la clave de observación con todas sus dimensiones y controlar colisiones. Las revisiones de origen crean historial; reimportar el mismo archivo no duplica datos.
- Las descargas móviles se restringen a productos, mercados y períodos seleccionados; no descargar el histórico nacional completo por defecto.

La atribución a ODEPA debe acompañar la visualización y las exportaciones de sus datos. Conservar la licencia y su enlace específico tal como figure en el recurso utilizado; si cambia o es ambigua, revisar las condiciones antes de redistribuir nuevos paquetes.

### 10.3. Presentación al usuario

Cada ficha indica fuente, fecha de observación, mercado, variedad, calidad, unidad, origen cuando corresponda y última descarga. Mostrar un aviso si no se puede asegurar comparabilidad con la venta propia.

Si falla la importación se conserva la última versión válida y se muestra su antigüedad. No existe un «precio actualizado» sin fecha ni un «precio justo» inferido automáticamente. La comparación no descuenta flete, selección o merma sin entradas explícitas del usuario.

Las referencias descargadas funcionan sin señal; obtener nuevos datos requiere conexión. La observación histórica y su fecha permanecen inmutables, aunque se descargue hoy.

### 10.4. Indicadores iniciales y evolución

En el MVP: última observación comparable, mínimo/máximo disponibles y evolución histórica por serie homogénea. Si se resume una serie, documentar si se usa media simple o ponderada y qué observaciones entran; no mezclar unidades o calidades para producir un único precio nacional.

En fases futuras: pronósticos entrenados en servidor, con evaluación temporal, comparación contra una referencia simple estacional, intervalos y fecha de generación. Un pronóstico descargado sigue siendo una predicción histórica, no un cálculo actualizado offline. Su liberación depende de datos suficientes y utilidad demostrable.

## 11. Asistencia inteligente y ML local

### 11.1. Separar almacenamiento, reglas e inteligencia

| Capacidad | Mecanismo propuesto | ¿Necesita ML? |
|---|---|---|
| Guardar sin señal | Base local y transacciones | No |
| Sincronizar | Cola persistente, API y control de versiones | No |
| Calcular saldos, costos e inventario | Fórmulas y consultas deterministas | No |
| Sugerir categoría por palabra frecuente | Diccionario y reglas visibles | No |
| Clasificar descripciones variadas | Clasificador supervisado pequeño, si hay datos | Puede aportar valor |
| Interpretar «gasté 35 mil en fertilizante» | Extracción acotada por reglas y, después, modelo evaluado | Opcional |
| Transcribir voz | Modelo de reconocimiento instalado | Sí para reconocimiento moderno; fase posterior |
| Entender una boleta fotografiada | OCR y extracción validada | Fase posterior |
| Predicción de demanda o rendimiento | Modelos y datos históricos adecuados | Investigación futura |

### 11.2. Alcance local de la primera versión

Entregar categorías y sugerencias por reglas, extracción limitada de importe/categoría desde texto y consultas predefinidas como «gasto en fertilizantes este mes». El usuario puede completar manualmente todos los campos.

Desarrollar como experimento un clasificador de gastos pequeño: descripción → categoría sugerida + confianza. Entrenamiento fuera del teléfono; inferencia local. No se necesita un modelo generativo grande ni entrenamiento continuo en el dispositivo.

La consulta financiera traduce una intención a una función permitida, con parámetros validados. Nunca ejecutar SQL libre generado por un modelo. La respuesta muestra período, filtros, número de registros y cobertura local; las cifras proceden de consultas, no del modelo lingüístico.

### 11.3. Datos y evaluación del clasificador

1. Definir categorías útiles con usuarios: semillas/plantas, fertilizantes, otros insumos, mano de obra, combustible/energía, transporte, mantenimiento y otros.
2. Preparar ejemplos autorizados y etiquetados. Los ejemplos sintéticos sirven para explorar, no para afirmar precisión real.
3. Separar entrenamiento y prueba por productor y, si corresponde, por tiempo para reducir filtraciones de información.
4. Medir precisión, cobertura, macro-F1 y errores por categoría; comparar con reglas simples.
5. Evaluar vocabulario chileno, abreviaturas, errores de escritura y descripciones ambiguas.
6. Cuando falten datos o confianza, pedir selección manual sin bloquear el registro.

**Puerta propuesta de liberación:** precisión de al menos 90% entre sugerencias mostradas en una prueba independiente, cobertura de al menos 50% de los casos elegibles y ausencia de deterioro material en categorías importantes. Informar tamaño de prueba e incertidumbre; no afirmar cumplimiento sin medir. El umbral de confianza se calibra, no se elige porque un modelo devuelva un número alto.

### 11.4. Ejecución y distribución

Evaluar ONNX Runtime Mobile como primera alternativa. Su documentación contempla despliegue móvil; la compatibilidad real del modelo, sus operadores y su integración con React Native/Expo requieren una prueba de dispositivo y, posiblemente, una compilación nativa propia. No se presupone que ONNX Runtime Mobile funcione dentro de Snack o Expo Go. [Documentación oficial de ONNX Runtime](https://onnxruntime.ai/docs/tutorials/mobile/).

LiteRT es una alternativa si el prototipo arroja mejores resultados de tamaño o compatibilidad; no mantener dos motores en producción sin una necesidad demostrada. Voz mediante Vosk o whisper.cpp y OCR quedan como evaluaciones futuras, no como dependencias del núcleo.

Cada paquete debe incluir versión, hash, firma verificable, versión mínima de aplicación, categorías, normalización de texto, licencia y métricas de validación. Descargar a un archivo temporal, verificar, probar y activar de forma atómica; conservar la versión anterior para reversión. Un modelo corrupto no impide usar el cuaderno.

### 11.5. Presupuestos técnicos propuestos

Para el clasificador pequeño: paquete de hasta 20 MB y tiempo p95 de inferencia menor a 500 ms en el dispositivo de referencia elegido. Son objetivos de diseño pendientes de medición, no garantías para cualquier teléfono. Medir memoria incremental, batería y tiempo de inicio antes de liberar.

No incluir voz offline en esos presupuestos. Su tamaño, idioma, precisión y consumo requieren una evaluación específica. No enviar audio o descripciones a servicios externos sin un flujo explícito de información y autorización aplicable.

### 11.6. Supervisión y uso responsable

Toda extracción produce un borrador para revisión. No dar por confirmado un comprador, una cantidad, un impuesto ni el estado pagado. No modificar registros históricos por una nueva versión del modelo. Entrenar con datos de usuarios para un modelo general exige una finalidad informada, una base habilitante adecuada y controles específicos; anonimización y seudonimización no son equivalentes.

## 12. Arquitectura y decisiones técnicas

### 12.1. Stack y diagrama actualizado

**Decisión central:** Vercel para las dos webs, Supabase como backend compartido y Expo Snack para mostrar la app React Native. Los tres MVP usarán el mismo proyecto Supabase con cuentas y datos ficticios de demostración. No se requiere un servidor Django ni Render para esta arquitectura.

```mermaid
flowchart LR
  P[Web productor - Next.js en Vercel] --> A[Supabase Auth]
  E[Web empresas - Next.js en Vercel] --> A
  M[App React Native - vista Expo Snack] --> A
  P --> D[Data API y RPC autorizadas]
  E --> D
  M --> D
  D --> B[(PostgreSQL en Supabase con RLS)]
  F[Edge Functions para operaciones específicas] --> B
  P --> F
  E --> F
  M --> F
  B --> R[Realtime opcional: aviso de cambios]
  R --> P
  R --> E
  N[App Expo nativa para prueba offline] <--> L[(SQLite local y cola)]
  L <-->|Motor de sincronización propio| F
  O[Importación ODEPA validada] --> B
```

El diagrama describe el diseño a implementar. Supabase centraliza los datos; la sincronización offline definida en la sección 14 sigue siendo trabajo del proyecto. Realtime puede avisar de cambios conectados, pero no sustituye la cola local, idempotencia, descarga incremental ni resolución de conflictos.

### 12.2. Stack propuesto para los tres MVP

| Componente | Tecnología | Función |
|---|---|---|
| Web del productor | Next.js + React + TypeScript | Gestión y perfil comercial |
| Web empresarial | Next.js + React + TypeScript | Directorio de proveedores, cotizaciones y compras |
| Alojamiento de ambas webs | Vercel Hobby | Presentación académica no comercial, dentro de límites gratuitos |
| App | React Native + Expo; JavaScript o TypeScript según módulos del prototipo | Pantallas móviles y lógica de presentación |
| Entorno para mostrar la app | Expo Snack | Editor de archivos y vista previa tipo teléfono desde el navegador |
| Backend compartido | Supabase | Auth, PostgreSQL, Data API, Storage y funciones según necesidad |
| Acceso desde web y app | `@supabase/supabase-js` | Misma base de datos y reglas de acceso |
| Operaciones transaccionales | Funciones PostgreSQL invocadas por RPC | Dinero, abonos, reservas e idempotencia |
| Integraciones y validaciones adicionales | Supabase Edge Functions en TypeScript | Operaciones que necesitan lógica en servidor o secretos |
| Persistencia offline nativa | `expo-sqlite` | Datos locales y outbox; probar en la versión Expo seleccionada |
| Demo web de la app | Adaptador de almacenamiento compatible con Snack | No asumir que todas las dependencias nativas funcionan en la vista web |
| Archivos | Supabase Storage con políticas | Imágenes ficticias de proveedores y archivos autorizados |
| ODEPA | Importación manual reproducible para la demo; automatización posterior | Conservar fuente, fecha y validaciones |
| ML | Experimento posterior; reglas deterministas disponibles en demo | No bloquear la presentación por dependencias nativas de inferencia |

No se fijan versiones sin una prueba de compatibilidad en Snack. Supabase documenta la integración con [Expo React Native](https://supabase.com/docs/guides/getting-started/tutorials/with-expo-react-native). Expo documenta [Snack como entorno de prototipos en navegador](https://docs.expo.dev/develop/tools/).

### 12.3. Decisiones de arquitectura

| ID | Decisión | Consecuencia |
|---|---|---|
| ADR01 | Backend compartido en Supabase | Identidad, datos y permisos comunes a los tres MVP |
| ADR02 | SQLite y cola en la app nativa objetivo | Guardado sin señal implementado por GAMAC, no automático por usar Supabase |
| ADR03 | Confirmación comercial online | El servidor arbitra stock y cantidades |
| ADR04 | Idempotencia y versiones explícitas | Reintentos seguros y detección de conflictos |
| ADR05 | Correcciones financieras trazables | Mantener reversas y originales |
| ADR06 | Web conectada en primera versión | No prometer persistencia offline web sin implementarla |
| ADR07 | ML local opcional | Reglas y entrada manual sostienen el uso |
| ADR08 | RLS y proyecciones comerciales mínimas | Evitar exposición de finanzas al directorio |
| ADR09 | Dos portales y una app | Un proyecto Supabase; experiencias diferentes |
| ADR10 | Expo Snack para mostrar la app | React Native/Expo reemplaza Flutter; no hay distribución de APK |

### 12.4. Vercel + Supabase para las webs

Usar Vercel Hobby y Supabase Free para la demostración académica, respetando sus límites. Supabase Free puede pausarse después de una semana de inactividad según la página consultada; comprobar el proyecto y ejecutar el recorrido antes de exponer. [Vercel Hobby](https://vercel.com/docs/plans/hobby) y [plan Free de Supabase](https://supabase.com/pricing).

Preparación propuesta:

1. Crear un proyecto Supabase de demostración.
2. Crear tablas, políticas de acceso y funciones transaccionales mediante migraciones versionadas.
3. Preparar dos proveedores ficticios y una empresa compradora ficticia, con usuarios separados en Supabase Auth.
4. Desplegar los dos proyectos Next.js en Vercel con la misma URL de Supabase y la clave publicable del proyecto.
5. Configurar las URLs de autenticación necesarias, validar los roles y ensayar lectura/escritura entre las interfaces.

Estructura propuesta, no implementada:

```text
apps/productor-web/      Next.js
apps/empresas-web/       Next.js
apps/mobile/            React Native + Expo
supabase/migrations/    Tablas, RLS y funciones PostgreSQL
supabase/functions/     Edge Functions
packages/domain/        Tipos y reglas puras reutilizables
contracts/              Contratos y ejemplos
```

La clave publicable está diseñada para clientes; los permisos dependen de Auth y de políticas correctas. Nunca incluir `service_role`, claves secretas, contraseñas de base ni credenciales de usuarios en el código de Snack o del navegador. [Claves API de Supabase](https://supabase.com/docs/guides/api/api-keys).

### 12.5. Plataforma para subir código y mostrar la app: Expo Snack

**Recomendación: [Expo Snack](https://snack.expo.dev/).** Permite editar/cargar archivos compatibles de React Native y ver el resultado en una vista previa. Su presentación embebida admite un marco de dispositivo. La conexión de la app a Supabase se implementa con el cliente JavaScript. [Documentación de Snack](https://docs.expo.dev/develop/tools/) y [vista embebida con marco de dispositivo](https://github.com/expo/snack/blob/main/docs/embedding-snacks.md).

Pasos propuestos para la demo:

1. Crear una cuenta Expo para guardar el proyecto y abrir un Snack.
2. Incorporar `App.js`/`App.tsx`, pantallas y componentes del prototipo, y declarar dependencias compatibles. No basta cargar arbitrariamente cualquier proyecto Flutter o módulos nativos propios.
3. Agregar `@supabase/supabase-js` y los adaptadores de sesión requeridos por la plataforma elegida; validar su carga en el SDK seleccionado.
4. Configurar la URL del proyecto y su clave publicable. Iniciar sesión durante la presentación con una cuenta ficticia, sin guardar su contraseña en el código.
5. Seleccionar la vista web para mostrar la interfaz con formato de teléfono. Probar también Android/iOS o Expo Go propio solo si se necesitan y están disponibles; no depender de capacidad ilimitada de simuladores remotos.
6. Crear un registro de demostración, guardarlo en Supabase y abrir la web del productor para comprobar que aparece. Desde el portal empresarial, verificar que se ve únicamente la información comercial autorizada.

La vista de navegador sirve para la exposición gratuita sin tiendas ni distribución de instaladores. Guardar un Snack o abrir una vista de app no equivale a publicar una aplicación en Play Store. Tratar el código alojado como potencialmente visible a terceros y usar únicamente datos ficticios y claves publicables protegidas por permisos.

**Cambio respecto del documento inicial:** Snack ejecuta proyectos React Native/Expo, no Flutter. Por ello esta propuesta cambia el framework móvil; no se sugiere una conversión automática de código existente. No se ha recibido ni migrado una aplicación previa.

### 12.6. Offline-First y alcance real de la vista previa

La demo debe conectar los tres MVP a Supabase para mostrar integración real. Suprimir temporalmente una conexión o pintar un indicador «sin señal» no prueba persistencia offline. Para acreditar la función, ejecutar la app con almacenamiento local real, guardar desconectado, reiniciar y sincronizar después.

`expo-sqlite` es la opción propuesta para la aplicación nativa. Su uso en web depende de la versión y configuración; hay que comprobarlo en Snack. Si no es viable allí, mostrar el flujo conectado en Snack y ejecutar la prueba offline nativa en un dispositivo propio o emulador. [Documentación de expo-sqlite](https://docs.expo.dev/versions/latest/sdk/sqlite/).

En la vista web, un adaptador de almacenamiento del navegador puede servir a una prueba acotada, pero no acredita el mismo comportamiento ni cifrado que una base nativa. El almacenamiento de sesión Auth y la cola de operaciones financieras son responsabilidades distintas.

Las funciones que requieran módulos nativos no disponibles en Snack/Expo Go, como determinadas opciones de cifrado o ML, requieren una compilación propia para evaluarse. No son requisito para mostrar el flujo académico conectado. Toda capacidad pendiente se identifica como tal.

### 12.7. Reglas de servidor y seguridad en Supabase

- Supabase Auth identifica al usuario; `Membership` determina qué organizaciones y acciones le corresponden.
- Habilitar RLS en tablas expuestas y probar lectura/escritura por organización. No confiar en el filtro que envía el cliente. Directorio, favoritos y solicitudes dirigidas mantienen sus reglas particulares. [RLS en Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security).
- Para una operación financiera o reserva, usar una función PostgreSQL que haga validación, bloqueo, escritura y deduplicación en una transacción. Varias llamadas independientes del cliente o una Edge Function no forman por sí solas una transacción atómica. [Funciones de base de datos](https://supabase.com/docs/guides/database/functions).
- Restringir escritura directa sobre tablas financieras para que el cliente no eluda los comandos. Si una función necesita `SECURITY DEFINER`, fijar `search_path`, restringir permisos de ejecución y comprobar identidad/membresía dentro de ella; no usar elevación de privilegios indiscriminada.
- Usar Edge Functions para lógica adicional y secretos, validando JWT y autorización. Siempre que sea posible conservar el contexto del usuario; una clave privilegiada puede saltarse RLS y exige controles explícitos. [Edge Functions](https://supabase.com/docs/guides/functions).
- Realtime puede refrescar pantallas o disparar una descarga autorizada, pero no es el historial durable de sincronización.

El plan Free es para la demostración propuesta dentro de sus cuotas. Las metas de respaldo, continuidad y operación de un piloto futuro deben evaluarse aparte; no se consideran cubiertas por elegir un proveedor. No se han creado cuentas, configurado Supabase ni publicado proyectos en este trabajo documental.

## 13. Modelo de datos

### 13.1. Convenciones

El modelo se implementa en PostgreSQL de Supabase. Las entidades descritas conservan su significado; RLS y funciones RPC aplican los permisos e invariantes. La autenticación se delega a Supabase Auth.

- IDs UUID generados en cliente para entidades que nacen offline; no requieren hora correcta.
- Tablas privadas con `organization_id`; membresía validada en toda operación.
- Campos comunes de entidad: `id`, `organization_id`, `created_by`, `created_at_server`, `updated_at_server`, `version`; `deleted_at` solo cuando procede borrado lógico.
- Metadatos de captura: `device_id`, `occurred_on`, `client_recorded_at`. No confundirlos con hora confiable del servidor.
- `version` es entero creciente controlado por servidor. El cliente envía `base_version`.
- Estados locales en tablas de sincronización; no convertir `sync_status` del cliente en autoridad compartida.
- Índices por organización/fecha y claves foráneas compuestas o validaciones equivalentes que impidan referencias cruzadas entre organizaciones.

### 13.2. Entidades principales

| Entidad | Campos esenciales adicionales | Relaciones y restricciones |
|---|---|---|
| `User` | ID de Supabase Auth, perfil mínimo y estado | Vinculado a `auth.users`; no duplicar contraseñas ni implementar otra identidad |
| `Organization` | nombre, tipo, comuna, zona horaria | Unidad de aislamiento financiero |
| `Membership` | usuario, organización, rol, permisos, estado | Única por usuario/organización |
| `Device` | usuario, organización, estado, última conexión | Revocable; no autentica por sí solo |
| `Contact` | nombre, medios de contacto opcionales | Privado de la organización |
| `SupplierProfile` | organización productora, nombre comercial, descripción, zona, logística, campos visibles, estado, fecha de publicación | Una ficha vigente por organización; `draft/published/withdrawn`; solo proyección autorizada |
| `SupplierProduct` | perfil, producto, variedad, unidades, formatos, calidad declarada, estado | Catálogo comercial del proveedor, separado de costos e inventario privado |
| `BuyerProfile` | organización compradora, rubro, zona, preferencias y responsable | Campos privados por defecto; datos compartidos mínimos al cotizar |
| `SupplierFavorite` | organización compradora, perfil proveedor, fecha | Único por comprador/proveedor; no revela favoritos de otras empresas |
| `Product` | nombre canónico, sinónimos, estado | Catálogo compartido administrado |
| `Unit` | código, dimensión, precisión | kg y unidades no son intercambiables |
| `PackagingConversion` | producto, lote/presentación, unidad origen/destino, factor | Factor explícito, autor y fecha |
| `CropCycle` | producto, parcela opcional, fechas, estado | Agrupa cosechas y asignaciones de costos |
| `HarvestLot` | ciclo, fecha, calidad, unidad | Entrada mediante movimientos, no stock independiente editable |
| `StockMovement` | lote, tipo, cantidad, unidad, documento origen, reversa | Unicidad por origen para no duplicar salidas |
| `FinancialDocument` | tipo `sale/expense`, contacto, fecha, vencimiento, moneda, total, estado, origen, reversa | Documento contenedor; total validado |
| `DocumentLine` | documento, producto/concepto, cantidad, unidad, precio, total, categoría | Varias líneas por venta o gasto |
| `Settlement` | documento, tipo `receipt/payment`, fecha, monto, método, reversa | Cada abono se aplica a un único documento en MVP |
| `CostAllocation` | línea de gasto, ciclo, monto asignado | Suma asignada no supera gasto vigente |
| `AvailabilityListing` | productor, perfil/producto comercial, cantidad, unidad, fecha, tipo `in_stock/expected`, vigencia, fecha de actualización | Proyección comercial voluntaria; estimación no equivale a existencia verificada |
| `PurchaseRequest` | comprador, producto, cantidad, unidad, calidad, destino, ventana, vencimiento, términos, estado, audiencia `open/direct`, proveedor objetivo opcional | Una línea por solicitud; `direct` requiere proveedor objetivo y excluye a terceros |
| `Offer` | solicitud, productor, cantidad, precio, unidad, vigencia, términos, estado | Visible a oferente y comprador correspondiente |
| `Order` | solicitud, oferta, comprador, productor, cantidad, precio, términos congelados, estado | Acceso bilateral; no pertenece exclusivamente a un tenant |
| `Reservation` | pedido, lote, cantidad, unidad, estado | Solo servidor; cantidades reservables validadas |
| `DeliveryEvent` | pedido, cantidad entregada/aceptada, fecha, actor, discrepancia | Conservar declaraciones de cada parte |
| `OrderDocumentLink` | pedido, organización, documento financiero | Unicidad por pedido/organización/tipo de origen |
| `PriceObservation` | fuente, recurso, fecha, mercado, producto, variedad, calidad, unidad, origen, volumen, precios | Serie dimensional; revisión versionada |
| `ImportBatch` | URL, hash, licencia, fechas, estado, conteos, errores | Linaje y reproducción ODEPA |
| `ModelArtifact` | versión, tarea, hash, firma, licencia, compatibilidad, métricas | Activación controlada |
| `ConsentRecord` | finalidad, versión de información, decisión, fecha | Historial de decisiones cuando corresponda |
| `AuditEvent` | actor, recurso, acción, motivo, campos modificados, fecha | Acceso restringido; sin secretos |

### 13.3. Tablas técnicas

| Entidad | Uso |
|---|---|
| `LocalOutbox` | Operaciones persistentes pendientes con payload, dependencias, intentos y próximo reintento |
| `ProcessedOperation` | Resultado por organización/operación y hash del payload para deduplicación |
| `ChangeLog` | Cambios confirmados o invalidaciones, con cursor ordenado por publicación de commits |
| `DeviceCursor` | Último cursor aplicado y confirmado por dispositivo |
| `SyncConflict` | Versiones base/local/servidor, tipo, resolución y actor |
| `LocalDraft` | Ediciones locales no confirmadas, separadas de la proyección sincronizada |

`Order`, `Offer` y solicitudes requieren reglas de visibilidad específicas, además del aislamiento financiero. No basta con agregar un `organization_id` a un pedido compartido. La API expone proyecciones mínimas del marketplace; los contactos privados y documentos financieros siguen dentro de cada organización.

El directorio consulta `SupplierProfile` publicado, `SupplierProduct` activo y publicaciones comerciales vigentes. Nunca construye una ficha empresarial leyendo directamente el libro financiero del productor. Los favoritos se restringen a la organización compradora; las solicitudes `direct` solo aparecen al comprador y proveedor objetivo. Retirar un perfil invalida resultados de búsqueda almacenados, sin borrar la evidencia de un pedido previo.

### 13.4. Relaciones resumidas

```mermaid
erDiagram
  User ||--o{ Membership : participa
  Organization ||--o{ Membership : autoriza
  Organization ||--o{ FinancialDocument : registra
  Organization ||--o| SupplierProfile : publica
  SupplierProfile ||--o{ SupplierProduct : ofrece
  Organization ||--o| BuyerProfile : compra
  BuyerProfile ||--o{ SupplierFavorite : guarda
  SupplierProfile ||--o{ SupplierFavorite : es_guardado
  FinancialDocument ||--|{ DocumentLine : contiene
  FinancialDocument ||--o{ Settlement : recibe
  DocumentLine ||--o{ CostAllocation : distribuye
  CropCycle ||--o{ CostAllocation : acumula
  CropCycle ||--o{ HarvestLot : produce
  HarvestLot ||--o{ StockMovement : registra
  PurchaseRequest ||--o{ Offer : recibe
  Offer ||--o| Order : origina
  Order ||--o{ Reservation : reserva
  Order ||--o{ DeliveryEvent : documenta
  Order ||--o{ OrderDocumentLink : vincula
```

### 13.5. Invariantes obligatorias

1. Ninguna línea, abono o asignación referencia un documento privado de otra organización.
2. Una operación reintentada con el mismo ID produce un único efecto.
3. El total de cobros/pagos aplicados no supera el saldo validado; excedentes reales quedan por resolver.
4. Las reservas simultáneas no superan stock disponible ni cantidad restante de la solicitud.
5. Toda corrección financiera mantiene un enlace a la operación original.
6. Un pedido no genera dos ventas por reiterar su confirmación o entrega.
7. Las unidades incompatibles no se suman ni comparan sin equivalencia registrada.
8. Las ofertas de competidores no se revelan entre productores; los costos privados no se exponen al comprador.
9. Una ficha retirada no aparece en el directorio y una solicitud dirigida no puede ser leída ni respondida por otro proveedor.

## 14. Protocolo de sincronización

### 14.1. Garantías y límites

Con Supabase, este protocolo se implementa mediante almacenamiento local, comandos RPC/Edge Functions y un feed de cambios durable propio. El SDK y Realtime no entregan automáticamente este motor Offline-First. La demostración en Snack solo acreditará los escenarios realmente probados.

El objetivo es entrega **al menos una vez** de comandos y efecto idempotente en servidor. No se promete transporte «exactamente una vez». Debe existir recuperación ante cierre del proceso, batería agotada, respuesta perdida y red intermitente.

La sincronización automática se intenta al abrir la aplicación, recuperar acceso real a API, guardar con conexión y cuando el sistema operativo permita trabajo en segundo plano. Incluir «Sincronizar ahora» como apoyo. Estar conectado a una red no prueba que el backend sea alcanzable.

Los datos que aún no salen del dispositivo no tienen respaldo remoto. Un teléfono perdido antes de sincronizar puede implicar pérdida de esos registros. La interfaz debe explicar esa diferencia sin afirmar recuperación total.

### 14.2. Guardado local atómico

En una sola transacción SQLite:

1. Validar campos y reglas locales.
2. Crear documento o borrador con ID persistente.
3. Agregar comando a `LocalOutbox`, con `operation_id`, `entity_id`, `base_version`, `schema_version`, dependencias y payload.
4. Confirmar transacción y mostrar «Guardado en este teléfono».

Si falla el disco, no mostrar guardado exitoso. El estado visible debe poder reconstruirse desde base local después de reiniciar.

### 14.3. Envío y deduplicación

1. Renovar credenciales si se requiere; no perder la cola cuando expire la sesión.
2. Procesar dependencias: contacto antes de venta, venta antes de abono. Una cadena financiera relacionada puede enviarse como grupo atómico acotado.
3. Enviar lotes limitados por cantidad y bytes; propuesta inicial: 100 operaciones o 512 KB, lo que ocurra primero.
4. Para cada operación, el servidor valida identidad, permisos, organización, esquema, versión y reglas.
5. Comprobar `ProcessedOperation` por `(organization_id, operation_id)`. Si el hash coincide, devolver el resultado anterior; si cambia, rechazar reutilización de clave.
6. Escribir efecto, resultado de idempotencia y evento de cambio en la misma transacción.
7. El cliente marca confirmado solo después de persistir localmente el acuse correspondiente.

Conservar las claves de idempotencia de escrituras financieras durante la vida operativa de sus registros; no aplicar una expiración breve que permita duplicados tras semanas offline. Para datos eliminados por política, mantener solo el mínimo de deduplicación permitido o bloquear reenvíos antiguos mediante un cambio de generación del dispositivo. Documentar la política antes del borrado.

### 14.4. Descarga incremental sin omisiones

El servidor publica cambios con un cursor opaco ordenado de manera compatible con la confirmación de transacciones. **No usar simplemente un ID de secuencia asignado antes del commit**, porque una transacción tardía podría quedar detrás de un cursor ya entregado.

Propuesta: outbox transaccional y publicador de cambios que asigna un orden estable a eventos ya confirmados. El feed por usuario/organización entrega solo recursos autorizados y revocaciones de visibilidad. El cliente aplica una página y su nuevo cursor en una única transacción SQLite; si falla, repite la página.

La descarga actualiza la proyección confirmada sin sobrescribir borradores pendientes. Las consultas móviles combinan proyección y operaciones locales identificadas; no suman dos veces un registro que acaba de confirmarse.

### 14.5. Conflictos

| Objeto | Política propuesta |
|---|---|
| Borradores o contactos modificados en dos lugares | Comparar `base_version`; mostrar diferencias y pedir elección si no hay fusión segura |
| Documentos financieros confirmados | Inmutables; corregir con reversa y sustitución |
| Abonos concurrentes | Agregar por ID; validar saldo en transacción; exceso queda en revisión |
| Movimientos físicos reales | Conservar hechos; revisar discrepancia de stock |
| Reservas, aceptación y cancelación comercial | Servidor arbitra online con bloqueo/versión y reglas del dominio |
| Catálogo y precios públicos | Servidor publica versión; cliente conserva fecha y origen |
| Borrado frente a edición local | No resucitar automáticamente; conservar borrador para resolución autorizada |

La resolución debe mostrar quién cambió qué y permitir conservar una copia de la entrada local. Una corrección genera un comando nuevo con ID nuevo. No usar «última hora del teléfono gana» en registros financieros.

### 14.6. Errores y reintentos

- Red, timeout, `429` o `5xx`: reintento exponencial con variación aleatoria y respeto de `Retry-After`; la cola persiste.
- `401`: pausar envío, renovar o solicitar acceso; conservar datos locales.
- `403`: detener la operación por permisos; no reintentar indefinidamente ni enviarla a otra organización.
- Conflicto de versión: conservar ambas versiones y abrir revisión.
- Error de campos: mostrar qué debe corregirse; no perder la entrada original.
- Falta de dependencia: esperar la operación precedente; no crear referencias huérfanas.

Un lote puede devolver resultados por operación, excepto grupos expresamente atómicos. No marcar todo el lote como fallido o exitoso a partir de un único resultado.

### 14.7. Borrados, cursor vencido y dispositivos antiguos

Usar tombstones para borradores/contactos eliminados cuando corresponda. Retención técnica inicial propuesta del feed y tombstones: 180 días, revisable por privacidad y uso real. Un cliente con cursor anterior recibe `resync_required`, no una lista vacía engañosa.

El bootstrap descarga una instantánea autorizada asociada a un punto de corte consistente y luego sus cambios. Antes de reemplazar la proyección local, preservar cola y borradores; reconciliar pendientes por IDs. Datos de una cuenta eliminada o permisos revocados nunca se restauran por cargar una copia antigua.

### 14.8. Sesiones offline y recuperación

El primer acceso y la carga inicial requieren conexión. Después se permite acceso local con bloqueo de dispositivo y sesión offline acotada; propuesta inicial: 30 días desde la última validación, ajustable tras estudiar uso y riesgo. Al vencer, conservar la información y pedir reautenticación; no borrar automáticamente pendientes.

Una revocación remota no puede borrar de inmediato un teléfono desconectado. Se aplica en la siguiente comunicación y, para acceso local, al vencer la autorización offline. Cambiar de cuenta aísla las bases y claves. Cerrar sesión con pendientes exige explicar las consecuencias y ofrecer sincronizar o conservar cifrado para el mismo titular.

En teléfono nuevo, recuperar solo lo confirmado en servidor y rehidratar de forma autenticada. Un respaldo local exportado, si se añade, debe ser cifrado y tener un procedimiento de recuperación probado; no se considera entregado en el MVP por el solo hecho de existir una exportación CSV.

## 15. Contratos de API

### 15.1. Convenciones del backend GAMAC

Las rutas `/api/v1` siguientes son **contratos lógicos propuestos**, no endpoints que Supabase cree automáticamente. Se implementarán mediante funciones RPC o Edge Functions y adaptadores compartidos; una fachada `/api/v1` solo se construirá si aporta valor. HTTPS obligatorio. Autorización por identidad y membresía; el cliente puede indicar una organización activa, pero el servidor verifica el acceso. Cuerpos JSON con UUID, ISO 8601 y decimales como cadenas. Paginación por cursor, límites explícitos y errores con código estable y mensaje en español.

La web y la sincronización invocan la misma capa de dominio. No mantener reglas financieras distintas por canal. OpenAPI debe definir esquemas completos, enums, ejemplos y errores antes de implementar clientes.

### 15.2. Operaciones lógicas y correspondencia con Supabase

| Operación | Implementación propuesta |
|---|---|
| Login, renovación, cierre y usuario actual | SDK de Supabase Auth; no crear un segundo servicio de contraseñas |
| Consulta de catálogo/directorio/documentos propios | Data API mediante `supabase-js`, con RLS y proyecciones autorizadas |
| Crear venta, aplicar abono o confirmar reserva | RPC transaccional; nombres y contratos versionados por el proyecto |
| Push/pull y bootstrap | Funciones diseñadas por GAMAC con idempotencia y cursores; no confundir con Realtime |
| Importaciones y tareas con secretos | Edge Functions o ejecución controlada según tamaño y límites |
| Archivos y exportaciones | Storage autorizado y funciones de generación cuando se necesiten |

La tabla siguiente mantiene los nombres funcionales para guiar contratos y aceptación; no exige desplegar Django ni que cada operación sea una ruta HTTP propia.

### 15.2.1. Catálogo de operaciones

| Método y ruta | Función | Condición |
|---|---|---|
| `POST /auth/login`, `/auth/refresh`, `/auth/logout` | Inicio, renovación y revocación | Online |
| `GET /me`, `/organizations` | Identidad y membresías | Online |
| `GET /catalog/products`, `/catalog/units` | Catálogos versionados | Cacheables |
| `GET /contacts` | Contactos privados | Autorización por organización |
| `GET /suppliers` | Directorio con filtros de producto, zona, cantidad y disponibilidad | Empresas autorizadas; solo fichas publicadas; paginación |
| `GET /suppliers/{id}` | Ficha, productos y publicaciones comerciales | Proyección autorizada sin costos, deudas ni datos privados |
| `GET/PUT /supplier-profile` | Consultar/editar ficha propia y su catálogo comercial | Productor titular; versión esperada y validación de campos visibles |
| `POST /supplier-profile/publish`, `/supplier-profile/withdraw` | Publicar o retirar ficha | Idempotencia, auditoría e invalidación de caché |
| `GET/PUT /buyer-profile` | Cuenta empresarial propia | Miembro con permiso de administración |
| `GET /supplier-favorites` | Lista privada de favoritos | Organización compradora activa |
| `PUT/DELETE /supplier-favorites/{supplier_id}` | Guardar o quitar favorito | Operación idempotente y perfil accesible |
| `GET /buyer-dashboard` | Resumen de solicitudes, respuestas y pedidos | Solo recursos autorizados de la empresa |
| `POST /commands` | Comandos de cuaderno, contacto, cosecha o corrección | Idempotencia por comando |
| `GET /financial-documents` | Listar ventas/gastos | Filtros y paginación |
| `GET /financial-documents/{id}` | Detalle y abonos autorizados | Sin acceso por adivinar IDs |
| `GET /reports/summary` | Resumen por fechas y criterio | Incluye cobertura y fórmula |
| `GET /inventory` | Existencias, reservas y discrepancias | Organización propia |
| `GET/POST /availability-listings` | Consulta/publicación de disponibilidad | Publicar requiere online |
| `GET/POST /purchase-requests` | Buscar/publicar demanda | Lectura por visibilidad; escritura del comprador |
| `POST /purchase-requests/{id}/offers` | Presentar oferta | Solicitud vigente |
| `GET /purchase-requests/{id}/offers` | Comparar ofertas | Comprador titular; oferente solo su oferta |
| `POST /offers/{id}/select` | Selección y pedido pendiente | Comprador autorizado; online |
| `POST /orders/{id}/confirm` | Confirmar y reservar | Productor autorizado; transacción atómica |
| `POST /orders/{id}/delivery-events` | Registrar entrega o discrepancia | Parte autorizada |
| `POST /orders/{id}/cancel` | Solicitar o registrar cancelación | Reglas según estado |
| `POST /sync/push` | Lote de operaciones locales | Resultados individuales o grupo atómico |
| `GET /sync/pull?cursor=...` | Cambios autorizados | Cursor opaco |
| `POST /sync/bootstrap` | Abrir sesión de descarga consistente | Permisos vigentes |
| `GET /market-prices` | Consultar datos normalizados | Filtros dimensionales |
| `GET /models/manifest` | Paquetes y compatibilidad | Firma y hash verificables |
| `POST /exports` | Solicitar CSV de datos propios | Autorizado y auditado |
| `GET /exports/{id}` | Estado y descarga temporal | URL privada de corta vigencia |
| `POST /privacy/requests` | Gestionar solicitudes del titular | Verificación de identidad |

Las cotizaciones dirigidas se crean en `POST /purchase-requests` con `audience: "direct"` y `target_supplier_id`; las abiertas usan `audience: "open"` sin proveedor objetivo. El servidor valida esa combinación y aplica el mismo alcance al listado, detalle, ofertas, notificaciones y feed de sincronización. Filtrar solo la pantalla no es un control de acceso.

### 15.3. Ejemplo ficticio de comando offline

El siguiente JSON es un contrato ilustrativo del formato, no una petición a un servicio existente. Los IDs corresponden exclusivamente al ejemplo. El contacto y el producto deben existir previamente o venir como dependencias válidas.

```json
{
  "device_id": "19a9981d-55b6-4dfe-b3bd-c5782c89b7a1",
  "operations": [
    {
      "operation_id": "d0e1c090-29db-4058-a932-600e30f9e763",
      "schema_version": 1,
      "command": "create_sale",
      "entity_id": "b4d27ebf-28be-4dca-b786-87034a089e6d",
      "base_version": 0,
      "depends_on": [],
      "payload": {
        "occurred_on": "2026-11-26",
        "currency": "CLP",
        "contact_id": "368860f5-7386-481b-aec2-df18f2d0be70",
        "lines": [
          {
            "product_id": "3f03bc17-98d2-4c75-92aa-dc83f95bc81d",
            "quantity": "200.0000",
            "unit": "kg",
            "unit_price_clp": "600.0000",
            "line_total_clp": 120000
          }
        ],
        "total_clp": 120000,
        "tax_treatment": "not_specified",
        "source": "manual"
      }
    }
  ]
}
```

Respuesta de ejemplo:

```json
{
  "results": [
    {
      "operation_id": "d0e1c090-29db-4058-a932-600e30f9e763",
      "status": "accepted",
      "entity_id": "b4d27ebf-28be-4dca-b786-87034a089e6d",
      "server_version": 1
    }
  ],
  "server_time": "2026-11-26T18:00:00Z"
}
```

El servidor recalcula totales y valida unidades; no confía en el total enviado. Un abono posterior usa otro `operation_id`, referencia esa venta y declara la dependencia del comando de creación si aún está pendiente.

### 15.4. Conflicto ilustrativo

```json
{
  "operation_id": "78027086-207e-47db-982c-3fb8f21b7868",
  "status": "conflict",
  "code": "VERSION_CONFLICT",
  "message": "Este contacto cambió en otro dispositivo. Revisa ambas versiones.",
  "base_version": 2,
  "server_version": 3,
  "retryable": false
}
```

Estados de resultado del lote: `accepted`, `duplicate`, `conflict`, `rejected`, `dependency_pending`. Las respuestas de conflicto incluyen solo campos que el usuario puede leer. Errores de autenticación o formato de lote se expresan como HTTP; resultados de dominio se detallan por operación.

### 15.5. Pruebas contractuales prioritarias

Reintento con misma clave y payload; reutilización de clave con contenido distinto; acceso cruzado entre organizaciones; venta y abono dependientes; dos reservas concurrentes; paginación mientras hay commits; cursor vencido; app con esquema antiguo; y exportación de datos autorizados. Versionar cambios incompatibles y conservar una ventana de compatibilidad explícita para móviles offline.

## 16. Seguridad, privacidad y operación

### 16.1. Controles de acceso y protección

| Área | Control propuesto | Evidencia exigida antes del piloto |
|---|---|---|
| Identidad | Contraseñas protegidas mediante biblioteca probada o proveedor de identidad; recuperación segura | Prueba de acceso, renovación y revocación |
| Administración | Segundo factor y cuentas individuales | Verificación de acceso administrativo |
| Autorización | Membresía y permiso por recurso; mínimo privilegio | Pruebas negativas entre organizaciones y roles |
| Transporte | HTTPS con validación de certificado | No aceptar certificados inválidos en producción |
| Teléfono | Base cifrada mediante solución compatible comprobada; claves en almacén seguro del sistema | Prueba de extracción de archivos sin clave y cambio de cuenta |
| Servidor | Cifrado de almacenamiento y respaldos, secretos fuera del código | Revisión de configuración y accesos |
| Archivos | Almacenamiento privado y enlaces temporales | Un usuario ajeno no puede descargar una exportación |
| Auditoría | Actor, acción, recurso, fecha y motivo | Historial de cambios y acceso excepcional |
| Aplicación web | Cookies seguras cuando se usen sesiones, protección CSRF, XSS y validación de entradas | Revisión y pruebas según mecanismo de autenticación elegido |
| Abuso | Límites de solicitudes, ofertas y accesos; reportes y moderación | Pruebas de rate limiting y suspensión |

`expo-sqlite` por sí solo no implica cifrado. La documentación indica que SQLCipher no está soportado en Expo Go y requiere configuración y compilación nativa. Snack no acredita ese requisito; para datos reales se necesita una prueba específica. [SQLite y SQLCipher en Expo](https://docs.expo.dev/versions/latest/sdk/sqlite/).

Se requieren políticas por fila en PostgreSQL/Supabase para tablas privadas y recursos expuestos mediante Data API. Los propietarios y roles privilegiados pueden eludir políticas en determinadas condiciones, por lo que la aplicación debe usar un rol restringido y probarlo expresamente. [Documentación oficial de seguridad por fila](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).

No guardar tokens, contraseñas, audio, datos bancarios ni descripciones financieras completas en registros de diagnóstico. Los reportes de error se minimizan antes de enviarse. No se almacenan credenciales de bancos ni números de tarjeta en este MVP.

En ambos proyectos web, evitar caché compartida de respuestas privadas y páginas personalizadas. Configurar la API para los orígenes autorizados de cada entorno y probar autenticación/CSRF según el mecanismo elegido. Las URLs de revisión no deben dar acceso a datos reales sin autenticación. Retirar una ficha comercial debe invalidar sus copias servidas por la aplicación, no solo cambiar el registro en la base.

### 16.2. Privacidad y marco chileno

La Ley 21.719 modifica el marco de protección de datos. **A la fecha de este documento, la Ley 21.855, publicada el 23 de noviembre de 2026, trasladó la entrada en vigencia indicada en el artículo primero transitorio al 15 de octubre de 2027.** No usar como vigente el calendario anterior de diciembre de 2026. [Texto de la Ley 21.855 en BCN](https://www.bcn.cl/leychile/Navegar?idNorma=1230520&idParte=&idVersion=2026-11-23).

El proyecto debe revisar el régimen aplicable de la Ley 19.628 y su transición con asesoría jurídica antes de tratar datos reales. Esta especificación define controles de producto; no certifica cumplimiento legal.

Requisitos propuestos de preparación:

- Inventariar finalidades, categorías de datos, responsables, proveedores y ubicaciones de tratamiento.
- Definir base habilitante por finalidad; no usar un consentimiento genérico para todo.
- Entregar información clara sobre gestión, marketplace, soporte y entrenamiento de modelos como finalidades diferenciadas.
- Recopilar ubicación aproximada para descubrir oferta; revelar dirección exacta solo cuando sea necesaria y autorizada para entrega.
- Pedir RUT y datos de formalización únicamente cuando exista necesidad documentada; no publicarlos por defecto.
- Implementar solicitudes de acceso, corrección, exportación y eliminación según reglas aplicables, verificando identidad.
- Definir plazos de conservación por categoría y explicar excepciones de conservación justificadas; incluir respaldos y auditoría.
- Acordar tratamiento con proveedores y revisar transferencias internacionales si la infraestructura está fuera de Chile.
- Preparar respuesta a incidentes y evaluar deberes de notificación conforme al régimen aplicable al momento del incidente.

La eliminación de cuenta no equivale a borrar sin criterio todos los registros comerciales de la contraparte. Debe existir un procedimiento que distinga datos personales, compromisos, obligaciones de conservación y proyecciones compartidas.

### 16.3. Confianza comercial

Validar medios de contacto y, en el piloto, revisar manualmente identidad comercial mínima. Un sello debe indicar exactamente qué se verificó y cuándo; no prometer solvencia ni calidad por haber verificado un teléfono.

Mostrar términos de producto, calidad, empaque, transporte, ventana de entrega, pago y tratamiento de diferencias de peso. Permitir denunciar fraude o incumplimiento y mantener un canal de resolución. Las valoraciones públicas quedan para una etapa posterior con controles contra abuso.

Las obligaciones de formalización, documentación tributaria, inocuidad y transporte deben revisarse para los segmentos elegidos. El MVP no se presenta como sustituto del SII, certificador sanitario, asegurador ni mecanismo de pago garantizado.

### 16.4. Respaldos, recuperación y continuidad

**Objetivos propuestos de servidor para el piloto:** pérdida máxima recuperable de una hora de datos confirmados (RPO ≤ 1 h) y recuperación operativa en ocho horas (RTO ≤ 8 h), sujetos a infraestructura, costo y ensayo. Requieren respaldo incremental o recuperación a punto en el tiempo, además de copias completas; una copia diaria no cumple por sí sola el RPO de una hora.

Ensayar restauración en entorno aislado antes del piloto, verificar saldos, enlaces entre entidades e idempotencia y registrar tiempos reales. Mantener respaldos cifrados con acceso separado y retención definida. Estos objetivos no cubren registros guardados solo en un teléfono perdido.

Para despliegues: migraciones compatibles, copia previa cuando corresponda, prueba de actualización móvil con cola pendiente y plan de reversión. Evitar cambios de esquema que obliguen a borrar la base local. Un despliegue fallido debe poder detenerse sin descartar registros.

### 16.5. Observabilidad y operación

Medir errores API, latencia, antigüedad de la cola, operaciones pendientes, conflictos, importaciones rechazadas, antigüedad de precios, fallos de modelos y restauraciones. Distinguir falla técnica de falta de conectividad del usuario.

Alertas propuestas: aumento de errores de sincronización, bloqueo de importación, respaldo fallido y acceso administrativo anómalo. Cada alerta debe tener responsable y acción de respuesta. Los tableros operativos muestran métricas agregadas o IDs técnicos, no un listado abierto de finanzas de productores.

## 17. Requisitos no funcionales y aceptación

### 17.1. Entorno de prueba y metas

Elegir al menos dos teléfonos Android reales durante descubrimiento: uno económico representativo de los participantes y otro de gama media. Como hipótesis inicial de banco de pruebas: equipo con 3 GB de RAM y espacio libre suficiente para la base y actualizaciones. Registrar modelo, sistema, almacenamiento y ahorro de batería; no anunciar compatibilidad mínima hasta probarla.

| ID | Meta propuesta | Método de comprobación |
|---|---|---|
| RNF01 | Guardado local p95 ≤ 500 ms, excluyendo tiempo del usuario | Medición con 10.000 registros sintéticos y dispositivos acordados |
| RNF02 | Apertura del resumen local p95 ≤ 2 s | Arranque y consulta con base de prueba representativa |
| RNF03 | Cero pérdidas o duplicados en escenarios de prueba definidos | Cortes de proceso, respuestas perdidas y reintentos repetidos |
| RNF04 | Sincronizar 100 operaciones sin adjuntos en ≤ 60 s | App abierta, servidor sano, conexión de prueba de 1 Mbps y 300 ms de latencia |
| RNF05 | Disponibilidad mensual objetivo de API de 99,5% durante piloto | Monitor externo y ventana de medición documentada; no promesa contractual |
| RNF06 | Controles táctiles de al menos 48 dp y texto escalable sin cortar acciones | Inspección y pruebas en teléfonos |
| RNF07 | Web orientada a WCAG 2.2 AA | Revisión automatizada más teclado y lector de pantalla; no certificación automática |
| RNF08 | Aislamiento completo en rutas, sincronización y exportaciones probadas | Suite de autorización positiva y negativa |
| RNF09 | Compatibilidad de actualización sin pérdida de pendientes | Migración desde versión móvil previa y reintento posterior |
| RNF10 | Restauración conforme a RPO/RTO propuestos | Simulacro con evidencia y revisión de integridad |

Las metas de rendimiento se ajustan con pruebas del prototipo y presupuesto, dejando registro del cambio. No exigir que se cumplan durante una interrupción de red ni con el sistema operativo impidiendo ejecución.

### 17.2. Criterios de aceptación verificables

Todos los importes y cantidades de los casos son ficticios. El equipo debe conservar resultados y evidencia de ejecución.

| ID | Dado / cuando | Resultado esperado | Requisitos |
|---|---|---|---|
| CA01 | Usuario previamente activado, modo avión; crea venta y reinicia app | Venta y estado pendiente persisten; resumen local coincide | RF04, RF13 |
| CA02 | Gasto guardado offline; red vuelve y la app está activa | Se confirma y aparece una sola vez en web | RF05, RF13 |
| CA03 | Servidor confirma venta pero se pierde respuesta; cliente reintenta diez veces | Un documento y un efecto financiero | RF04, RF13 |
| CA04 | Dos operaciones usan igual ID con payload diferente | Segunda se rechaza como reutilización de clave, sin modificar la primera | RF13 |
| CA05 | Venta de 120.000 y cobros de 50.000 y 20.000 | Por cobrar 50.000; ventas 120.000; cobros 70.000 | RF04, RF06, RF08 |
| CA06 | Dos dispositivos intentan aplicar abonos que exceden saldo | Validación transaccional; conflicto visible, sin pérdida de la entrada local | RF06, RF13 |
| CA07 | Gasto 35.000 con pago 10.000 | Por pagar 25.000; gasto y pago se muestran separados | RF05, RF06, RF08 |
| CA08 | Dos dispositivos editan el mismo contacto desde una versión antigua | Se detecta conflicto y se preservan ambas propuestas | RF03, RF13 |
| CA09 | Se corrige venta confirmada | Original y reversa siguen trazables; reportes no duplican efecto | RF04, RF08 |
| CA10 | Falta espacio o falla transacción local | No se muestra guardado exitoso; formulario conserva lo recuperable y explica el error | RF13 |
| CA11 | Cuenta A solicita ID, exportación o cursor de cuenta B | Acceso denegado sin revelar contenido privado | RF01, RF17 |
| CA12 | Comprador intenta leer costos del proveedor u ofertas ajenas a sus solicitudes | Acceso denegado | RF11, RF12 |
| CA13 | Móvil sin señal intenta confirmar pedido | Ofrece borrador/aviso; no declara compromiso ni reserva aceptada | RF12 |
| CA14 | Dos confirmaciones compiten por la misma existencia | Solo se reserva lo disponible; otra recibe respuesta de negocio clara | RF07, RF12 |
| CA15 | Se repite entrega o creación de venta desde pedido | Un vínculo financiero por origen; no se duplica salida de stock | RF07, RF12 |
| CA16 | Solicitud vence mientras una oferta permanece offline | Rechazo informado al intentar publicarla; conserva borrador | RF10, RF11 |
| CA17 | Se venden cajones sin equivalencia registrada | No convierte a kg ni compara engañosamente con precio por kg | RF02, RF14, RF15 |
| CA18 | Costo 300.000 y 600 kg vendibles | Costo 500/kg; recargo 20% da 600; margen 20% da 625 | RF15 |
| CA19 | Cantidad vendible cero o costos sin completar | Se explica falta de información; no hay división por cero ni rentabilidad falsa | RF15 |
| CA20 | Se reimporta idéntico archivo ODEPA | No se duplican observaciones; queda historial de importación | RF14 |
| CA21 | ODEPA cambia columnas o falla descarga | Se retiene última versión válida, se avisa antigüedad y se genera alerta | RF14 |
| CA22 | Sin señal se abre referencia ODEPA descargada | Muestra fecha original, mercado y unidad; no aparenta actualización en vivo | RF14 |
| CA23 | Modelo propone monto/categoría ambiguos | Solicita revisión; no confirma una transacción automáticamente | RF16 |
| CA24 | Modelo descargado corrupto o incompatible | No se activa; cuaderno manual y reglas siguen disponibles | RF16 |
| CA25 | Dispositivo vuelve con cursor vencido y operaciones pendientes | Bootstrap conserva cola, reconcilia IDs y no resucita datos borrados | RF13 |
| CA26 | Se revoca membresía y el dispositivo reconecta | Se bloquean operaciones no autorizadas y se aplica política de datos locales | RF01, RF13 |
| CA27 | Se restaura servidor desde respaldo | Integridad y saldos verificados; se informa pérdida potencial y tiempo real | RF17 |
| CA28 | Usuario exporta su cuaderno | CSV con columnas, unidades y fechas documentadas; solo sus datos autorizados | RF17 |
| CA29 | Participantes realizan tareas de usabilidad | Se mide éxito sin ayuda, tiempo, errores y causas; no solo satisfacción | RF04–RF08 |
| CA30 | Una transacción antigua termina después de otra ya descargada | El feed entrega ambos commits una vez aplicados; no omite el tardío | RF13 |
| CA31 | Productor publica una ficha y una disponibilidad; empresa filtra por producto y comuna | La ficha aparece con datos comerciales, unidad y fecha correctos | RF19–RF21 |
| CA32 | Perfil tiene cosecha futura estimada y no existencia publicada | Se identifica como estimación; no se presenta como stock garantizado | RF21 |
| CA33 | Productor retira una ficha que estaba en resultados y favoritos | Deja de aparecer en nuevas consultas; el favorito indica no disponible sin filtrar datos; pedidos previos conservan su evidencia | RF19, RF20, RF22 |
| CA34 | Dos empresas guardan favoritos; una intenta leer los de la otra | Listas aisladas; guardar repetidamente el mismo proveedor no lo duplica | RF22 |
| CA35 | Comprador envía cotización dirigida; un tercer proveedor consulta su ID o feed | Solo comprador y proveedor objetivo pueden acceder y responder | RF23 |
| CA36 | Empresa abre su tablero y ficha de proveedor | Solo ve sus solicitudes/pedidos y campos comerciales autorizados; no ve costos ni contactos privados | RF19, RF24 |
| CA37 | Se ejecuta una demostración funcional integrada de los tres MVP | Dos portales y app local comparten backend de prueba; escritura offline sincronizada sin duplicación; si solo se muestra demo visual, este criterio queda pendiente | RF04, RF13, RF19–RF24 |
| CA38 | Se actualiza la app en el emulador o teléfono propio con registros pendientes | Conserva datos y cola; prueba técnica local, sin distribución a terceros | RF13, RNF09 |

### 17.3. Plan de pruebas

1. **Dominio:** dinero, redondeos, abonos, reversas, unidades y estados comerciales.
2. **Integración:** transacciones, idempotencia, permisos, importaciones y feed de cambios.
3. **Concurrencia:** doble reserva, doble cobro, modificación concurrente y orden de commits.
4. **Dispositivo real:** modo avión, reconexión intermitente, cierre forzado, reinicio, reloj incorrecto, almacenamiento casi lleno y ahorro de batería.
5. **Extremo a extremo:** solicitud → oferta → confirmación → entrega → venta → cobro → reporte.
6. **Operación:** restauración, migraciones, revocación, exportación y resolución de incidentes.
7. **Usuarios:** tareas observadas en terreno y revisión de comprensión de saldos y estado de respaldo.

### 17.4. Definición de terminado

Una historia se termina cuando su comportamiento está implementado en los canales comprometidos, cuenta con validaciones y permisos, pasa criterios relevantes, maneja errores y tiene información suficiente para soporte. No basta con mostrar una pantalla o responder exitosamente una solicitud HTTP.

La salida a piloto requiere P0 completo en los tres MVP, criterios críticos de integridad y privacidad aprobados, restauración ensayada, entrenamiento inicial de participantes y responsables de soporte. P1 debe quedar identificado como liberado, experimental o diferido; nunca oculto detrás de una promesa general de «IA incluida». La demostración funcional integrada se acredita mediante CA37. La entrega académica visual utiliza la lista de comprobación de la sección 6.6 y deja pendientes los criterios técnicos no ejecutados.

## 18. Roadmap, equipo y presupuesto

### 18.1. Plan por etapas del sistema completo — referencia futura

Para la exposición actual: primero preparar los tres recorridos con datos ficticios; luego publicar las webs en Vercel Hobby y preparar la app en Expo Snack, conectadas al mismo proyecto Supabase; finalmente ensayar la presentación e identificar qué capacidades están implementadas. La prueba nativa local se incorpora si se desea demostrar offline real. No requiere reclutar usuarios ni lanzar un piloto comercial. El cronograma siguiente corresponde al desarrollo y validación más amplios, no a una obligación para mostrar la propuesta académica.

**Estimación de planificación, no compromiso:** 16 semanas desde inicio efectivo, suponiendo disponibilidad de dos personas de desarrollo con cobertura móvil/web/backend, apoyo de producto/diseño y responsable de piloto. Reestimar después de los prototipos técnicos. Con una sola persona, menor dedicación o necesidad de contratación, el plazo cambia.

La ampliación a un portal empresarial con descubrimiento de proveedores agrega trabajo de perfil, búsqueda, permisos y pruebas. La ventana anterior se conserva solo como referencia de planificación y debe reestimarse incluyendo EP09; no es una confirmación de que el alcance ampliado cabe sin costo o tiempo adicional.

| Etapa | Ventana orientativa | Entregables | Puerta para avanzar |
|---|---|---|---|
| 0. Descubrimiento | Semanas 1–2 | Entrevistas, territorio candidato, catálogo inicial, mapa de compradores y definición de tareas | Problema repetido y participantes reales dispuestos a probar |
| 1. Prototipos y validación asistida | Semanas 3–4 | Prototipos de los tres MVP, primeras coordinaciones manuales, prueba SQLite/cifrado/sync y lectura ODEPA; prueba de publicación de webs y APK | Factibilidad técnica y señales de demanda, sin inferir tracción definitiva |
| 2. Cuaderno y base compartida | Semanas 5–8 | Identidad, finanzas offline, sincronización, web del productor, reportes, exportación y ficha comercial | Integridad, permisos y flujo sin señal aprobados |
| 3. Portal empresarial y comercialización | Semanas 9–12 | Directorio, fichas, filtros, favoritos, cotización dirigida/abierta, ofertas, pedidos; ODEPA y componentes P1 acordados | Demostración conjunta de los tres MVP y alcance P1 explícito |
| 4. Piloto y endurecimiento | Semanas 13–16 | Eventual uso de los tres MVP en un piloto futuro, recuperación, métricas y ajustes | Decisión documentada de continuar, cambiar foco o detener expansión |

El piloto comercial y una eventual distribución móvil solo se planificarán si se decide avanzar después de la entrega académica. No forman parte del trabajo solicitado ahora.

### 18.2. Backlog por épicas

| Épica | Historias representativas | Dependencias |
|---|---|---|
| EP01 Identidad y aislamiento | Crear organización; invitar colaborador; recuperar acceso; revocar dispositivo | Política de identidad y privacidad |
| EP02 Cuaderno | Anotar venta/gasto; aplicar abono; corregir; consultar saldo | EP01 y catálogo |
| EP03 Offline y sincronización | Guardado atómico; reintento; pull; conflicto; bootstrap | Modelo de datos y contrato de comandos |
| EP04 Mercado inverso | Solicitud; oferta; selección; confirmación; entrega | EP01; reglas de reserva |
| EP05 Producción básica | Ciclo; cosecha; movimiento; merma; disponibilidad | Unidades y EP02 |
| EP06 Referencias ODEPA | Importar; validar; publicar; descargar; mostrar antigüedad | Fuente y mapeo de productos |
| EP07 Asistencia | Reglas; extracción revisable; prueba de clasificador | Datos autorizados y evaluación |
| EP08 Operación | Exportación; auditoría; respaldo; restauración; monitoreo | Diseño de seguridad |
| EP09 Portal empresarial y proveedores | Publicar ficha; buscar y filtrar; conocer productos/cosechas; favoritos; cotización dirigida; tablero empresarial | EP01, proyecciones comerciales y EP04 |

Ejemplo de historia: «Como productor, quiero registrar un cobro parcial sin señal para recordar cuánto sigue pendiente». Su aceptación debe enlazar CA01, CA05 y CA06 y contemplar servidor y móvil; no se limita a un campo de formulario.

### 18.3. Responsabilidades

- GAMAC/producto: decisiones de alcance, propuesta de valor, presupuesto y criterios de éxito.
- Responsable de terreno: reclutamiento, observación, calidad de solicitudes y seguimiento comercial.
- Diseño: lenguaje, accesibilidad y pruebas de tareas.
- Desarrollo: aplicación, API, web, sincronización y operación.
- Datos/ML: calidad ODEPA y experimentos con criterios reproducibles; dedicación parcial posible.
- QA/seguridad: pruebas de integridad y permisos; revisión por una persona distinta de quien implementó cuando sea posible.
- Apoyo jurídico/contable: términos, privacidad, formalización y límites de reportes según el modelo definitivo.

Estos son roles necesarios, no contrataciones confirmadas ni obligaciones de mantener una persona distinta por rol.

### 18.4. Presupuesto sin cifras inventadas

**Entrega académica actual:** Vercel Hobby + Supabase Free dentro de límites, app mostrada en Expo Snack, datos ficticios y equipos propios. No se requiere presupuesto de Vercel Pro, distribución de APK ni tiendas. Las demás partidas describen un posible desarrollo/piloto posterior, no contrataciones necesarias para exponer.

Solicitar cotizaciones o estimaciones de dedicación sobre este alcance. Completar la siguiente estructura con moneda, impuestos, periodicidad y fuente de cada importe:

| Partida | Método de cálculo | Estado |
|---|---|---|
| Descubrimiento y diseño | Horas/días por rol × tarifa acordada | Por cotizar |
| Móvil, web y backend | Esfuerzo por épica × tarifa | Por estimar tras prototipos |
| QA y seguridad | Casos, dispositivos y horas de revisión | Por estimar |
| Infraestructura | Cómputo + base + almacenamiento + respaldo + tráfico | Proveedor y uso por definir |
| Webs y backend académico | Vercel Hobby + Supabase Free dentro de límites gratuitos | Sin plan empresarial requerido para esta demostración no comercial |
| Visualización de la app | Expo Snack con React Native/Expo y cliente Supabase | Vista de app en navegador; sin distribución de instaladores |
| Herramientas y distribución | Licencias, cuentas de publicación y servicios | Verificar tarifas vigentes al contratar |
| Piloto territorial | Visitas + traslados + capacitación + soporte | Depende del territorio |
| Legal y contable | Revisión inicial y mantenimiento | Por cotizar |
| Contingencia | Porcentaje acordado sobre base documentada | Por decidir |

```text
costo_inicial = desarrollo + diseño + pruebas + preparación_operativa + piloto + revisiones
costo_mensual = infraestructura + soporte + mantenimiento + operación_comercial
presupuesto_total = costo_inicial + meses_financiados × costo_mensual + contingencia
```

No presentar un costo por usuario sin indicar usuarios activos, volumen de operaciones, uso de soporte y amortización elegida. Para comparar modelos de negocio, construir escenarios con supuestos editables y separar caja de ingresos devengados.

### 18.5. Decisión al terminar el piloto

- **Continuar:** señales repetidas de uso y demanda, integridad estable y ruta plausible a cubrir costos.
- **Cambiar foco:** cuaderno útil pero marketplace sin compradores, o compradores activos con baja adopción del registro; priorizar lo demostrado.
- **Detener expansión:** no se logra uso recurrente o el costo de coordinación supera el valor sin una hipótesis concreta de mejora.

No expandir regiones únicamente por número de descargas. Documentar resultados de cada H01–H07, límites de muestra y decisión adoptada.

## 19. Riesgos y funcionalidades futuras

### 19.1. Registro de riesgos

Severidad y probabilidad son valoraciones iniciales del proyecto; deben actualizarse con evidencia.

| Riesgo | Impacto | Mitigación y señal de seguimiento | Responsable propuesto |
|---|---|---|---|
| Pocos compradores activos | Marketplace sin utilidad | Reclutar demanda antes de expandir oferta; medir repetición | Producto/comercial |
| Usuarios no registran de forma habitual | Reportes incompletos | Reducir pasos; observar tareas y abandono | Diseño/piloto |
| Pérdida de datos locales | Daño y pérdida de confianza | Guardado atómico, estado de respaldo claro y pruebas de fallo | Desarrollo |
| Duplicados o conflictos financieros | Saldos incorrectos | Idempotencia, reversas y revisión de conflictos | Backend/QA |
| Doble compromiso de stock | Incumplimiento | Confirmación online y reservas transaccionales | Backend/producto |
| Sobrevaloración de referencias mayoristas | Decisiones comerciales erróneas | Contexto, unidad y costos logísticos explícitos | Datos/producto |
| Cambios o interrupciones ODEPA | Datos desactualizados | Adaptador, cuarentena, versión válida y avisos | Datos/operación |
| ML poco preciso o costoso | Errores y frustración | Evaluación, umbral, confirmación y alternativa manual | Datos/ML |
| Fuga de información privada | Daño reputacional y legal | Aislamiento, permisos, cifrado y revisión de accesos | Seguridad |
| Fraude, impago o mala calidad | Pérdidas comerciales | Identidad mínima, condiciones claras y gestión de disputas | Operación |
| Logística no coordinada | Entregas fallidas | Piloto local y responsable explícito de transporte | Comercial |
| Estacionalidad y sesgo del piloto | Resultados no transferibles | Registrar temporada y repetir validación relevante | Producto |
| Alcance excesivo | Retrasos y costos | P0 primero y puertas para P1/P2 | GAMAC |
| Competencia y baja diferenciación | Adquisición difícil | Comparar tareas reales y validar segmento | Producto |
| Dependencia de proveedor o formato | Costos de cambio | Contratos versionados, exportación y respaldos recuperables | Arquitectura |

### 19.2. Capacidades posteriores y condiciones de entrada

| Fase | Funcionalidad | Condición para invertir |
|---|---|---|
| 2 | Voz offline y extracción desde dictado | Uso suficiente, dispositivos compatibles y mejora medida frente a escribir |
| 2 | OCR de boletas/comprobantes | Imágenes autorizadas, calidad suficiente y revisión humana de importes |
| 2 | Alertas comerciales y recordatorios | Preferencias, consentimiento cuando corresponda y canal sostenible |
| 2 | Históricos ampliados y pronóstico de precios | Series comparables, evaluación temporal y utilidad superior a referencia simple |
| 2 | iOS y mayor cobertura de dispositivos | Demanda real y presupuesto de pruebas/publicación |
| 3 | Agrupación de productores | Reglas de calidad, coordinación, responsabilidad y reparto de pagos |
| 3 | Reservas de cosechas futuras | Estimaciones, manejo de incumplimientos y acuerdos revisados |
| 3 | Logística y rutas | Volumen suficiente, operadores confiables y datos de entrega |
| 3 | Pagos integrados | Proveedor autorizado, conciliación, disputas y revisión contractual |
| 3 | Documentación tributaria | Integración validada y asesoría específica; no simular emisión |
| 3 | Recomendación de compradores/demanda | Datos con calidad y cobertura; evitar favorecer injustificadamente incumbentes |
| 4 | Recomendación de cultivos y rendimiento | Datos agronómicos, validación especializada y límites explícitos |
| 4 | Detección de enfermedades por fotografía | Evaluación agronómica por cultivo y contexto; no diagnóstico garantizado |
| 4 | Financiamiento o seguros | Socios y marco aplicable revisados; no inferir solvencia con registros incompletos |
| 4 | Expansión latinoamericana | Validación comercial, normativa, moneda, catálogos y operación local |

La visión conserva los cuatro ejes de la conversación: comercialización, gestión, inteligencia y movilidad. La primera versión prioriza utilidad cotidiana y confiabilidad; la ampliación depende del aprendizaje del piloto.

## 20. Entrega, uso con IA generativa y decisiones pendientes

### 20.1. Por qué Markdown es el formato maestro recomendado

Markdown conserva títulos, tablas, listas, contratos y ejemplos de código como texto explícito. Resulta fácil de buscar, dividir por secciones, comparar entre versiones y proporcionar como contexto a una IA o a un equipo de desarrollo. También permite mantener identificadores de requisitos y revisar cambios sin depender de paginación.

Un PDF es útil para distribución visual, impresión y presentación con diseño fijo. Puede ser procesable por una IA si tiene buen texto y estructura; no es inherentemente incomprensible. Sin embargo, columnas, tablas complejas, imágenes o escaneos pueden introducir errores de extracción u OCR.

**Recomendación:** conservar este `.md` como fuente de verdad y generar un PDF derivado cuando se requiera una presentación visual. Actualizar primero Markdown y luego regenerar el PDF, evitando dos especificaciones divergentes. Ningún formato garantiza que una IA comprenda correctamente todo ni elimina los límites de contexto.

### 20.2. Cómo desarrollar con asistencia de IA

1. Proporcionar la sección de alcance, el modelo de datos, las reglas del módulo y sus criterios de aceptación.
2. Pedir una implementación por historia o épica acotada, con contratos y migraciones revisables.
3. Separar datos ficticios de demostración de datos reales; no adjuntar secretos ni información financiera identificable sin controles.
4. Exigir que identifique supuestos y pendientes, en vez de completar huecos con hechos inventados.
5. Revisar cambios contra RF, RNF y CA, incluyendo escenarios de error y permisos.
6. Integrar solo tras pruebas relevantes y registrar decisiones que modifiquen este documento.

Texto reutilizable para iniciar una tarea de desarrollo:

```text
Usa GAMAC_MVP_Web_Movil_Offline_First.md como especificación de referencia.
El producto se denomina HortiNexo de forma provisional.
Implementa únicamente la historia y criterios de aceptación indicados en esta tarea.
Distingue decisiones aprobadas, propuestas y datos de ejemplo.
No inventes métricas, integraciones disponibles ni datos de mercado.
Preserva las reglas de aislamiento, dinero exacto, idempotencia y operación offline.
Si falta una decisión, expón el supuesto y su consecuencia antes de comprometer datos.
Entrega cambios revisables, pruebas pertinentes y limitaciones conocidas.
No declares que ML, ODEPA o sincronización funcionan sin evidencia de ejecución.
```

### 20.3. Entregables esperados del futuro desarrollo

- Código de aplicación móvil, web y backend, con instrucciones de ejecución y versiones.
- Dos proyectos web diferenciados: productor y empresas compradoras, con URLs de revisión y despliegue previstas en Vercel.
- Proyecto React Native/Expo preparado para Expo Snack, conectado a Supabase; prueba nativa local opcional para offline real.
- Migraciones y políticas RLS de Supabase, usuarios ficticios separados y funciones RPC/Edge necesarias para los flujos demostrados.
- Directorio de proveedores con fichas comerciales voluntarias, productos/cosechas, filtros, favoritos y cotización dirigida.
- OpenAPI y ejemplos consistentes con el modelo.
- Migraciones locales y centrales, catálogos y datos de demostración separados.
- Pruebas de integridad, permisos, sincronización, recuperación y flujos comerciales.
- Guía de despliegue, respaldo, restauración, incidentes y soporte.
- Material breve de capacitación y política de privacidad/condiciones revisadas.
- Informe de piloto con métricas definidas, resultados reales y decisión de continuidad.
- Registro de modelos, evaluación y licencias si se libera ML.

Este archivo entrega la **especificación del proyecto**, no esos sistemas implementados ni sus pruebas ejecutadas.

### 20.4. Decisiones que GAMAC deberá cerrar

| Decisión | Responsable propuesto | Momento |
|---|---|---|
| Nombre definitivo y revisión marcaria | GAMAC | Antes de difusión pública de marca |
| Territorio, productos y participantes | Producto/comercial | Descubrimiento |
| Navegador de exposición y posible emulador/teléfono propio | Autor del proyecto | Preparación de la demo |
| Alcance definitivo P1 y eventual iOS | GAMAC/técnica | Cierre de descubrimiento |
| Identidad, acceso offline y uso compartido | Producto/seguridad | Antes de piloto con datos reales |
| Configuración de Vercel Hobby, Supabase Free y Expo Snack; datos ficticios | Autor del proyecto | Antes de la exposición académica |
| Términos comerciales y datos personales | GAMAC y revisión especializada | Antes del piloto |
| Canales de soporte y resolución de disputas | Operación | Antes de primeras compras |
| Precio, pagador y prueba de monetización | GAMAC/comercial | Después de demostrar valor inicial |
| Liberación o aplazamiento de ML local | Producto/datos | Tras evaluación independiente |

Estas decisiones no impiden construir prototipos ni avanzar en validación, pero sí condicionan compromisos de alcance, costo o salida a producción.

## 21. Fuentes y trazabilidad de la conversación

### 21.1. Fuentes externas consultadas

Fecha de consulta: **26 de noviembre de 2026**. Los sitios pueden cambiar. Conservar una copia de las fuentes relevantes para decisiones contractuales o regulatorias al iniciar implementación.

| ID | Fuente | Uso y límite |
|---|---|---|
| F01 | [La horticultura en la zona central de Chile: caracterización y actitudes de los pequeños agricultores, 2019](https://www.scielo.cl/article_plus.php?lng=es&pid=S0719-38902019000100057&tlng=es) | Evidencia regional histórica; no prevalencia nacional actual |
| F02 | [Cuenta Pública Participativa INDAP 2026](https://www.indap.gob.cl/sites/default/files/2026-10/Informe%20Cuenta%20P%C3%BAblica%20Participativa%20INDAP%202026.pdf) | Diagnóstico institucional de comercialización |
| F03 | [ODEPA: mayoristas frutas y hortalizas](https://www.odepa.gob.cl/precios/mayoristas-frutas-y-hortalizas) | Alcance y dimensiones de información mayorista |
| F04 | [ODEPA: conjunto de precios mayoristas](https://datos.odepa.gob.cl/dataset/precios-mayoristas-de-frutas-y-hortalizas) | Acceso al catálogo de recursos |
| F05 | [ODEPA: recurso de precios 2026](https://datos.odepa.gob.cl/dataset/precios-mayoristas-de-frutas-y-hortalizas/resource/580beca0-e87e-4dd4-9e8a-0bd92773f4a6) | Metadatos, formato, diccionario y licencia declarada; API no probada |
| F06 | [Agrapp](https://www.agrapp.cl/) | Capacidades declaradas públicamente; no auditoría del producto |
| F07 | [Carretera de la Fruta](https://www.carreteradelafruta.cl/) | Oferta comercial declarada; sin validar usuarios o transacciones |
| F08 | [Expo: herramientas y Snack](https://docs.expo.dev/develop/tools/) | Entorno de prototipos y límites respecto de una aplicación completa |
| F09 | [Android: aplicación Offline-First](https://developer.android.com/topic/architecture/data-layer/offline-first) | Referencia de colas y sincronización; probar restricciones por dispositivo |
| F10 | [ONNX Runtime: despliegue móvil](https://onnxruntime.ai/docs/tutorials/mobile/) | Ruta técnica; modelo y rendimiento aún por validar |
| F11 | [PostgreSQL: políticas de seguridad por fila](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) | Defensa adicional y límites de roles privilegiados |
| F12 | [BCN: Ley 21.855](https://www.bcn.cl/leychile/Navegar?idNorma=1230520&idParte=&idVersion=2026-11-23) | Cambio de fecha de vigencia de la Ley 21.719; revisar normativa al implementar |
| F13 | [Next.js en Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs) | Publicación propuesta para ambos portales |
| F14 | [Vercel Hobby](https://vercel.com/docs/plans/hobby) y [condiciones de uso](https://vercel.com/docs/limits/fair-use-guidelines) | Plan gratuito para el alcance académico personal no comercial, sujeto a límites |
| F15 | [Snack: presentación embebida](https://github.com/expo/snack/blob/main/docs/embedding-snacks.md) | Vista previa y marco de dispositivo |
| F16 | [Supabase con Expo React Native](https://supabase.com/docs/guides/getting-started/tutorials/with-expo-react-native) | Integración del cliente y autenticación |
| F17 | [Planes Supabase](https://supabase.com/pricing) | Free y límites; revisar actividad del proyecto antes de exponer |
| F18 | [Expo SQLite](https://docs.expo.dev/versions/latest/sdk/sqlite/) | Persistencia nativa y requisitos de cifrado |
| F19 | [RLS de Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security) | Autorización por filas |
| F20 | [Claves API Supabase](https://supabase.com/docs/guides/api/api-keys) | Claves publicables frente a claves privilegiadas |
| F21 | [Funciones PostgreSQL](https://supabase.com/docs/guides/database/functions) y [Edge Functions](https://supabase.com/docs/guides/functions) | Reglas y operaciones del backend propuesto |

### 21.2. Antecedentes no convertidos en evidencia

No se utiliza como evidencia confirmada el diagnóstico hortícola atribuido a ODEPA 2025 cuyo documento no pudo recuperarse íntegramente en esta consulta, ni las cifras sectoriales mencionadas anteriormente sin trazabilidad exacta. Tampoco se verificaron todas las plataformas de la lista de competencia ni los porcentajes de brecha de conectividad del piloto citado en la conversación.

Esta exclusión evita repetir cifras con apariencia de certeza. Pueden incorporarse en una versión posterior si se documentan fuente primaria, período, población y metodología.

### 21.3. Matriz de continuidad con la conversación original

| Tema original | Tratamiento en este documento |
|---|---|
| Empresa GAMAC y nombre por definir | Empresa preservada; propuestas y HortiNexo provisional en sección 4 |
| Dolor comercial de pequeños horticultores | Evidencia y alcance en sección 3; validación en sección 5 |
| Marketplace inverso B2B | Requisitos, recorridos, estados y contratos en secciones 6–8 y 15 |
| Gestión simple de gastos, ventas y deudas | Definiciones y reglas en sección 9 |
| Cosechas próximas, excedentes e inventario | Disponibilidad informativa y movimientos; reservas futuras diferidas |
| Calculadora de precio mínimo | Fórmulas con distinción entre recargo y margen |
| Referencias ODEPA | Integración, calidad, procedencia, descarga y comparabilidad en sección 10 |
| Aplicación móvil sin señal | Matriz de capacidades, arquitectura y protocolo en secciones 6, 12 y 14 |
| ML local, voz, OCR y consultas propias | Reglas iniciales, experimento evaluado y fases futuras en secciones 11 y 19 |
| Stack inicial Flutter/Django y revisión posterior | Sustituido por React Native/Expo, Supabase y Vercel para la demostración; SQLite se conserva para persistencia nativa |
| Sincronización, duplicados y conflictos | Contrato detallado y casos de aceptación |
| Seguridad y recuperación | Sección 16, incluyendo límites de datos no sincronizados |
| Asociatividad y coordinación logística | Coordinación inicial y capacidades futuras con condiciones |
| Crecimiento y digitalización | Métricas de adopción, validación comercial y roadmap por puertas |
| Tres MVP explícitos para mostrar | Web productor, app Android y web empresarial; alcance y guion en secciones 6.3–6.5 |
| Empresas que buscan conocer proveedores | Directorio, fichas, productos, cosechas, filtros, favoritos y cotizaciones; requisitos RF19–RF24 |
| Vercel + Supabase y plataforma para mostrar código como app | Webs en Vercel, backend Supabase y app React Native en Expo Snack; sección 12 |
| Markdown o PDF para IA | Markdown como fuente editable y PDF como derivado en sección 20 |

**Control de versión:** futuras revisiones deben indicar fecha, decisiones modificadas, evidencia nueva y efecto sobre alcance, presupuesto y aceptación. Las metas propuestas solo se convierten en resultados cuando exista medición documentada.

**Historial 1.1 (superado en lo relativo a distribución y planes):** se incorporan el portal empresarial como tercer MVP explícito, descubrimiento de proveedores, seis requisitos funcionales y ocho criterios de aceptación adicionales, publicación web en Vercel y distribución Android de prueba en Firebase. Se amplía el modelo de datos y la API, se añade EP09 y se exige reestimar el cronograma por el alcance agregado. No se efectuó despliegue ni contratación.


**Historial 1.2 (stack de visualización superado por 1.3):** alcance corregido a demostración académica no comercial. Se elimina Firebase App Distribution del stack y la necesidad de un plan empresarial de Vercel. Se propone Vercel Hobby para las dos webs y la demo Flutter Web; la prueba nativa offline puede ejecutarse localmente sin distribuir instaladores. Se conservan la arquitectura y validación comercial como referencia futura, diferenciando capacidades reales y simuladas.

**Historial 1.3:** Vercel + Supabase según preferencia del usuario; Expo Snack recomendado para mostrar la app con código React Native/Expo. Se sustituyen Flutter y Django/Render en la arquitectura vigente, se mapean contratos a servicios Supabase y se añade aceptación académica conectada en 6.6. El protocolo offline sigue siendo una implementación explícita, no una capacidad automática de Supabase o Snack.
