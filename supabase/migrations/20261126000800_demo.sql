-- HortiNexo · Migración 0800: datos de demostración (todos FICTICIOS y rotulados DEMO).
-- demo_reset() borra las organizaciones is_demo y las recrea con IDs fijos. Busca a los usuarios
-- por email en auth.users, exigiendo app_metadata.demo = true y email confirmado (los crea
-- scripts/create-demo-users.mjs); si alguno no existe o no tiene la marca, omite su organización
-- con NOTICE.
-- Solo service_role / postgres (sin JWT de usuario). Nunca ejecutar en cuentas reales.

create or replace function public.demo_reset()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_p1 constant uuid := 'd0000000-0000-4000-8000-000000000001';
  c_p2 constant uuid := 'd0000000-0000-4000-8000-000000000002';
  c_b1 constant uuid := 'd0000000-0000-4000-8000-000000000011';
  c_b2 constant uuid := 'd0000000-0000-4000-8000-000000000012';
  c_sp1 constant uuid := 'd1000000-0000-4000-8000-000000000001';
  c_sp2 constant uuid := 'd1000000-0000-4000-8000-000000000002';
  c_req1 constant uuid := 'd2000000-0000-4000-8000-000000000001';
  -- Productos del catálogo (migración 0150)
  c_tomate constant uuid := '10000000-0000-4000-8000-000000000001';
  c_lechuga constant uuid := '10000000-0000-4000-8000-000000000002';
  c_papa constant uuid := '10000000-0000-4000-8000-000000000003';
  c_cebolla constant uuid := '10000000-0000-4000-8000-000000000004';
  c_choclo constant uuid := '10000000-0000-4000-8000-000000000006';
  c_zapallo_it constant uuid := '10000000-0000-4000-8000-000000000007';
  v_role text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
  v_u_p1 uuid; v_u_p2 uuid; v_u_b1 uuid; v_u_b2 uuid;
  v_today date := private.today_cl();
  v_created text[] := '{}';
  v_skipped text[] := '{}';
  v_sprod uuid;
  v_doc uuid;
begin
  if auth.uid() is not null or coalesce(v_role, 'service_role') <> 'service_role' then
    perform private.raise_error('FORBIDDEN', 'demo_reset solo puede ejecutarse con service_role o desde el SQL Editor.', '42501');
  end if;

  -- 1) Borrado de datos demo (cascada desde organizations) y del feed técnico asociado.
  delete from public.organizations o where o.is_demo or o.id in (c_p1, c_p2, c_b1, c_b2);
  delete from public.change_log cl where cl.organization_id in (c_p1, c_p2, c_b1, c_b2);
  delete from public.audit_events a where a.organization_id in (c_p1, c_p2, c_b1, c_b2);

  -- 2) Usuarios por email, SOLO si fueron creados por el servidor como DEMO: app_metadata.demo = true
  -- (raw_app_meta_data solo lo escribe la Admin API con service_role; un registro público no puede
  -- ponerlo) y email confirmado. Una cuenta autorregistrada con el email demo se ignora (SEC-01).
  select u.id into v_u_p1 from auth.users u where lower(u.email) = 'productor1@demo.hortinexo.test'
    and u.raw_app_meta_data ->> 'demo' = 'true' and u.email_confirmed_at is not null;
  select u.id into v_u_p2 from auth.users u where lower(u.email) = 'productor2@demo.hortinexo.test'
    and u.raw_app_meta_data ->> 'demo' = 'true' and u.email_confirmed_at is not null;
  select u.id into v_u_b1 from auth.users u where lower(u.email) = 'empresa1@demo.hortinexo.test'
    and u.raw_app_meta_data ->> 'demo' = 'true' and u.email_confirmed_at is not null;
  select u.id into v_u_b2 from auth.users u where lower(u.email) = 'empresa2@demo.hortinexo.test'
    and u.raw_app_meta_data ->> 'demo' = 'true' and u.email_confirmed_at is not null;

  insert into public.profiles (id, full_name)
  select x.id, x.n from (values
    (v_u_p1, 'Productor DEMO 1'), (v_u_p2, 'Productora DEMO 2'),
    (v_u_b1, 'Compradora DEMO 1'), (v_u_b2, 'Comprador DEMO 2')) as x(id, n)
  where x.id is not null
  on conflict (id) do update set full_name = coalesce(public.profiles.full_name, excluded.full_name);

  -- 3) Productor 1: Huerta Demo Los Aromos (O'Higgins, Rengo), con inventario.
  if v_u_p1 is null then
    raise notice 'demo_reset: no existe productor1@demo.hortinexo.test (con app_metadata.demo); se omite «Huerta Demo Los Aromos».';
    v_skipped := v_skipped || 'productor1@demo.hortinexo.test'::text;
  else
    insert into public.organizations (id, name, kind, region, comuna, inventory_enabled, is_demo)
    values (c_p1, 'Huerta Demo Los Aromos', 'producer', 'O''Higgins', 'Rengo', true, true);
    insert into public.memberships (user_id, organization_id, role) values (v_u_p1, c_p1, 'owner');
    insert into public.supplier_profiles (id, organization_id, trade_name, description, region, comuna, offers_pickup,
      offers_delivery, delivery_notes, capacity_note, status, published_at, created_by)
    values (c_sp1, c_p1, 'Huerta Demo Los Aromos',
      'DEMO — Productor ficticio de hortalizas de temporada en Rengo. Datos solo para demostración.',
      'O''Higgins', 'Rengo', true, true,
      'DEMO: despacho a la Región Metropolitana martes y viernes; retiro en predio con coordinación previa.',
      'DEMO: hasta 1.000 kg semanales de tomate en temporada (declarado).', 'published', now(), v_u_p1);

    insert into public.supplier_products (id, organization_id, supplier_profile_id, product_id, variety, unit_codes, formats, declared_quality)
    values ('d1100000-0000-4000-8000-000000000001', c_p1, c_sp1, c_tomate, 'Larga vida', array['kg', 'cajon'],
            'Cajón de 18 kg (declarado)', 'Primera')
    returning id into v_sprod;
    insert into public.availability_listings (id, organization_id, supplier_product_id, quantity, unit_code, kind,
      available_from, available_until, note)
    values ('d1200000-0000-4000-8000-000000000001', c_p1, v_sprod, 500, 'kg', 'in_stock', v_today, v_today + 14,
            'DEMO: tomate cosechado, existencia declarada.');

    insert into public.supplier_products (id, organization_id, supplier_profile_id, product_id, variety, unit_codes, declared_quality)
    values ('d1100000-0000-4000-8000-000000000002', c_p1, c_sp1, c_lechuga, 'Escarola', array['unidad'], 'Primera')
    returning id into v_sprod;
    insert into public.availability_listings (id, organization_id, supplier_product_id, quantity, unit_code, kind,
      available_from, available_until, note)
    values ('d1200000-0000-4000-8000-000000000002', c_p1, v_sprod, 300, 'unidad', 'expected', v_today + 21, v_today + 35,
            'DEMO: cosecha estimada; no es stock garantizado.');

    insert into public.supplier_products (id, organization_id, supplier_profile_id, product_id, unit_codes, declared_quality)
    values ('d1100000-0000-4000-8000-000000000003', c_p1, c_sp1, c_choclo, array['unidad', 'docena'], 'Primera');

    -- Cuaderno inicial pequeño
    insert into public.contacts (id, organization_id, name, phone, notes, created_by)
    values ('d3000000-0000-4000-8000-000000000001', c_p1, 'Cliente DEMO Feria de Rengo', '+56 9 0000 0001',
            'DEMO: contacto ficticio.', v_u_p1);
    insert into public.harvest_lots (id, organization_id, product_id, harvested_on, quality, unit_code, lot_code, created_by)
    values ('d3100000-0000-4000-8000-000000000001', c_p1, c_tomate, v_today - 2, 'Primera', 'kg', 'DEMO-TOM-01', v_u_p1);
    insert into public.stock_movements (organization_id, product_id, lot_id, kind, quantity, unit_code, source_type,
      source_id, occurred_on, created_by)
    values (c_p1, c_tomate, 'd3100000-0000-4000-8000-000000000001', 'harvest', 550, 'kg', 'harvest_lot',
            'd3100000-0000-4000-8000-000000000001', v_today - 2, v_u_p1);

    v_doc := 'd3200000-0000-4000-8000-000000000001';
    insert into public.financial_documents (id, organization_id, kind, contact_id, occurred_on, due_on, total_clp,
      tax_treatment, notes, source, created_by)
    values (v_doc, c_p1, 'sale', 'd3000000-0000-4000-8000-000000000001', v_today - 1, v_today + 6, 30000,
            'not_specified', 'DEMO: venta ficticia en feria.', 'manual', v_u_p1);
    insert into public.document_lines (id, document_id, organization_id, line_no, product_id, quantity, unit_code,
      unit_price_clp, line_total_clp)
    values ('d3300000-0000-4000-8000-000000000001', v_doc, c_p1, 1, c_tomate, 50, 'kg', 600, 30000);
    insert into public.stock_movements (organization_id, product_id, kind, quantity, unit_code, source_type, source_id,
      occurred_on, created_by)
    values (c_p1, c_tomate, 'sale_out', 50, 'kg', 'document_line', 'd3300000-0000-4000-8000-000000000001', v_today - 1, v_u_p1);
    insert into public.settlements (id, organization_id, document_id, kind, occurred_on, amount_clp, method, created_by)
    values ('d3400000-0000-4000-8000-000000000001', c_p1, v_doc, 'receipt', v_today - 1, 10000, 'cash', v_u_p1);

    v_doc := 'd3200000-0000-4000-8000-000000000002';
    insert into public.financial_documents (id, organization_id, kind, counterparty_name, occurred_on, total_clp,
      tax_treatment, category, notes, source, created_by)
    values (v_doc, c_p1, 'expense', 'Agroinsumos DEMO', v_today - 3, 35000, 'included', 'fertilizantes',
            'DEMO: gasto ficticio en fertilizante.', 'manual', v_u_p1);
    insert into public.document_lines (id, document_id, organization_id, line_no, concept, quantity, unit_code,
      unit_price_clp, line_total_clp, category)
    values ('d3300000-0000-4000-8000-000000000002', v_doc, c_p1, 1, 'Fertilizante DEMO', 1, 'unidad', 35000, 35000, 'fertilizantes');
    insert into public.settlements (id, organization_id, document_id, kind, occurred_on, amount_clp, method, created_by)
    values ('d3400000-0000-4000-8000-000000000002', c_p1, v_doc, 'payment', v_today - 3, 10000, 'transfer', v_u_p1);

    v_created := v_created || 'Huerta Demo Los Aromos'::text;
  end if;

  -- 4) Productor 2: Hortalizas Demo El Peumo (Metropolitana, Buin), sin inventario.
  if v_u_p2 is null then
    raise notice 'demo_reset: no existe productor2@demo.hortinexo.test; se omite «Hortalizas Demo El Peumo».';
    v_skipped := v_skipped || 'productor2@demo.hortinexo.test'::text;
  else
    insert into public.organizations (id, name, kind, region, comuna, inventory_enabled, is_demo)
    values (c_p2, 'Hortalizas Demo El Peumo', 'producer', 'Metropolitana', 'Buin', false, true);
    insert into public.memberships (user_id, organization_id, role) values (v_u_p2, c_p2, 'owner');
    insert into public.supplier_profiles (id, organization_id, trade_name, description, region, comuna, offers_pickup,
      offers_delivery, delivery_notes, capacity_note, status, published_at, created_by)
    values (c_sp2, c_p2, 'Hortalizas Demo El Peumo',
      'DEMO — Productora ficticia de cebolla, papa y zapallo italiano en Buin.',
      'Metropolitana', 'Buin', true, false, 'DEMO: solo retiro en predio, lunes a sábado.',
      'DEMO: volúmenes pequeños y medianos (declarado).', 'published', now(), v_u_p2);

    insert into public.supplier_products (id, organization_id, supplier_profile_id, product_id, variety, unit_codes, formats, declared_quality)
    values ('d1100000-0000-4000-8000-000000000011', c_p2, c_sp2, c_cebolla, 'Guarda', array['saco', 'kg'],
            'Saco de 25 kg (declarado)', 'Primera')
    returning id into v_sprod;
    insert into public.availability_listings (id, organization_id, supplier_product_id, quantity, unit_code, kind,
      available_from, available_until, note)
    values ('d1200000-0000-4000-8000-000000000011', c_p2, v_sprod, 40, 'saco', 'in_stock', v_today, v_today + 10,
            'DEMO: existencia declarada.');

    insert into public.supplier_products (id, organization_id, supplier_profile_id, product_id, unit_codes, declared_quality)
    values ('d1100000-0000-4000-8000-000000000012', c_p2, c_sp2, c_zapallo_it, array['kg', 'unidad'], 'Primera')
    returning id into v_sprod;
    insert into public.availability_listings (id, organization_id, supplier_product_id, quantity, unit_code, kind,
      available_from, available_until, note)
    values ('d1200000-0000-4000-8000-000000000012', c_p2, v_sprod, 200, 'kg', 'expected', v_today + 10, v_today + 30,
            'DEMO: cosecha estimada; no es stock garantizado.');

    insert into public.supplier_products (id, organization_id, supplier_profile_id, product_id, unit_codes, declared_quality)
    values ('d1100000-0000-4000-8000-000000000013', c_p2, c_sp2, c_papa, array['saco'], 'Segunda');

    v_created := v_created || 'Hortalizas Demo El Peumo'::text;
  end if;

  -- 5) Empresa 1: Distribuidora Demo Andes Verde (Metropolitana, Santiago) + solicitud abierta.
  if v_u_b1 is null then
    raise notice 'demo_reset: no existe empresa1@demo.hortinexo.test; se omite «Distribuidora Demo Andes Verde».';
    v_skipped := v_skipped || 'empresa1@demo.hortinexo.test'::text;
  else
    insert into public.organizations (id, name, kind, region, comuna, is_demo)
    values (c_b1, 'Distribuidora Demo Andes Verde', 'buyer', 'Metropolitana', 'Santiago', true);
    insert into public.memberships (user_id, organization_id, role) values (v_u_b1, c_b1, 'buyer_admin');
    insert into public.buyer_profiles (organization_id, trade_name, business_type, region, comuna, contact_person,
      delivery_preferences)
    values (c_b1, 'Distribuidora Demo Andes Verde', 'Distribuidora', 'Metropolitana', 'Santiago',
            'Encargada de compras DEMO', 'DEMO: recepción lunes a viernes 7:00–12:00.');
    insert into public.purchase_requests (id, buyer_organization_id, product_id, variety, quantity, remaining_quantity,
      unit_code, quality, destination_region, destination_comuna, window_start, window_end, expires_at, payment_terms,
      logistics, notes, audience, status, published_at, created_by)
    values (c_req1, c_b1, c_tomate, 'Larga vida', 200, 200, 'kg', 'Primera', 'Metropolitana', 'Santiago',
            v_today + 2, v_today + 9, now() + interval '7 days', 'DEMO: pago a 30 días contra entrega.',
            'delivery', 'DEMO: solicitud ficticia para la demostración.', 'open', 'published', now(), v_u_b1);
    v_created := v_created || 'Distribuidora Demo Andes Verde'::text;
  end if;

  -- 6) Empresa 2: Restaurante Demo Cocina de Barrio (Valparaíso, Viña del Mar).
  if v_u_b2 is null then
    raise notice 'demo_reset: no existe empresa2@demo.hortinexo.test; se omite «Restaurante Demo Cocina de Barrio».';
    v_skipped := v_skipped || 'empresa2@demo.hortinexo.test'::text;
  else
    insert into public.organizations (id, name, kind, region, comuna, is_demo)
    values (c_b2, 'Restaurante Demo Cocina de Barrio', 'buyer', 'Valparaíso', 'Viña del Mar', true);
    insert into public.memberships (user_id, organization_id, role) values (v_u_b2, c_b2, 'buyer_admin');
    insert into public.buyer_profiles (organization_id, trade_name, business_type, region, comuna, contact_person)
    values (c_b2, 'Restaurante Demo Cocina de Barrio', 'Restaurante', 'Valparaíso', 'Viña del Mar', 'Chef DEMO');
    if v_u_p1 is not null then
      insert into public.supplier_favorites (buyer_organization_id, supplier_profile_id, created_by)
      values (c_b2, c_sp1, v_u_b2);
    end if;
    v_created := v_created || 'Restaurante Demo Cocina de Barrio'::text;
  end if;

  return jsonb_build_object('created', to_jsonb(v_created), 'skipped_users', to_jsonb(v_skipped),
    'note', 'Datos DEMO ficticios. No usar en cuentas reales.');
end;
$$;
