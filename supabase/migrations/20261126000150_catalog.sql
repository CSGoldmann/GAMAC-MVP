-- HortiNexo · Migración 0150: catálogo compartido (unidades y hortalizas comunes en Chile).
-- IDs fijos para que las apps y las pruebas puedan referenciarlos de forma estable.
-- Ninguna unidad se convierte implícitamente en otra (CA17): las equivalencias se registran
-- explícitamente en packaging_conversions.

insert into public.units (code, name, dimension, decimals) values
  ('kg',      'Kilogramo', 'mass',    3),
  ('unidad',  'Unidad',    'count',   0),
  ('cajon',   'Cajón',     'package', 0),
  ('saco',    'Saco',      'package', 0),
  ('malla',   'Malla',     'package', 0),
  ('atado',   'Atado',     'package', 0),
  ('bandeja', 'Bandeja',   'package', 0),
  ('docena',  'Docena',    'count',   0)
on conflict (code) do update set name = excluded.name, dimension = excluded.dimension, decimals = excluded.decimals;

-- Categorías de gasto (≡ EXPENSE_CATEGORIES de packages/domain/src/assist.ts).
insert into public.expense_categories (code, label, sort_order) values
  ('semillas_plantas',    'Semillas y plantas',    1),
  ('fertilizantes',       'Fertilizantes',         2),
  ('otros_insumos',       'Otros insumos',         3),
  ('mano_obra',           'Mano de obra',          4),
  ('combustible_energia', 'Combustible y energía', 5),
  ('transporte',          'Transporte',            6),
  ('mantenimiento',       'Mantenimiento',         7),
  ('otros',               'Otros',                 8)
on conflict (code) do update set label = excluded.label, sort_order = excluded.sort_order;

insert into public.products (id, name, synonyms, category) values
  ('10000000-0000-4000-8000-000000000001', 'Tomate',           array['tomates', 'tomate larga vida', 'tomate de temporada'], 'Hortaliza de fruto'),
  ('10000000-0000-4000-8000-000000000002', 'Lechuga',          array['lechugas', 'lechuga escarola', 'lechuga costina'],     'Hortaliza de hoja'),
  ('10000000-0000-4000-8000-000000000003', 'Papa',             array['papas', 'patata'],                                     'Tubérculo'),
  ('10000000-0000-4000-8000-000000000004', 'Cebolla',          array['cebollas', 'cebolla guarda'],                          'Bulbo'),
  ('10000000-0000-4000-8000-000000000005', 'Zanahoria',        array['zanahorias'],                                          'Raíz'),
  ('10000000-0000-4000-8000-000000000006', 'Choclo',           array['choclos', 'maíz dulce', 'maiz dulce'],                 'Hortaliza de fruto'),
  ('10000000-0000-4000-8000-000000000007', 'Zapallo italiano', array['zucchini', 'calabacín', 'calabacin'],                  'Hortaliza de fruto'),
  ('10000000-0000-4000-8000-000000000008', 'Zapallo',          array['zapallo camote', 'zapallo guarda', 'calabaza'],        'Hortaliza de fruto'),
  ('10000000-0000-4000-8000-000000000009', 'Pimentón',         array['pimenton', 'pimiento', 'morrón'],                      'Hortaliza de fruto'),
  ('10000000-0000-4000-8000-000000000010', 'Ají',              array['aji', 'ají cristal', 'ají verde'],                     'Hortaliza de fruto'),
  ('10000000-0000-4000-8000-000000000011', 'Poroto verde',     array['porotos verdes', 'vainita', 'judía verde'],            'Legumbre verde'),
  ('10000000-0000-4000-8000-000000000012', 'Arveja',           array['arvejas', 'guisante'],                                 'Legumbre verde'),
  ('10000000-0000-4000-8000-000000000013', 'Haba',             array['habas'],                                               'Legumbre verde'),
  ('10000000-0000-4000-8000-000000000014', 'Ajo',              array['ajos', 'ajo chino', 'ajo rosado'],                     'Bulbo'),
  ('10000000-0000-4000-8000-000000000015', 'Cilantro',         array['culantro'],                                            'Hierba'),
  ('10000000-0000-4000-8000-000000000016', 'Perejil',          array['perejil liso', 'perejil crespo'],                      'Hierba'),
  ('10000000-0000-4000-8000-000000000017', 'Acelga',           array['acelgas'],                                             'Hortaliza de hoja'),
  ('10000000-0000-4000-8000-000000000018', 'Espinaca',         array['espinacas'],                                           'Hortaliza de hoja'),
  ('10000000-0000-4000-8000-000000000019', 'Betarraga',        array['remolacha', 'betabel'],                                'Raíz'),
  ('10000000-0000-4000-8000-000000000020', 'Repollo',          array['repollos', 'col'],                                     'Hortaliza de hoja'),
  ('10000000-0000-4000-8000-000000000021', 'Coliflor',         array['coliflores'],                                          'Inflorescencia'),
  ('10000000-0000-4000-8000-000000000022', 'Brócoli',          array['brocoli', 'brécol'],                                   'Inflorescencia'),
  ('10000000-0000-4000-8000-000000000023', 'Pepino ensalada',  array['pepino', 'pepinos'],                                   'Hortaliza de fruto'),
  ('10000000-0000-4000-8000-000000000024', 'Apio',             array['apios'],                                               'Hortaliza de hoja')
on conflict (id) do update set name = excluded.name, synonyms = excluded.synonyms, category = excluded.category;
