#!/usr/bin/env node
/**
 * Copia packages/domain/src → apps/mobile/src/domain (la app Expo vive fuera del workspace y
 * debe ser autocontenida para Expo Snack). Borra el destino primero y agrega a cada archivo
 * .ts/.tsx/.js la cabecera «// GENERADO — no editar; fuente: packages/domain».
 *
 * Verifica que el dominio solo use imports relativos que no salgan de src/.
 *
 * Uso:
 *   node scripts/sync-mobile-domain.mjs              # destino por defecto
 *   node scripts/sync-mobile-domain.mjs --dest <dir> # destino alternativo (p. ej., pruebas)
 *   node scripts/sync-mobile-domain.mjs --check      # solo valida imports, no copia
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HEADER = '// GENERADO — no editar; fuente: packages/domain';
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const srcRoot = join(repoRoot, 'packages', 'domain', 'src');

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const destIdx = args.indexOf('--dest');
const dest = destIdx >= 0 && args[destIdx + 1] ? resolve(process.cwd(), args[destIdx + 1]) : join(repoRoot, 'apps', 'mobile', 'src', 'domain');

if (!existsSync(srcRoot)) {
  console.error(`No existe ${srcRoot}`);
  process.exit(1);
}

/** @returns {string[]} rutas absolutas de archivos bajo dir */
function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const CODE_RE = /\.(ts|tsx|js|mjs)$/;
const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm;

const files = walk(srcRoot);
const problems = [];
for (const file of files) {
  if (!CODE_RE.test(file)) continue;
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(IMPORT_RE)) {
    const spec = m[1] ?? m[2] ?? m[3];
    if (!spec) continue;
    const rel = relative(srcRoot, file);
    if (!spec.startsWith('./') && !spec.startsWith('../')) {
      problems.push(`${rel}: import no relativo «${spec}» (el dominio no puede tener dependencias)`);
      continue;
    }
    const target = resolve(dirname(file), spec);
    if (target !== srcRoot && !target.startsWith(srcRoot + sep)) problems.push(`${rel}: import «${spec}» sale de packages/domain/src`);
  }
}
if (problems.length > 0) {
  console.error('Imports inválidos en packages/domain/src:\n  ' + problems.join('\n  '));
  process.exit(1);
}
if (checkOnly) {
  console.log(`OK: ${files.length} archivos con imports relativos válidos.`);
  process.exit(0);
}

rmSync(dest, { recursive: true, force: true });
let count = 0;
for (const file of files) {
  const rel = relative(srcRoot, file);
  const out = join(dest, rel);
  mkdirSync(dirname(out), { recursive: true });
  if (CODE_RE.test(file)) {
    writeFileSync(out, `${HEADER}\n${readFileSync(file, 'utf8')}`);
  } else {
    writeFileSync(out, readFileSync(file));
  }
  count++;
}
console.log(`Copiados ${count} archivos de packages/domain/src → ${relative(repoRoot, dest) || dest}`);
