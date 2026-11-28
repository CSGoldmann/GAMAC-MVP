-- HortiNexo · Migración 20261127000100: importación ODEPA reproducible (spec 10.1–10.4, RF14, CA20–CA22; D10).
--
-- Complementa la migración 0500 (import_batches, price_observations, import_quarantine) sin editarla:
--   * Linaje completo del lote (md5 de CKAN, tamaño, licencia y enlace, codificación, separador, encabezado).
--   * Normalización reversible: cada observación guarda los valores ORIGINALES (raw) y los normalizados.
--   * Historial de importaciones (import_runs): cada ejecución deja una fila, aunque no cambie nada (CA20).
--   * Revisiones de origen (price_observation_revisions): si una descarga más nueva corrige una observación,
--     se conserva el valor anterior.
--   * Funciones server-only private.odepa_* que usa el SQL generado por scripts/odepa/import.mjs
--     (SQL Editor = postgres, o service_role). Nunca ejecutables por anon/authenticated.
--   * RPC public.odepa_status() para que las apps muestren la antigüedad de la última versión válida y
--     avisen si una importación posterior fue rechazada (CA21), sin exponer detalles operativos.
--
-- Esta migración se aplica DESPUÉS de 0900 (endurecimiento): repite aquí su patrón de privilegios.

-- ---------------------------------------------------------------------------------------------
-- 1. Linaje del lote
-- ---------------------------------------------------------------------------------------------
alter table public.import_batches
  add column md5 text check (md5 is null or md5 ~ '^[0-9a-f]{32}$'),
  add column file_size bigint check (file_size is null or file_size >= 0),
  add column license_url text,
  add column source_last_modified timestamptz,
  add column encoding text,
  add column delimiter text,
  add column columns jsonb,
  add column schema_version text,
  add column observed_from date,
  add column observed_to date,
  add column published_at timestamptz;

comment on column public.import_batches.columns is 'Encabezado original del archivo, en su orden.';
comment on column public.import_batches.schema_version is 'Versión del diccionario esperado con que se validó (p. ej. odepa-mayoristas-v1).';

-- ---------------------------------------------------------------------------------------------
-- 2. Observaciones: valores originales + normalizados
-- ---------------------------------------------------------------------------------------------
alter table public.price_observations
  add column region_code text,
  add column subsector text,
  add column kg_per_unit numeric(18, 4) check (kg_per_unit is null or kg_per_unit > 0),
  add column source_row int,
  add column raw jsonb,
  add column values_hash text,
  add column revision int not null default 1 check (revision >= 1),
  add column updated_at timestamptz;

alter table public.price_observations
  add constraint price_observations_nonneg_chk check (
    (volume is null or volume >= 0)
    and (price_min is null or price_min > 0)
    and (price_max is null or price_max > 0)
    and (price_avg is null or price_avg > 0)),
  add constraint price_observations_order_chk check (
    (price_min is null or price_max is null or price_min <= price_max)
    and (price_min is null or price_avg is null or price_min <= price_avg)
    and (price_avg is null or price_max is null or price_avg <= price_max)),
  add constraint price_observations_some_price_chk check (
    price_min is not null or price_max is not null or price_avg is not null);

comment on column public.price_observations.raw is
  'Valores originales del archivo (cadenas sin tocar) en el orden canónico del esquema odepa-mayoristas-v1: '
  'fecha, id_region, region, mercado, subsector, producto, variedad, calidad, unidad, origen, volumen, '
  'precio_minimo, precio_maximo, precio_promedio.';
comment on column public.price_observations.kg_per_unit is
  'Kilos por unidad de comercialización SOLO cuando la unidad lo declara de forma exacta («$/kilo», «$/saco 25 kilos»). '
  'Nulo = equivalencia desconocida: no comparar con precios por kg (CA17).';
comment on column public.price_observations.obs_key is
  'v1: sha256 de todas las dimensiones normalizadas (fecha|id_region|region|mercado|subsector|producto|variedad|calidad|unidad|origen).';

create index price_observations_batch_idx on public.price_observations (batch_id);
create index price_observations_date_idx on public.price_observations (observed_on desc);

-- Cuarentena idempotente: reimportar no duplica filas en cuarentena.
create unique index import_quarantine_batch_row_uniq on public.import_quarantine (batch_id, row_number);

-- ---------------------------------------------------------------------------------------------
-- 3. Historial de ejecuciones y revisiones
-- ---------------------------------------------------------------------------------------------
create table public.import_runs (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.import_batches (id) on delete cascade,
  txid xid8 not null default pg_current_xact_id(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  proposed_status text not null check (proposed_status in ('validated', 'rejected')),
  outcome text not null default 'open' check (outcome in ('open', 'published', 'rejected', 'empty')),
  batch_status_after text,
  part int not null default 1 check (part >= 1),
  parts int not null default 1 check (parts >= 1),
  filters jsonb not null default '{}'::jsonb,
  importer_version text,
  rows_received int not null default 0,
  rows_inserted int not null default 0,
  rows_unchanged int not null default 0,
  rows_revised int not null default 0,
  rows_stale int not null default 0,
  rows_remapped int not null default 0,
  rows_quarantined int not null default 0,
  errors jsonb not null default '[]'::jsonb,
  report jsonb not null default '{}'::jsonb
);
create index import_runs_batch_idx on public.import_runs (batch_id, started_at desc);
create index import_runs_txid_idx on public.import_runs (txid) where outcome = 'open';

create table public.price_observation_revisions (
  id bigint generated always as identity primary key,
  observation_id bigint not null references public.price_observations (id) on delete cascade,
  obs_key text not null,
  previous_batch_id uuid not null references public.import_batches (id) on delete cascade,
  new_batch_id uuid not null references public.import_batches (id) on delete cascade,
  previous jsonb not null,
  created_at timestamptz not null default now()
);
create index price_observation_revisions_obs_idx on public.price_observation_revisions (observation_id);

alter table public.import_runs enable row level security;
alter table public.price_observation_revisions enable row level security;
-- Sin políticas: solo servidor. Las apps usan public.odepa_status().

-- ---------------------------------------------------------------------------------------------
-- 4. Funciones server-only (las invoca el SQL generado por scripts/odepa/import.mjs)
-- ---------------------------------------------------------------------------------------------

-- Solo postgres (SQL Editor, sin JWT) o service_role. Nunca un usuario de la Data API.
create or replace function private.odepa_assert_server()
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_role text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
begin
  if auth.uid() is not null or coalesce(v_role, 'service_role') <> 'service_role' then
    perform private.raise_error('FORBIDDEN', 'La importación ODEPA solo puede ejecutarse con service_role o desde el SQL Editor.', '42501');
  end if;
end;
$$;

-- Normalización de texto de una dimensión: NFC, sin espacios extremos, espacios internos colapsados.
-- Vacío → null (un faltante nunca se convierte en otro valor). Igual que normText() de import.mjs.
create or replace function private.odepa_norm(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(pg_catalog.regexp_replace(pg_catalog.btrim(normalize(coalesce(p, ''), NFC), E' \t\r\n'), E'[ \t\r\n]+', ' ', 'g'), '')
$$;

-- Fecha ISO estricta (AAAA-MM-DD) y existente en el calendario; si no, null (va a cuarentena).
create or replace function private.odepa_try_date(p text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;
  if to_char(p::date, 'YYYY-MM-DD') <> p then
    return null;
  end if;
  return p::date;
exception when others then
  return null;
end;
$$;

-- Ejecución abierta en ESTA transacción (el SQL generado es begin → odepa_begin → … → odepa_finish → commit).
create or replace function private.odepa_open_run()
returns public.import_runs
language plpgsql
set search_path = ''
as $$
declare
  v_run public.import_runs;
begin
  select r.* into v_run from public.import_runs r
  where r.txid = pg_catalog.pg_current_xact_id() and r.outcome = 'open';
  if not found then
    perform private.raise_error('ODEPA_NO_OPEN_RUN', 'No hay una importación abierta en esta transacción: ejecute el archivo completo (begin … commit).');
  end if;
  return v_run;
end;
$$;

-- Abre una ejecución. Crea el lote si su sha256 es nuevo; si ya existe, lo reutiliza (CA20).
-- p: {sha256, md5?, file_size?, source_url, resource_id?, file_name, license, license_url?, downloaded_at,
--     source_last_modified?, encoding?, delimiter?, columns?, schema_version?, proposed_status, errors?,
--     filters?, importer_version?, part?, parts?, report?, notes?}
create or replace function private.odepa_begin(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch public.import_batches;
  v_created boolean := false;
  v_status text := coalesce(p ->> 'proposed_status', 'validated');
  v_run_id uuid;
begin
  perform private.odepa_assert_server();
  if v_status not in ('validated', 'rejected') then
    perform private.raise_error('VALIDATION_ERROR', 'proposed_status debe ser validated o rejected.');
  end if;
  if coalesce(p ->> 'sha256', '') !~ '^[0-9a-f]{64}$' or coalesce(p ->> 'source_url', '') = ''
     or coalesce(p ->> 'file_name', '') = '' or coalesce(p ->> 'license', '') = '' or p ->> 'downloaded_at' is null then
    perform private.raise_error('VALIDATION_ERROR', 'Faltan metadatos de linaje: sha256, source_url, file_name, license y downloaded_at son obligatorios.');
  end if;
  if exists (select 1 from public.import_runs r where r.txid = pg_catalog.pg_current_xact_id() and r.outcome = 'open') then
    perform private.raise_error('ODEPA_RUN_ALREADY_OPEN', 'Ya hay una importación abierta en esta transacción.');
  end if;

  insert into public.import_batches (source_url, resource_id, file_name, sha256, md5, file_size, license, license_url,
    downloaded_at, source_last_modified, encoding, delimiter, columns, schema_version, status, errors, notes)
  values (p ->> 'source_url', p ->> 'resource_id', p ->> 'file_name', p ->> 'sha256', p ->> 'md5',
    (p ->> 'file_size')::bigint, p ->> 'license', p ->> 'license_url', (p ->> 'downloaded_at')::timestamptz,
    (p ->> 'source_last_modified')::timestamptz, p ->> 'encoding', p ->> 'delimiter', p -> 'columns',
    p ->> 'schema_version', v_status, coalesce(p -> 'errors', '[]'::jsonb), p ->> 'notes')
  on conflict (sha256) do nothing
  returning * into v_batch;
  v_created := found;
  if not v_created then
    select b.* into v_batch from public.import_batches b where b.sha256 = p ->> 'sha256' for update;
    -- Mismo archivo, importador que ahora reconoce el esquema: un lote rechazado puede volver a validarse.
    -- Un lote publicado nunca vuelve atrás (se conserva la última versión válida).
    if v_batch.status = 'rejected' and v_status = 'validated' then
      update public.import_batches b set status = 'validated', errors = '[]'::jsonb where b.id = v_batch.id
      returning * into v_batch;
    end if;
  end if;

  insert into public.import_runs (batch_id, proposed_status, part, parts, filters, importer_version, errors, report)
  values (v_batch.id, v_status, coalesce((p ->> 'part')::int, 1), coalesce((p ->> 'parts')::int, 1),
    coalesce(p -> 'filters', '{}'::jsonb), p ->> 'importer_version', coalesce(p -> 'errors', '[]'::jsonb),
    coalesce(p -> 'report', '{}'::jsonb))
  returning id into v_run_id;

  return jsonb_build_object('batch_id', v_batch.id, 'run_id', v_run_id, 'batch_created', v_created,
    'batch_status', v_batch.status);
end;
$$;

-- Ingresa observaciones válidas (solo ejecuciones 'validated'). Idempotente por obs_key.
-- p_rows: [[source_row, observed_on, volume, price_min, price_max, price_avg, product_id, kg_per_unit, raw[14]], …]
-- Los números llegan como cadenas normalizadas ('17666.6666') o null; raw son las cadenas originales.
create or replace function private.odepa_ingest(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.import_runs;
  v_batch public.import_batches;
  r record;
  v_id bigint;
  v_old record;
  v_ins int := 0; v_unch int := 0; v_rev int := 0; v_stale int := 0; v_remap int := 0; v_q int := 0; v_n int := 0;
  v_reason text;
begin
  perform private.odepa_assert_server();
  v_run := private.odepa_open_run();
  if v_run.proposed_status <> 'validated' then
    perform private.raise_error('ODEPA_BATCH_REJECTED', 'Una importación rechazada no publica observaciones.');
  end if;
  select b.* into v_batch from public.import_batches b where b.id = v_run.batch_id;
  if jsonb_typeof(p_rows) <> 'array' then
    perform private.raise_error('VALIDATION_ERROR', 'p_rows debe ser un arreglo.');
  end if;

  for r in
    with src as (
      select e, (e ->> 0)::int as source_row,
        private.odepa_try_date(e ->> 1) as observed_on,
        (e ->> 2)::numeric as volume, (e ->> 3)::numeric as price_min, (e ->> 4)::numeric as price_max,
        (e ->> 5)::numeric as price_avg, (e ->> 6)::uuid as product_id, (e ->> 7)::numeric as kg_per_unit,
        e -> 8 as raw
      from jsonb_array_elements(p_rows) e
    ), dims as (
      select s.*,
        private.odepa_norm(raw ->> 1) as region_code, private.odepa_norm(raw ->> 2) as region,
        private.odepa_norm(raw ->> 3) as market, private.odepa_norm(raw ->> 4) as subsector,
        private.odepa_norm(raw ->> 5) as product_raw, private.odepa_norm(raw ->> 6) as variety,
        private.odepa_norm(raw ->> 7) as quality, private.odepa_norm(raw ->> 8) as unit_raw,
        private.odepa_norm(raw ->> 9) as origin
      from src s
    )
    select d.*,
      'v1:' || encode(sha256(convert_to(concat_ws(chr(31), coalesce(to_char(d.observed_on, 'YYYY-MM-DD'), ''),
        coalesce(d.region_code, ''), coalesce(d.region, ''), coalesce(d.market, ''), coalesce(d.subsector, ''),
        coalesce(d.product_raw, ''), coalesce(d.variety, ''), coalesce(d.quality, ''), coalesce(d.unit_raw, ''),
        coalesce(d.origin, '')), 'UTF8')), 'hex') as obs_key,
      encode(sha256(convert_to(concat_ws(chr(31), coalesce(d.volume::numeric(18, 4)::text, ''),
        coalesce(d.price_min::numeric(18, 4)::text, ''), coalesce(d.price_max::numeric(18, 4)::text, ''),
        coalesce(d.price_avg::numeric(18, 4)::text, '')), 'UTF8')), 'hex') as values_hash
    from dims d
    order by d.source_row
  loop
    v_n := v_n + 1;
    -- Defensa en profundidad: el servidor revalida (mismas reglas que import.mjs).
    v_reason := case
      when r.observed_on is null then 'SERVER_VALIDATION: fecha inválida'
      when r.observed_on > (v_batch.downloaded_at at time zone 'America/Santiago')::date + 1 then 'SERVER_VALIDATION: fecha posterior a la descarga'
      when r.market is null or r.product_raw is null or r.unit_raw is null then 'SERVER_VALIDATION: falta mercado, producto o unidad'
      when r.price_min is null and r.price_max is null and r.price_avg is null then 'SERVER_VALIDATION: sin precios'
      when coalesce(r.price_min, 1) <= 0 or coalesce(r.price_max, 1) <= 0 or coalesce(r.price_avg, 1) <= 0 or coalesce(r.volume, 0) < 0
        then 'SERVER_VALIDATION: valores no positivos'
      when (r.price_min > r.price_max) or (r.price_min > r.price_avg) or (r.price_avg > r.price_max)
        then 'SERVER_VALIDATION: no cumple mínimo ≤ promedio ≤ máximo'
      when jsonb_typeof(r.raw) <> 'array' or jsonb_array_length(r.raw) <> 14 then 'SERVER_VALIDATION: raw con forma inesperada'
    end;
    if v_reason is not null then
      insert into public.import_quarantine (batch_id, row_number, raw, reason)
      values (v_batch.id, r.source_row, r.e, v_reason)
      on conflict (batch_id, row_number) do nothing;
      v_q := v_q + 1;
      continue;
    end if;

    insert into public.price_observations (batch_id, observed_on, region_code, region, market, subsector, product_raw,
      product_id, variety, quality, unit_raw, kg_per_unit, origin, volume, price_min, price_max, price_avg, obs_key,
      source_row, raw, values_hash)
    values (v_batch.id, r.observed_on, r.region_code, r.region, r.market, r.subsector, r.product_raw, r.product_id,
      r.variety, r.quality, r.unit_raw, r.kg_per_unit, r.origin, r.volume, r.price_min, r.price_max, r.price_avg,
      r.obs_key, r.source_row, r.raw, r.values_hash)
    on conflict (obs_key) do nothing
    returning id into v_id;
    if v_id is not null then
      v_ins := v_ins + 1;
      v_id := null;
      continue;
    end if;

    select po.id, po.batch_id, po.values_hash, po.product_id, po.volume, po.price_min, po.price_max, po.price_avg,
      po.raw, po.source_row, po.revision, b.downloaded_at
    into v_old
    from public.price_observations po join public.import_batches b on b.id = po.batch_id
    where po.obs_key = r.obs_key
    for update of po;

    if v_old.values_hash = r.values_hash then
      if v_old.product_id is distinct from r.product_id and r.product_id is not null then
        -- Cambió el mapeo explícito (product-map.json), no el dato de origen.
        update public.price_observations po set product_id = r.product_id, updated_at = now() where po.id = v_old.id;
        v_remap := v_remap + 1;
      else
        v_unch := v_unch + 1;
      end if;
    elsif v_batch.downloaded_at > v_old.downloaded_at then
      -- Revisión de origen en una descarga más nueva: se conserva el valor anterior.
      insert into public.price_observation_revisions (observation_id, obs_key, previous_batch_id, new_batch_id, previous)
      values (v_old.id, r.obs_key, v_old.batch_id, v_batch.id, jsonb_build_object(
        'volume', v_old.volume, 'price_min', v_old.price_min, 'price_max', v_old.price_max, 'price_avg', v_old.price_avg,
        'values_hash', v_old.values_hash, 'raw', v_old.raw, 'source_row', v_old.source_row, 'revision', v_old.revision));
      update public.price_observations po set batch_id = v_batch.id, volume = r.volume, price_min = r.price_min,
        price_max = r.price_max, price_avg = r.price_avg, values_hash = r.values_hash, raw = r.raw,
        source_row = r.source_row, product_id = coalesce(r.product_id, po.product_id), kg_per_unit = r.kg_per_unit,
        revision = po.revision + 1, updated_at = now()
      where po.id = v_old.id;
      v_rev := v_rev + 1;
    else
      -- Archivo igual o más antiguo con otro valor: no pisa una versión más reciente.
      v_stale := v_stale + 1;
    end if;
  end loop;

  update public.import_runs ru set rows_received = ru.rows_received + v_n, rows_inserted = ru.rows_inserted + v_ins,
    rows_unchanged = ru.rows_unchanged + v_unch, rows_revised = ru.rows_revised + v_rev,
    rows_stale = ru.rows_stale + v_stale, rows_remapped = ru.rows_remapped + v_remap,
    rows_quarantined = ru.rows_quarantined + v_q
  where ru.id = v_run.id;

  return jsonb_build_object('received', v_n, 'inserted', v_ins, 'unchanged', v_unch, 'revised', v_rev,
    'stale', v_stale, 'remapped', v_remap, 'quarantined', v_q);
end;
$$;

-- Filas en cuarentena detectadas por el importador. p_rows: [[row_number, reason, raw], …]
create or replace function private.odepa_quarantine(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.import_runs;
  v_n int;
begin
  perform private.odepa_assert_server();
  v_run := private.odepa_open_run();
  with ins as (
    insert into public.import_quarantine (batch_id, row_number, raw, reason)
    select v_run.batch_id, (e ->> 0)::int, coalesce(e -> 2, 'null'::jsonb), left(coalesce(e ->> 1, 'sin motivo'), 500)
    from jsonb_array_elements(p_rows) e
    on conflict (batch_id, row_number) do nothing
    returning 1
  )
  select count(*) into v_n from ins;
  update public.import_runs ru set rows_quarantined = ru.rows_quarantined + jsonb_array_length(p_rows) where ru.id = v_run.id;
  return jsonb_build_object('received', jsonb_array_length(p_rows), 'new', v_n);
end;
$$;

-- Cierra la ejecución. p: {status:'published'|'rejected', errors?, rows_total?, rows_valid?, rows_quarantined?}
-- * rejected: el lote queda 'rejected' salvo que ya estuviera publicado (se conserva la versión válida, CA21).
-- * published: publica el lote si tiene observaciones; si no, outcome 'empty' y el lote sigue 'validated'.
create or replace function private.odepa_finish(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.import_runs;
  v_batch public.import_batches;
  v_outcome text;
  v_from date; v_to date; v_count int;
begin
  perform private.odepa_assert_server();
  v_run := private.odepa_open_run();
  select b.* into v_batch from public.import_batches b where b.id = v_run.batch_id for update;

  if v_run.proposed_status = 'rejected' or coalesce(p ->> 'status', 'published') = 'rejected' then
    v_outcome := 'rejected';
    if v_batch.status <> 'published' then
      update public.import_batches b set status = 'rejected',
        errors = coalesce(p -> 'errors', v_run.errors),
        rows_total = coalesce((p ->> 'rows_total')::int, b.rows_total),
        rows_valid = coalesce((p ->> 'rows_valid')::int, b.rows_valid),
        rows_quarantined = coalesce((p ->> 'rows_quarantined')::int, b.rows_quarantined)
      where b.id = v_batch.id returning * into v_batch;
    end if;
  else
    select min(po.observed_on), max(po.observed_on), count(*)::int into v_from, v_to, v_count
    from public.price_observations po where po.batch_id = v_batch.id;
    update public.import_batches b set
      rows_total = coalesce((p ->> 'rows_total')::int, b.rows_total),
      rows_valid = coalesce((p ->> 'rows_valid')::int, b.rows_valid),
      rows_quarantined = coalesce((p ->> 'rows_quarantined')::int, b.rows_quarantined),
      observed_from = v_from, observed_to = v_to,
      status = case when v_count > 0 then 'published' else b.status end,
      published_at = case when v_count > 0 then coalesce(b.published_at, now()) else b.published_at end
    where b.id = v_batch.id returning * into v_batch;
    v_outcome := case when v_batch.status = 'published' then 'published' else 'empty' end;
  end if;

  update public.import_runs ru set outcome = v_outcome, finished_at = now(), batch_status_after = v_batch.status,
    errors = coalesce(p -> 'errors', ru.errors)
  where ru.id = v_run.id returning * into v_run;

  return jsonb_build_object('batch_id', v_batch.id, 'batch_status', v_batch.status, 'run_id', v_run.id,
    'outcome', v_outcome, 'rows_received', v_run.rows_received, 'rows_inserted', v_run.rows_inserted,
    'rows_unchanged', v_run.rows_unchanged, 'rows_revised', v_run.rows_revised, 'rows_stale', v_run.rows_stale,
    'rows_remapped', v_run.rows_remapped, 'rows_quarantined', v_run.rows_quarantined,
    'observed_from', v_batch.observed_from, 'observed_to', v_batch.observed_to);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Estado para las apps (authenticated): última versión válida y aviso de importación fallida
-- ---------------------------------------------------------------------------------------------
create or replace function public.odepa_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_latest public.import_batches;
  v_has boolean;
  v_last_at timestamptz;
  v_last_outcome text;
  v_rejected_after int := 0;
  v_max_obs date;
begin
  if auth.uid() is null and coalesce(auth.role(), '') <> 'service_role' then
    perform private.raise_error('UNAUTHENTICATED', 'Inicie sesión.', '42501');
  end if;

  select b.* into v_latest from public.import_batches b
  where b.status = 'published' order by b.downloaded_at desc, b.published_at desc limit 1;
  v_has := found;

  select r.started_at, r.outcome into v_last_at, v_last_outcome from public.import_runs r
  where r.outcome <> 'open' order by r.started_at desc, r.finished_at desc limit 1;

  if v_has then
    select count(*)::int into v_rejected_after from public.import_runs r
    where r.outcome = 'rejected' and r.started_at > v_latest.published_at;
    select max(po.observed_on) into v_max_obs from public.price_observations po
    join public.import_batches b on b.id = po.batch_id where b.status = 'published';
  end if;

  return jsonb_build_object(
    'has_data', v_has,
    'latest_batch', case when v_has then jsonb_build_object(
      'id', v_latest.id, 'source', v_latest.source, 'source_url', v_latest.source_url,
      'resource_id', v_latest.resource_id, 'file_name', v_latest.file_name, 'license', v_latest.license,
      'license_url', v_latest.license_url, 'downloaded_at', v_latest.downloaded_at,
      'source_last_modified', v_latest.source_last_modified, 'published_at', v_latest.published_at,
      'observed_from', v_latest.observed_from, 'observed_to', v_latest.observed_to) end,
    'latest_observed_on', v_max_obs,
    'last_import_at', v_last_at,
    'last_import_outcome', v_last_outcome,
    'rejected_imports_since_latest', v_rejected_after,
    'server_time', now());
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Privilegios (mismo patrón que 0900)
-- ---------------------------------------------------------------------------------------------
revoke all on public.import_runs, public.price_observation_revisions from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant all on public.import_runs, public.price_observation_revisions to service_role;
grant all on all sequences in schema public to service_role;
-- Columnas nuevas de import_batches / price_observations: lectura por RLS (lotes publicados) ya otorgada a nivel de tabla.
do $$
begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'revoke maintain on public.import_runs, public.price_observation_revisions from anon, authenticated';
  end if;
end;
$$;

revoke execute on function
  private.odepa_assert_server(),
  private.odepa_norm(text),
  private.odepa_try_date(text),
  private.odepa_open_run(),
  private.odepa_begin(jsonb),
  private.odepa_ingest(jsonb),
  private.odepa_quarantine(jsonb),
  private.odepa_finish(jsonb),
  public.odepa_status()
from public, anon, authenticated;

grant execute on function
  private.odepa_assert_server(),
  private.odepa_norm(text),
  private.odepa_try_date(text),
  private.odepa_open_run(),
  private.odepa_begin(jsonb),
  private.odepa_ingest(jsonb),
  private.odepa_quarantine(jsonb),
  private.odepa_finish(jsonb),
  public.odepa_status()
to service_role;

grant execute on function public.odepa_status() to authenticated;
