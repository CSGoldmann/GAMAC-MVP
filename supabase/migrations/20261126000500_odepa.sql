-- HortiNexo · Migración 0500: referencias de precios ODEPA (D10).
-- Solo datos importados desde archivos reales con linaje (URL, hash, licencia). Nunca se generan
-- precios ficticios: si no hay importaciones, la UI muestra «Sin referencias importadas».
-- La importación la ejecuta un proceso controlado con service_role (scripts/odepa/).

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'ODEPA',
  source_url text not null,
  resource_id text,
  file_name text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  license text not null,
  downloaded_at timestamptz not null,
  imported_at timestamptz not null default now(),
  status text not null default 'validated' check (status in ('validated', 'published', 'rejected')),
  rows_total int not null default 0 check (rows_total >= 0),
  rows_valid int not null default 0 check (rows_valid >= 0),
  rows_quarantined int not null default 0 check (rows_quarantined >= 0),
  errors jsonb not null default '[]'::jsonb,
  notes text
);
-- Reimportar el mismo archivo no crea un lote nuevo (CA20): se reutiliza por hash.
create unique index import_batches_sha_uniq on public.import_batches (sha256);

create table public.price_observations (
  id bigint generated always as identity primary key,
  batch_id uuid not null references public.import_batches (id) on delete cascade,
  observed_on date not null,
  region text,
  market text not null,
  product_raw text not null,
  product_id uuid references public.products (id),
  variety text,
  quality text,
  unit_raw text not null,
  origin text,
  volume numeric(18, 4),
  price_min numeric(18, 4),
  price_max numeric(18, 4),
  price_avg numeric(18, 4),
  -- Clave dimensional para deduplicar (fecha|mercado|producto|variedad|calidad|unidad|origen).
  obs_key text not null unique,
  created_at timestamptz not null default now()
);
create index price_observations_product_idx on public.price_observations (product_id, observed_on desc);

create table public.import_quarantine (
  id bigint generated always as identity primary key,
  batch_id uuid not null references public.import_batches (id) on delete cascade,
  row_number int not null,
  raw jsonb not null,
  reason text not null,
  created_at timestamptz not null default now()
);

alter table public.import_batches enable row level security;
alter table public.price_observations enable row level security;
alter table public.import_quarantine enable row level security;

-- Lectura para usuarios autenticados (datos públicos con linaje). Solo lotes publicados.
create policy import_batches_select on public.import_batches
  for select to authenticated using (status = 'published');
create policy price_observations_select on public.price_observations
  for select to authenticated using (
    exists (select 1 from public.import_batches b where b.id = batch_id and b.status = 'published')
  );
-- import_quarantine: sin política → solo service_role.
