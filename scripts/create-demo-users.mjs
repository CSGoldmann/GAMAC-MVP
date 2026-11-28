#!/usr/bin/env node
// HortiNexo (nombre provisional) · GAMAC
// Crea los 4 usuarios DEMO con email confirmado usando la Admin API de Supabase Auth.
// SOLO para uso local del equipo: la service role key nunca va en clientes ni en el repositorio.
//
// Uso:
//   SUPABASE_URL=https://<proyecto>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<clave> \
//     node scripts/create-demo-users.mjs [--reset]
//
//   --reset  además ejecuta public.demo_reset() vía RPC (service_role).
// Variables opcionales: DEMO_PASSWORD (por defecto la contraseña demo común documentada).
import { createClient } from '@supabase/supabase-js';

const DEMO_USERS = [
  { email: 'productor1@demo.hortinexo.test', full_name: 'Productor DEMO 1' },
  { email: 'productor2@demo.hortinexo.test', full_name: 'Productora DEMO 2' },
  { email: 'empresa1@demo.hortinexo.test', full_name: 'Compradora DEMO 1' },
  { email: 'empresa2@demo.hortinexo.test', full_name: 'Comprador DEMO 2' },
];

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const password = process.env.DEMO_PASSWORD || 'HortiNexo-Demo-2026';
const doReset = process.argv.includes('--reset');

if (!url || !serviceKey) {
  console.error('Faltan variables de entorno: SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.');
  console.error('Ejemplo: SUPABASE_URL=https://xyz.supabase.co SUPABASE_SERVICE_ROLE_KEY=... node scripts/create-demo-users.mjs');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function findUserByEmail(email) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const found = data.users.find((u) => (u.email ?? '').toLowerCase() === email);
    if (found) return found;
    if (data.users.length < 200) return null;
  }
  return null;
}

let failures = 0;
let foreign = 0;
for (const u of DEMO_USERS) {
  const existing = await findUserByEmail(u.email);
  if (existing) {
    // Solo la Admin API (service_role) escribe app_metadata. Sin la marca, la cuenta la creó otra
    // persona (p. ej., registro público con el email demo): demo_reset la ignora y no se usa.
    if (existing.app_metadata?.demo === true) {
      console.log(`= ${u.email} ya existe como cuenta DEMO (id ${existing.id}); no se modifica.`);
    } else {
      foreign++;
      failures++;
      console.error(
        `✗ ${u.email} existe SIN app_metadata.demo (id ${existing.id}): no la creó este script. ` +
          'Elimínala desde el panel de Auth y vuelve a ejecutar; demo_reset no le entregará la organización DEMO.',
      );
    }
    continue;
  }
  const { data, error } = await supabase.auth.admin.createUser({
    email: u.email,
    password,
    email_confirm: true,
    // app_metadata.demo es la marca que exige demo_reset (no se puede fijar desde un registro público).
    app_metadata: { demo: true },
    user_metadata: { full_name: u.full_name, demo: true },
  });
  if (error) {
    failures++;
    console.error(`✗ ${u.email}: ${error.message}`);
  } else {
    console.log(`+ ${u.email} creado (id ${data.user.id}).`);
  }
}

if (doReset && foreign > 0) {
  console.error('✗ No se ejecuta demo_reset: hay cuentas con email demo que no son DEMO (ver arriba).');
} else if (doReset) {
  const { data, error } = await supabase.rpc('demo_reset');
  if (error) {
    failures++;
    console.error(`✗ demo_reset: ${error.message}`);
  } else {
    console.log('demo_reset ejecutado:', JSON.stringify(data));
  }
} else {
  console.log('\nSiguiente paso: en el SQL Editor de Supabase ejecuta  select public.demo_reset();');
  console.log('(o vuelve a correr este script con --reset).');
}
console.log('Recuerda: todos los datos de estas cuentas son ficticios y rotulados DEMO.');
process.exit(failures > 0 ? 1 : 0);
