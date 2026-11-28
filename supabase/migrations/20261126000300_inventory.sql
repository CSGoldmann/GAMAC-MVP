-- HortiNexo · Migración 0300: inventario mínimo P1 (D08). El saldo es proyección de movimientos (9.5).
-- existencia = entradas − salidas; disponible = existencia − reservas activas.
-- Las cosechas estimadas NO son movimientos: viven en availability_listings(kind='expected').

create table public.harvest_lots (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  product_id uuid not null references public.products (id),
  crop_cycle_id uuid,
  harvested_on date not null,
  quality text check (quality is null or char_length(quality) <= 80),
  unit_code text not null references public.units (code),
  lot_code text check (lot_code is null or char_length(lot_code) <= 60),
  device_id uuid,
  version int not null default 1,
  created_by uuid references auth.users (id) on delete set null,
  created_at_server timestamptz not null default now(),
  updated_at_server timestamptz,
  unique (id, organization_id),
  foreign key (crop_cycle_id, organization_id) references public.crop_cycles (id, organization_id)
);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  product_id uuid not null references public.products (id),
  lot_id uuid,
  kind text not null check (kind in ('harvest', 'sale_out', 'order_out', 'loss', 'return', 'adjustment_in', 'adjustment_out')),
  quantity numeric(18, 4) not null check (quantity > 0),
  unit_code text not null references public.units (code),
  source_type text not null default 'manual',
  source_id uuid,
  reverses_id uuid,
  occurred_on date not null,
  note text check (note is null or char_length(note) <= 500),
  device_id uuid,
  version int not null default 1,
  created_by uuid references auth.users (id) on delete set null,
  created_at_server timestamptz not null default now(),
  updated_at_server timestamptz,
  unique (id, organization_id),
  foreign key (lot_id, organization_id) references public.harvest_lots (id, organization_id),
  foreign key (reverses_id, organization_id) references public.stock_movements (id, organization_id)
);
-- Unicidad por origen: una salida no se duplica por reintentos (CA15).
create unique index stock_movements_source_uniq on public.stock_movements (source_type, source_id, kind) where source_id is not null;
create index stock_movements_org_product_idx on public.stock_movements (organization_id, product_id, unit_code);

create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  order_id uuid not null,
  product_id uuid not null references public.products (id),
  quantity numeric(18, 4) not null check (quantity > 0),
  unit_code text not null references public.units (code),
  status text not null default 'active' check (status in ('active', 'consumed', 'released')),
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create unique index reservations_one_active_per_order on public.reservations (order_id) where status = 'active';
create index reservations_org_product_idx on public.reservations (organization_id, product_id, unit_code) where status = 'active';

alter table public.harvest_lots enable row level security;
alter table public.stock_movements enable row level security;
alter table public.reservations enable row level security;

create policy harvest_lots_select_member on public.harvest_lots
  for select to authenticated using (private.is_member(organization_id));
create policy stock_movements_select_member on public.stock_movements
  for select to authenticated using (private.is_member(organization_id));
create policy reservations_select_member on public.reservations
  for select to authenticated using (private.is_member(organization_id));

-- Saldo por producto/unidad (sin autorización: uso interno).
create or replace function private.stock_balance(p_org uuid, p_product uuid, p_unit text)
returns table (on_hand numeric, reserved numeric, available numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with mv as (
    select coalesce(sum(case when m.kind in ('harvest', 'return', 'adjustment_in') then m.quantity else -m.quantity end), 0) as on_hand
    from public.stock_movements m
    where m.organization_id = p_org and m.product_id = p_product and m.unit_code = p_unit
  ), rs as (
    select coalesce(sum(r.quantity), 0) as reserved
    from public.reservations r
    where r.organization_id = p_org and r.product_id = p_product and r.unit_code = p_unit and r.status = 'active'
  )
  select mv.on_hand::numeric(18, 4), rs.reserved::numeric(18, 4), (mv.on_hand - rs.reserved)::numeric(18, 4) from mv, rs;
$$;

-- RPC: existencias, reservas y discrepancias (GET /inventory).
create or replace function public.inventory_balance(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_items jsonb;
  v_enabled boolean;
begin
  perform private.require_role(p_organization_id, array['owner', 'collaborator', 'advisor']);
  select o.inventory_enabled into v_enabled from public.organizations o where o.id = p_organization_id;
  with keys as (
    select distinct m.product_id, m.unit_code from public.stock_movements m where m.organization_id = p_organization_id
    union
    select distinct r.product_id, r.unit_code from public.reservations r where r.organization_id = p_organization_id and r.status = 'active'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'product_id', k.product_id,
      'product_name', p.name,
      'unit_code', k.unit_code,
      'on_hand', b.on_hand::text,
      'reserved', b.reserved::text,
      'available', b.available::text,
      'discrepancy', (b.on_hand < 0 or b.available < 0)
    ) order by p.name, k.unit_code), '[]'::jsonb)
  into v_items
  from keys k
  join public.products p on p.id = k.product_id
  cross join lateral private.stock_balance(p_organization_id, k.product_id, k.unit_code) b;

  return jsonb_build_object('organization_id', p_organization_id, 'inventory_enabled', v_enabled, 'items', v_items);
end;
$$;
