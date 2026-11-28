-- HortiNexo · Migración 0600: sincronización Offline-First (sección 14; D01, D04, D05).
-- - sync_push: comandos idempotentes por (organization_id, operation_id) con hash de contenido.
-- - change_log: alimentado por triggers con txid = pg_current_xact_id().
-- - sync_pull: solo entrega filas con txid < pg_snapshot_xmin(pg_current_snapshot()) → una transacción
--   tardía nunca queda detrás de un cursor ya entregado (CA30).

-- ---------------------------------------------------------------------------------------------
-- Tablas técnicas
-- ---------------------------------------------------------------------------------------------
create table public.processed_operations (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  operation_id uuid not null,
  command text not null,
  payload_hash text not null,
  result jsonb not null,
  device_id uuid,
  user_id uuid,
  created_at timestamptz not null default now(),
  primary key (organization_id, operation_id)
);

-- Sin FK a organizations a propósito: los triggers pueden registrar borrados en cascada.
create table public.change_log (
  id bigint generated always as identity primary key,
  txid xid8 not null default pg_current_xact_id(),
  organization_id uuid not null,
  entity text not null,
  entity_id uuid not null,
  op text not null check (op in ('upsert', 'delete')),
  created_at timestamptz not null default now()
);
create index change_log_org_pos_idx on public.change_log (organization_id, txid, id);
create index change_log_created_idx on public.change_log (created_at);

create table public.sync_conflicts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  operation_id uuid,
  conflict_kind text not null default 'version_conflict'
    check (conflict_kind in ('version_conflict', 'settlement_exceeds_balance')),
  entity text not null,
  entity_id uuid not null,
  base_version int,
  server_version int,
  local_payload jsonb,
  server_payload jsonb,
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolution text,
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  device_id uuid,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index sync_conflicts_org_idx on public.sync_conflicts (organization_id, status);

create table public.sync_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.processed_operations enable row level security;
alter table public.change_log enable row level security;
alter table public.sync_conflicts enable row level security;
alter table public.sync_state enable row level security;

create policy sync_conflicts_select_member on public.sync_conflicts
  for select to authenticated using (private.is_member(organization_id));
-- processed_operations, change_log, sync_state: sin políticas (solo funciones definer / service_role).

-- ---------------------------------------------------------------------------------------------
-- Triggers del feed de cambios
-- ---------------------------------------------------------------------------------------------
create or replace function private.log_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_id uuid;
begin
  if tg_op = 'DELETE' then
    v_org := old.organization_id; v_id := old.id;
  else
    v_org := new.organization_id; v_id := new.id;
  end if;
  insert into public.change_log (txid, organization_id, entity, entity_id, op)
  values (pg_current_xact_id(), v_org, tg_table_name, v_id, case when tg_op = 'DELETE' then 'delete' else 'upsert' end);
  return null;
end;
$$;

create trigger contacts_change_log after insert or update or delete on public.contacts
  for each row execute function private.log_change();
create trigger financial_documents_change_log after insert or update or delete on public.financial_documents
  for each row execute function private.log_change();
create trigger document_lines_change_log after insert or update or delete on public.document_lines
  for each row execute function private.log_change();
create trigger settlements_change_log after insert or update or delete on public.settlements
  for each row execute function private.log_change();
create trigger harvest_lots_change_log after insert or update or delete on public.harvest_lots
  for each row execute function private.log_change();
create trigger stock_movements_change_log after insert or update or delete on public.stock_movements
  for each row execute function private.log_change();
create trigger crop_cycles_change_log after insert or update or delete on public.crop_cycles
  for each row execute function private.log_change();

-- Representación JSON de una entidad sincronizable (decimales como cadenas, D03).
create or replace function private.entity_json(p_entity text, p_id uuid, p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  case p_entity
    when 'contacts' then
      select to_jsonb(c) - 'created_by' into v from public.contacts c where c.id = p_id and c.organization_id = p_org;
    when 'financial_documents' then
      select to_jsonb(d) - 'created_by' into v from public.financial_documents d where d.id = p_id and d.organization_id = p_org;
    when 'document_lines' then
      select to_jsonb(l) || jsonb_build_object('quantity', l.quantity::text, 'unit_price_clp', l.unit_price_clp::text)
        into v from public.document_lines l where l.id = p_id and l.organization_id = p_org;
    when 'settlements' then
      select to_jsonb(s) - 'created_by' into v from public.settlements s where s.id = p_id and s.organization_id = p_org;
    when 'harvest_lots' then
      -- La cantidad vive en el movimiento 'harvest' del lote (9.5); se incluye como cadena (D03)
      -- para que la proyección local no la pierda tras sincronizar.
      select (to_jsonb(h) - 'created_by') || jsonb_build_object('quantity', (
               select m.quantity::text from public.stock_movements m
               where m.organization_id = h.organization_id and m.source_type = 'harvest_lot' and m.source_id = h.id
                 and m.kind = 'harvest'
               order by m.created_at_server limit 1))
        into v from public.harvest_lots h where h.id = p_id and h.organization_id = p_org;
    when 'stock_movements' then
      select (to_jsonb(m) - 'created_by') || jsonb_build_object('quantity', m.quantity::text)
        into v from public.stock_movements m where m.id = p_id and m.organization_id = p_org;
    when 'crop_cycles' then
      select to_jsonb(c) - 'created_by' into v from public.crop_cycles c where c.id = p_id and c.organization_id = p_org;
    else
      v := null;
  end case;
  return v;
end;
$$;

-- Cursor opaco: base64 de {v, o (organización), e (época), t (txid), i (id), ts (emisión)}.
create or replace function private.encode_cursor(p_org uuid, p_epoch uuid, p_t xid8, p_i bigint)
returns text
language sql
stable
set search_path = ''
as $$
  select replace(encode(convert_to(jsonb_build_object(
    'v', 1, 'o', p_org, 'e', p_epoch, 't', p_t::text, 'i', p_i, 'ts', pg_catalog.now()
  )::text, 'UTF8'), 'base64'), E'\n', '');
$$;

create or replace function private.decode_cursor(p_cursor text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v jsonb;
begin
  v := convert_from(decode(p_cursor, 'base64'), 'UTF8')::jsonb;
  if jsonb_typeof(v) <> 'object' or not (v ? 'o' and v ? 'e' and v ? 't' and v ? 'i' and v ? 'ts') then
    raise exception 'cursor incompleto';
  end if;
  perform (v ->> 't')::xid8, (v ->> 'i')::bigint, (v ->> 'ts')::timestamptz;
  return v;
exception when others then
  perform private.raise_error('INVALID_CURSOR', 'El cursor no es válido.');
  return null;
end;
$$;

create or replace function private.resync(p_reason text, p_message text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('resync_required', true, 'reason', p_reason, 'message', p_message,
                            'server_time', pg_catalog.now());
$$;

-- Página del feed para un xmin dado (sin autorización: la valida sync_pull).
create or replace function private.sync_pull_page(p_org uuid, p_cursor text, p_limit int, p_xmin xid8)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 200), 1), 1000);
  v_epoch uuid;
  v_c jsonb;
  v_t xid8 := '0'::xid8;
  v_i bigint := 0;
  v_pruned jsonb;
  v_count int;
  v_last_t xid8;
  v_last_i bigint;
  v_changes jsonb;
  v_retention interval := interval '180 days';
begin
  select o.sync_epoch into v_epoch from public.organizations o where o.id = p_org;
  select s.value into v_pruned from public.sync_state s where s.key = 'change_log_pruned';

  if p_cursor is not null and btrim(p_cursor) <> '' then
    v_c := private.decode_cursor(p_cursor);
    if v_c ->> 'o' is distinct from p_org::text then
      perform private.raise_error('INVALID_CURSOR', 'El cursor no corresponde a esta organización.');
    end if;
    if v_c ->> 'e' is distinct from v_epoch::text then
      return private.resync('EPOCH_CHANGED', 'Los datos del servidor se reiniciaron; descarga una instantánea nueva.');
    end if;
    if (v_c ->> 'ts')::timestamptz < now() - v_retention then
      return private.resync('CURSOR_EXPIRED', 'El cursor es anterior a la retención del historial (180 días).');
    end if;
    v_t := (v_c ->> 't')::xid8;
    v_i := (v_c ->> 'i')::bigint;
    if v_pruned is not null
       and (v_t, v_i) < ((v_pruned ->> 't')::xid8, (v_pruned ->> 'i')::bigint) then
      return private.resync('CURSOR_EXPIRED', 'El cursor es anterior a la retención del historial.');
    end if;
  elsif v_pruned is not null then
    return private.resync('BOOTSTRAP_REQUIRED', 'Descarga una instantánea inicial (sync_bootstrap).');
  end if;

  with page as (
    select cl.id, cl.txid, cl.entity, cl.entity_id
    from public.change_log cl
    where cl.organization_id = p_org
      and (cl.txid, cl.id) > (v_t, v_i)
      and cl.txid < p_xmin
    order by cl.txid, cl.id
    limit v_limit + 1
  ),
  numbered as (
    select pg.*, row_number() over (order by pg.txid, pg.id) as rn from page pg
  ),
  taken as (
    select * from numbered where rn <= v_limit
  ),
  latest as (
    select distinct on (t.entity, t.entity_id) t.* from taken t order by t.entity, t.entity_id, t.rn desc
  )
  select
    (select count(*) from numbered),
    (select t.txid from taken t order by t.rn desc limit 1),
    (select t.id from taken t order by t.rn desc limit 1),
    (select coalesce(jsonb_agg(jsonb_build_object(
        'entity', l.entity,
        'entity_id', l.entity_id,
        'op', case when d.data is null or (l.entity = 'contacts' and d.data ->> 'deleted_at' is not null)
                   then 'delete' else 'upsert' end,
        'data', d.data) order by l.rn), '[]'::jsonb)
     from latest l
     cross join lateral (select private.entity_json(l.entity, l.entity_id, p_org) as data) d)
  into v_count, v_last_t, v_last_i, v_changes;

  if v_last_t is not null then
    v_t := v_last_t;
    v_i := v_last_i;
  end if;

  return jsonb_build_object(
    'changes', v_changes,
    'cursor', private.encode_cursor(p_org, v_epoch, v_t, v_i),
    'has_more', v_count > v_limit,
    'server_time', now()
  );
end;
$$;

create or replace function public.sync_pull(p_organization_id uuid, p_cursor text default null, p_limit int default 200)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role(p_organization_id, array['owner', 'collaborator', 'advisor']);
  return private.sync_pull_page(p_organization_id, p_cursor, p_limit, pg_snapshot_xmin(pg_current_snapshot()));
end;
$$;

-- Instantánea autorizada con punto de corte consistente (una sola sentencia = un snapshot).
create or replace function public.sync_bootstrap(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_snap jsonb;
  v_xmin xid8;
  v_epoch uuid;
  v_org jsonb;
begin
  perform private.require_role(p_organization_id, array['owner', 'collaborator', 'advisor']);
  select o.sync_epoch,
         jsonb_build_object('id', o.id, 'name', o.name, 'kind', o.kind, 'region', o.region, 'comuna', o.comuna,
                            'timezone', o.timezone, 'inventory_enabled', o.inventory_enabled, 'is_demo', o.is_demo)
    into v_epoch, v_org
  from public.organizations o where o.id = p_organization_id;

  select
    jsonb_build_object(
      'contacts', (select coalesce(jsonb_agg(private.entity_json('contacts', c.id, p_organization_id) order by c.name), '[]'::jsonb)
                   from public.contacts c where c.organization_id = p_organization_id and c.deleted_at is null),
      'financial_documents', (select coalesce(jsonb_agg(private.entity_json('financial_documents', d.id, p_organization_id)
                                                        order by d.occurred_on, d.created_at_server), '[]'::jsonb)
                              from public.financial_documents d where d.organization_id = p_organization_id),
      'document_lines', (select coalesce(jsonb_agg(private.entity_json('document_lines', l.id, p_organization_id)
                                                   order by l.document_id, l.line_no), '[]'::jsonb)
                         from public.document_lines l where l.organization_id = p_organization_id),
      'settlements', (select coalesce(jsonb_agg(private.entity_json('settlements', s.id, p_organization_id)
                                                order by s.occurred_on, s.created_at_server), '[]'::jsonb)
                      from public.settlements s where s.organization_id = p_organization_id),
      'harvest_lots', (select coalesce(jsonb_agg(private.entity_json('harvest_lots', h.id, p_organization_id)), '[]'::jsonb)
                       from public.harvest_lots h where h.organization_id = p_organization_id),
      'stock_movements', (select coalesce(jsonb_agg(private.entity_json('stock_movements', m.id, p_organization_id)), '[]'::jsonb)
                          from public.stock_movements m where m.organization_id = p_organization_id),
      'crop_cycles', (select coalesce(jsonb_agg(private.entity_json('crop_cycles', c.id, p_organization_id)), '[]'::jsonb)
                      from public.crop_cycles c where c.organization_id = p_organization_id),
      'products', (select coalesce(jsonb_agg(to_jsonb(p) order by p.name), '[]'::jsonb) from public.products p where p.active),
      'units', (select coalesce(jsonb_agg(to_jsonb(u) order by u.code), '[]'::jsonb) from public.units u)
    ),
    pg_snapshot_xmin(pg_current_snapshot())
  into v_snap, v_xmin;

  return jsonb_build_object(
    'organization', v_org,
    'snapshot', v_snap,
    -- Cursor = justo antes del xmin del snapshot: el pull siguiente entrega todo txid ≥ xmin.
    'cursor', private.encode_cursor(p_organization_id, v_epoch,
                                    ((v_xmin::text)::numeric - 1)::text::xid8, 9223372036854775807),
    'server_time', now()
  );
end;
$$;

-- Retención del feed (180 días por defecto). Solo service_role / postgres.
create or replace function public.prune_change_log(p_older_than interval default interval '180 days')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t xid8;
  v_i bigint;
  v_n int;
begin
  if auth.uid() is not null then
    perform private.raise_error('FORBIDDEN', 'Operación reservada al servidor.', '42501');
  end if;
  select cl.txid, cl.id into v_t, v_i from public.change_log cl
    where cl.created_at < now() - p_older_than order by cl.txid desc, cl.id desc limit 1;
  if v_t is null then
    return jsonb_build_object('deleted', 0);
  end if;
  delete from public.change_log cl where cl.created_at < now() - p_older_than;
  get diagnostics v_n = row_count;
  insert into public.sync_state (key, value) values ('change_log_pruned', jsonb_build_object('t', v_t::text, 'i', v_i))
  on conflict (key) do update set
    value = case when (excluded.value ->> 't')::xid8 > (public.sync_state.value ->> 't')::xid8
                 then excluded.value else public.sync_state.value end,
    updated_at = now();
  return jsonb_build_object('deleted', v_n);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Comandos de sync_push
-- ---------------------------------------------------------------------------------------------
-- Referencia ausente: si el cliente no declaró dependencias, se espera (dependency_pending);
-- si las declaró y ya fueron aceptadas, la referencia es inválida (NOT_FOUND).
create or replace function private.missing_reference(op jsonb, p_what text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(op -> 'depends_on') = 'array' and jsonb_array_length(op -> 'depends_on') > 0 then
    perform private.raise_error('NOT_FOUND', 'No se encontró ' || p_what || '.');
  else
    perform private.raise_error('DEPENDENCY_PENDING', 'Aún no llega ' || p_what || '; se reintentará.');
  end if;
end;
$$;

create or replace function private.cmd_create_document(p_org uuid, p_uid uuid, p_device uuid, p_kind text, op jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p jsonb := coalesce(op -> 'payload', '{}'::jsonb);
  v_id uuid := private.parse_uuid(op ->> 'entity_id', 'entity_id');
  v_occurred date := private.parse_date(p ->> 'occurred_on', 'occurred_on');
  v_due date := private.parse_date(p ->> 'due_on', 'due_on', false);
  v_contact uuid := private.parse_uuid(p ->> 'contact_id', 'contact_id', false);
  v_cycle uuid := private.parse_uuid(p ->> 'crop_cycle_id', 'crop_cycle_id', false);
  v_replaces uuid := private.parse_uuid(p ->> 'replaces_id', 'replaces_id', false);
  v_tax text := coalesce(nullif(p ->> 'tax_treatment', ''), 'not_specified');
  v_source text := coalesce(nullif(p ->> 'source', ''), 'mobile');
  v_category text;
  v_counterparty text := private.clean_text(p ->> 'counterparty_name', 160, 'counterparty_name');
  v_notes text := private.clean_text(p ->> 'notes', 1000, 'notes');
  v_client_recorded timestamptz;
  v_line jsonb;
  v_idx int := 0;
  v_lines jsonb := '[]'::jsonb;
  v_total bigint := 0;
  v_qty numeric;
  v_price numeric;
  v_unit text;
  v_product uuid;
  v_concept text;
  v_lt bigint;
  v_line_id uuid;
  v_warnings jsonb := '[]'::jsonb;
  v_inventory boolean;
begin
  if exists (select 1 from public.financial_documents d where d.id = v_id) then
    perform private.raise_error('ENTITY_ID_CONFLICT', 'Ya existe un documento con este identificador.');
  end if;
  if coalesce(nullif(p ->> 'currency', ''), 'CLP') <> 'CLP' then
    perform private.raise_error('UNSUPPORTED_CURRENCY', 'Solo se admite CLP en el MVP.');
  end if;
  if v_tax not in ('included', 'excluded', 'not_specified') then
    perform private.raise_error('VALIDATION_ERROR', 'tax_treatment debe ser included, excluded o not_specified.');
  end if;
  if v_source not in ('manual', 'mobile', 'web') then
    perform private.raise_error('VALIDATION_ERROR', 'source debe ser manual, mobile o web.');
  end if;
  if v_due is not null and v_due < v_occurred then
    perform private.raise_error('VALIDATION_ERROR', 'El vencimiento no puede ser anterior a la fecha de operación.');
  end if;
  if v_contact is not null and not exists (
      select 1 from public.contacts c where c.id = v_contact and c.organization_id = p_org and c.deleted_at is null) then
    perform private.missing_reference(op, 'el contacto');
  end if;
  if v_cycle is not null and not exists (
      select 1 from public.crop_cycles c where c.id = v_cycle and c.organization_id = p_org) then
    perform private.missing_reference(op, 'el ciclo de cultivo');
  end if;
  if v_replaces is not null then
    perform 1 from public.financial_documents d
      where d.id = v_replaces and d.organization_id = p_org and d.kind = p_kind
        and d.status = 'reversed' and d.document_role <> 'reversal'
      for update;
    if not found then
      perform private.raise_error('REPLACEMENT_INVALID', 'El documento sustituido debe ser un documento revertido del mismo tipo.');
    end if;
    if exists (select 1 from public.financial_documents d where d.replaces_id = v_replaces) then
      perform private.raise_error('REPLACEMENT_INVALID', 'Ese documento ya tiene un sustituto.');
    end if;
  end if;
  if p_kind = 'expense' then
    -- Categoría obligatoria y del catálogo compartido con el dominio (CATEGORY_REQUIRED en TS).
    v_category := private.clean_text(p ->> 'category', 60, 'category');
    if v_category is null or not exists (select 1 from public.expense_categories c where c.code = v_category) then
      perform private.raise_error('CATEGORY_REQUIRED',
        'Elige una categoría de gasto válida (semillas_plantas, fertilizantes, otros_insumos, mano_obra, '
        || 'combustible_energia, transporte, mantenimiento u otros).');
    end if;
  end if;
  begin
    v_client_recorded := nullif(p ->> 'client_recorded_at', '')::timestamptz;
  exception when others then
    v_client_recorded := null;
  end;

  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') = 0 then
    perform private.raise_error('VALIDATION_ERROR', 'Agrega al menos una línea.');
  end if;
  if jsonb_array_length(p -> 'lines') > 200 then
    perform private.raise_error('VALIDATION_ERROR', 'Máximo 200 líneas por documento.');
  end if;

  for v_line in select value from jsonb_array_elements(p -> 'lines') loop
    v_idx := v_idx + 1;
    v_unit := coalesce(v_line ->> 'unit', v_line ->> 'unit_code');
    v_qty := private.check_quantity(
      private.parse_decimal(v_line -> 'quantity', 'quantity (línea ' || v_idx || ')'), v_unit, 'línea ' || v_idx);
    v_price := private.parse_decimal(v_line -> 'unit_price_clp', 'unit_price_clp (línea ' || v_idx || ')');
    v_product := private.parse_uuid(v_line ->> 'product_id', 'product_id', false);
    if v_product is not null then
      perform private.require_product(v_product);
    end if;
    v_concept := private.clean_text(v_line ->> 'concept', 200, 'concept');
    if private.clean_text(v_line ->> 'category', 60, 'category') is not null and (p_kind <> 'expense'
        or not exists (select 1 from public.expense_categories c where c.code = v_line ->> 'category')) then
      perform private.raise_error('CATEGORY_REQUIRED', 'La categoría de la línea ' || v_idx || ' no es una categoría de gasto válida.');
    end if;
    if v_product is null and v_concept is null then
      perform private.raise_error('VALIDATION_ERROR', 'La línea ' || v_idx || ' necesita un producto o un concepto.');
    end if;
    -- D03: redondeo al peso, mitad hacia arriba (round de numeric en Postgres, valores no negativos).
    v_lt := round(v_qty * v_price)::bigint;
    if (v_line ->> 'line_total_clp') ~ '^[0-9]+$' and (v_line ->> 'line_total_clp')::bigint <> v_lt then
      v_warnings := v_warnings || jsonb_build_array(jsonb_build_object(
        'code', 'LINE_TOTAL_RECALCULATED', 'line', v_idx,
        'client_value', (v_line ->> 'line_total_clp')::bigint, 'server_value', v_lt));
    end if;
    v_line_id := coalesce(private.parse_uuid(v_line ->> 'id', 'id (línea)', false), gen_random_uuid());
    if exists (select 1 from public.document_lines l where l.id = v_line_id) then
      perform private.raise_error('ENTITY_ID_CONFLICT', 'Ya existe una línea con este identificador.');
    end if;
    v_total := v_total + v_lt;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'id', v_line_id, 'line_no', v_idx, 'product_id', v_product, 'concept', v_concept,
      'quantity', v_qty::text, 'unit_code', v_unit, 'unit_price_clp', v_price::text, 'line_total_clp', v_lt,
      'category', private.clean_text(v_line ->> 'category', 60, 'category')));
  end loop;

  -- 8.2: documentos normales con total positivo (igual que TOTAL_NOT_POSITIVE del dominio).
  if v_total <= 0 then
    perform private.raise_error('TOTAL_NOT_POSITIVE', 'El total del documento debe ser mayor que cero.');
  end if;

  if (p ->> 'total_clp') ~ '^[0-9]+$' and (p ->> 'total_clp')::bigint <> v_total then
    v_warnings := v_warnings || jsonb_build_array(jsonb_build_object(
      'code', 'TOTAL_RECALCULATED', 'client_value', (p ->> 'total_clp')::bigint, 'server_value', v_total));
  end if;

  insert into public.financial_documents (id, organization_id, kind, contact_id, counterparty_name, occurred_on, due_on,
    currency, total_clp, status, document_role, replaces_id, tax_treatment, category, crop_cycle_id, notes, source,
    device_id, client_recorded_at, created_by)
  values (v_id, p_org, p_kind, v_contact, v_counterparty, v_occurred, v_due, 'CLP', v_total, 'confirmed',
    case when v_replaces is null then 'normal' else 'replacement' end, v_replaces, v_tax, v_category, v_cycle, v_notes,
    v_source, p_device, v_client_recorded, p_uid);

  insert into public.document_lines (id, document_id, organization_id, line_no, product_id, concept, quantity, unit_code,
    unit_price_clp, line_total_clp, category)
  select (l ->> 'id')::uuid, v_id, p_org, (l ->> 'line_no')::int, (l ->> 'product_id')::uuid, l ->> 'concept',
         (l ->> 'quantity')::numeric, l ->> 'unit_code', (l ->> 'unit_price_clp')::numeric, (l ->> 'line_total_clp')::bigint,
         l ->> 'category'
  from jsonb_array_elements(v_lines) l;

  -- Venta con inventario habilitado: registra la salida física (preserva el hecho aunque falte stock, 9.5).
  if p_kind = 'sale' then
    select o.inventory_enabled into v_inventory from public.organizations o where o.id = p_org;
    if v_inventory then
      insert into public.stock_movements (organization_id, product_id, kind, quantity, unit_code, source_type, source_id,
        occurred_on, device_id, created_by)
      select p_org, (l ->> 'product_id')::uuid, 'sale_out', (l ->> 'quantity')::numeric, l ->> 'unit_code',
             'document_line', (l ->> 'id')::uuid, v_occurred, p_device, p_uid
      from jsonb_array_elements(v_lines) l
      where l ->> 'product_id' is not null;
    end if;
  end if;

  return jsonb_build_object('status', 'accepted', 'entity_id', v_id, 'server_version', 1, 'total_clp', v_total)
    || case when jsonb_array_length(v_warnings) > 0 then jsonb_build_object('warnings', v_warnings) else '{}'::jsonb end;
end;
$$;

create or replace function private.cmd_create_settlement(p_org uuid, p_uid uuid, p_device uuid, op jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p jsonb := coalesce(op -> 'payload', '{}'::jsonb);
  v_id uuid := private.parse_uuid(op ->> 'entity_id', 'entity_id');
  v_doc_id uuid := private.parse_uuid(p ->> 'document_id', 'document_id');
  v_kind text := p ->> 'kind';
  v_occurred date := private.parse_date(p ->> 'occurred_on', 'occurred_on');
  v_amount bigint := private.parse_clp(p -> 'amount_clp', 'amount_clp');
  v_method text := coalesce(nullif(p ->> 'method', ''), 'cash');
  v_doc public.financial_documents;
  v_applied bigint;
  v_balance bigint;
  v_conflict uuid;
  v_client_recorded timestamptz;
begin
  if exists (select 1 from public.settlements s where s.id = v_id) then
    perform private.raise_error('ENTITY_ID_CONFLICT', 'Ya existe un abono con este identificador.');
  end if;
  if v_kind not in ('receipt', 'payment') then
    perform private.raise_error('VALIDATION_ERROR', 'kind debe ser receipt (cobro) o payment (pago).');
  end if;
  if v_method not in ('cash', 'transfer', 'other') then
    perform private.raise_error('VALIDATION_ERROR', 'method debe ser cash, transfer u other.');
  end if;
  if v_amount <= 0 then
    perform private.raise_error('VALIDATION_ERROR', 'El monto debe ser mayor que cero.');
  end if;
  begin
    v_client_recorded := nullif(p ->> 'client_recorded_at', '')::timestamptz;
  exception when others then
    v_client_recorded := null;
  end;

  -- Bloqueo del documento: serializa abonos concurrentes (13.5.3).
  select * into v_doc from public.financial_documents d where d.id = v_doc_id and d.organization_id = p_org for update;
  if not found then
    perform private.missing_reference(op, 'el documento');
  end if;
  if (v_kind = 'receipt' and v_doc.kind <> 'sale') or (v_kind = 'payment' and v_doc.kind <> 'expense') then
    perform private.raise_error('SETTLEMENT_KIND_MISMATCH', 'Un cobro se aplica a una venta y un pago a un gasto.');
  end if;
  if v_doc.status <> 'confirmed' or v_doc.document_role = 'reversal' then
    perform private.raise_error('DOCUMENT_NOT_OPEN', 'El documento está revertido; no admite abonos.');
  end if;

  select coalesce(sum(s.amount_clp), 0) into v_applied
  from public.settlements s
  where s.document_id = v_doc_id and s.settlement_role = 'normal' and s.status = 'applied';
  v_balance := v_doc.total_clp - v_applied;

  if v_amount <= v_balance then
    insert into public.settlements (id, organization_id, document_id, kind, occurred_on, amount_clp, method, status, notes,
      device_id, client_recorded_at, created_by)
    values (v_id, p_org, v_doc_id, v_kind, v_occurred, v_amount, v_method, 'applied',
      private.clean_text(p ->> 'notes', 1000, 'notes'), p_device, v_client_recorded, p_uid);
    return jsonb_build_object('status', 'accepted', 'entity_id', v_id, 'server_version', 1,
      'settlement_status', 'applied', 'balance_clp', v_balance - v_amount);
  end if;

  -- Excede el saldo: se conserva en revisión, no suma a saldos (CA06).
  insert into public.settlements (id, organization_id, document_id, kind, occurred_on, amount_clp, method, status,
    review_reason, notes, device_id, client_recorded_at, created_by)
  values (v_id, p_org, v_doc_id, v_kind, v_occurred, v_amount, v_method, 'in_review', 'EXCEEDS_BALANCE',
    private.clean_text(p ->> 'notes', 1000, 'notes'), p_device, v_client_recorded, p_uid);
  insert into public.sync_conflicts (organization_id, operation_id, conflict_kind, entity, entity_id, base_version,
    server_version, local_payload, server_payload, device_id, created_by)
  values (p_org, (op ->> 'operation_id')::uuid, 'settlement_exceeds_balance', 'settlements', v_id, 0, 1, p,
    jsonb_build_object('document_id', v_doc_id, 'document_total_clp', v_doc.total_clp, 'applied_clp', v_applied,
                       'balance_clp', v_balance),
    p_device, p_uid)
  returning id into v_conflict;
  return jsonb_build_object('status', 'conflict', 'code', 'SETTLEMENT_EXCEEDS_BALANCE',
    'message', 'El abono de $' || v_amount || ' supera el saldo pendiente ($' || v_balance
               || '). Quedó en revisión y no se suma a los saldos.',
    'entity_id', v_id, 'server_version', 1, 'settlement_status', 'in_review', 'balance_clp', v_balance,
    'conflict_id', v_conflict, 'retryable', false);
end;
$$;

create or replace function private.cmd_reverse_document(p_org uuid, p_uid uuid, p_device uuid, op jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p jsonb := coalesce(op -> 'payload', '{}'::jsonb);
  v_id uuid := private.parse_uuid(op ->> 'entity_id', 'entity_id');
  v_doc_id uuid := private.parse_uuid(p ->> 'document_id', 'document_id');
  v_reason text := private.clean_text(p ->> 'reason', 500, 'reason');
  v_occurred date := coalesce(private.parse_date(p ->> 'occurred_on', 'occurred_on', false), private.today_cl());
  v_doc public.financial_documents;
  v_pending int;
begin
  if v_reason is null then
    perform private.raise_error('VALIDATION_ERROR', 'Indica el motivo de la reversa.');
  end if;
  if exists (select 1 from public.financial_documents d where d.id = v_id) then
    perform private.raise_error('ENTITY_ID_CONFLICT', 'Ya existe un documento con este identificador.');
  end if;
  select * into v_doc from public.financial_documents d where d.id = v_doc_id and d.organization_id = p_org for update;
  if not found then
    perform private.missing_reference(op, 'el documento');
  end if;
  if v_doc.document_role = 'reversal' then
    perform private.raise_error('VALIDATION_ERROR', 'No se puede revertir una reversa.');
  end if;
  if v_doc.status = 'reversed' then
    perform private.raise_error('ALREADY_REVERSED', 'El documento ya fue revertido.');
  end if;
  select count(*) into v_pending from public.settlements s
    where s.document_id = v_doc_id and s.settlement_role = 'normal' and s.status in ('applied', 'in_review');
  if v_pending > 0 then
    perform private.raise_error('SETTLEMENTS_PENDING',
      'El documento tiene ' || v_pending || ' abono(s) vigentes o en revisión; reviértelos antes de corregir.');
  end if;

  insert into public.financial_documents (id, organization_id, kind, contact_id, counterparty_name, occurred_on, currency,
    total_clp, status, document_role, reverses_id, tax_treatment, category, crop_cycle_id, notes, source, device_id,
    created_by)
  values (v_id, p_org, v_doc.kind, v_doc.contact_id, v_doc.counterparty_name, greatest(v_occurred, v_doc.occurred_on),
    'CLP', v_doc.total_clp, 'confirmed', 'reversal', v_doc.id, v_doc.tax_treatment, v_doc.category, v_doc.crop_cycle_id,
    v_reason, case when v_doc.source = 'order' then 'web' else v_doc.source end, p_device, p_uid);
  insert into public.document_lines (id, document_id, organization_id, line_no, product_id, concept, quantity, unit_code,
    unit_price_clp, line_total_clp, category)
  select gen_random_uuid(), v_id, p_org, l.line_no, l.product_id, l.concept, l.quantity, l.unit_code, l.unit_price_clp,
         l.line_total_clp, l.category
  from public.document_lines l where l.document_id = v_doc.id;
  update public.financial_documents
    set status = 'reversed', updated_at_server = now(), version = version + 1
    where id = v_doc.id;

  -- Revierte salidas de stock asociadas a las líneas del original (conserva trazabilidad).
  insert into public.stock_movements (organization_id, product_id, kind, quantity, unit_code, source_type, source_id,
    reverses_id, occurred_on, note, device_id, created_by)
  select m.organization_id, m.product_id, 'adjustment_in', m.quantity, m.unit_code, 'document_reversal', m.id, m.id,
         greatest(v_occurred, v_doc.occurred_on), 'Reversa de venta', p_device, p_uid
  from public.stock_movements m
  join public.document_lines l on l.id = m.source_id and m.source_type = 'document_line'
  where l.document_id = v_doc.id and m.kind = 'sale_out'
  on conflict (source_type, source_id, kind) where source_id is not null do nothing;

  perform private.audit(p_org, 'financial_documents', v_doc.id, 'reverse', v_reason);
  return jsonb_build_object('status', 'accepted', 'entity_id', v_id, 'server_version', 1,
    'reversed_document_id', v_doc.id, 'reversed_document_version', v_doc.version + 1);
end;
$$;

create or replace function private.cmd_reverse_settlement(p_org uuid, p_uid uuid, p_device uuid, op jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p jsonb := coalesce(op -> 'payload', '{}'::jsonb);
  v_id uuid := private.parse_uuid(op ->> 'entity_id', 'entity_id');
  v_sid uuid := private.parse_uuid(p ->> 'settlement_id', 'settlement_id');
  v_reason text := private.clean_text(p ->> 'reason', 500, 'reason');
  v_occurred date := coalesce(private.parse_date(p ->> 'occurred_on', 'occurred_on', false), private.today_cl());
  v_s public.settlements;
begin
  if v_reason is null then
    perform private.raise_error('VALIDATION_ERROR', 'Indica el motivo de la reversa.');
  end if;
  if exists (select 1 from public.settlements s where s.id = v_id) then
    perform private.raise_error('ENTITY_ID_CONFLICT', 'Ya existe un abono con este identificador.');
  end if;
  select * into v_s from public.settlements s where s.id = v_sid and s.organization_id = p_org for update;
  if not found then
    perform private.missing_reference(op, 'el abono');
  end if;
  perform 1 from public.financial_documents d where d.id = v_s.document_id for update;
  if v_s.settlement_role = 'reversal' then
    perform private.raise_error('VALIDATION_ERROR', 'No se puede revertir una reversa.');
  end if;
  if v_s.status = 'reversed' then
    perform private.raise_error('ALREADY_REVERSED', 'El abono ya fue revertido.');
  end if;

  insert into public.settlements (id, organization_id, document_id, kind, settlement_role, occurred_on, amount_clp, method,
    status, reverses_id, review_reason, device_id, created_by)
  values (v_id, p_org, v_s.document_id, v_s.kind, 'reversal', greatest(v_occurred, v_s.occurred_on), v_s.amount_clp,
    v_s.method, 'applied', v_s.id, v_reason, p_device, p_uid);
  update public.settlements set status = 'reversed', updated_at_server = now(), version = version + 1 where id = v_s.id;
  update public.sync_conflicts
    set status = 'resolved', resolution = 'settlement_reversed', resolved_by = p_uid, resolved_at = now()
    where organization_id = p_org and entity = 'settlements' and entity_id = v_s.id and status = 'open';
  perform private.audit(p_org, 'settlements', v_s.id, 'reverse', v_reason);
  return jsonb_build_object('status', 'accepted', 'entity_id', v_id, 'server_version', 1,
    'reversed_settlement_id', v_s.id, 'reversed_settlement_version', v_s.version + 1);
end;
$$;

-- upsert_contact / delete_contact con control de versión (CA08).
create or replace function private.cmd_contact(p_org uuid, p_uid uuid, p_device uuid, op jsonb, p_delete boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p jsonb := coalesce(op -> 'payload', '{}'::jsonb);
  v_id uuid := private.parse_uuid(op ->> 'entity_id', 'entity_id');
  v_base int := coalesce(nullif(op ->> 'base_version', '')::int, 0);
  v_name text := private.clean_text(p ->> 'name', 120, 'name');
  v_phone text := private.clean_text(p ->> 'phone', 40, 'phone');
  v_notes text := private.clean_text(p ->> 'notes', 1000, 'notes');
  v_c public.contacts;
  v_conflict uuid;
  v_server jsonb;
begin
  if not p_delete and v_name is null then
    perform private.raise_error('VALIDATION_ERROR', 'El contacto necesita un nombre.');
  end if;
  select * into v_c from public.contacts c where c.id = v_id for update;
  if not found then
    if p_delete or v_base <> 0 then
      perform private.raise_error('NOT_FOUND', 'El contacto no existe en el servidor.');
    end if;
    insert into public.contacts (id, organization_id, name, phone, notes, device_id, created_by)
    values (v_id, p_org, v_name, v_phone, v_notes, p_device, p_uid);
    return jsonb_build_object('status', 'accepted', 'entity_id', v_id, 'server_version', 1);
  end if;
  if v_c.organization_id <> p_org then
    perform private.raise_error('ENTITY_ID_CONFLICT', 'El identificador ya está en uso.');
  end if;
  if v_c.version <> v_base then
    v_server := private.entity_json('contacts', v_id, p_org);
    insert into public.sync_conflicts (organization_id, operation_id, conflict_kind, entity, entity_id, base_version,
      server_version, local_payload, server_payload, device_id, created_by)
    values (p_org, (op ->> 'operation_id')::uuid, 'version_conflict', 'contacts', v_id, v_base, v_c.version,
      p || jsonb_build_object('deleted', p_delete), v_server, p_device, p_uid)
    returning id into v_conflict;
    return jsonb_build_object('status', 'conflict', 'code', 'VERSION_CONFLICT',
      'message', 'Este contacto cambió en otro dispositivo. Revisa ambas versiones.',
      'entity_id', v_id, 'base_version', v_base, 'server_version', v_c.version,
      'server_data', v_server, 'conflict_id', v_conflict, 'retryable', false);
  end if;
  if v_c.deleted_at is not null then
    perform private.raise_error('ENTITY_DELETED', 'El contacto fue eliminado; no se restaura automáticamente.');
  end if;
  if p_delete then
    update public.contacts set deleted_at = now(), updated_at_server = now(), version = version + 1, device_id = p_device
      where id = v_id;
  else
    update public.contacts set name = v_name, phone = v_phone, notes = v_notes, updated_at_server = now(),
      version = version + 1, device_id = p_device
      where id = v_id;
  end if;
  return jsonb_build_object('status', 'accepted', 'entity_id', v_id, 'server_version', v_c.version + 1);
end;
$$;

create or replace function private.cmd_record_harvest(p_org uuid, p_uid uuid, p_device uuid, op jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p jsonb := coalesce(op -> 'payload', '{}'::jsonb);
  v_id uuid := private.parse_uuid(op ->> 'entity_id', 'entity_id');
  v_product uuid := private.parse_uuid(p ->> 'product_id', 'product_id');
  v_unit text := coalesce(p ->> 'unit', p ->> 'unit_code');
  v_qty numeric;
  v_occurred date := private.parse_date(p ->> 'occurred_on', 'occurred_on');
  v_cycle uuid := private.parse_uuid(p ->> 'crop_cycle_id', 'crop_cycle_id', false);
  v_mov uuid;
begin
  if exists (select 1 from public.harvest_lots h where h.id = v_id) then
    perform private.raise_error('ENTITY_ID_CONFLICT', 'Ya existe un lote con este identificador.');
  end if;
  perform private.require_product(v_product);
  v_qty := private.check_quantity(private.parse_decimal(p -> 'quantity', 'quantity'), v_unit);
  if v_cycle is not null and not exists (select 1 from public.crop_cycles c where c.id = v_cycle and c.organization_id = p_org) then
    perform private.missing_reference(op, 'el ciclo de cultivo');
  end if;
  insert into public.harvest_lots (id, organization_id, product_id, crop_cycle_id, harvested_on, quality, unit_code,
    lot_code, device_id, created_by)
  values (v_id, p_org, v_product, v_cycle, v_occurred, private.clean_text(p ->> 'quality', 80, 'quality'), v_unit,
    private.clean_text(p ->> 'lot_code', 60, 'lot_code'), p_device, p_uid);
  insert into public.stock_movements (organization_id, product_id, lot_id, kind, quantity, unit_code, source_type,
    source_id, occurred_on, device_id, created_by)
  values (p_org, v_product, v_id, 'harvest', v_qty, v_unit, 'harvest_lot', v_id, v_occurred, p_device, p_uid)
  returning id into v_mov;
  return jsonb_build_object('status', 'accepted', 'entity_id', v_id, 'server_version', 1, 'movement_id', v_mov);
end;
$$;

create or replace function private.cmd_record_stock_movement(p_org uuid, p_uid uuid, p_device uuid, op jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p jsonb := coalesce(op -> 'payload', '{}'::jsonb);
  v_id uuid := private.parse_uuid(op ->> 'entity_id', 'entity_id');
  v_product uuid := private.parse_uuid(p ->> 'product_id', 'product_id');
  v_kind text := p ->> 'kind';
  v_unit text := coalesce(p ->> 'unit', p ->> 'unit_code');
  v_qty numeric;
  v_occurred date := private.parse_date(p ->> 'occurred_on', 'occurred_on');
  v_lot uuid := private.parse_uuid(p ->> 'lot_id', 'lot_id', false);
  v_on_hand numeric;
begin
  if exists (select 1 from public.stock_movements m where m.id = v_id) then
    perform private.raise_error('ENTITY_ID_CONFLICT', 'Ya existe un movimiento con este identificador.');
  end if;
  if v_kind not in ('loss', 'adjustment_in', 'adjustment_out', 'return') then
    perform private.raise_error('VALIDATION_ERROR', 'kind debe ser loss, adjustment_in, adjustment_out o return.');
  end if;
  perform private.require_product(v_product);
  v_qty := private.check_quantity(private.parse_decimal(p -> 'quantity', 'quantity'), v_unit);
  if v_lot is not null and not exists (select 1 from public.harvest_lots h where h.id = v_lot and h.organization_id = p_org) then
    perform private.missing_reference(op, 'el lote');
  end if;
  insert into public.stock_movements (id, organization_id, product_id, lot_id, kind, quantity, unit_code, source_type,
    occurred_on, note, device_id, created_by)
  values (v_id, p_org, v_product, v_lot, v_kind, v_qty, v_unit, 'manual', v_occurred,
    private.clean_text(p ->> 'note', 500, 'note'), p_device, p_uid);
  select b.on_hand into v_on_hand from private.stock_balance(p_org, v_product, v_unit) b;
  return jsonb_build_object('status', 'accepted', 'entity_id', v_id, 'server_version', 1,
    'inventory_discrepancy', v_on_hand < 0);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Procesamiento de una operación con idempotencia D04
-- ---------------------------------------------------------------------------------------------
create or replace function private.process_operation(p_org uuid, p_device uuid, p_uid uuid, op jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_opid uuid;
  v_cmd text := op ->> 'command';
  v_hash text;
  v_prev public.processed_operations;
  v_dep text;
  v_dep_status text;
  v_dep_result jsonb;
  v_res jsonb;
  v_state text;
  v_msg text;
  v_hint text;
  v_base jsonb;
begin
  begin
    v_opid := (op ->> 'operation_id')::uuid;
  exception when others then
    v_opid := null;
  end;
  if v_opid is null or jsonb_typeof(op) <> 'object' then
    return jsonb_build_object('operation_id', op ->> 'operation_id', 'status', 'rejected', 'code', 'INVALID_OPERATION',
      'message', 'Falta operation_id o no es un UUID válido.', 'retryable', false);
  end if;
  v_base := jsonb_build_object('operation_id', v_opid, 'command', v_cmd, 'entity_id', op -> 'entity_id');

  -- Hash del contenido: comando + entidad + versión base + payload (jsonb normaliza el orden de claves).
  v_hash := md5(jsonb_build_object('command', v_cmd, 'entity_id', op -> 'entity_id',
                                   'base_version', op -> 'base_version',
                                   'payload', coalesce(op -> 'payload', '{}'::jsonb))::text);

  -- Serializa reintentos concurrentes de la misma clave.
  perform pg_advisory_xact_lock(hashtextextended('op:' || p_org::text || ':' || v_opid::text, 0));

  select * into v_prev from public.processed_operations po
    where po.organization_id = p_org and po.operation_id = v_opid;
  if found then
    if v_prev.payload_hash <> v_hash then
      return v_base || jsonb_build_object('status', 'rejected', 'code', 'IDEMPOTENCY_KEY_REUSED',
        'message', 'Este identificador de operación ya se usó con otro contenido; no se aplicó.', 'retryable', false);
    end if;
    if v_prev.result ->> 'status' = 'accepted' then
      return v_prev.result || jsonb_build_object('status', 'duplicate', 'original_status', 'accepted');
    end if;
    return v_prev.result || jsonb_build_object('replayed', true);
  end if;

  if coalesce(nullif(op ->> 'schema_version', '')::int, 1) <> 1 then
    return v_base || jsonb_build_object('status', 'rejected', 'code', 'UNSUPPORTED_SCHEMA_VERSION',
      'message', 'Versión de esquema no soportada; actualiza la aplicación.', 'retryable', false);
  end if;

  -- Dependencias declaradas (depends_on = operation_id previos).
  if jsonb_typeof(op -> 'depends_on') = 'array' then
    for v_dep in select jsonb_array_elements_text(op -> 'depends_on') loop
      v_dep_status := null;
      v_dep_result := null;
      begin
        select po.result ->> 'status', po.result into v_dep_status, v_dep_result from public.processed_operations po
          where po.organization_id = p_org and po.operation_id = v_dep::uuid;
      exception when others then
        return v_base || jsonb_build_object('status', 'rejected', 'code', 'INVALID_OPERATION',
          'message', 'depends_on contiene un identificador inválido.', 'retryable', false);
      end;
      if v_dep_status is null then
        return v_base || jsonb_build_object('status', 'dependency_pending', 'code', 'DEPENDENCY_PENDING',
          'message', 'Esperando una operación previa (' || v_dep || ').', 'depends_on', v_dep, 'retryable', true);
      end if;
      -- Un `conflict` que informa server_version significa que la entidad existe en el servidor
      -- (edición en conflicto de algo ya confirmado, o abono guardado en revisión): no bloquea; el
      -- comando valida la referencia. Mismo criterio que dependencyEntityExists del dominio.
      if v_dep_status = 'conflict' and jsonb_typeof(v_dep_result -> 'server_version') = 'number' then
        continue;
      end if;
      if v_dep_status <> 'accepted' then
        v_res := v_base || jsonb_build_object('status', 'rejected', 'code', 'DEPENDENCY_FAILED',
          'message', 'Una operación previa no se aplicó (' || v_dep || ').', 'depends_on', v_dep, 'retryable', false);
        insert into public.processed_operations (organization_id, operation_id, command, payload_hash, result, device_id, user_id)
        values (p_org, v_opid, coalesce(v_cmd, ''), v_hash, v_res, p_device, p_uid);
        return v_res;
      end if;
    end loop;
  end if;

  begin
    v_res := case v_cmd
      when 'create_sale' then private.cmd_create_document(p_org, p_uid, p_device, 'sale', op)
      when 'create_expense' then private.cmd_create_document(p_org, p_uid, p_device, 'expense', op)
      when 'create_settlement' then private.cmd_create_settlement(p_org, p_uid, p_device, op)
      when 'reverse_document' then private.cmd_reverse_document(p_org, p_uid, p_device, op)
      when 'reverse_settlement' then private.cmd_reverse_settlement(p_org, p_uid, p_device, op)
      when 'upsert_contact' then private.cmd_contact(p_org, p_uid, p_device, op, false)
      when 'delete_contact' then private.cmd_contact(p_org, p_uid, p_device, op, true)
      when 'record_harvest' then private.cmd_record_harvest(p_org, p_uid, p_device, op)
      when 'record_stock_movement' then private.cmd_record_stock_movement(p_org, p_uid, p_device, op)
      else null
    end;
    if v_res is null then
      v_res := jsonb_build_object('status', 'rejected', 'code', 'UNKNOWN_COMMAND',
        'message', 'Comando desconocido: ' || coalesce(v_cmd, '(vacío)') || '.', 'retryable', false);
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
    if v_hint = 'DEPENDENCY_PENDING' then
      v_res := jsonb_build_object('status', 'dependency_pending', 'code', 'DEPENDENCY_PENDING',
        'message', regexp_replace(v_msg, '^[A-Z_]+: ', ''), 'retryable', true);
    elsif v_state in ('P0001', '42501') and coalesce(v_hint, '') <> '' then
      v_res := jsonb_build_object('status', 'rejected', 'code', v_hint,
        'message', regexp_replace(v_msg, '^[A-Z_]+: ', ''), 'retryable', false);
    elsif v_state like '22%' or v_state like '23%' then
      v_res := jsonb_build_object('status', 'rejected', 'code', 'VALIDATION_ERROR',
        'message', 'Datos inválidos: ' || v_msg, 'retryable', false);
    else
      v_res := jsonb_build_object('status', 'rejected', 'code', 'INTERNAL_ERROR',
        'message', 'Error interno al procesar la operación; se reintentará.', 'retryable', true);
    end if;
  end;

  v_res := v_base || v_res;
  if v_res ->> 'status' = 'dependency_pending' or coalesce((v_res ->> 'retryable')::boolean, false) then
    return v_res;
  end if;
  insert into public.processed_operations (organization_id, operation_id, command, payload_hash, result, device_id, user_id)
  values (p_org, v_opid, coalesce(v_cmd, ''), v_hash, v_res, p_device, p_uid);
  return v_res;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- RPC pública: sync_push (formato 15.3)
-- ---------------------------------------------------------------------------------------------
create or replace function public.sync_push(p_organization_id uuid, p_device_id uuid, p_operations jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_dev public.devices;
  v_op jsonb;
  v_results jsonb := '[]'::jsonb;
begin
  perform private.require_role(p_organization_id, array['owner', 'collaborator']);
  perform private.require_org_kind(p_organization_id, 'producer');
  v_uid := auth.uid();
  if p_device_id is null then
    perform private.raise_error('INVALID_BATCH', 'Falta device_id.');
  end if;
  if p_operations is null or jsonb_typeof(p_operations) <> 'array' then
    perform private.raise_error('INVALID_BATCH', 'operations debe ser un arreglo.');
  end if;
  if jsonb_array_length(p_operations) > 100 then
    perform private.raise_error('BATCH_TOO_LARGE', 'Máximo 100 operaciones por lote.');
  end if;
  if octet_length(p_operations::text) > 1048576 then
    perform private.raise_error('BATCH_TOO_LARGE', 'El lote supera 1 MB.');
  end if;

  select * into v_dev from public.devices d where d.id = p_device_id and d.organization_id = p_organization_id for update;
  if found then
    if v_dev.user_id <> v_uid then
      perform private.raise_error('DEVICE_MISMATCH', 'Este dispositivo está registrado para otro usuario.', '42501');
    end if;
    if v_dev.revoked_at is not null then
      perform private.raise_error('DEVICE_REVOKED', 'Este dispositivo fue revocado.', '42501');
    end if;
    update public.devices set last_seen_at = now() where id = p_device_id and organization_id = p_organization_id;
  else
    insert into public.devices (id, organization_id, user_id) values (p_device_id, p_organization_id, v_uid);
  end if;

  for v_op in select value from jsonb_array_elements(p_operations) loop
    v_results := v_results || jsonb_build_array(private.process_operation(p_organization_id, p_device_id, v_uid, v_op));
  end loop;

  return jsonb_build_object('results', v_results, 'server_time', now());
end;
$$;

-- Marca un conflicto como resuelto (la corrección se envía como un comando nuevo con ID nuevo).
create or replace function public.resolve_sync_conflict(p_conflict_id uuid, p_resolution text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.sync_conflicts;
begin
  select * into v_c from public.sync_conflicts where id = p_conflict_id for update;
  if not found or not private.is_member(v_c.organization_id) then
    perform private.raise_error('NOT_FOUND', 'Conflicto no encontrado.');
  end if;
  perform private.require_role(v_c.organization_id, array['owner', 'collaborator']);
  if p_resolution not in ('kept_server', 'kept_local', 'merged', 'discarded', 'corrected') then
    perform private.raise_error('VALIDATION_ERROR', 'Resolución inválida.');
  end if;
  update public.sync_conflicts
    set status = 'resolved', resolution = p_resolution, resolved_by = auth.uid(), resolved_at = now()
    where id = p_conflict_id;
  return jsonb_build_object('id', p_conflict_id, 'status', 'resolved', 'resolution', p_resolution);
end;
$$;
