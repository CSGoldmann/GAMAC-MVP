-- HortiNexo · Migración 0400: marketplace (perfil de proveedor, directorio, favoritos, solicitudes,
-- ofertas, pedidos, entregas). Reglas: D06, D07, D08; invariantes 13.5.4, 13.5.6, 13.5.8, 13.5.9.
-- Toda escritura por RPC SECURITY DEFINER. El directorio nunca lee tablas financieras.

-- ---------------------------------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------------------------------
create table public.supplier_profiles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  trade_name text not null check (char_length(trade_name) between 1 and 120),
  description text check (description is null or char_length(description) <= 2000),
  region text,
  comuna text,
  offers_pickup boolean not null default false,
  offers_delivery boolean not null default false,
  delivery_notes text check (delivery_notes is null or char_length(delivery_notes) <= 500),
  capacity_note text check (capacity_note is null or char_length(capacity_note) <= 500),
  verification_note text not null default 'Información declarada por el proveedor; no verificada por la plataforma.',
  status text not null default 'draft' check (status in ('draft', 'published', 'withdrawn')),
  published_at timestamptz,
  withdrawn_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);

create table public.supplier_products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_profile_id uuid not null references public.supplier_profiles (id) on delete cascade,
  product_id uuid not null references public.products (id),
  variety text check (variety is null or char_length(variety) <= 80),
  unit_codes text[] not null check (cardinality(unit_codes) between 1 and 8),
  formats text check (formats is null or char_length(formats) <= 300),
  declared_quality text check (declared_quality is null or char_length(declared_quality) <= 120),
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index supplier_products_profile_idx on public.supplier_products (supplier_profile_id);
create index supplier_products_product_idx on public.supplier_products (product_id) where status = 'active';

create table public.availability_listings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_product_id uuid not null references public.supplier_products (id) on delete cascade,
  quantity numeric(18, 4) not null check (quantity > 0),
  unit_code text not null references public.units (code),
  kind text not null check (kind in ('in_stock', 'expected')),
  available_from date not null,
  available_until date,
  note text check (note is null or char_length(note) <= 300),
  status text not null default 'active' check (status in ('active', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (available_until is null or available_until >= available_from)
);
create index availability_listings_org_idx on public.availability_listings (organization_id) where status = 'active';

create table public.buyer_profiles (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  trade_name text not null check (char_length(trade_name) between 1 and 120),
  business_type text check (business_type is null or char_length(business_type) <= 80),
  region text,
  comuna text,
  contact_person text check (contact_person is null or char_length(contact_person) <= 120),
  delivery_preferences text check (delivery_preferences is null or char_length(delivery_preferences) <= 500),
  updated_at timestamptz not null default now()
);

create table public.supplier_favorites (
  buyer_organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_profile_id uuid not null references public.supplier_profiles (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (buyer_organization_id, supplier_profile_id)
);

create table public.purchase_requests (
  id uuid primary key default gen_random_uuid(),
  buyer_organization_id uuid not null references public.organizations (id) on delete cascade,
  product_id uuid not null references public.products (id),
  variety text check (variety is null or char_length(variety) <= 80),
  quantity numeric(18, 4) not null check (quantity > 0),
  remaining_quantity numeric(18, 4) not null check (remaining_quantity >= 0),
  unit_code text not null references public.units (code),
  quality text check (quality is null or char_length(quality) <= 120),
  destination_region text,
  destination_comuna text,
  window_start date,
  window_end date,
  expires_at timestamptz not null,
  payment_terms text check (payment_terms is null or char_length(payment_terms) <= 300),
  logistics text not null default 'either' check (logistics in ('pickup', 'delivery', 'either')),
  notes text check (notes is null or char_length(notes) <= 1000),
  audience text not null default 'open' check (audience in ('open', 'direct')),
  target_supplier_organization_id uuid references public.organizations (id) on delete cascade,
  status text not null default 'published' check (status in ('draft', 'published', 'closed', 'expired', 'cancelled')),
  published_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((audience = 'direct') = (target_supplier_organization_id is not null)),
  check (remaining_quantity <= quantity),
  check (window_end is null or window_start is null or window_end >= window_start)
);
create index purchase_requests_buyer_idx on public.purchase_requests (buyer_organization_id, created_at desc);
create index purchase_requests_open_idx on public.purchase_requests (status, expires_at);
create index purchase_requests_target_idx on public.purchase_requests (target_supplier_organization_id) where target_supplier_organization_id is not null;

create table public.offers (
  id uuid primary key,
  request_id uuid not null references public.purchase_requests (id) on delete cascade,
  supplier_organization_id uuid not null references public.organizations (id) on delete cascade,
  quantity numeric(18, 4) not null check (quantity > 0),
  unit_code text not null references public.units (code),
  unit_price_clp numeric(18, 4) not null check (unit_price_clp > 0),
  includes_transport boolean not null default false,
  tax_treatment text not null default 'not_specified' check (tax_treatment in ('included', 'excluded', 'not_specified')),
  delivery_date date,
  valid_until timestamptz,
  quality text check (quality is null or char_length(quality) <= 120),
  terms text check (terms is null or char_length(terms) <= 1000),
  status text not null default 'submitted' check (status in ('draft', 'submitted', 'selected', 'rejected', 'withdrawn', 'expired')),
  submitted_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index offers_request_idx on public.offers (request_id);
create index offers_supplier_idx on public.offers (supplier_organization_id);
-- Una oferta activa por proveedor y solicitud.
create unique index offers_one_active_per_supplier on public.offers (request_id, supplier_organization_id)
  where status in ('draft', 'submitted', 'selected');

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.purchase_requests (id),
  offer_id uuid not null unique references public.offers (id),
  buyer_organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_organization_id uuid not null references public.organizations (id) on delete cascade,
  product_id uuid not null references public.products (id),
  quantity numeric(18, 4) not null check (quantity > 0),
  unit_code text not null references public.units (code),
  unit_price_clp numeric(18, 4) not null check (unit_price_clp > 0),
  total_clp bigint not null check (total_clp >= 0),
  terms_snapshot jsonb not null,
  status text not null default 'awaiting_supplier'
    check (status in ('awaiting_supplier', 'confirmed', 'delivered', 'completed', 'cancelled', 'disputed')),
  confirm_deadline timestamptz not null,
  confirmed_at timestamptz,
  delivered_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_reason text,
  cancelled_by uuid references auth.users (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1,
  check (total_clp = round(quantity * unit_price_clp))
);
create index orders_buyer_idx on public.orders (buyer_organization_id, created_at desc);
create index orders_supplier_idx on public.orders (supplier_organization_id, created_at desc);

alter table public.reservations
  add constraint reservations_order_fk foreign key (order_id) references public.orders (id) on delete cascade;

create table public.delivery_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  actor_organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_user_id uuid references auth.users (id) on delete set null,
  kind text not null check (kind in ('delivered', 'received', 'discrepancy', 'note')),
  quantity_delivered numeric(18, 4) check (quantity_delivered is null or quantity_delivered >= 0),
  quantity_accepted numeric(18, 4) check (quantity_accepted is null or quantity_accepted >= 0),
  note text check (note is null or char_length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index delivery_events_order_idx on public.delivery_events (order_id, created_at);

create table public.order_document_links (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  document_id uuid not null,
  origin text not null default 'order_sale' check (origin in ('order_sale')),
  created_at timestamptz not null default now(),
  unique (order_id, organization_id, origin),
  foreign key (document_id, organization_id) references public.financial_documents (id, organization_id)
);

-- ---------------------------------------------------------------------------------------------
-- Helpers de visibilidad (rompen recursión entre políticas)
-- ---------------------------------------------------------------------------------------------
create or replace function private.profile_is_published(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.supplier_profiles sp where sp.id = p_profile_id and sp.status = 'published');
$$;

create or replace function private.request_buyer_org(p_request_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.buyer_organization_id from public.purchase_requests r where r.id = p_request_id;
$$;

-- Organización productora del usuario actual que puede ver la solicitud (o null).
create or replace function private.request_supplier_viewer_org(p_request_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.organization_id
  from public.purchase_requests r
  join public.memberships m on m.user_id = auth.uid() and m.status = 'active'
  join public.organizations o on o.id = m.organization_id and o.kind = 'producer'
  where r.id = p_request_id
    and (
      (r.status = 'published' and (r.audience = 'open' or r.target_supplier_organization_id = m.organization_id))
      or exists (select 1 from public.offers f where f.request_id = r.id and f.supplier_organization_id = m.organization_id)
    )
  order by (r.target_supplier_organization_id = m.organization_id) desc nulls last
  limit 1;
$$;

create or replace function private.can_read_request(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_member(private.request_buyer_org(p_request_id))
      or private.request_supplier_viewer_org(p_request_id) is not null;
$$;

create or replace function private.org_trade_name(p_org uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select sp.trade_name from public.supplier_profiles sp where sp.organization_id = p_org),
    (select bp.trade_name from public.buyer_profiles bp where bp.organization_id = p_org),
    (select o.name from public.organizations o where o.id = p_org)
  );
$$;

create or replace function private.request_effective_status(p_status text, p_expires_at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case when p_status = 'published' and p_expires_at <= pg_catalog.now() then 'expired' else p_status end;
$$;

create or replace function private.offer_effective_status(p_status text, p_valid_until timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case when p_status = 'submitted' and p_valid_until is not null and p_valid_until <= pg_catalog.now()
              then 'expired' else p_status end;
$$;

-- ---------------------------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------------------------
alter table public.supplier_profiles enable row level security;
alter table public.supplier_products enable row level security;
alter table public.availability_listings enable row level security;
alter table public.buyer_profiles enable row level security;
alter table public.supplier_favorites enable row level security;
alter table public.purchase_requests enable row level security;
alter table public.offers enable row level security;
alter table public.orders enable row level security;
alter table public.delivery_events enable row level security;
alter table public.order_document_links enable row level security;

create policy supplier_profiles_select on public.supplier_profiles
  for select to authenticated using (
    private.is_member(organization_id) or (status = 'published' and private.is_buyer_user())
  );
create policy supplier_products_select on public.supplier_products
  for select to authenticated using (
    private.is_member(organization_id)
    or (status = 'active' and private.profile_is_published(supplier_profile_id) and private.is_buyer_user())
  );
create policy availability_listings_select on public.availability_listings
  for select to authenticated using (
    private.is_member(organization_id)
    or (status = 'active' and private.is_buyer_user() and exists (
      select 1 from public.supplier_products sp
      where sp.id = supplier_product_id and sp.status = 'active' and private.profile_is_published(sp.supplier_profile_id)))
  );
create policy buyer_profiles_select on public.buyer_profiles
  for select to authenticated using (private.is_member(organization_id));
create policy supplier_favorites_select on public.supplier_favorites
  for select to authenticated using (private.is_member(buyer_organization_id));
create policy purchase_requests_select on public.purchase_requests
  for select to authenticated using (
    private.is_member(buyer_organization_id)
    or (status <> 'draft' and private.request_supplier_viewer_org(id) is not null)
  );
create policy offers_select on public.offers
  for select to authenticated using (
    private.is_member(supplier_organization_id)
    or (status <> 'draft' and private.is_member(private.request_buyer_org(request_id)))
  );
create policy orders_select on public.orders
  for select to authenticated using (
    private.is_member(buyer_organization_id) or private.is_member(supplier_organization_id)
  );
create policy delivery_events_select on public.delivery_events
  for select to authenticated using (
    exists (select 1 from public.orders o where o.id = order_id
            and (private.is_member(o.buyer_organization_id) or private.is_member(o.supplier_organization_id)))
  );
create policy order_document_links_select on public.order_document_links
  for select to authenticated using (private.is_member(organization_id));

-- ---------------------------------------------------------------------------------------------
-- Proyecciones JSON (solo campos comerciales autorizados)
-- ---------------------------------------------------------------------------------------------
create or replace function private.supplier_profile_json(p_profile_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'supplier_profile_id', sp.id,
    'organization_id', sp.organization_id,
    'trade_name', sp.trade_name,
    'description', sp.description,
    'region', sp.region,
    'comuna', sp.comuna,
    'offers_pickup', sp.offers_pickup,
    'offers_delivery', sp.offers_delivery,
    'delivery_notes', sp.delivery_notes,
    'capacity_note', sp.capacity_note,
    'verification_note', sp.verification_note,
    'status', sp.status,
    'published_at', sp.published_at,
    'updated_at', sp.updated_at,
    'version', sp.version
  )
  from public.supplier_profiles sp where sp.id = p_profile_id;
$$;

create or replace function private.supplier_products_json(p_profile_id uuid, p_only_active boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'supplier_product_id', x.id,
      'product_id', x.product_id,
      'product_name', p.name,
      'variety', x.variety,
      'unit_codes', to_jsonb(x.unit_codes),
      'formats', x.formats,
      'declared_quality', x.declared_quality,
      'status', x.status,
      'updated_at', x.updated_at
    ) order by p.name, x.variety nulls first), '[]'::jsonb)
  from public.supplier_products x
  join public.products p on p.id = x.product_id
  where x.supplier_profile_id = p_profile_id and (not p_only_active or x.status = 'active');
$$;

-- Publicaciones vigentes: activas, producto activo y no vencidas (fecha local de Chile).
create or replace function private.listings_json(p_profile_id uuid, p_only_current boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'listing_id', l.id,
      'supplier_product_id', l.supplier_product_id,
      'product_id', x.product_id,
      'product_name', p.name,
      'variety', x.variety,
      'quantity', l.quantity::text,
      'unit_code', l.unit_code,
      'unit_name', u.name,
      'kind', l.kind,
      'kind_label', case when l.kind = 'expected'
                         then 'Cosecha estimada (no es stock garantizado)'
                         else 'Existencia declarada por el proveedor' end,
      'is_estimate', l.kind = 'expected',
      'available_from', l.available_from,
      'available_until', l.available_until,
      'note', l.note,
      'status', l.status,
      'updated_at', l.updated_at
    ) order by p.name, l.kind, l.available_from), '[]'::jsonb)
  from public.availability_listings l
  join public.supplier_products x on x.id = l.supplier_product_id
  join public.products p on p.id = x.product_id
  join public.units u on u.code = l.unit_code
  where x.supplier_profile_id = p_profile_id
    and (not p_only_current or (
      l.status = 'active' and x.status = 'active'
      and (l.available_until is null or l.available_until >= private.today_cl())));
$$;

create or replace function private.request_json(p_request_id uuid, p_as_buyer boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id,
    'buyer_organization_id', r.buyer_organization_id,
    'buyer_trade_name', private.org_trade_name(r.buyer_organization_id),
    'product_id', r.product_id,
    'product_name', p.name,
    'variety', r.variety,
    'quantity', r.quantity::text,
    'remaining_quantity', r.remaining_quantity::text,
    'unit_code', r.unit_code,
    'quality', r.quality,
    'destination_region', r.destination_region,
    'destination_comuna', r.destination_comuna,
    'window_start', r.window_start,
    'window_end', r.window_end,
    'expires_at', r.expires_at,
    'payment_terms', r.payment_terms,
    'logistics', r.logistics,
    'notes', r.notes,
    'audience', r.audience,
    'target_supplier_organization_id', r.target_supplier_organization_id,
    'target_supplier_trade_name', case when r.target_supplier_organization_id is not null
                                       then private.org_trade_name(r.target_supplier_organization_id) end,
    'status', private.request_effective_status(r.status, r.expires_at),
    'published_at', r.published_at,
    'created_at', r.created_at,
    'updated_at', r.updated_at
  ) || case when p_as_buyer then jsonb_build_object(
    'offers_count', (select count(*) from public.offers f where f.request_id = r.id and f.status in ('submitted', 'selected')),
    'orders_count', (select count(*) from public.orders o where o.request_id = r.id)
  ) else '{}'::jsonb end
  from public.purchase_requests r
  join public.products p on p.id = r.product_id
  where r.id = p_request_id;
$$;

create or replace function private.offer_json(p_offer_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', f.id,
    'request_id', f.request_id,
    'supplier_organization_id', f.supplier_organization_id,
    'supplier_profile_id', (select sp.id from public.supplier_profiles sp where sp.organization_id = f.supplier_organization_id),
    'supplier_trade_name', private.org_trade_name(f.supplier_organization_id),
    'quantity', f.quantity::text,
    'unit_code', f.unit_code,
    'unit_price_clp', f.unit_price_clp::text,
    'total_clp', round(f.quantity * f.unit_price_clp)::bigint,
    'includes_transport', f.includes_transport,
    'tax_treatment', f.tax_treatment,
    'delivery_date', f.delivery_date,
    'valid_until', f.valid_until,
    'quality', f.quality,
    'terms', f.terms,
    'status', private.offer_effective_status(f.status, f.valid_until),
    'submitted_at', f.submitted_at,
    'created_at', f.created_at,
    'updated_at', f.updated_at
  )
  from public.offers f where f.id = p_offer_id;
$$;

create or replace function private.order_json(p_order_id uuid, p_as_supplier boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', o.id,
    'request_id', o.request_id,
    'offer_id', o.offer_id,
    'buyer_organization_id', o.buyer_organization_id,
    'buyer_trade_name', private.org_trade_name(o.buyer_organization_id),
    'supplier_organization_id', o.supplier_organization_id,
    'supplier_trade_name', private.org_trade_name(o.supplier_organization_id),
    'product_id', o.product_id,
    'product_name', p.name,
    'quantity', o.quantity::text,
    'unit_code', o.unit_code,
    'unit_price_clp', o.unit_price_clp::text,
    'total_clp', o.total_clp,
    'terms_snapshot', o.terms_snapshot,
    'status', o.status,
    'confirm_deadline', o.confirm_deadline,
    'confirmed_at', o.confirmed_at,
    'delivered_at', o.delivered_at,
    'completed_at', o.completed_at,
    'cancelled_at', o.cancelled_at,
    'cancelled_reason', o.cancelled_reason,
    'cancelled_by', o.cancelled_by,
    'created_at', o.created_at,
    'updated_at', o.updated_at,
    'version', o.version,
    'delivery_events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'kind', e.kind, 'actor_organization_id', e.actor_organization_id,
        'actor_side', case when e.actor_organization_id = o.supplier_organization_id then 'supplier' else 'buyer' end,
        'quantity_delivered', e.quantity_delivered::text, 'quantity_accepted', e.quantity_accepted::text,
        'note', e.note, 'created_at', e.created_at) order by e.created_at, e.id)
      from public.delivery_events e where e.order_id = o.id), '[]'::jsonb)
  ) || case when p_as_supplier then jsonb_build_object(
    'reservation_status', (select r.status from public.reservations r where r.order_id = o.id order by r.created_at desc limit 1),
    'sale_document_id', (select l.document_id from public.order_document_links l
                         where l.order_id = o.id and l.organization_id = o.supplier_organization_id and l.origin = 'order_sale')
  ) else '{}'::jsonb end
  from public.orders o
  join public.products p on p.id = o.product_id
  where o.id = p_order_id;
$$;

-- ---------------------------------------------------------------------------------------------
-- Perfil comercial del proveedor (RF19)
-- ---------------------------------------------------------------------------------------------
create or replace function public.upsert_supplier_profile(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.parse_uuid(p ->> 'organization_id', 'organization_id');
  v_sp public.supplier_profiles;
  v_base int := nullif(p ->> 'base_version', '')::int;
  v_trade text := private.clean_text(p ->> 'trade_name', 120, 'trade_name');
begin
  perform private.require_role(v_org, array['owner', 'collaborator']);
  perform private.require_org_kind(v_org, 'producer');

  select * into v_sp from public.supplier_profiles where organization_id = v_org for update;
  if found then
    if v_base is not null and v_base <> v_sp.version then
      perform private.raise_error('VERSION_CONFLICT',
        'La ficha cambió desde que la abriste (versión ' || v_sp.version || '). Recarga y revisa.');
    end if;
    update public.supplier_profiles set
      trade_name = coalesce(case when p ? 'trade_name' then v_trade end, trade_name),
      description = case when p ? 'description' then private.clean_text(p ->> 'description', 2000, 'description') else description end,
      region = case when p ? 'region' then private.clean_text(p ->> 'region', 80, 'region') else region end,
      comuna = case when p ? 'comuna' then private.clean_text(p ->> 'comuna', 80, 'comuna') else comuna end,
      offers_pickup = case when p ? 'offers_pickup' then coalesce((p ->> 'offers_pickup')::boolean, false) else offers_pickup end,
      offers_delivery = case when p ? 'offers_delivery' then coalesce((p ->> 'offers_delivery')::boolean, false) else offers_delivery end,
      delivery_notes = case when p ? 'delivery_notes' then private.clean_text(p ->> 'delivery_notes', 500, 'delivery_notes') else delivery_notes end,
      capacity_note = case when p ? 'capacity_note' then private.clean_text(p ->> 'capacity_note', 500, 'capacity_note') else capacity_note end,
      updated_at = now(),
      version = version + 1
    where id = v_sp.id;
    perform private.audit(v_org, 'supplier_profiles', v_sp.id, 'update', null,
      (select jsonb_agg(k) from jsonb_object_keys(p) k where k not in ('organization_id', 'base_version')));
  else
    insert into public.supplier_profiles (organization_id, trade_name, description, region, comuna,
      offers_pickup, offers_delivery, delivery_notes, capacity_note, created_by)
    values (
      v_org,
      coalesce(v_trade, (select o.name from public.organizations o where o.id = v_org)),
      private.clean_text(p ->> 'description', 2000, 'description'),
      coalesce(private.clean_text(p ->> 'region', 80, 'region'), (select o.region from public.organizations o where o.id = v_org)),
      coalesce(private.clean_text(p ->> 'comuna', 80, 'comuna'), (select o.comuna from public.organizations o where o.id = v_org)),
      coalesce((p ->> 'offers_pickup')::boolean, false),
      coalesce((p ->> 'offers_delivery')::boolean, false),
      private.clean_text(p ->> 'delivery_notes', 500, 'delivery_notes'),
      private.clean_text(p ->> 'capacity_note', 500, 'capacity_note'),
      auth.uid())
    returning * into v_sp;
    perform private.audit(v_org, 'supplier_profiles', v_sp.id, 'create');
  end if;
  return private.supplier_profile_json(v_sp.id)
    || jsonb_build_object('products', private.supplier_products_json(v_sp.id, false),
                          'availability', private.listings_json(v_sp.id, false));
end;
$$;

create or replace function public.publish_supplier_profile(p_organization_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sp public.supplier_profiles;
begin
  perform private.require_role(p_organization_id, array['owner', 'collaborator']);
  select * into v_sp from public.supplier_profiles where organization_id = p_organization_id for update;
  if not found then
    perform private.raise_error('NOT_FOUND', 'Primero crea la ficha comercial.');
  end if;
  if v_sp.region is null or v_sp.comuna is null or btrim(v_sp.trade_name) = '' then
    perform private.raise_error('PROFILE_INCOMPLETE', 'Completa nombre comercial, región y comuna antes de publicar.');
  end if;
  if v_sp.status <> 'published' then
    update public.supplier_profiles
      set status = 'published', published_at = now(), withdrawn_at = null, updated_at = now(), version = version + 1
      where id = v_sp.id;
    perform private.audit(p_organization_id, 'supplier_profiles', v_sp.id, 'publish');
  end if;
  return private.supplier_profile_json(v_sp.id);
end;
$$;

create or replace function public.withdraw_supplier_profile(p_organization_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sp public.supplier_profiles;
begin
  perform private.require_role(p_organization_id, array['owner', 'collaborator']);
  select * into v_sp from public.supplier_profiles where organization_id = p_organization_id for update;
  if not found then
    perform private.raise_error('NOT_FOUND', 'No existe una ficha comercial.');
  end if;
  if v_sp.status <> 'withdrawn' then
    update public.supplier_profiles
      set status = 'withdrawn', withdrawn_at = now(), updated_at = now(), version = version + 1
      where id = v_sp.id;
    perform private.audit(p_organization_id, 'supplier_profiles', v_sp.id, 'withdraw');
  end if;
  return private.supplier_profile_json(v_sp.id);
end;
$$;

create or replace function public.upsert_supplier_product(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.parse_uuid(p ->> 'organization_id', 'organization_id');
  v_id uuid := private.parse_uuid(p ->> 'id', 'id', false);
  v_product uuid := private.parse_uuid(p ->> 'product_id', 'product_id');
  v_profile uuid;
  v_units text[];
  v_existing public.supplier_products;
  v_status text := coalesce(p ->> 'status', 'active');
begin
  perform private.require_role(v_org, array['owner', 'collaborator']);
  select sp.id into v_profile from public.supplier_profiles sp where sp.organization_id = v_org;
  if v_profile is null then
    perform private.raise_error('NOT_FOUND', 'Primero crea la ficha comercial.');
  end if;
  perform private.require_product(v_product);
  if jsonb_typeof(p -> 'unit_codes') <> 'array' then
    perform private.raise_error('VALIDATION_ERROR', 'Indica al menos una unidad de venta (unit_codes).');
  end if;
  select array_agg(distinct x) into v_units from jsonb_array_elements_text(p -> 'unit_codes') x;
  if v_units is null or cardinality(v_units) = 0 then
    perform private.raise_error('VALIDATION_ERROR', 'Indica al menos una unidad de venta (unit_codes).');
  end if;
  if exists (select 1 from unnest(v_units) u where not exists (select 1 from public.units x where x.code = u)) then
    perform private.raise_error('UNKNOWN_UNIT', 'Hay unidades desconocidas en unit_codes.');
  end if;
  if v_status not in ('active', 'inactive') then
    perform private.raise_error('VALIDATION_ERROR', 'Estado inválido.');
  end if;

  if v_id is not null then
    select * into v_existing from public.supplier_products where id = v_id for update;
    if found and v_existing.organization_id <> v_org then
      perform private.raise_error('NOT_FOUND', 'Producto comercial no encontrado.');
    end if;
  end if;
  if v_existing.id is not null then
    update public.supplier_products set
      product_id = v_product,
      variety = private.clean_text(p ->> 'variety', 80, 'variety'),
      unit_codes = v_units,
      formats = private.clean_text(p ->> 'formats', 300, 'formats'),
      declared_quality = private.clean_text(p ->> 'declared_quality', 120, 'declared_quality'),
      status = v_status,
      updated_at = now()
    where id = v_id;
  else
    insert into public.supplier_products (id, organization_id, supplier_profile_id, product_id, variety, unit_codes,
      formats, declared_quality, status)
    values (coalesce(v_id, gen_random_uuid()), v_org, v_profile, v_product,
      private.clean_text(p ->> 'variety', 80, 'variety'), v_units,
      private.clean_text(p ->> 'formats', 300, 'formats'),
      private.clean_text(p ->> 'declared_quality', 120, 'declared_quality'), v_status)
    returning id into v_id;
  end if;
  update public.supplier_profiles set updated_at = now() where id = v_profile;
  return (select e from jsonb_array_elements(private.supplier_products_json(v_profile, false)) e
          where e ->> 'supplier_product_id' = v_id::text);
end;
$$;

create or replace function public.upsert_availability_listing(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.parse_uuid(p ->> 'organization_id', 'organization_id');
  v_id uuid := private.parse_uuid(p ->> 'id', 'id', false);
  v_sprod public.supplier_products;
  v_existing public.availability_listings;
  v_qty numeric;
  v_unit text := p ->> 'unit_code';
  v_kind text := p ->> 'kind';
  v_from date := coalesce(private.parse_date(p ->> 'available_from', 'available_from', false), private.today_cl());
  v_until date := private.parse_date(p ->> 'available_until', 'available_until', false);
begin
  perform private.require_role(v_org, array['owner', 'collaborator']);
  select * into v_sprod from public.supplier_products
    where id = private.parse_uuid(p ->> 'supplier_product_id', 'supplier_product_id') and organization_id = v_org;
  if not found then
    perform private.raise_error('NOT_FOUND', 'Producto comercial no encontrado.');
  end if;
  if v_sprod.status <> 'active' then
    perform private.raise_error('VALIDATION_ERROR', 'El producto comercial está inactivo.');
  end if;
  if v_kind not in ('in_stock', 'expected') then
    perform private.raise_error('VALIDATION_ERROR', 'El tipo debe ser in_stock (existencia) o expected (cosecha estimada).');
  end if;
  if not (v_unit = any (v_sprod.unit_codes)) then
    perform private.raise_error('UNIT_MISMATCH', 'La unidad no está entre las unidades de venta de este producto.');
  end if;
  v_qty := private.check_quantity(private.parse_decimal(p -> 'quantity', 'quantity'), v_unit);
  if v_until is not null and v_until < v_from then
    perform private.raise_error('VALIDATION_ERROR', 'La vigencia termina antes de comenzar.');
  end if;

  if v_id is not null then
    select * into v_existing from public.availability_listings where id = v_id for update;
    if found and v_existing.organization_id <> v_org then
      perform private.raise_error('NOT_FOUND', 'Publicación no encontrada.');
    end if;
  end if;
  if v_existing.id is not null then
    update public.availability_listings set
      supplier_product_id = v_sprod.id, quantity = v_qty, unit_code = v_unit, kind = v_kind,
      available_from = v_from, available_until = v_until,
      note = private.clean_text(p ->> 'note', 300, 'note'), status = 'active', updated_at = now()
    where id = v_id;
  else
    insert into public.availability_listings (id, organization_id, supplier_product_id, quantity, unit_code, kind,
      available_from, available_until, note)
    values (coalesce(v_id, gen_random_uuid()), v_org, v_sprod.id, v_qty, v_unit, v_kind, v_from, v_until,
      private.clean_text(p ->> 'note', 300, 'note'))
    returning id into v_id;
  end if;
  update public.supplier_profiles set updated_at = now() where id = v_sprod.supplier_profile_id;
  return (select e from jsonb_array_elements(private.listings_json(v_sprod.supplier_profile_id, false)) e
          where e ->> 'listing_id' = v_id::text);
end;
$$;

create or replace function public.close_availability_listing(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_l public.availability_listings;
begin
  select * into v_l from public.availability_listings where id = p_id for update;
  if not found or not private.is_member(v_l.organization_id) then
    perform private.raise_error('NOT_FOUND', 'Publicación no encontrada.');
  end if;
  perform private.require_role(v_l.organization_id, array['owner', 'collaborator']);
  update public.availability_listings set status = 'closed', updated_at = now() where id = p_id;
  return jsonb_build_object('listing_id', p_id, 'status', 'closed');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Cuenta empresarial (RF24)
-- ---------------------------------------------------------------------------------------------
create or replace function public.upsert_buyer_profile(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.parse_uuid(p ->> 'organization_id', 'organization_id');
  v_trade text := private.clean_text(p ->> 'trade_name', 120, 'trade_name');
  v_row public.buyer_profiles;
begin
  perform private.require_role(v_org, array['buyer_admin']);
  perform private.require_org_kind(v_org, 'buyer');
  insert into public.buyer_profiles as b (organization_id, trade_name, business_type, region, comuna, contact_person, delivery_preferences)
  values (v_org,
    coalesce(v_trade, (select o.name from public.organizations o where o.id = v_org)),
    private.clean_text(p ->> 'business_type', 80, 'business_type'),
    private.clean_text(p ->> 'region', 80, 'region'),
    private.clean_text(p ->> 'comuna', 80, 'comuna'),
    private.clean_text(p ->> 'contact_person', 120, 'contact_person'),
    private.clean_text(p ->> 'delivery_preferences', 500, 'delivery_preferences'))
  on conflict (organization_id) do update set
    trade_name = coalesce(v_trade, b.trade_name),
    business_type = case when p ? 'business_type' then excluded.business_type else b.business_type end,
    region = case when p ? 'region' then excluded.region else b.region end,
    comuna = case when p ? 'comuna' then excluded.comuna else b.comuna end,
    contact_person = case when p ? 'contact_person' then excluded.contact_person else b.contact_person end,
    delivery_preferences = case when p ? 'delivery_preferences' then excluded.delivery_preferences else b.delivery_preferences end,
    updated_at = now()
  returning * into v_row;
  return to_jsonb(v_row);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Directorio (RF20/RF21): solo perfiles publicados y proyección comercial.
-- ---------------------------------------------------------------------------------------------
create or replace function public.search_suppliers(p_filters jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  f jsonb := coalesce(p_filters, '{}'::jsonb);
  v_uid uuid := auth.uid();
  v_product uuid := private.parse_uuid(f ->> 'product_id', 'product_id', false);
  v_region text := nullif(btrim(f ->> 'region'), '');
  v_comuna text := nullif(btrim(f ->> 'comuna'), '');
  v_from date := private.parse_date(f ->> 'available_from', 'available_from', false);
  v_to date := private.parse_date(f ->> 'available_to', 'available_to', false);
  v_unit text := nullif(f ->> 'unit_code', '');
  v_min numeric;
  v_logistics text := nullif(f ->> 'logistics', '');
  v_q text := nullif(btrim(f ->> 'q'), '');
  v_only boolean := coalesce((f ->> 'only_available')::boolean, false);
  v_limit int := coalesce(nullif(f ->> 'limit', '')::int, 20);
  v_offset int := greatest(coalesce(nullif(f ->> 'offset', '')::int, 0), 0);
  v_listing_filter boolean;
  v_today date := private.today_cl();
  v_items jsonb;
  v_count int;
begin
  if v_uid is null then
    perform private.raise_error('UNAUTHENTICATED', 'Debes iniciar sesión.', '42501');
  end if;
  if not private.is_buyer_user() then
    perform private.raise_error('FORBIDDEN', 'El directorio es solo para empresas compradoras.', '42501');
  end if;
  if v_limit < 1 or v_limit > 50 then
    perform private.raise_error('INVALID_FILTER', 'El límite debe estar entre 1 y 50.');
  end if;
  if f ? 'min_quantity' and nullif(f ->> 'min_quantity', '') is not null then
    if v_unit is null then
      perform private.raise_error('INVALID_FILTER', 'Para filtrar por cantidad mínima indica la unidad; no se comparan unidades distintas.');
    end if;
    v_min := private.parse_decimal(f -> 'min_quantity', 'min_quantity');
  end if;
  if v_unit is not null and not exists (select 1 from public.units where code = v_unit) then
    perform private.raise_error('UNKNOWN_UNIT', 'Unidad desconocida.');
  end if;
  if v_logistics is not null and v_logistics not in ('pickup', 'delivery') then
    perform private.raise_error('INVALID_FILTER', 'logistics debe ser pickup o delivery.');
  end if;
  v_listing_filter := v_only or v_from is not null or v_to is not null or v_unit is not null or v_min is not null;

  with matching_listing as (
    select l.organization_id, l.id, l.kind
    from public.availability_listings l
    join public.supplier_products x on x.id = l.supplier_product_id
    where l.status = 'active' and x.status = 'active'
      and (l.available_until is null or l.available_until >= v_today)
      and (v_product is null or x.product_id = v_product)
      and (v_unit is null or l.unit_code = v_unit)
      and (v_min is null or l.quantity >= v_min)
      and (v_to is null or l.available_from <= v_to)
      and (v_from is null or coalesce(l.available_until, 'infinity'::date) >= v_from)
  ),
  candidates as (
    select sp.id, sp.organization_id, sp.published_at, sp.trade_name,
           exists (select 1 from matching_listing ml where ml.organization_id = sp.organization_id) as has_match,
           exists (select 1 from matching_listing ml where ml.organization_id = sp.organization_id and ml.kind = 'in_stock') as has_in_stock
    from public.supplier_profiles sp
    where sp.status = 'published'
      and (v_region is null or sp.region = v_region)
      and (v_comuna is null or sp.comuna = v_comuna)
      and (v_logistics is null or (v_logistics = 'pickup' and sp.offers_pickup) or (v_logistics = 'delivery' and sp.offers_delivery))
      and (v_product is null or exists (
            select 1 from public.supplier_products x
            where x.supplier_profile_id = sp.id and x.status = 'active' and x.product_id = v_product))
      and (v_q is null or sp.trade_name ilike '%' || v_q || '%' or exists (
            select 1 from public.supplier_products x join public.products pr on pr.id = x.product_id
            where x.supplier_profile_id = sp.id and x.status = 'active'
              and (pr.name ilike '%' || v_q || '%' or x.variety ilike '%' || v_q || '%'
                   or exists (select 1 from unnest(pr.synonyms) s where s ilike '%' || v_q || '%'))))
  ),
  filtered as (
    select c.* from candidates c where (not v_listing_filter or c.has_match)
  ),
  page_raw as (
    select f2.*
    from filtered f2
    order by f2.has_match desc, f2.published_at desc nulls last, f2.trade_name, f2.id
    offset v_offset limit v_limit + 1
  ),
  page as (
    select pr.*, row_number() over (order by pr.has_match desc, pr.published_at desc nulls last, pr.trade_name, pr.id) as rn
    from page_raw pr
  )
  select
    coalesce(jsonb_agg(
      private.supplier_profile_json(pg.id) || jsonb_build_object(
        'products', private.supplier_products_json(pg.id, true),
        'availability', private.listings_json(pg.id, true),
        'has_availability', pg.has_match,
        'has_in_stock', pg.has_in_stock,
        'is_favorite', exists (
          select 1 from public.supplier_favorites fv
          where fv.supplier_profile_id = pg.id and private.is_member(fv.buyer_organization_id))
      ) order by pg.rn) filter (where pg.rn <= v_limit), '[]'::jsonb),
    count(*)
  into v_items, v_count
  from page pg;

  return jsonb_build_object(
    'items', v_items,
    'next_offset', case when v_count > v_limit then v_offset + v_limit end
  );
end;
$$;

create or replace function public.get_supplier(p_supplier_profile_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sp public.supplier_profiles;
  v_own boolean;
begin
  if auth.uid() is null then
    perform private.raise_error('UNAUTHENTICATED', 'Debes iniciar sesión.', '42501');
  end if;
  select * into v_sp from public.supplier_profiles where id = p_supplier_profile_id;
  v_own := found and private.is_member(v_sp.organization_id);
  if not found or (not v_own and (v_sp.status <> 'published' or not private.is_buyer_user())) then
    perform private.raise_error('NOT_FOUND', 'Proveedor no disponible.');
  end if;
  return private.supplier_profile_json(v_sp.id) || jsonb_build_object(
    'products', private.supplier_products_json(v_sp.id, true),
    'availability', private.listings_json(v_sp.id, true),
    'has_availability', jsonb_array_length(private.listings_json(v_sp.id, true)) > 0,
    'has_in_stock', exists (select 1 from jsonb_array_elements(private.listings_json(v_sp.id, true)) e
                            where e ->> 'kind' = 'in_stock'),
    'is_favorite', exists (select 1 from public.supplier_favorites fv
                           where fv.supplier_profile_id = v_sp.id and private.is_member(fv.buyer_organization_id))
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Favoritos (RF22, CA33, CA34)
-- ---------------------------------------------------------------------------------------------
create or replace function public.set_supplier_favorite(
  p_buyer_organization_id uuid, p_supplier_profile_id uuid, p_favorite boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_role(p_buyer_organization_id, array['buyer_admin', 'buyer_member']);
  perform private.require_org_kind(p_buyer_organization_id, 'buyer');
  if coalesce(p_favorite, true) then
    if not private.profile_is_published(p_supplier_profile_id) then
      perform private.raise_error('NOT_FOUND', 'Proveedor no disponible.');
    end if;
    insert into public.supplier_favorites (buyer_organization_id, supplier_profile_id, created_by)
    values (p_buyer_organization_id, p_supplier_profile_id, auth.uid())
    on conflict (buyer_organization_id, supplier_profile_id) do nothing;
  else
    delete from public.supplier_favorites
    where buyer_organization_id = p_buyer_organization_id and supplier_profile_id = p_supplier_profile_id;
  end if;
  return jsonb_build_object('supplier_profile_id', p_supplier_profile_id, 'favorite', coalesce(p_favorite, true));
end;
$$;

create or replace function public.list_supplier_favorites(p_buyer_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_items jsonb;
begin
  perform private.require_role(p_buyer_organization_id, array['buyer_admin', 'buyer_member']);
  select coalesce(jsonb_agg(
    case when sp.status = 'published' then
      private.supplier_profile_json(sp.id) || jsonb_build_object(
        'available', true,
        'has_availability', jsonb_array_length(private.listings_json(sp.id, true)) > 0,
        'favorited_at', fv.created_at)
    else jsonb_build_object(
        'supplier_profile_id', sp.id,
        'available', false,
        'message', 'Este proveedor ya no está disponible en el directorio.',
        'favorited_at', fv.created_at)
    end order by fv.created_at desc), '[]'::jsonb)
  into v_items
  from public.supplier_favorites fv
  join public.supplier_profiles sp on sp.id = fv.supplier_profile_id
  where fv.buyer_organization_id = p_buyer_organization_id;
  return jsonb_build_object('items', v_items);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Solicitudes de compra (RF10, RF23)
-- ---------------------------------------------------------------------------------------------
create or replace function public.create_purchase_request(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_buyer uuid := private.parse_uuid(p ->> 'buyer_organization_id', 'buyer_organization_id');
  v_id uuid := coalesce(private.parse_uuid(p ->> 'id', 'id', false), gen_random_uuid());
  v_product uuid := private.parse_uuid(p ->> 'product_id', 'product_id');
  v_unit text := p ->> 'unit_code';
  v_qty numeric;
  v_audience text := coalesce(nullif(p ->> 'audience', ''), 'open');
  v_target uuid := private.parse_uuid(p ->> 'target_supplier_organization_id', 'target_supplier_organization_id', false);
  v_target_profile uuid := private.parse_uuid(coalesce(p ->> 'target_supplier_profile_id', p ->> 'target_supplier_id'),
                                              'target_supplier_profile_id', false);
  v_expires timestamptz;
  v_wstart date := private.parse_date(p ->> 'window_start', 'window_start', false);
  v_wend date := private.parse_date(p ->> 'window_end', 'window_end', false);
  v_logistics text := coalesce(nullif(p ->> 'logistics', ''), 'either');
  v_status text := coalesce(nullif(p ->> 'status', ''), 'published');
  v_existing public.purchase_requests;
begin
  perform private.require_role(v_buyer, array['buyer_admin', 'buyer_member']);
  perform private.require_org_kind(v_buyer, 'buyer');

  select * into v_existing from public.purchase_requests where id = v_id;
  if found then
    if v_existing.buyer_organization_id <> v_buyer then
      perform private.raise_error('ENTITY_ID_CONFLICT', 'El identificador ya está en uso.');
    end if;
    return private.request_json(v_id, true) || jsonb_build_object('duplicate', true);
  end if;

  perform private.require_product(v_product);
  v_qty := private.check_quantity(private.parse_decimal(p -> 'quantity', 'quantity'), v_unit);
  if v_audience not in ('open', 'direct') then
    perform private.raise_error('INVALID_AUDIENCE', 'La audiencia debe ser open o direct.');
  end if;
  if v_target is null and v_target_profile is not null then
    select sp.organization_id into v_target from public.supplier_profiles sp where sp.id = v_target_profile;
    if v_target is null then
      perform private.raise_error('SUPPLIER_NOT_AVAILABLE', 'El proveedor objetivo no está disponible.');
    end if;
  end if;
  if v_audience = 'direct' then
    if v_target is null then
      perform private.raise_error('INVALID_AUDIENCE', 'Una cotización dirigida requiere proveedor objetivo.');
    end if;
    if not exists (select 1 from public.supplier_profiles sp where sp.organization_id = v_target and sp.status = 'published') then
      perform private.raise_error('SUPPLIER_NOT_AVAILABLE', 'El proveedor objetivo no tiene una ficha publicada.');
    end if;
  elsif v_target is not null then
    perform private.raise_error('INVALID_AUDIENCE', 'Una solicitud abierta no lleva proveedor objetivo.');
  end if;
  begin
    v_expires := (p ->> 'expires_at')::timestamptz;
  exception when others then
    perform private.raise_error('VALIDATION_ERROR', 'expires_at debe ser una fecha-hora ISO 8601.');
  end;
  if v_expires is null then
    perform private.raise_error('VALIDATION_ERROR', 'Indica el vencimiento de la solicitud (expires_at).');
  end if;
  if v_expires <= now() then
    perform private.raise_error('VALIDATION_ERROR', 'El vencimiento debe ser futuro.');
  end if;
  if v_expires > now() + interval '90 days' then
    perform private.raise_error('VALIDATION_ERROR', 'El vencimiento no puede superar 90 días.');
  end if;
  if v_wend is not null and v_wstart is not null and v_wend < v_wstart then
    perform private.raise_error('VALIDATION_ERROR', 'La ventana de entrega termina antes de comenzar.');
  end if;
  if v_logistics not in ('pickup', 'delivery', 'either') then
    perform private.raise_error('VALIDATION_ERROR', 'logistics debe ser pickup, delivery o either.');
  end if;
  if v_status not in ('draft', 'published') then
    perform private.raise_error('VALIDATION_ERROR', 'El estado inicial debe ser draft o published.');
  end if;

  insert into public.purchase_requests (id, buyer_organization_id, product_id, variety, quantity, remaining_quantity,
    unit_code, quality, destination_region, destination_comuna, window_start, window_end, expires_at, payment_terms,
    logistics, notes, audience, target_supplier_organization_id, status, published_at, created_by)
  values (v_id, v_buyer, v_product, private.clean_text(p ->> 'variety', 80, 'variety'), v_qty, v_qty,
    v_unit, private.clean_text(p ->> 'quality', 120, 'quality'),
    private.clean_text(p ->> 'destination_region', 80, 'destination_region'),
    private.clean_text(p ->> 'destination_comuna', 80, 'destination_comuna'),
    v_wstart, v_wend, v_expires, private.clean_text(p ->> 'payment_terms', 300, 'payment_terms'),
    v_logistics, private.clean_text(p ->> 'notes', 1000, 'notes'), v_audience, v_target, v_status,
    case when v_status = 'published' then now() end, auth.uid());
  perform private.audit(v_buyer, 'purchase_requests', v_id, 'create');
  return private.request_json(v_id, true);
end;
$$;

create or replace function public.publish_purchase_request(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.purchase_requests;
begin
  select * into v_r from public.purchase_requests where id = p_id for update;
  if not found or not private.is_member(v_r.buyer_organization_id) then
    perform private.raise_error('NOT_FOUND', 'Solicitud no encontrada.');
  end if;
  perform private.require_role(v_r.buyer_organization_id, array['buyer_admin', 'buyer_member']);
  if v_r.status = 'published' then
    return private.request_json(p_id, true);
  end if;
  if v_r.status <> 'draft' then
    perform private.raise_error('INVALID_STATE', 'Solo un borrador puede enviarse.');
  end if;
  if v_r.expires_at <= now() then
    perform private.raise_error('REQUEST_EXPIRED', 'El borrador ya venció; ajusta el vencimiento.');
  end if;
  if v_r.audience = 'direct' and not exists (
      select 1 from public.supplier_profiles sp
      where sp.organization_id = v_r.target_supplier_organization_id and sp.status = 'published') then
    perform private.raise_error('SUPPLIER_NOT_AVAILABLE', 'El proveedor objetivo no tiene una ficha publicada.');
  end if;
  update public.purchase_requests set status = 'published', published_at = now(), updated_at = now() where id = p_id;
  return private.request_json(p_id, true);
end;
$$;

create or replace function public.cancel_purchase_request(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.purchase_requests;
begin
  select * into v_r from public.purchase_requests where id = p_id for update;
  if not found or not private.is_member(v_r.buyer_organization_id) then
    perform private.raise_error('NOT_FOUND', 'Solicitud no encontrada.');
  end if;
  perform private.require_role(v_r.buyer_organization_id, array['buyer_admin', 'buyer_member']);
  if v_r.status = 'cancelled' then
    return private.request_json(p_id, true);
  end if;
  if v_r.status not in ('draft', 'published') then
    perform private.raise_error('INVALID_STATE', 'La solicitud ya no se puede cancelar.');
  end if;
  update public.purchase_requests set status = 'cancelled', updated_at = now() where id = p_id;
  update public.offers set status = 'rejected', updated_at = now() where request_id = p_id and status in ('draft', 'submitted');
  perform private.audit(v_r.buyer_organization_id, 'purchase_requests', p_id, 'cancel');
  return private.request_json(p_id, true);
end;
$$;

create or replace function public.get_purchase_request(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_buyer uuid := private.request_buyer_org(p_id);
  v_viewer uuid;
begin
  if auth.uid() is null then
    perform private.raise_error('UNAUTHENTICATED', 'Debes iniciar sesión.', '42501');
  end if;
  if v_buyer is not null and private.is_member(v_buyer) then
    return private.request_json(p_id, true) || jsonb_build_object('viewer', 'buyer');
  end if;
  v_viewer := private.request_supplier_viewer_org(p_id);
  if v_viewer is null then
    perform private.raise_error('NOT_FOUND', 'Solicitud no encontrada.');
  end if;
  return private.request_json(p_id, false) || jsonb_build_object(
    'viewer', 'supplier',
    'viewer_organization_id', v_viewer,
    'my_offer', (select private.offer_json(f.id) from public.offers f
                 where f.request_id = p_id and f.supplier_organization_id = v_viewer
                 order by f.created_at desc limit 1));
end;
$$;

create or replace function public.list_requests_for_supplier(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_items jsonb;
begin
  perform private.require_role(p_organization_id, array['owner', 'collaborator', 'advisor']);
  perform private.require_org_kind(p_organization_id, 'producer');
  select coalesce(jsonb_agg(private.request_json(r.id, false) || jsonb_build_object(
      'is_direct_to_me', r.audience = 'direct',
      'my_offer', (select private.offer_json(f.id) from public.offers f
                   where f.request_id = r.id and f.supplier_organization_id = p_organization_id
                   order by f.created_at desc limit 1)
    ) order by r.expires_at), '[]'::jsonb)
  into v_items
  from public.purchase_requests r
  where r.status = 'published'
    and r.expires_at > now()
    and (r.audience = 'open' or r.target_supplier_organization_id = p_organization_id);
  return jsonb_build_object('items', v_items);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Ofertas (RF11)
-- ---------------------------------------------------------------------------------------------
create or replace function public.submit_offer(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_supplier uuid := private.parse_uuid(p ->> 'supplier_organization_id', 'supplier_organization_id');
  v_id uuid := private.parse_uuid(p ->> 'id', 'id');
  v_req uuid := private.parse_uuid(p ->> 'request_id', 'request_id');
  v_r public.purchase_requests;
  v_existing public.offers;
  v_unit text;
  v_qty numeric;
  v_price numeric;
  v_tax text := coalesce(nullif(p ->> 'tax_treatment', ''), 'not_specified');
  v_status text := coalesce(nullif(p ->> 'status', ''), 'submitted');
  v_valid timestamptz;
begin
  perform private.require_role(v_supplier, array['owner', 'collaborator']);
  perform private.require_org_kind(v_supplier, 'producer');

  select * into v_existing from public.offers where id = v_id;
  if found then
    if v_existing.supplier_organization_id <> v_supplier then
      perform private.raise_error('ENTITY_ID_CONFLICT', 'El identificador ya está en uso.');
    end if;
    if v_existing.status <> 'draft' then
      return private.offer_json(v_id) || jsonb_build_object('duplicate', true);
    end if;
  end if;

  select * into v_r from public.purchase_requests where id = v_req for share;
  if not found
     or v_r.status = 'draft'
     or (v_r.audience = 'direct' and v_r.target_supplier_organization_id <> v_supplier) then
    perform private.raise_error('NOT_FOUND', 'Solicitud no encontrada.');
  end if;
  if v_r.status = 'published' and v_r.expires_at <= now() or v_r.status = 'expired' then
    perform private.raise_error('REQUEST_EXPIRED',
      'La solicitud venció el ' || to_char(v_r.expires_at at time zone 'America/Santiago', 'DD-MM-YYYY HH24:MI')
      || '; la oferta no se envió. Conserva tu borrador.');
  end if;
  if v_r.status <> 'published' and v_status = 'submitted' then
    perform private.raise_error('REQUEST_NOT_OPEN', 'La solicitud ya no recibe ofertas.');
  end if;
  v_unit := coalesce(nullif(p ->> 'unit_code', ''), v_r.unit_code);
  if v_unit <> v_r.unit_code then
    perform private.raise_error('UNIT_MISMATCH',
      'La solicitud está expresada en ' || v_r.unit_code || '; no se convierte automáticamente a ' || v_unit || '.');
  end if;
  v_qty := private.check_quantity(private.parse_decimal(p -> 'quantity', 'quantity'), v_unit);
  if v_qty > v_r.remaining_quantity then
    perform private.raise_error('REQUEST_QUANTITY_EXCEEDED',
      'La cantidad ofrecida supera el saldo de la solicitud (' || v_r.remaining_quantity::text || ' ' || v_unit || ').');
  end if;
  v_price := private.parse_decimal(p -> 'unit_price_clp', 'unit_price_clp');
  if v_price <= 0 then
    perform private.raise_error('VALIDATION_ERROR', 'El precio unitario debe ser mayor que cero.');
  end if;
  if v_tax not in ('included', 'excluded', 'not_specified') then
    perform private.raise_error('VALIDATION_ERROR', 'tax_treatment debe ser included, excluded o not_specified.');
  end if;
  if v_status not in ('draft', 'submitted') then
    perform private.raise_error('VALIDATION_ERROR', 'El estado debe ser draft o submitted.');
  end if;
  begin
    v_valid := nullif(p ->> 'valid_until', '')::timestamptz;
  exception when others then
    perform private.raise_error('VALIDATION_ERROR', 'valid_until debe ser una fecha-hora ISO 8601.');
  end;
  if v_valid is not null and v_valid <= now() and v_status = 'submitted' then
    perform private.raise_error('VALIDATION_ERROR', 'La vigencia de la oferta debe ser futura.');
  end if;
  if exists (select 1 from public.offers f where f.request_id = v_req and f.supplier_organization_id = v_supplier
             and f.id <> v_id and f.status in ('draft', 'submitted', 'selected')) then
    perform private.raise_error('OFFER_ALREADY_EXISTS', 'Ya tienes una oferta activa para esta solicitud.');
  end if;

  if v_existing.id is not null then
    update public.offers set
      quantity = v_qty, unit_code = v_unit, unit_price_clp = v_price,
      includes_transport = coalesce((p ->> 'includes_transport')::boolean, false),
      tax_treatment = v_tax,
      delivery_date = private.parse_date(p ->> 'delivery_date', 'delivery_date', false),
      valid_until = v_valid,
      quality = private.clean_text(p ->> 'quality', 120, 'quality'),
      terms = private.clean_text(p ->> 'terms', 1000, 'terms'),
      status = v_status,
      submitted_at = case when v_status = 'submitted' then now() end,
      updated_at = now()
    where id = v_id;
  else
    insert into public.offers (id, request_id, supplier_organization_id, quantity, unit_code, unit_price_clp,
      includes_transport, tax_treatment, delivery_date, valid_until, quality, terms, status, submitted_at, created_by)
    values (v_id, v_req, v_supplier, v_qty, v_unit, v_price,
      coalesce((p ->> 'includes_transport')::boolean, false), v_tax,
      private.parse_date(p ->> 'delivery_date', 'delivery_date', false), v_valid,
      private.clean_text(p ->> 'quality', 120, 'quality'), private.clean_text(p ->> 'terms', 1000, 'terms'),
      v_status, case when v_status = 'submitted' then now() end, auth.uid());
  end if;
  return private.offer_json(v_id);
end;
$$;

create or replace function public.withdraw_offer(p_offer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_o public.offers;
begin
  select * into v_o from public.offers where id = p_offer_id for update;
  if not found or not private.is_member(v_o.supplier_organization_id) then
    perform private.raise_error('NOT_FOUND', 'Oferta no encontrada.');
  end if;
  perform private.require_role(v_o.supplier_organization_id, array['owner', 'collaborator']);
  if v_o.status = 'withdrawn' then
    return private.offer_json(p_offer_id);
  end if;
  if v_o.status not in ('draft', 'submitted') then
    perform private.raise_error('INVALID_STATE', 'La oferta ya no se puede retirar.');
  end if;
  update public.offers set status = 'withdrawn', updated_at = now() where id = p_offer_id;
  return private.offer_json(p_offer_id);
end;
$$;

-- Comprador titular ve todas las ofertas enviadas; el proveedor solo la suya (CA12).
create or replace function public.list_offers_for_request(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_buyer uuid := private.request_buyer_org(p_request_id);
  v_items jsonb;
begin
  if auth.uid() is null then
    perform private.raise_error('UNAUTHENTICATED', 'Debes iniciar sesión.', '42501');
  end if;
  if v_buyer is not null and private.is_member(v_buyer) then
    select coalesce(jsonb_agg(private.offer_json(f.id) order by f.unit_price_clp, f.created_at), '[]'::jsonb)
      into v_items
    from public.offers f where f.request_id = p_request_id and f.status <> 'draft';
    return jsonb_build_object('viewer', 'buyer', 'request', private.request_json(p_request_id, true), 'items', v_items,
      'comparison_note', 'Compara solo ofertas con la misma unidad, transporte y tratamiento de impuestos.');
  end if;
  if private.request_supplier_viewer_org(p_request_id) is null then
    perform private.raise_error('NOT_FOUND', 'Solicitud no encontrada.');
  end if;
  select coalesce(jsonb_agg(private.offer_json(f.id) order by f.created_at), '[]'::jsonb)
    into v_items
  from public.offers f
  where f.request_id = p_request_id and private.is_member(f.supplier_organization_id);
  return jsonb_build_object('viewer', 'supplier', 'items', v_items);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Pedidos (RF12)
-- ---------------------------------------------------------------------------------------------
create or replace function public.select_offer(p_offer_id uuid, p_confirm_hours int default 48)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_o public.offers;
  v_r public.purchase_requests;
  v_order uuid;
  v_hours int := coalesce(p_confirm_hours, 48);
begin
  if auth.uid() is null then
    perform private.raise_error('UNAUTHENTICATED', 'Debes iniciar sesión.', '42501');
  end if;
  select * into v_o from public.offers where id = p_offer_id for update;
  if not found then
    perform private.raise_error('NOT_FOUND', 'Oferta no encontrada.');
  end if;
  select * into v_r from public.purchase_requests where id = v_o.request_id for update;
  if not private.is_member(v_r.buyer_organization_id) or v_o.status = 'draft' then
    perform private.raise_error('NOT_FOUND', 'Oferta no encontrada.');
  end if;
  perform private.require_role(v_r.buyer_organization_id, array['buyer_admin', 'buyer_member']);

  select o.id into v_order from public.orders o where o.offer_id = p_offer_id;
  if v_order is not null then
    return private.order_json(v_order, false) || jsonb_build_object('duplicate', true);
  end if;
  if v_o.status <> 'submitted' then
    perform private.raise_error('OFFER_NOT_AVAILABLE', 'La oferta ya no está disponible para selección.');
  end if;
  if v_o.valid_until is not null and v_o.valid_until <= now() then
    perform private.raise_error('OFFER_EXPIRED', 'La vigencia de la oferta terminó.');
  end if;
  if v_r.status = 'published' and v_r.expires_at <= now() then
    perform private.raise_error('REQUEST_EXPIRED', 'La solicitud ya venció.');
  end if;
  if v_r.status <> 'published' then
    perform private.raise_error('REQUEST_NOT_OPEN', 'La solicitud ya no admite selección.');
  end if;
  if v_o.quantity > v_r.remaining_quantity then
    perform private.raise_error('REQUEST_QUANTITY_EXCEEDED', 'La oferta supera el saldo pendiente de la solicitud.');
  end if;
  if v_hours < 1 or v_hours > 168 then
    perform private.raise_error('VALIDATION_ERROR', 'El plazo de confirmación debe estar entre 1 y 168 horas.');
  end if;

  insert into public.orders (request_id, offer_id, buyer_organization_id, supplier_organization_id, product_id,
    quantity, unit_code, unit_price_clp, total_clp, terms_snapshot, confirm_deadline, created_by)
  values (v_r.id, v_o.id, v_r.buyer_organization_id, v_o.supplier_organization_id, v_r.product_id,
    v_o.quantity, v_o.unit_code, v_o.unit_price_clp, round(v_o.quantity * v_o.unit_price_clp)::bigint,
    jsonb_build_object(
      'captured_at', now(),
      'product_name', (select p.name from public.products p where p.id = v_r.product_id),
      'variety', v_r.variety,
      'quantity', v_o.quantity::text,
      'unit_code', v_o.unit_code,
      'unit_price_clp', v_o.unit_price_clp::text,
      'includes_transport', v_o.includes_transport,
      'tax_treatment', v_o.tax_treatment,
      'delivery_date', v_o.delivery_date,
      'offer_quality', v_o.quality,
      'offer_terms', v_o.terms,
      'request_quality', v_r.quality,
      'payment_terms', v_r.payment_terms,
      'logistics', v_r.logistics,
      'destination_region', v_r.destination_region,
      'destination_comuna', v_r.destination_comuna,
      'window_start', v_r.window_start,
      'window_end', v_r.window_end),
    now() + make_interval(hours => v_hours), auth.uid())
  returning id into v_order;
  update public.offers set status = 'selected', updated_at = now() where id = p_offer_id;
  perform private.audit(v_r.buyer_organization_id, 'orders', v_order, 'select_offer');
  return private.order_json(v_order, false);
end;
$$;

-- Confirmación del proveedor: bloquea solicitud y stock; reserva lo disponible (CA14).
create or replace function public.confirm_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_o public.orders;
  v_r public.purchase_requests;
  v_inventory boolean;
  v_on_hand numeric;
  v_available numeric;
begin
  select * into v_o from public.orders where id = p_order_id for update;
  if not found or not (private.is_member(v_o.supplier_organization_id) or private.is_member(v_o.buyer_organization_id)) then
    perform private.raise_error('NOT_FOUND', 'Pedido no encontrado.');
  end if;
  perform private.require_role(v_o.supplier_organization_id, array['owner', 'collaborator']);
  if v_o.status = 'confirmed' then
    return private.order_json(p_order_id, true) || jsonb_build_object('duplicate', true);
  end if;
  if v_o.status <> 'awaiting_supplier' then
    perform private.raise_error('INVALID_STATE', 'El pedido no está pendiente de confirmación.');
  end if;
  if v_o.confirm_deadline <= now() then
    perform private.raise_error('CONFIRMATION_EXPIRED', 'El plazo de confirmación venció; no se reservó stock.');
  end if;

  select * into v_r from public.purchase_requests where id = v_o.request_id for update;
  if v_r.status in ('cancelled', 'draft') then
    perform private.raise_error('REQUEST_NOT_OPEN', 'La solicitud fue cancelada.');
  end if;
  if v_r.expires_at <= now() then
    perform private.raise_error('REQUEST_EXPIRED', 'La solicitud venció antes de la confirmación.');
  end if;
  if v_o.quantity > v_r.remaining_quantity then
    perform private.raise_error('REQUEST_QUANTITY_EXCEEDED',
      'La solicitud ya no tiene saldo suficiente (' || v_r.remaining_quantity::text || ' ' || v_r.unit_code || ').');
  end if;

  select o.inventory_enabled into v_inventory from public.organizations o where o.id = v_o.supplier_organization_id;
  if v_inventory then
    -- Bloqueo por organización/producto/unidad: serializa reservas concurrentes (13.5.4).
    perform pg_advisory_xact_lock(hashtextextended(
      'stock:' || v_o.supplier_organization_id::text || ':' || v_o.product_id::text || ':' || v_o.unit_code, 0));
    select b.on_hand, b.available into v_on_hand, v_available
      from private.stock_balance(v_o.supplier_organization_id, v_o.product_id, v_o.unit_code) b;
    if v_on_hand < 0 or v_available < 0 then
      perform private.raise_error('INVENTORY_DISCREPANCY',
        'Hay una discrepancia de inventario para este producto; resuélvela antes de reservar.');
    end if;
    if v_available < v_o.quantity then
      perform private.raise_error('INSUFFICIENT_STOCK',
        'Stock disponible insuficiente: hay ' || trim_scale(v_available)::text || ' ' || v_o.unit_code
        || ' disponibles y el pedido requiere ' || trim_scale(v_o.quantity)::text || '.');
    end if;
    insert into public.reservations (organization_id, order_id, product_id, quantity, unit_code)
    values (v_o.supplier_organization_id, v_o.id, v_o.product_id, v_o.quantity, v_o.unit_code);
  end if;

  update public.purchase_requests
    set remaining_quantity = remaining_quantity - v_o.quantity,
        status = case when remaining_quantity - v_o.quantity = 0 then 'closed' else status end,
        updated_at = now()
    where id = v_r.id;
  if v_r.remaining_quantity - v_o.quantity = 0 then
    update public.offers set status = 'rejected', updated_at = now()
      where request_id = v_r.id and status = 'submitted';
  end if;
  update public.orders set status = 'confirmed', confirmed_at = now(), updated_at = now(), version = version + 1
    where id = p_order_id;
  perform private.audit(v_o.supplier_organization_id, 'orders', p_order_id, 'confirm');
  return private.order_json(p_order_id, true) || jsonb_build_object('stock_reserved', coalesce(v_inventory, false));
end;
$$;

-- Convierte la reserva en salida física (una sola vez por pedido).
create or replace function private.order_stock_out(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res public.reservations;
begin
  select * into v_res from public.reservations where order_id = p_order_id and status = 'active' for update;
  if not found then
    return;
  end if;
  insert into public.stock_movements (organization_id, product_id, kind, quantity, unit_code, source_type, source_id,
    occurred_on, note, created_by)
  values (v_res.organization_id, v_res.product_id, 'order_out', v_res.quantity, v_res.unit_code, 'order', p_order_id,
    private.today_cl(), 'Salida por pedido', auth.uid())
  on conflict (source_type, source_id, kind) where source_id is not null do nothing;
  update public.reservations set status = 'consumed', updated_at = now() where id = v_res.id;
end;
$$;

create or replace function public.record_delivery_event(p_order_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_o public.orders;
  v_kind text := p ->> 'kind';
  v_actor uuid;
  v_is_supplier boolean;
  v_event uuid;
  v_qd numeric;
  v_qa numeric;
begin
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then
    perform private.raise_error('NOT_FOUND', 'Pedido no encontrado.');
  end if;
  if private.is_member(v_o.supplier_organization_id) then
    v_actor := v_o.supplier_organization_id; v_is_supplier := true;
    perform private.require_role(v_actor, array['owner', 'collaborator']);
  elsif private.is_member(v_o.buyer_organization_id) then
    v_actor := v_o.buyer_organization_id; v_is_supplier := false;
    perform private.require_role(v_actor, array['buyer_admin', 'buyer_member']);
  else
    perform private.raise_error('NOT_FOUND', 'Pedido no encontrado.');
  end if;
  if v_kind not in ('delivered', 'received', 'discrepancy', 'note') then
    perform private.raise_error('VALIDATION_ERROR', 'kind debe ser delivered, received, discrepancy o note.');
  end if;
  if p ? 'quantity_delivered' and jsonb_typeof(p -> 'quantity_delivered') <> 'null' then
    v_qd := private.parse_decimal(p -> 'quantity_delivered', 'quantity_delivered');
  end if;
  if p ? 'quantity_accepted' and jsonb_typeof(p -> 'quantity_accepted') <> 'null' then
    v_qa := private.parse_decimal(p -> 'quantity_accepted', 'quantity_accepted');
  end if;

  if v_kind = 'delivered' then
    if not v_is_supplier then
      perform private.raise_error('FORBIDDEN', 'Solo el proveedor declara la entrega.', '42501');
    end if;
    if v_o.status not in ('confirmed', 'delivered') then
      perform private.raise_error('INVALID_STATE', 'Solo un pedido confirmado puede marcarse entregado.');
    end if;
    perform private.order_stock_out(p_order_id);
    update public.orders set status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now(),
      version = version + 1 where id = p_order_id;
  elsif v_kind = 'received' then
    if v_is_supplier then
      perform private.raise_error('FORBIDDEN', 'Solo el comprador declara la recepción.', '42501');
    end if;
    if v_o.status not in ('confirmed', 'delivered', 'disputed', 'completed') then
      perform private.raise_error('INVALID_STATE', 'El pedido no está en entrega.');
    end if;
  elsif v_kind = 'discrepancy' then
    if v_o.status not in ('confirmed', 'delivered', 'disputed', 'completed') then
      perform private.raise_error('INVALID_STATE', 'El pedido no admite discrepancias en su estado actual.');
    end if;
    if v_o.status in ('confirmed', 'delivered') then
      update public.orders set status = 'disputed', updated_at = now(), version = version + 1 where id = p_order_id;
    end if;
  end if;

  insert into public.delivery_events (order_id, actor_organization_id, actor_user_id, kind, quantity_delivered,
    quantity_accepted, note)
  values (p_order_id, v_actor, auth.uid(), v_kind, v_qd, v_qa, private.clean_text(p ->> 'note', 1000, 'note'))
  returning id into v_event;
  return jsonb_build_object('event_id', v_event, 'order', private.order_json(p_order_id, v_is_supplier));
end;
$$;

-- Cumplimiento: genera UNA venta por pedido (order_document_links único) (CA15, 13.5.6).
create or replace function public.complete_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_o public.orders;
  v_doc uuid;
  v_snapshot jsonb;
begin
  select * into v_o from public.orders where id = p_order_id for update;
  if not found or not (private.is_member(v_o.supplier_organization_id) or private.is_member(v_o.buyer_organization_id)) then
    perform private.raise_error('NOT_FOUND', 'Pedido no encontrado.');
  end if;
  perform private.require_role(v_o.supplier_organization_id, array['owner', 'collaborator']);

  select l.document_id into v_doc from public.order_document_links l
    where l.order_id = p_order_id and l.organization_id = v_o.supplier_organization_id and l.origin = 'order_sale';
  if v_doc is not null then
    return jsonb_build_object('order', private.order_json(p_order_id, true), 'document_id', v_doc, 'duplicate', true);
  end if;
  -- ORDER_TRANSITIONS del dominio: delivered → completed y disputed → completed (8.1). Un pedido
  -- confirmado debe registrar primero la entrega (record_delivery_event 'delivered').
  if v_o.status not in ('delivered', 'disputed') then
    perform private.raise_error('INVALID_STATE', 'Solo un pedido entregado (o en controversia) puede completarse. Registra primero la entrega.');
  end if;

  perform private.order_stock_out(p_order_id);

  v_doc := gen_random_uuid();
  v_snapshot := v_o.terms_snapshot;
  insert into public.financial_documents (id, organization_id, kind, counterparty_name, occurred_on, currency, total_clp,
    status, document_role, tax_treatment, notes, source, created_by)
  values (v_doc, v_o.supplier_organization_id, 'sale', private.org_trade_name(v_o.buyer_organization_id),
    private.today_cl(), 'CLP', v_o.total_clp, 'confirmed', 'normal',
    coalesce(v_snapshot ->> 'tax_treatment', 'not_specified'),
    'Venta generada desde el pedido ' || v_o.id::text, 'order', auth.uid());
  insert into public.document_lines (id, document_id, organization_id, line_no, product_id, quantity, unit_code,
    unit_price_clp, line_total_clp)
  values (gen_random_uuid(), v_doc, v_o.supplier_organization_id, 1, v_o.product_id, v_o.quantity, v_o.unit_code,
    v_o.unit_price_clp, v_o.total_clp);
  insert into public.order_document_links (order_id, organization_id, document_id, origin)
  values (p_order_id, v_o.supplier_organization_id, v_doc, 'order_sale');
  update public.orders set status = 'completed', completed_at = now(), updated_at = now(), version = version + 1
    where id = p_order_id;
  perform private.audit(v_o.supplier_organization_id, 'orders', p_order_id, 'complete');
  return jsonb_build_object('order', private.order_json(p_order_id, true), 'document_id', v_doc, 'duplicate', false);
end;
$$;

create or replace function public.cancel_order(p_order_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_o public.orders;
  v_org uuid;
  v_is_supplier boolean;
  v_reason text := private.clean_text(p_reason, 500, 'reason');
begin
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then
    perform private.raise_error('NOT_FOUND', 'Pedido no encontrado.');
  end if;
  if private.is_member(v_o.supplier_organization_id) then
    v_org := v_o.supplier_organization_id; v_is_supplier := true;
    perform private.require_role(v_org, array['owner', 'collaborator']);
  elsif private.is_member(v_o.buyer_organization_id) then
    v_org := v_o.buyer_organization_id; v_is_supplier := false;
    perform private.require_role(v_org, array['buyer_admin', 'buyer_member']);
  else
    perform private.raise_error('NOT_FOUND', 'Pedido no encontrado.');
  end if;
  if v_o.status = 'cancelled' then
    return private.order_json(p_order_id, v_is_supplier) || jsonb_build_object('duplicate', true);
  end if;
  if v_reason is null then
    perform private.raise_error('VALIDATION_ERROR', 'Indica el motivo de la cancelación.');
  end if;
  -- ORDER_TRANSITIONS: awaiting_supplier | confirmed | disputed → cancelled. Un pedido en controversia
  -- se puede cancelar: se conservan sus delivery_events (8.1) y se liberan las reservas activas (9.5).
  if v_o.status not in ('awaiting_supplier', 'confirmed', 'disputed') then
    perform private.raise_error('INVALID_STATE', 'El pedido ya fue entregado; registra una discrepancia en vez de cancelar.');
  end if;

  -- Libera solo reservas activas: una salida física ya registrada (order_out) no se revierte (9.5).
  update public.reservations set status = 'released', updated_at = now()
    where order_id = p_order_id and status = 'active';
  -- Devuelve la cantidad a la solicitud solo si no hubo entrega física.
  if v_o.status in ('confirmed', 'disputed') and v_o.delivered_at is null then
    update public.purchase_requests
      set remaining_quantity = least(quantity, remaining_quantity + v_o.quantity),
          status = case when status = 'closed' and expires_at > now() then 'published' else status end,
          updated_at = now()
      where id = v_o.request_id;
  end if;
  update public.offers set status = 'withdrawn', updated_at = now() where id = v_o.offer_id and status = 'selected';
  update public.orders set status = 'cancelled', cancelled_at = now(), cancelled_reason = v_reason,
    cancelled_by = auth.uid(), updated_at = now(), version = version + 1
    where id = p_order_id;
  perform private.audit(v_org, 'orders', p_order_id, 'cancel', v_reason);
  return private.order_json(p_order_id, v_is_supplier);
end;
$$;

create or replace function public.list_orders(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_items jsonb;
  v_kind text;
begin
  perform private.require_role(p_organization_id);
  select o.kind into v_kind from public.organizations o where o.id = p_organization_id;
  select coalesce(jsonb_agg(private.order_json(o.id, v_kind = 'producer') order by o.created_at desc), '[]'::jsonb)
    into v_items
  from public.orders o
  where (v_kind = 'producer' and o.supplier_organization_id = p_organization_id)
     or (v_kind = 'buyer' and o.buyer_organization_id = p_organization_id);
  return jsonb_build_object('items', v_items);
end;
$$;

-- Tablero empresarial (RF24, CA36): solo recursos de la organización compradora.
create or replace function public.buyer_dashboard(p_buyer_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_requests jsonb;
  v_orders jsonb;
  v_by_status jsonb;
begin
  perform private.require_role(p_buyer_organization_id, array['buyer_admin', 'buyer_member']);
  perform private.require_org_kind(p_buyer_organization_id, 'buyer');

  select coalesce(jsonb_agg(private.request_json(r.id, true) order by r.created_at desc), '[]'::jsonb)
    into v_requests
  from public.purchase_requests r where r.buyer_organization_id = p_buyer_organization_id;

  select coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb) into v_by_status
  from (select o.status, count(*) as n from public.orders o
        where o.buyer_organization_id = p_buyer_organization_id group by o.status) s;

  select coalesce(jsonb_agg(x.j order by x.created_at desc), '[]'::jsonb) into v_orders
  from (select private.order_json(o.id, false) as j, o.created_at from public.orders o
        where o.buyer_organization_id = p_buyer_organization_id
        order by o.created_at desc limit 20) x;

  return jsonb_build_object(
    'organization_id', p_buyer_organization_id,
    'trade_name', private.org_trade_name(p_buyer_organization_id),
    'requests', v_requests,
    'open_requests_count', (select count(*) from public.purchase_requests r
                            where r.buyer_organization_id = p_buyer_organization_id
                              and r.status = 'published' and r.expires_at > now()),
    'offers_received_count', (select count(*) from public.offers f join public.purchase_requests r on r.id = f.request_id
                              where r.buyer_organization_id = p_buyer_organization_id and f.status = 'submitted'),
    'orders_by_status', v_by_status,
    'recent_orders', v_orders,
    'favorites_count', (select count(*) from public.supplier_favorites fv
                        where fv.buyer_organization_id = p_buyer_organization_id)
  );
end;
$$;
