#!/usr/bin/env node
// HortiNexo (nombre provisional) · GAMAC
// Genera supabase/dist/hortinexo_all.sql = migraciones en orden + seed.sql, listo para pegar en el
// SQL Editor de un proyecto Supabase NUEVO (no es idempotente sobre una base ya migrada).
//
// Uso:  node scripts/bundle-sql.mjs        (o: pnpm db:bundle)
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = join(root, 'supabase', 'migrations');
const seedPath = join(root, 'supabase', 'seed.sql');
export const bundlePath = join(root, 'supabase', 'dist', 'hortinexo_all.sql');

/** Devuelve el SQL combinado (migraciones ordenadas por nombre + seed). */
export function buildBundle({ includeSeed = true } = {}) {
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  const parts = [
    '-- =============================================================================================',
    '-- HortiNexo (nombre provisional) · GAMAC — SQL combinado para el SQL Editor de Supabase.',
    '-- Generado por scripts/bundle-sql.mjs. NO editar a mano: editar supabase/migrations/*.sql.',
    '-- Aplicar UNA vez sobre un proyecto nuevo. Datos demo: ficticios y rotulados DEMO.',
    `-- Migraciones incluidas: ${files.join(', ')}`,
    '-- =============================================================================================',
    '',
  ];
  for (const f of files) {
    parts.push(`-- >>> ${f}`);
    parts.push(readFileSync(join(migrationsDir, f), 'utf8').trimEnd());
    parts.push(`-- <<< ${f}`, '');
  }
  if (includeSeed) {
    parts.push('-- >>> seed.sql');
    parts.push(readFileSync(seedPath, 'utf8').trimEnd());
    parts.push('-- <<< seed.sql', '');
  }
  return { sql: parts.join('\n'), files };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { sql, files } = buildBundle();
  mkdirSync(dirname(bundlePath), { recursive: true });
  writeFileSync(bundlePath, sql, 'utf8');
  console.log(`Generado ${bundlePath} (${files.length} migraciones + seed, ${Buffer.byteLength(sql)} bytes).`);
  console.log('Pégalo en Supabase → SQL Editor de un proyecto nuevo. Luego crea los usuarios demo');
  console.log('(node scripts/create-demo-users.mjs) y ejecuta: select public.demo_reset();');
}
