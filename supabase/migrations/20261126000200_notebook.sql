-- HortiNexo · Migración 0200: cuaderno financiero privado por organización.
-- Importes CLP en bigint; cantidades y precios unitarios numeric(18,4) (D03).
-- Escritura SOLO por sync_push (D01/D02). Lectura por RLS a miembros activos.

create table public.contacts (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  phone text check (phone is null or char_length(phone) <= 40),
  notes text check (notes is null or char_length(notes) <= 1000),
  version int not null default 1,
  deleted_at timestamptz,
  device_id uuid,
  created_by uuid references auth.users (id) on delete set null,
  created_at_server timestamptz not null default now(),
  updated_at_server timestamptz,
  unique (id, organization_id)
);
create index contacts_org_idx on public.contacts (organization_id, name);

create table public.crop_cycles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  product_id uuid references public.products (id),
  name text not null,
  started_on date,
  ended_on date,
  status text not null default 'active' check (status in ('planned', 'active', 'closed')),
  version int not null default 1,
  created_by uuid references auth.users (id) on delete set null,
  created_at_server timestamptz not null default now(),
  updated_at_server timestamptz,
  unique (id, organization_id),
  check (ended_on is null or started_on is null or ended_on >= started_on)
);

create table public.financial_documents (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('sale', 'expense')),
  contact_id uuid,
  counterparty_name text check (counterparty_name is null or char_length(counterparty_name) <= 160),
  occurred_on date not null,
  due_on date,
  currency text not null default 'CLP' check (currency = 'CLP'),
  total_clp bigint not null check (total_clp > 0),
  status text not null default 'confirmed' check (status in ('confirmed', 'reversed')),
  document_role text not null default 'normal' check (document_role in ('normal', 'reversal', 'replacement')),
  reverses_id uuid,
  replaces_id uuid,
  tax_treatment text not null default 'not_specified' check (tax_treatment in ('included', 'excluded', 'not_specified')),
  -- Solo los gastos llevan categoría, y siempre una del catálogo (expense_categories).
  category text references public.expense_categories (code),
  crop_cycle_id uuid,
  notes text check (notes is null or char_length(notes) <= 1000),
  source text not null default 'mobile' check (source in ('manual', 'mobile', 'web', 'order')),
  device_id uuid,
  client_recorded_at timestamptz,
  version int not null default 1,
  created_by uuid references auth.users (id) on delete set null,
  created_at_server timestamptz not null default now(),
  updated_at_server timestamptz,
  unique (id, organization_id),
  -- Invariante 13.5.1: referencias solo dentro de la misma organización (FK compuestas).
  foreign key (contact_id, organization_id) references public.contacts (id, organization_id),
  foreign key (reverses_id, organization_id) references public.financial_documents (id, organization_id),
  foreign key (replaces_id, organization_id) references public.financial_documents (id, organization_id),
  foreign key (crop_cycle_id, organization_id) references public.crop_cycles (id, organization_id),
  -- Invariante 13.5.5: toda corrección mantiene enlace al original.
  check ((document_role = 'reversal') = (reverses_id is not null)),
  check ((document_role = 'replacement') = (replaces_id is not null)),
  check (due_on is null or due_on >= occurred_on),
  check ((kind = 'expense') = (category is not null))
);
create index financial_documents_org_date_idx on public.financial_documents (organization_id, occurred_on);
create unique index financial_documents_one_reversal_idx on public.financial_documents (reverses_id) where reverses_id is not null;
create unique index financial_documents_one_replacement_idx on public.financial_documents (replaces_id) where replaces_id is not null;

create table public.document_lines (
  id uuid primary key,
  document_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  line_no int not null,
  product_id uuid references public.products (id),
  concept text check (concept is null or char_length(concept) <= 200),
  quantity numeric(18, 4) not null check (quantity > 0),
  unit_code text not null references public.units (code),
  unit_price_clp numeric(18, 4) not null check (unit_price_clp >= 0),
  line_total_clp bigint not null check (line_total_clp >= 0),
  category text references public.expense_categories (code),
  created_at_server timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (document_id, organization_id) references public.financial_documents (id, organization_id) on delete cascade,
  check (product_id is not null or concept is not null),
  -- D03: total de línea = redondeo al peso (mitad hacia arriba) de cantidad × precio.
  check (line_total_clp = round(quantity * unit_price_clp))
);
create index document_lines_doc_idx on public.document_lines (document_id);

create table public.settlements (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  document_id uuid not null,
  kind text not null check (kind in ('receipt', 'payment')),
  settlement_role text not null default 'normal' check (settlement_role in ('normal', 'reversal')),
  occurred_on date not null,
  amount_clp bigint not null check (amount_clp > 0),
  method text not null default 'cash' check (method in ('cash', 'transfer', 'other')),
  status text not null default 'applied' check (status in ('applied', 'in_review', 'reversed')),
  reverses_id uuid,
  review_reason text,
  notes text check (notes is null or char_length(notes) <= 1000),
  device_id uuid,
  client_recorded_at timestamptz,
  version int not null default 1,
  created_by uuid references auth.users (id) on delete set null,
  created_at_server timestamptz not null default now(),
  updated_at_server timestamptz,
  unique (id, organization_id),
  foreign key (document_id, organization_id) references public.financial_documents (id, organization_id),
  foreign key (reverses_id, organization_id) references public.settlements (id, organization_id),
  check ((settlement_role = 'reversal') = (reverses_id is not null))
);
create index settlements_doc_idx on public.settlements (document_id);
create index settlements_org_date_idx on public.settlements (organization_id, occurred_on);
create unique index settlements_one_reversal_idx on public.settlements (reverses_id) where reverses_id is not null;

create table public.cost_allocations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  document_line_id uuid not null,
  crop_cycle_id uuid not null,
  amount_clp bigint not null check (amount_clp > 0),
  created_by uuid references auth.users (id) on delete set null,
  created_at_server timestamptz not null default now(),
  foreign key (document_line_id, organization_id) references public.document_lines (id, organization_id) on delete cascade,
  foreign key (crop_cycle_id, organization_id) references public.crop_cycles (id, organization_id)
);

-- Invariante 13.2: la suma asignada a ciclos no supera el total de la línea de gasto vigente.
create or replace function private.check_cost_allocation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line_total bigint;
  v_kind text;
  v_status text;
  v_sum bigint;
begin
  select l.line_total_clp, d.kind, d.status into v_line_total, v_kind, v_status
  from public.document_lines l join public.financial_documents d on d.id = l.document_id
  where l.id = new.document_line_id;
  if v_kind <> 'expense' or v_status <> 'confirmed' then
    perform private.raise_error('VALIDATION_ERROR', 'Solo se asignan costos de gastos vigentes.');
  end if;
  select coalesce(sum(a.amount_clp), 0) into v_sum from public.cost_allocations a
  where a.document_line_id = new.document_line_id and a.id <> new.id;
  if v_sum + new.amount_clp > v_line_total then
    perform private.raise_error('ALLOCATION_EXCEEDS_EXPENSE', 'La asignación supera el monto del gasto.');
  end if;
  return new;
end;
$$;

create trigger cost_allocations_check before insert or update on public.cost_allocations
  for each row execute function private.check_cost_allocation();

alter table public.contacts enable row level security;
alter table public.crop_cycles enable row level security;
alter table public.financial_documents enable row level security;
alter table public.document_lines enable row level security;
alter table public.settlements enable row level security;
alter table public.cost_allocations enable row level security;

create policy contacts_select_member on public.contacts
  for select to authenticated using (private.is_member(organization_id));
create policy crop_cycles_select_member on public.crop_cycles
  for select to authenticated using (private.is_member(organization_id));
create policy financial_documents_select_member on public.financial_documents
  for select to authenticated using (private.is_member(organization_id));
create policy document_lines_select_member on public.document_lines
  for select to authenticated using (private.is_member(organization_id));
create policy settlements_select_member on public.settlements
  for select to authenticated using (private.is_member(organization_id));
create policy cost_allocations_select_member on public.cost_allocations
  for select to authenticated using (private.is_member(organization_id));

-- Vista de saldos por documento (security_invoker: respeta RLS del llamante).
create view public.document_balances
with (security_invoker = true)
as
select
  d.id as document_id,
  d.organization_id,
  d.kind,
  d.status,
  d.document_role,
  d.occurred_on,
  d.due_on,
  d.total_clp,
  coalesce(sum(s.amount_clp) filter (where s.settlement_role = 'normal' and s.status = 'applied'), 0)::bigint as applied_clp,
  (d.total_clp - coalesce(sum(s.amount_clp) filter (where s.settlement_role = 'normal' and s.status = 'applied'), 0))::bigint as balance_clp,
  count(s.id) filter (where s.settlement_role = 'normal' and s.status = 'in_review') as in_review_count
from public.financial_documents d
left join public.settlements s on s.document_id = d.id
group by d.id;

-- ---------------------------------------------------------------------------------------------
-- RPC: resumen financiero (9.1). Cuenta documentos confirmados normal/replacement; excluye
-- originales revertidos y sus reversas (CA09). Abonos: solo settlement_role='normal' y status='applied'.
-- ---------------------------------------------------------------------------------------------
create or replace function public.report_summary(p_organization_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sales bigint; v_expenses bigint; v_receipts bigint; v_payments bigint;
  v_receivable bigint; v_payable bigint; v_docs int; v_in_review int; v_reversed int;
  v_by_category jsonb;
begin
  perform private.require_role(p_organization_id, array['owner', 'collaborator', 'advisor']);
  if p_from is null or p_to is null or p_to < p_from then
    perform private.raise_error('VALIDATION_ERROR', 'Indica un período válido (desde ≤ hasta).');
  end if;

  select
    coalesce(sum(d.total_clp) filter (where d.kind = 'sale'), 0),
    coalesce(sum(d.total_clp) filter (where d.kind = 'expense'), 0),
    count(*)
  into v_sales, v_expenses, v_docs
  from public.financial_documents d
  where d.organization_id = p_organization_id
    and d.status = 'confirmed'
    and d.document_role in ('normal', 'replacement')
    and d.occurred_on between p_from and p_to;

  select count(*) into v_reversed
  from public.financial_documents d
  where d.organization_id = p_organization_id and d.status = 'reversed'
    and d.occurred_on between p_from and p_to;

  select
    coalesce(sum(s.amount_clp) filter (where s.kind = 'receipt'), 0),
    coalesce(sum(s.amount_clp) filter (where s.kind = 'payment'), 0)
  into v_receipts, v_payments
  from public.settlements s
  where s.organization_id = p_organization_id
    and s.settlement_role = 'normal'
    and s.status = 'applied'
    and s.occurred_on between p_from and p_to;

  -- Por cobrar / por pagar: documentos vigentes registrados hasta p_to menos abonos aplicados hasta p_to.
  select
    coalesce(sum(x.balance) filter (where x.kind = 'sale'), 0),
    coalesce(sum(x.balance) filter (where x.kind = 'expense'), 0)
  into v_receivable, v_payable
  from (
    select d.kind,
           d.total_clp - coalesce((
             select sum(s.amount_clp) from public.settlements s
             where s.document_id = d.id and s.settlement_role = 'normal'
               and s.status = 'applied' and s.occurred_on <= p_to), 0) as balance
    from public.financial_documents d
    where d.organization_id = p_organization_id
      and d.status = 'confirmed'
      and d.document_role in ('normal', 'replacement')
      and d.occurred_on <= p_to
  ) x;

  select count(*) into v_in_review
  from public.settlements s
  where s.organization_id = p_organization_id and s.status = 'in_review' and s.occurred_on <= p_to;

  select coalesce(jsonb_object_agg(c.category, c.total), '{}'::jsonb) into v_by_category
  from (
    select coalesce(d.category, 'sin_categoria') as category, sum(d.total_clp) as total
    from public.financial_documents d
    where d.organization_id = p_organization_id and d.kind = 'expense'
      and d.status = 'confirmed' and d.document_role in ('normal', 'replacement')
      and d.occurred_on between p_from and p_to
    group by 1
  ) c;

  return jsonb_build_object(
    'organization_id', p_organization_id,
    'from', p_from,
    'to', p_to,
    'currency', 'CLP',
    'sales_clp', v_sales,
    'receipts_clp', v_receipts,
    'expenses_clp', v_expenses,
    'payments_clp', v_payments,
    'receivable_clp', v_receivable,
    'payable_clp', v_payable,
    'net_cash_flow_clp', v_receipts - v_payments,
    'recorded_result_clp', v_sales - v_expenses,
    'documents_count', v_docs,
    'reversed_documents_count', v_reversed,
    'in_review_count', v_in_review,
    'expenses_by_category', v_by_category,
    'formula', jsonb_build_object(
      'sales_clp', 'Suma de ventas confirmadas (originales y sustitutas) con fecha de operación en el período; excluye ventas revertidas y sus reversas.',
      'receipts_clp', 'Suma de cobros aplicados en el período; los cobros en revisión o revertidos no se suman.',
      'expenses_clp', 'Suma de gastos confirmados en el período, aunque estén pendientes de pago.',
      'payments_clp', 'Suma de pagos aplicados en el período.',
      'receivable_clp', 'Ventas vigentes registradas hasta la fecha final menos cobros aplicados hasta esa fecha.',
      'payable_clp', 'Gastos vigentes registrados hasta la fecha final menos pagos aplicados hasta esa fecha.',
      'net_cash_flow_clp', 'Cobros menos pagos del período.',
      'recorded_result_clp', 'Ventas menos gastos del período.'
    ),
    'notes', jsonb_build_array(
      'El resultado registrado no equivale a utilidad contable, tributaria ni económica completa.',
      'Solo incluye lo registrado y respaldado en el servidor.'
    )
  );
end;
$$;
