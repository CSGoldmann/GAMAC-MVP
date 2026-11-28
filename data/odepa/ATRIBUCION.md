# Atribución — precios mayoristas ODEPA (datos reales)

Este directorio contiene un **subconjunto de datos públicos reales** publicados por la Oficina de Estudios y
Políticas Agrarias (**ODEPA**, Ministerio de Agricultura de Chile). No son datos de HortiNexo ni de GAMAC, y no
fueron modificados: el subconjunto conserva las filas originales tal como venían (mismo encabezado, comillas,
BOM UTF-8, CRLF y coma decimal). HortiNexo (nombre provisional) los muestra solo como **referencia de mercado
mayorista**, rotulada con su fuente, fecha, mercado y unidad; no son precios garantizados ni sugerencias.

## Fuente

| Campo | Valor (tal como figura en los metadatos CKAN guardados en `metadata/`) |
|---|---|
| Publicador | ODEPA |
| Conjunto de datos | «Precios mayoristas de frutas y hortalizas» — https://datos.odepa.gob.cl/dataset/precios-mayoristas-de-frutas-y-hortalizas |
| Recurso | «Precios mayoristas de fruta y hortaliza año 2026» · id `580beca0-e87e-4dd4-9e8a-0bd92773f4a6` — https://datos.odepa.gob.cl/dataset/precios-mayoristas-de-frutas-y-hortalizas/resource/580beca0-e87e-4dd4-9e8a-0bd92773f4a6 |
| URL exacta de descarga | https://datos.odepa.gob.cl/dataset/33f10516-acbe-4446-b633-68244b9b6b26/resource/580beca0-e87e-4dd4-9e8a-0bd92773f4a6/download/precio_mayorista_fruta-hortaliza_2026.csv |
| Licencia | Creative Commons Attribution (`cc-by`) — http://www.opendefinition.org/licenses/cc-by |
| Última modificación del recurso (CKAN) | 2026-11-20T23:00:16.006590 (UTC) |
| Fecha de descarga | 2026-11-27T17:49:59Z (14:49 hora de Chile) |
| Metadatos guardados | `metadata/resource_show.json` y `metadata/package_show.json` (respuestas de `/api/3/action/resource_show` y `/api/3/action/package_show`, mismo día) |

Unidades según el diccionario de datos del recurso: precios en **pesos chilenos (CLP) por unidad de
comercialización** (columna «Unidad de comercializacion», p. ej. «$/caja 18 kilos»); «Precio promedio» es el
promedio ponderado por volumen transado.

## Archivo original (archivado, comprimido)

El original se conserva para reproducir la importación (spec 10.2) en
`raw/f9433fc3/precio_mayorista_fruta-hortaliza_2026.csv.gz` (gzip -9 -n, 2,4 MB), junto con su manifiesto
`raw/f9433fc3/download.json`. El linaje usa los bytes **descomprimidos**, que coinciden con lo declarado por CKAN:

| Campo | Valor |
|---|---|
| Nombre | `precio_mayorista_fruta-hortaliza_2026.csv` |
| Tamaño | 37 374 513 bytes (coincide con `size` de CKAN) |
| sha256 | `f9433fc3b8ca4e1a145bf55e8c56768a7f5520c42fc2dc9d23dc1ccc116346c3` |
| md5 | `8c3ee694f5e7cb330dc4fafd0924b390` (coincide con `hash` de CKAN) |
| Formato | UTF-8 con BOM, separador `,`, CRLF, todas las columnas entre comillas, coma decimal |
| Filas de datos | 167 725 (2026-01-02 … 2026-11-20); 0 en cuarentena; 0 duplicadas |
| Columnas | Fecha, ID region, Region, Mercado, Subsector, Producto, Variedad / Tipo, Calidad, Unidad de comercializacion, Origen, Volumen, Precio minimo, Precio maximo, Precio promedio |

La primera descarga fue a las 17:49:59 UTC. A las 21:35 UTC (18:35 hora de Chile) el archivo se volvió a descargar para archivarlo
(CKAN seguía declarando el mismo `hash`, `size` y `last_modified`). Ambas descargas tienen el mismo sha256, así que
el linaje conserva la fecha de la primera.

ODEPA actualiza el recurso del año en curso: una descarga posterior tendrá otro sha256. Eso no es un error; es
un lote nuevo (las observaciones ya importadas no se duplican y las corregidas por la fuente quedan con su
versión anterior en `price_observation_revisions`).

## Filtros aplicados

- Solo productos con mapeo **explícito** al catálogo de HortiNexo (`scripts/odepa/product-map.json`, versión 2):
  24 hortalizas del subsector «Hortalizas y tubérculos». Ningún nombre no mapeado se asignó al «más parecido»
  (p. ej. «Ramas de apio», «Cebollín» y «Poroto granado» quedaron fuera; ver `reviewed_not_mapped`).
- Últimas **8 semanas** disponibles en el archivo: 2026-09-26 … 2026-11-20 (primera fecha con datos: 2026-09-28).
- Todos los mercados (12) y todas las calidades, variedades, unidades y orígenes.
- Resultado: **13 573 observaciones**, todas válidas (mínimo ≤ promedio ≤ máximo, fechas posibles, números
  interpretables; un faltante queda nulo, nunca cero). 6 618 tienen kilos por unidad declarados de forma exacta.

## Contenido

| Archivo | Qué es | sha256 |
|---|---|---|
| `odepa_hortalizas_catalogo_ultimas8semanas.csv` | Subconjunto filtrado, mismo formato que el original (13 573 filas + encabezado) | `f3c41d8c1f4abd53416325a4a320e42df92a1b2eecb973077ffc051875360445` |
| `raw/f9433fc3/precio_mayorista_fruta-hortaliza_2026.csv.gz` + `download.json` | Original completo, comprimido, con su manifiesto de descarga | sha256 del CSV descomprimido: `f9433fc3…46c3` |
| `sql/odepa_f9433fc3_part01.sql` … `part06.sql` | SQL idempotente de importación (2 500 filas por parte; cada parte es una transacción completa). El lote registra el sha256/md5 del **original** | ver `sql/odepa_f9433fc3.report.json` → `outputs.sql` |
| `sql/odepa_f9433fc3.report.json` | Informe de importación: decisión, linaje, filtros, conteos, fechas, productos y motivos de cuarentena | — |
| `metadata/*.json` | Respuestas CKAN guardadas (datos no confiables: solo se leen) | — |

## Cargar en Supabase

Requiere las migraciones (incluidas `supabase/migrations/20261127000100_odepa_import.sql` y
`20261127000200_integration.sql`). En el SQL Editor (rol
`postgres`) o con `service_role`, ejecute `sql/odepa_f9433fc3_part01.sql` … `part06.sql` en orden (cada una cabe
en el editor). Reejecutarlas no duplica observaciones (CA20) y deja una fila más en `public.import_runs`.
Verificado en PGlite: 13 573 observaciones, un lote `published`; segunda pasada 0 insertadas / 13 573 sin cambios.

**Ejecute las 6 partes, en orden.** Desde la migración `20261127000200_integration.sql` el lote se publica
**solo al aplicar la última parte**: las partes 1–5 quedan en `import_runs` con `outcome='partial'`, las apps no
ven el lote a medias y `odepa_status().import_in_progress` informa «parte N de 6». Si se interrumpe, basta con
ejecutar las partes que falten (o todas otra vez: no duplican).

## Descargar e importar (reproducible)

```sh
# 1. Descarga controlada (solo módulos nativos de Node ≥ 22). Verifica md5/tamaño contra CKAN y archiva el original
#    comprimido + metadatos en data/odepa/raw/<sha8>/. Si falla o no coincide: código 4, alerta y nada archivado
#    (la base no cambia; las apps siguen mostrando la última versión válida con su antigüedad, CA21).
node scripts/odepa/fetch.mjs --attempt-sql supabase/dist/odepa_intento.sql
#    (opcional) ejecute ese SQL en el SQL Editor: registra el intento —éxito, sin cambios o falla— en
#    public.import_attempts y las apps muestran «la última revisión de ODEPA falló» si corresponde (CA21).
# 2. Validar y generar SQL + informe + subconjunto desde esa carpeta:
node scripts/odepa/import.mjs --from-download data/odepa/raw/f9433fc3 --only-mapped --last-weeks 8 \
  --max-rows-per-file 2500 --out-dir data/odepa/sql --write-subset data/odepa/odepa_hortalizas_catalogo_ultimas8semanas.csv
```

Con el mismo original, el SQL y el subconjunto salen **idénticos byte a byte**. Las etiquetas `$odepa_…$` se derivan
del contenido, y `supabase/tests/test/odepa.test.ts` lo comprueba contra los sha256 de `sql/odepa_f9433fc3.report.json`.
Sin `--max-rows-per-file`, el script escribe un único `supabase/dist/odepa_<sha8>.sql` (carpeta no versionada).

### Controles que detienen la publicación (spec 10.2)

Ante estos hallazgos el lote queda `rejected`. Se conserva la última versión válida, `odepa_status` avisa a las apps
y el CLI sale con código 3:

- Columnas distintas del diccionario.
- Licencia CKAN distinta de `cc-by`, o licencia ambigua entre el recurso y el conjunto.
- md5 o tamaño distintos de lo declarado.
- Texto con codificación mezclada.
- Subsector desconocido.
- Producto sin revisar en «Hortalizas y tubérculos».
- Unidad sin revisar en un producto del catálogo. Las listas de revisión están en `scripts/odepa/product-map.json`, versión 2.
- Más de un 5 % de filas en cuarentena.

Otra codificación, otro separador o un producto del catálogo sin observaciones se informan como avisos.

Atribución sugerida en la UI: «Fuente: ODEPA, Precios mayoristas de frutas y hortalizas (CC BY). Descargado el
27-11-2026; datos hasta el 20-11-2026.»
