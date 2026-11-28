-- HortiNexo · Migración 20261127000200: huecos de backend detectados al integrar las tres apps.
--
-- No edita migraciones anteriores: redefine funciones con `create or replace` (los privilegios de una
-- función reemplazada se conservan) y agrega objetos nuevos con el patrón de privilegios de 0900.
--
--  I1  get_order(p_order_id)                 detalle de un pedido sin descargar list_orders completo.
--  I2  submit_offer                          una oferta VENCIDA (valid_until pasado) ya no bloquea una nueva:
--                                            se persiste status='expired' antes de validar (PW-01).
--  I3  offer_json                            + supplier_profile_status / supplier_available (EW-03).
--  I4  buyer_dashboard                       offers_received_count cuenta solo ofertas vigentes de solicitudes
--                                            vigentes (EW-05) + awaiting_supplier_overdue_count (EW-04).
--  I5  search_suppliers                      región y comuna se comparan sin mayúsculas, tildes ni espacios
--                                            extra (private.zone_key) (EW-01).
--  I6  publish/withdraw_supplier_profile     solo owner (spec §5: el colaborador no administra la ficha).
--  I7  export_notebook                       exportación del cuaderno solo para owner y auditada
--                                            (spec §5 «colaborador: no exportar», §15 «POST /exports
--                                            autorizado y auditado», PW-04).
--  I8  odepa_markets()                       mercados distintos de lotes publicados + índice (PW-03).
--  I9  ODEPA por partes                      el lote se publica solo cuando llegan TODAS sus partes; las
--                                            anteriores quedan 'partial' (no se ve un lote a medias).
--  I10 ODEPA intentos                        import_attempts + private.odepa_record_attempt(): una descarga
--                                            fallida queda registrada y odepa_status la informa (CA21).

-- ---------------------------------------------------------------------------------------------
-- I1. get_order
-- ---------------------------------------------------------------------------------------------
create or replace function public.get_order(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_o public.orders;
  v_supplier boolean;
begin
  if auth.uid() is null then
    perform private.raise_error('UNAUTHENTICATED', 'Debes iniciar sesión.', '42501');
  end if;
  select * into v_o from public.orders where id = p_order_id;
  if not found then
    perform private.raise_error('NOT_FOUND', 'Pedido no encontrado.');
  end if;
  v_supplier := private.is_member(v_o.supplier_organization_id);
  if not v_supplier and not private.is_member(v_o.buyer_organization_id) then
    -- Mismo mensaje que si no existiera: no revela pedidos de otras organizaciones (CA11).
    perform private.raise_error('NOT_FOUND', 'Pedido no encontrado.');
  end if;
  return private.order_json(v_o.id, v_supplier);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- I3. offer_json: estado de la ficha del proveedor (el comprador no enlaza a una ficha retirada)
-- ---------------------------------------------------------------------------------------------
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
    'supplier_profile_id', sp.id,
    'supplier_profile_status', sp.status,
    'supplier_available', coalesce(sp.status = 'published', false),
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
  from public.offers f
  left join public.supplier_profiles sp on sp.organization_id = f.supplier_organization_id
  where f.id = p_offer_id;
$$;

-- ---------------------------------------------------------------------------------------------
-- I2. submit_offer: una oferta vencida no bloquea otra
-- ---------------------------------------------------------------------------------------------
-- Igual que 0400 salvo el bloque «Ofertas vencidas»: antes de validar se guarda status='expired' en las
-- ofertas 'submitted' de este proveedor en esta solicitud cuya vigencia pasó. Así el estado guardado
-- coincide con el efectivo (offer_effective_status) y el índice único offers_one_active_per_supplier
-- (draft|submitted|selected) deja enviar una nueva. Una oferta 'selected' nunca vence por esta vía.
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

  -- Ofertas vencidas (I2): el estado guardado pasa a coincidir con el efectivo.
  update public.offers f set status = 'expired', updated_at = now()
  where f.request_id = v_req and f.supplier_organization_id = v_supplier and f.id <> v_id
    and f.status = 'submitted' and f.valid_until is not null and f.valid_until <= now();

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

-- ---------------------------------------------------------------------------------------------
-- I4. buyer_dashboard
-- ---------------------------------------------------------------------------------------------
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
    -- Ofertas por revisar: vigentes (estado efectivo 'submitted') de solicitudes que siguen recibiendo ofertas.
    'offers_received_count', (select count(*) from public.offers f join public.purchase_requests r on r.id = f.request_id
                              where r.buyer_organization_id = p_buyer_organization_id
                                and private.offer_effective_status(f.status, f.valid_until) = 'submitted'
                                and private.request_effective_status(r.status, r.expires_at) = 'published'),
    'orders_by_status', v_by_status,
    -- Pedidos que el proveedor ya no puede confirmar (plazo vencido); siguen en awaiting_supplier.
    'awaiting_supplier_overdue_count', (select count(*) from public.orders o
                                        where o.buyer_organization_id = p_buyer_organization_id
                                          and o.status = 'awaiting_supplier'
                                          and o.confirm_deadline is not null and o.confirm_deadline <= now()),
    'recent_orders', v_orders,
    'favorites_count', (select count(*) from public.supplier_favorites fv
                        where fv.buyer_organization_id = p_buyer_organization_id)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- I5. search_suppliers con zona normalizada
-- ---------------------------------------------------------------------------------------------
-- Clave de comparación de región/comuna: sin mayúsculas, sin tildes/diéresis, ñ → n, apóstrofo tipográfico
-- → ', espacios colapsados. «  viña  del mar » = «Viña del Mar»; «ohiggins» ≠ «O'Higgins» (sin adivinar).
create or replace function private.zone_key(p text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.translate(
           pg_catalog.btrim(pg_catalog.replace(p, '’', '''')),
           'ÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑáàäâãéèëêíìïîóòöôõúùüûñ',
           'AAAAAEEEEIIIIOOOOOUUUUNaaaaaeeeeiiiiooooouuuun')), '\s+', ' ', 'g'), '');
$$;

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
  v_region text := private.zone_key(f ->> 'region');
  v_comuna text := private.zone_key(f ->> 'comuna');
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
      and (v_region is null or private.zone_key(sp.region) = v_region)
      and (v_comuna is null or private.zone_key(sp.comuna) = v_comuna)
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

-- ---------------------------------------------------------------------------------------------
-- I6. Publicar / retirar la ficha: solo owner
-- ---------------------------------------------------------------------------------------------
create or replace function public.publish_supplier_profile(p_organization_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sp public.supplier_profiles;
begin
  perform private.require_role(p_organization_id, array['owner']);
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
  perform private.require_role(p_organization_id, array['owner']);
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

-- ---------------------------------------------------------------------------------------------
-- I7. export_notebook: exportación del cuaderno (RF17, CA28) solo para owner, auditada
-- ---------------------------------------------------------------------------------------------
-- p_dataset: documents | lines | settlements. Paginada (p_limit 1–1000). La primera página (offset 0)
-- deja un audit_events 'export' con el conjunto pedido. Las filas son las de la propia organización.
-- Nota: la lectura RLS de estas tablas sigue abierta a los miembros (el colaborador necesita ver el
-- cuaderno para registrar); lo que se restringe y audita es la EXPORTACIÓN como operación.
create or replace function public.export_notebook(
  p_organization_id uuid, p_dataset text, p_offset int default 0, p_limit int default 1000)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_limit int := coalesce(p_limit, 1000);
  v_rows jsonb;
  v_n int;
begin
  perform private.require_role(p_organization_id, array['owner']);
  perform private.require_org_kind(p_organization_id, 'producer');
  if p_dataset is null or p_dataset not in ('documents', 'lines', 'settlements') then
    perform private.raise_error('VALIDATION_ERROR', 'p_dataset debe ser documents, lines o settlements.');
  end if;
  if v_limit < 1 or v_limit > 1000 then
    perform private.raise_error('VALIDATION_ERROR', 'p_limit debe estar entre 1 y 1000.');
  end if;

  if p_dataset = 'documents' then
    select coalesce(jsonb_agg(x.j order by x.occurred_on, x.id), '[]'::jsonb), count(*)::int into v_rows, v_n
    from (select (to_jsonb(d) - 'created_by') as j, d.occurred_on, d.id
          from public.financial_documents d where d.organization_id = p_organization_id
          order by d.occurred_on, d.id offset v_offset limit v_limit) x;
  elsif p_dataset = 'lines' then
    select coalesce(jsonb_agg(x.j order by x.document_id, x.line_no, x.id), '[]'::jsonb), count(*)::int into v_rows, v_n
    from (select (to_jsonb(l) || jsonb_build_object(
                    'quantity', l.quantity::text,
                    'unit_price_clp', l.unit_price_clp::text,
                    'product_name', pr.name)) as j,
                 l.document_id, l.line_no, l.id
          from public.document_lines l left join public.products pr on pr.id = l.product_id
          where l.organization_id = p_organization_id
          order by l.document_id, l.line_no, l.id offset v_offset limit v_limit) x;
  else
    select coalesce(jsonb_agg(x.j order by x.occurred_on, x.id), '[]'::jsonb), count(*)::int into v_rows, v_n
    from (select (to_jsonb(s) - 'created_by') as j, s.occurred_on, s.id
          from public.settlements s where s.organization_id = p_organization_id
          order by s.occurred_on, s.id offset v_offset limit v_limit) x;
  end if;

  if v_offset = 0 then
    perform private.audit(p_organization_id, 'export_notebook', null, 'export', p_dataset);
  end if;
  return jsonb_build_object(
    'organization_id', p_organization_id,
    'dataset', p_dataset,
    'rows', v_rows,
    'next_offset', case when v_n = v_limit then v_offset + v_limit end);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- I8. odepa_markets
-- ---------------------------------------------------------------------------------------------
create index if not exists price_observations_market_idx on public.price_observations (market);

create or replace function public.odepa_markets()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_items jsonb;
begin
  if auth.uid() is null then
    perform private.raise_error('UNAUTHENTICATED', 'Inicie sesión.', '42501');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('market', m.market, 'observations', m.n,
           'last_observed_on', m.last_on) order by m.market), '[]'::jsonb)
    into v_items
  from (select po.market, count(*)::int as n, max(po.observed_on) as last_on
        from public.price_observations po
        join public.import_batches b on b.id = po.batch_id
        where b.status = 'published' and po.market is not null
        group by po.market) m;
  return jsonb_build_object('items', v_items);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- I9. ODEPA por partes: publicar solo con todas las partes
-- ---------------------------------------------------------------------------------------------
alter table public.import_runs drop constraint if exists import_runs_outcome_check;
alter table public.import_runs add constraint import_runs_outcome_check
  check (outcome in ('open', 'partial', 'published', 'rejected', 'empty'));

-- Igual que 20261127000100 salvo que, si la ejecución es una parte (parts > 1) de un lote aún no publicado,
-- el lote se publica solo cuando existen ejecuciones cerradas (o la actual) de TODAS las partes 1..parts;
-- mientras tanto la ejecución queda 'partial' y las apps no ven el lote (RLS: solo lotes publicados).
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
  v_parts_done int := 1;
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
    if v_run.parts > 1 then
      select count(distinct r.part)::int into v_parts_done from public.import_runs r
      where r.batch_id = v_batch.id and r.parts = v_run.parts and r.part between 1 and v_run.parts
        and (r.id = v_run.id or r.outcome in ('partial', 'published', 'empty'));
    end if;
    select min(po.observed_on), max(po.observed_on), count(*)::int into v_from, v_to, v_count
    from public.price_observations po where po.batch_id = v_batch.id;
    if v_batch.status <> 'published' and v_run.parts > 1 and v_parts_done < v_run.parts then
      update public.import_batches b set
        rows_total = coalesce((p ->> 'rows_total')::int, b.rows_total),
        rows_valid = coalesce((p ->> 'rows_valid')::int, b.rows_valid),
        rows_quarantined = coalesce((p ->> 'rows_quarantined')::int, b.rows_quarantined),
        observed_from = v_from, observed_to = v_to
      where b.id = v_batch.id returning * into v_batch;
      v_outcome := 'partial';
    else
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
  end if;

  update public.import_runs ru set outcome = v_outcome, finished_at = now(), batch_status_after = v_batch.status,
    errors = coalesce(p -> 'errors', ru.errors)
  where ru.id = v_run.id returning * into v_run;

  return jsonb_build_object('batch_id', v_batch.id, 'batch_status', v_batch.status, 'run_id', v_run.id,
    'outcome', v_outcome, 'part', v_run.part, 'parts', v_run.parts, 'parts_done', v_parts_done,
    'rows_received', v_run.rows_received, 'rows_inserted', v_run.rows_inserted,
    'rows_unchanged', v_run.rows_unchanged, 'rows_revised', v_run.rows_revised, 'rows_stale', v_run.rows_stale,
    'rows_remapped', v_run.rows_remapped, 'rows_quarantined', v_run.rows_quarantined,
    'observed_from', v_batch.observed_from, 'observed_to', v_batch.observed_to);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- I10. Intentos de descarga/revisión ODEPA (CA21 «se genera alerta»)
-- ---------------------------------------------------------------------------------------------
create table public.import_attempts (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'ODEPA',
  resource_id text,
  attempted_at timestamptz not null default now(),
  outcome text not null check (outcome in ('downloaded', 'unchanged', 'download_failed', 'checksum_mismatch')),
  code text,
  message text,
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  details jsonb not null default '{}'::jsonb,
  recorded_at timestamptz not null default now()
);
create index import_attempts_time_idx on public.import_attempts (attempted_at desc);
alter table public.import_attempts enable row level security;
-- Sin políticas: solo servidor. Las apps leen el resumen en public.odepa_status().

-- p: {outcome, attempted_at?, resource_id?, code?, message?, sha256?, details?}. Lo genera
-- scripts/odepa/fetch.mjs --attempt-sql <archivo> (ejecutar en el SQL Editor o con service_role).
create or replace function private.odepa_record_attempt(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.odepa_assert_server();
  if coalesce(p ->> 'outcome', '') not in ('downloaded', 'unchanged', 'download_failed', 'checksum_mismatch') then
    perform private.raise_error('VALIDATION_ERROR', 'outcome debe ser downloaded, unchanged, download_failed o checksum_mismatch.');
  end if;
  insert into public.import_attempts (resource_id, attempted_at, outcome, code, message, sha256, details)
  values (p ->> 'resource_id', coalesce((p ->> 'attempted_at')::timestamptz, now()), p ->> 'outcome',
    left(p ->> 'code', 80), left(p ->> 'message', 1000), nullif(p ->> 'sha256', ''),
    coalesce(p -> 'details', '{}'::jsonb))
  returning id into v_id;
  return jsonb_build_object('attempt_id', v_id, 'outcome', p ->> 'outcome');
end;
$$;

-- odepa_status: igual que 20261127000100 + import_in_progress y last_check_*.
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
  v_progress jsonb;
  v_check public.import_attempts;
  v_has_check boolean;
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

  -- Lote que se está importando por partes (aún no visible).
  select jsonb_build_object('parts_done', count(distinct r.part)::int, 'parts', max(r.parts),
           'started_at', min(r.started_at))
    into v_progress
  from public.import_runs r
  join public.import_batches b on b.id = r.batch_id
  where b.status = 'validated' and r.outcome = 'partial'
    and r.batch_id = (select r2.batch_id from public.import_runs r2 where r2.outcome = 'partial'
                      order by r2.started_at desc limit 1)
  having count(*) > 0;

  select a.* into v_check from public.import_attempts a order by a.attempted_at desc, a.recorded_at desc limit 1;
  v_has_check := found;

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
    'import_in_progress', v_progress,
    'last_check_at', case when v_has_check then v_check.attempted_at end,
    'last_check_outcome', case when v_has_check then v_check.outcome end,
    'last_check_message', case when v_has_check and v_check.outcome in ('download_failed', 'checksum_mismatch')
                               then v_check.message end,
    'server_time', now());
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Privilegios (patrón de 0900: los default privileges de Supabase otorgan ALL / EXECUTE a todos)
-- ---------------------------------------------------------------------------------------------
revoke all on public.import_attempts from anon, authenticated;
grant all on public.import_attempts to service_role;
do $$
begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'revoke maintain on public.import_attempts from anon, authenticated';
  end if;
end;
$$;

revoke execute on function
  public.get_order(uuid),
  public.export_notebook(uuid, text, int, int),
  public.odepa_markets(),
  private.zone_key(text),
  private.odepa_record_attempt(jsonb)
from public, anon, authenticated;

grant execute on function
  public.get_order(uuid),
  public.export_notebook(uuid, text, int, int),
  public.odepa_markets()
to authenticated;

grant execute on function
  public.get_order(uuid),
  public.export_notebook(uuid, text, int, int),
  public.odepa_markets(),
  private.zone_key(text),
  private.odepa_record_attempt(jsonb)
to service_role;
