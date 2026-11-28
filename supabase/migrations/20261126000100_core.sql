-- HortiNexo (nombre provisional) · GAMAC — Migración 0100: identidad, organizaciones, catálogo y utilidades
-- Compatible con Supabase hosted (Postgres 15/17). Todas las funciones SECURITY DEFINER fijan
-- search_path = '' y califican cada objeto. Las escrituras de negocio pasan por RPC (docs/IMPLEMENTACION.md D02).

-- ---------------------------------------------------------------------------------------------
-- Schema privado para utilidades internas (no expuesto por la Data API de Supabase).
-- ---------------------------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Error de negocio uniforme: SQLSTATE P0001 (o 42501 para permisos), message 'CODIGO: mensaje',
-- hint = CODIGO. Convención documentada en contracts/errors.md.
-- ---------------------------------------------------------------------------------------------
create or replace function private.raise_error(p_code text, p_message text, p_errcode text default 'P0001')
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using
    errcode = coalesce(p_errcode, 'P0001'),
    message = p_code || ': ' || p_message,
    hint = p_code;
end;
$$;

-- Fecha comercial local (America/Santiago), D14.
create or replace function private.today_cl()
returns date
language sql
stable
set search_path = ''
as $$
  select (pg_catalog.now() at time zone 'America/Santiago')::date;
$$;

-- ---------------------------------------------------------------------------------------------
-- Identidad y organizaciones
-- ---------------------------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (full_name is null or char_length(full_name) <= 120),
  created_at timestamptz not null default now()
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 160),
  kind text not null check (kind in ('producer', 'buyer')),
  region text,
  comuna text,
  timezone text not null default 'America/Santiago',
  inventory_enabled boolean not null default false,
  is_demo boolean not null default false,
  -- Generación del feed de cambios: si cambia (p. ej. demo_reset) los cursores antiguos exigen resync.
  sync_epoch uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  role text not null check (role in ('owner', 'collaborator', 'buyer_admin', 'buyer_member', 'advisor')),
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  unique (user_id, organization_id)
);
create index memberships_org_idx on public.memberships (organization_id);

create table public.devices (
  id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  label text,
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (id, organization_id)
);

-- ---------------------------------------------------------------------------------------------
-- Catálogo compartido
-- ---------------------------------------------------------------------------------------------
create table public.units (
  code text primary key,
  name text not null,
  dimension text not null check (dimension in ('mass', 'count', 'package')),
  decimals int not null check (decimals between 0 and 4)
);

-- Categorías de gasto (spec §11). Mismo catálogo que EXPENSE_CATEGORIES del dominio TS: una
-- prueba compara ambos. Los documentos solo aceptan estos códigos.
create table public.expense_categories (
  code text primary key check (code ~ '^[a-z_]{2,60}$'),
  label text not null,
  sort_order int not null
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  synonyms text[] not null default '{}',
  category text not null,
  active boolean not null default true
);

create table public.packaging_conversions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  product_id uuid not null references public.products (id),
  from_unit text not null references public.units (code),
  to_unit text not null references public.units (code),
  factor numeric(18, 4) not null check (factor > 0),
  note text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (from_unit <> to_unit)
);
create index packaging_conversions_org_idx on public.packaging_conversions (organization_id, product_id);

-- ---------------------------------------------------------------------------------------------
-- Auditoría (sin secretos; lectura solo para administradores de la organización)
-- ---------------------------------------------------------------------------------------------
create table public.audit_events (
  id bigint generated always as identity primary key,
  organization_id uuid,
  actor_user_id uuid,
  resource text not null,
  resource_id uuid,
  action text not null,
  reason text,
  changed_fields jsonb,
  created_at timestamptz not null default now()
);
create index audit_events_org_idx on public.audit_events (organization_id, created_at desc);

-- ---------------------------------------------------------------------------------------------
-- Helpers de autorización (SECURITY DEFINER, STABLE, search_path fijo). Se usan en políticas RLS.
-- ---------------------------------------------------------------------------------------------
create or replace function private.is_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = p_org
      and m.user_id = auth.uid()
      and m.status = 'active'
  );
$$;

create or replace function private.has_role(p_org uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = p_org
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role = any (p_roles)
  );
$$;

-- ¿El usuario actual es miembro activo de alguna organización compradora?
create or replace function private.is_buyer_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.organizations o on o.id = m.organization_id
    where m.user_id = auth.uid()
      and m.status = 'active'
      and o.kind = 'buyer'
  );
$$;

-- Exige sesión + membresía activa (y rol, si se indica). Devuelve el rol.
create or replace function private.require_role(p_org uuid, p_roles text[] default null)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
begin
  if v_uid is null then
    perform private.raise_error('UNAUTHENTICATED', 'Debes iniciar sesión.', '42501');
  end if;
  if p_org is null then
    perform private.raise_error('ORGANIZATION_REQUIRED', 'Debes indicar la organización activa.');
  end if;
  select m.role into v_role
  from public.memberships m
  where m.user_id = v_uid and m.organization_id = p_org and m.status = 'active';
  if v_role is null then
    perform private.raise_error('FORBIDDEN', 'No tienes acceso a esta organización.', '42501');
  end if;
  if p_roles is not null and not (v_role = any (p_roles)) then
    perform private.raise_error('FORBIDDEN', 'Tu rol no permite esta acción.', '42501');
  end if;
  return v_role;
end;
$$;

-- Exige que la organización sea del tipo indicado.
create or replace function private.require_org_kind(p_org uuid, p_kind text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.organizations o where o.id = p_org and o.kind = p_kind) then
    if p_kind = 'producer' then
      perform private.raise_error('FORBIDDEN', 'Esta acción es solo para organizaciones productoras.', '42501');
    else
      perform private.raise_error('FORBIDDEN', 'Esta acción es solo para organizaciones compradoras.', '42501');
    end if;
  end if;
end;
$$;

create or replace function private.audit(
  p_org uuid, p_resource text, p_resource_id uuid, p_action text,
  p_reason text default null, p_changed jsonb default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_events (organization_id, actor_user_id, resource, resource_id, action, reason, changed_fields)
  values (p_org, auth.uid(), p_resource, p_resource_id, p_action, p_reason, p_changed);
$$;

-- ---------------------------------------------------------------------------------------------
-- Parsers de JSON (decimales como cadenas, D03)
-- ---------------------------------------------------------------------------------------------
-- Decimal no negativo con hasta 4 decimales. Acepta cadena "200.0000" o número JSON.
create or replace function private.parse_decimal(p_value jsonb, p_field text)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    perform private.raise_error('VALIDATION_ERROR', 'Falta el campo ' || p_field || '.');
  end if;
  if jsonb_typeof(p_value) = 'string' then
    v_text := p_value #>> '{}';
  elsif jsonb_typeof(p_value) = 'number' then
    v_text := p_value::text;
  else
    perform private.raise_error('INVALID_DECIMAL', 'El campo ' || p_field || ' debe ser un decimal en texto.');
  end if;
  v_text := btrim(v_text);
  if v_text !~ '^[0-9]{1,14}(\.[0-9]{1,4})?$' then
    perform private.raise_error('INVALID_DECIMAL',
      'El campo ' || p_field || ' debe ser un número no negativo con hasta 4 decimales.');
  end if;
  return v_text::numeric(18, 4);
end;
$$;

-- Importe CLP entero positivo (número JSON entero o cadena de dígitos).
create or replace function private.parse_clp(p_value jsonb, p_field text)
returns bigint
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text;
begin
  if p_value is null or jsonb_typeof(p_value) not in ('string', 'number') then
    perform private.raise_error('VALIDATION_ERROR', 'Falta el importe ' || p_field || ' (pesos enteros).');
  end if;
  v_text := btrim(p_value #>> '{}');
  if v_text !~ '^[0-9]{1,15}$' then
    perform private.raise_error('VALIDATION_ERROR', 'El importe ' || p_field || ' debe ser un entero de pesos.');
  end if;
  return v_text::bigint;
end;
$$;

-- Fecha ISO (YYYY-MM-DD) obligatoria u opcional.
create or replace function private.parse_date(p_value text, p_field text, p_required boolean default true)
returns date
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or btrim(p_value) = '' then
    if p_required then
      perform private.raise_error('VALIDATION_ERROR', 'Falta la fecha ' || p_field || '.');
    end if;
    return null;
  end if;
  if p_value !~ '^\d{4}-\d{2}-\d{2}$' then
    perform private.raise_error('VALIDATION_ERROR', 'La fecha ' || p_field || ' debe tener formato AAAA-MM-DD.');
  end if;
  return p_value::date;
exception
  when datetime_field_overflow or invalid_datetime_format then
    perform private.raise_error('VALIDATION_ERROR', 'La fecha ' || p_field || ' no es válida.');
    return null;
end;
$$;

create or replace function private.parse_uuid(p_value text, p_field text, p_required boolean default true)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or btrim(p_value) = '' then
    if p_required then
      perform private.raise_error('VALIDATION_ERROR', 'Falta el identificador ' || p_field || '.');
    end if;
    return null;
  end if;
  return p_value::uuid;
exception
  when invalid_text_representation then
    perform private.raise_error('VALIDATION_ERROR', 'El identificador ' || p_field || ' no es un UUID válido.');
    return null;
end;
$$;

-- Texto opcional recortado con largo máximo.
create or replace function private.clean_text(p_value text, p_max int, p_field text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := nullif(btrim(p_value), '');
begin
  if v is not null and char_length(v) > p_max then
    perform private.raise_error('VALIDATION_ERROR', 'El campo ' || p_field || ' supera ' || p_max || ' caracteres.');
  end if;
  return v;
end;
$$;

-- Valida unidad y precisión de una cantidad (> 0). Devuelve la cantidad.
create or replace function private.check_quantity(p_quantity numeric, p_unit text, p_field text default 'quantity')
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_decimals int;
begin
  select u.decimals into v_decimals from public.units u where u.code = p_unit;
  if v_decimals is null then
    perform private.raise_error('UNKNOWN_UNIT', 'Unidad desconocida: ' || coalesce(p_unit, '(vacía)') || '.');
  end if;
  if p_quantity is null or p_quantity <= 0 then
    perform private.raise_error('INVALID_QUANTITY', 'La cantidad (' || p_field || ') debe ser mayor que cero.');
  end if;
  if p_quantity <> round(p_quantity, v_decimals) then
    perform private.raise_error('INVALID_QUANTITY',
      'La unidad ' || p_unit || ' admite hasta ' || v_decimals || ' decimales.');
  end if;
  return p_quantity;
end;
$$;

create or replace function private.require_product(p_product_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_product_id is null or not exists (select 1 from public.products p where p.id = p_product_id and p.active) then
    perform private.raise_error('UNKNOWN_PRODUCT', 'Producto no encontrado en el catálogo.');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Perfil automático al crear un usuario en Supabase Auth
-- ---------------------------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Patrón documentado por Supabase: trigger AFTER INSERT en auth.users (requiere privilegio TRIGGER).
create trigger on_auth_user_created_hortinexo
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------------------------
-- RLS — identidad y catálogo
-- ---------------------------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.devices enable row level security;
alter table public.units enable row level security;
alter table public.expense_categories enable row level security;
alter table public.products enable row level security;
alter table public.packaging_conversions enable row level security;
alter table public.audit_events enable row level security;

create policy profiles_select_self on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_self on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy organizations_select_member on public.organizations
  for select to authenticated using (private.is_member(id));

create policy memberships_select on public.memberships
  for select to authenticated using (
    user_id = (select auth.uid())
    or private.has_role(organization_id, array['owner', 'buyer_admin'])
  );

create policy devices_select_own on public.devices
  for select to authenticated using (user_id = (select auth.uid()) and private.is_member(organization_id));

create policy units_select_all on public.units for select to authenticated using (true);
create policy expense_categories_select_all on public.expense_categories for select to authenticated using (true);
create policy products_select_all on public.products for select to authenticated using (true);

create policy packaging_conversions_select_member on public.packaging_conversions
  for select to authenticated using (private.is_member(organization_id));

create policy audit_events_select_admin on public.audit_events
  for select to authenticated using (private.has_role(organization_id, array['owner', 'buyer_admin']));

-- ---------------------------------------------------------------------------------------------
-- RPC: contexto del usuario y alta de organización
-- ---------------------------------------------------------------------------------------------
create or replace function public.my_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_user jsonb;
  v_orgs jsonb;
begin
  if v_uid is null then
    perform private.raise_error('UNAUTHENTICATED', 'Debes iniciar sesión.', '42501');
  end if;
  select jsonb_build_object('id', u.id, 'email', u.email, 'full_name', p.full_name)
    into v_user
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = v_uid;

  select coalesce(jsonb_agg(jsonb_build_object(
      'organization_id', o.id,
      'name', o.name,
      'kind', o.kind,
      'role', m.role,
      'region', o.region,
      'comuna', o.comuna,
      'timezone', o.timezone,
      'inventory_enabled', o.inventory_enabled,
      'is_demo', o.is_demo,
      'supplier_profile_id', sp.id,
      'supplier_profile_status', sp.status
    ) order by o.kind, o.name), '[]'::jsonb)
    into v_orgs
  from public.memberships m
  join public.organizations o on o.id = m.organization_id
  left join public.supplier_profiles sp on sp.organization_id = o.id
  where m.user_id = v_uid and m.status = 'active';

  return jsonb_build_object(
    'user', coalesce(v_user, jsonb_build_object('id', v_uid)),
    'organizations', v_orgs
  );
end;
$$;

create or replace function public.create_organization(
  p_name text, p_kind text, p_region text default null, p_comuna text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
  v_role text;
  v_name text := private.clean_text(p_name, 160, 'name');
begin
  if v_uid is null then
    perform private.raise_error('UNAUTHENTICATED', 'Debes iniciar sesión.', '42501');
  end if;
  if v_name is null then
    perform private.raise_error('VALIDATION_ERROR', 'Indica el nombre de la organización.');
  end if;
  if p_kind not in ('producer', 'buyer') then
    perform private.raise_error('VALIDATION_ERROR', 'El tipo debe ser producer o buyer.');
  end if;
  if (select count(*) from public.memberships m where m.user_id = v_uid and m.role in ('owner', 'buyer_admin')) >= 5 then
    perform private.raise_error('LIMIT_REACHED', 'Alcanzaste el máximo de 5 organizaciones propias en el MVP.');
  end if;
  insert into public.organizations (name, kind, region, comuna)
  values (v_name, p_kind, private.clean_text(p_region, 80, 'region'), private.clean_text(p_comuna, 80, 'comuna'))
  returning id into v_org;
  v_role := case when p_kind = 'producer' then 'owner' else 'buyer_admin' end;
  insert into public.memberships (user_id, organization_id, role) values (v_uid, v_org, v_role);
  insert into public.profiles (id) values (v_uid) on conflict (id) do nothing;
  perform private.audit(v_org, 'organizations', v_org, 'create');
  return jsonb_build_object('organization_id', v_org, 'kind', p_kind, 'role', v_role);
end;
$$;

-- Conversión de presentación explícita (CA17): nunca se infiere un factor.
create or replace function public.create_packaging_conversion(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.parse_uuid(p ->> 'organization_id', 'organization_id');
  v_product uuid := private.parse_uuid(p ->> 'product_id', 'product_id');
  v_factor numeric;
  v_id uuid;
begin
  perform private.require_role(v_org, array['owner', 'collaborator']);
  perform private.require_product(v_product);
  if not exists (select 1 from public.units where code = p ->> 'from_unit')
     or not exists (select 1 from public.units where code = p ->> 'to_unit') then
    perform private.raise_error('UNKNOWN_UNIT', 'Unidad desconocida.');
  end if;
  if p ->> 'from_unit' = p ->> 'to_unit' then
    perform private.raise_error('VALIDATION_ERROR', 'Las unidades de origen y destino deben ser distintas.');
  end if;
  v_factor := private.parse_decimal(p -> 'factor', 'factor');
  if v_factor <= 0 then
    perform private.raise_error('VALIDATION_ERROR', 'El factor debe ser mayor que cero.');
  end if;
  insert into public.packaging_conversions (organization_id, product_id, from_unit, to_unit, factor, note, created_by)
  values (v_org, v_product, p ->> 'from_unit', p ->> 'to_unit', v_factor,
          private.clean_text(p ->> 'note', 300, 'note'), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'factor', v_factor::text);
end;
$$;
