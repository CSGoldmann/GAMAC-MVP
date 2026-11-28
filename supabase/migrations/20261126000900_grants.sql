-- HortiNexo · Migración 0900: endurecimiento de privilegios (12.7, D02).
-- En Supabase, los default privileges del schema public otorgan ALL sobre tablas nuevas a anon,
-- authenticated y service_role, y EXECUTE de funciones a PUBLIC. Esta migración (la última) los
-- recorta explícitamente. Si se agregan tablas o funciones después, deben repetir este patrón.

-- ---------------------------------------------------------------------------------------------
-- Tablas y vistas
-- ---------------------------------------------------------------------------------------------
-- anon: sin acceso a ninguna tabla de public.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- authenticated: solo lectura (filtrada por RLS). Ninguna escritura directa: todo pasa por RPC.
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated;
revoke all on all sequences in schema public from authenticated;
grant select on all tables in schema public to authenticated;
-- Técnicas: ni siquiera lectura.
revoke select on public.processed_operations, public.change_log, public.sync_state, public.import_quarantine
  from authenticated;
-- Única escritura directa permitida: el propio nombre visible (RLS: solo su fila).
grant update (full_name) on public.profiles to authenticated;

-- PG17+: GRANT ALL de los default privileges incluye MAINTAIN (VACUUM, ANALYZE, REINDEX, LOCK
-- TABLE…). authenticated no lo necesita: se revoca (mínimo privilegio, «solo lectura»).
do $$
begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'revoke maintain on all tables in schema public from authenticated';
    execute 'revoke maintain on all tables in schema public from anon';
  end if;
end;
$$;

-- Marketplace (D06, 16.2): tablas legibles por otras organizaciones según RLS. La Data API solo
-- entrega columnas comerciales: se ocultan los UUID de usuarios (auth.users) que permitirían
-- identificar o correlacionar personas entre organizaciones. Quedan disponibles por RPC donde
-- corresponda. Consecuencia: en estas tablas no se puede usar `select *`; hay que nombrar columnas.
do $$
declare
  r record;
  v_cols text;
begin
  for r in
    select * from (values
      ('supplier_profiles', array['created_by']),
      ('purchase_requests', array['created_by']),
      ('offers',            array['created_by']),
      ('orders',            array['created_by', 'cancelled_by']),
      ('delivery_events',   array['actor_user_id'])
    ) as t(tbl, hidden)
  loop
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
    from pg_catalog.pg_attribute a
    where a.attrelid = ('public.' || r.tbl)::regclass and a.attnum > 0 and not a.attisdropped
      and a.attname <> all (r.hidden);
    execute format('revoke select on public.%I from authenticated', r.tbl);
    execute format('grant select (%s) on public.%I to authenticated', v_cols, r.tbl);
  end loop;
end;
$$;

-- service_role (servidor, scripts locales): acceso completo; ya ignora RLS.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- ---------------------------------------------------------------------------------------------
-- Funciones
-- ---------------------------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;

-- Helpers usados dentro de políticas RLS (se evalúan con el rol del llamante).
grant execute on function
  private.is_member(uuid),
  private.has_role(uuid, text[]),
  private.is_buyer_user(),
  private.profile_is_published(uuid),
  private.request_buyer_org(uuid),
  private.request_supplier_viewer_org(uuid),
  private.can_read_request(uuid)
to authenticated;

-- RPC públicas para usuarios autenticados (cada una valida auth.uid() y membresía).
grant execute on function
  public.my_context(),
  public.create_organization(text, text, text, text),
  public.create_packaging_conversion(jsonb),
  public.report_summary(uuid, date, date),
  public.inventory_balance(uuid),
  public.sync_push(uuid, uuid, jsonb),
  public.sync_pull(uuid, text, int),
  public.sync_bootstrap(uuid),
  public.resolve_sync_conflict(uuid, text),
  public.upsert_supplier_profile(jsonb),
  public.publish_supplier_profile(uuid),
  public.withdraw_supplier_profile(uuid),
  public.upsert_supplier_product(jsonb),
  public.upsert_availability_listing(jsonb),
  public.close_availability_listing(uuid),
  public.upsert_buyer_profile(jsonb),
  public.search_suppliers(jsonb),
  public.get_supplier(uuid),
  public.set_supplier_favorite(uuid, uuid, boolean),
  public.list_supplier_favorites(uuid),
  public.create_purchase_request(jsonb),
  public.publish_purchase_request(uuid),
  public.cancel_purchase_request(uuid),
  public.get_purchase_request(uuid),
  public.list_requests_for_supplier(uuid),
  public.submit_offer(jsonb),
  public.withdraw_offer(uuid),
  public.list_offers_for_request(uuid),
  public.select_offer(uuid, int),
  public.confirm_order(uuid),
  public.record_delivery_event(uuid, jsonb),
  public.complete_order(uuid),
  public.cancel_order(uuid, text),
  public.list_orders(uuid),
  public.buyer_dashboard(uuid)
to authenticated;

-- Solo servidor: demo_reset y prune_change_log (además validan internamente que no haya JWT de usuario).
grant execute on all functions in schema public to service_role;
grant execute on all functions in schema private to service_role;
grant usage on schema private to service_role;
