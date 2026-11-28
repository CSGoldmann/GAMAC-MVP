# Fixtures ODEPA — FIXTURE DE PRUEBA (no son precios reales)

Archivos **ficticios** para `supabase/tests/test/odepa.test.ts`. Imitan el **formato** del recurso real de ODEPA
«Precios mayoristas de fruta y hortaliza año 2026» (mismo encabezado de 14 columnas, todas entre comillas,
UTF-8 con BOM, fin de línea CRLF, coma decimal), pero sus **valores no son precios reales**: el mercado se llama
«Mercado FIXTURE DE PRUEBA (no son precios reales)» y el origen «Región FIXTURE». No usar en la demo ni en reportes.

| Archivo | Para qué |
|---|---|
| `odepa_fixture_v1.csv` | Lote base: filas válidas, desconocidos sin mapear, inválidas (mínimo > promedio, fecha imposible, número no interpretable, sin precios, número ambiguo), un duplicado idéntico y faltantes que no deben volverse cero. |
| `odepa_fixture_v2_revisado.csv` | «Descarga posterior»: mismas filas con una revisión de origen del promedio de una fila y un día nuevo. |
| `odepa_fixture_columnas_cambiadas.csv` | Columna renombrada («Precio medio») y una extra («Moneda») → lote rechazado (CA21). |
| `odepa_fixture_latin1_puntoycoma.csv` | Mismo esquema en windows-1252, separador `;` y LF → detección de codificación/separador. |

Además de estos archivos, `odepa.test.ts` arma en memoria variantes de `odepa_fixture_v1.csv`: un carácter NUL, un producto o subsector sin revisar, una unidad sin revisar, codificación mezclada, una licencia distinta y una versión `.csv.gz`. Siguen siendo FIXTURE DE PRUEBA.
