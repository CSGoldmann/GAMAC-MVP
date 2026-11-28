import type { Metadata } from 'next';
import Link from 'next/link';
import { UNITS, UNIT_CODES, formatDecimal, parseDecimalInput } from '@hortinexo/domain';
import { requireBuyer } from '@/lib/data/context';
import { listProducts } from '@/lib/data/catalog';
import { listDirectoryZones, searchSuppliers } from '@/lib/data/suppliers';
import { load } from '@/lib/data/load';
import type { SearchFilters } from '@/lib/data/types';
import { REGIONS } from '@/lib/regions';
import { comunasFor, resolveComuna, type DirectoryZone } from '@/lib/zones';
import { EmptyState, LoadError, Notice, PageHeader } from '@/components/ui';
import { SupplierCardView } from '@/components/supplier-card';

export const metadata: Metadata = { title: 'Buscar proveedores' };
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 12;
type SP = Record<string, string | string[] | undefined>;

const str = (v: string | string[] | undefined) => (typeof v === 'string' ? v.trim() : '');
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

function parseFilters(sp: SP, zones: DirectoryZone[]): { filters: SearchFilters; problems: string[]; raw: Record<string, string> } {
  const raw = {
    q: str(sp.q),
    product_id: str(sp.producto),
    region: str(sp.region),
    comuna: str(sp.comuna),
    available_from: str(sp.desde),
    available_to: str(sp.hasta),
    unit_code: str(sp.unidad),
    min_quantity: str(sp.cantidad),
    logistics: str(sp.logistica),
    only_available: str(sp.con_disponibilidad),
  };
  const problems: string[] = [];
  const filters: SearchFilters = { limit: PAGE_SIZE };
  if (raw.q) filters.q = raw.q.slice(0, 80);
  if (raw.product_id && isUuid(raw.product_id)) filters.product_id = raw.product_id;
  if (raw.region && (REGIONS as readonly string[]).includes(raw.region)) filters.region = raw.region;
  // Texto libre → comuna tal como figura en las fichas (el servidor también compara normalizado).
  if (raw.comuna) filters.comuna = resolveComuna(raw.comuna.slice(0, 80), zones, filters.region);
  if (raw.available_from) {
    if (isDate(raw.available_from)) filters.available_from = raw.available_from;
    else problems.push('La fecha «disponible desde» no es válida.');
  }
  if (raw.available_to) {
    if (isDate(raw.available_to)) filters.available_to = raw.available_to;
    else problems.push('La fecha «disponible hasta» no es válida.');
  }
  if (filters.available_from && filters.available_to && filters.available_to < filters.available_from) {
    problems.push('La ventana de disponibilidad termina antes de comenzar.');
  }
  if (raw.unit_code && (UNIT_CODES as string[]).includes(raw.unit_code)) filters.unit_code = raw.unit_code;
  if (raw.min_quantity) {
    if (!filters.unit_code) {
      problems.push('Para filtrar por cantidad mínima elige también la unidad: no se comparan unidades distintas.');
    } else {
      try {
        const scaled = parseDecimalInput(raw.min_quantity);
        if (scaled <= 0n) problems.push('La cantidad mínima debe ser mayor que cero.');
        else filters.min_quantity = formatDecimal(scaled);
      } catch {
        problems.push('La cantidad mínima no es un número válido (usa coma para decimales, p. ej. 12,5).');
      }
    }
  }
  if (raw.logistics === 'pickup' || raw.logistics === 'delivery') filters.logistics = raw.logistics;
  if (raw.only_available === '1') filters.only_available = true;
  const offset = Number.parseInt(str(sp.offset), 10);
  if (Number.isFinite(offset) && offset > 0) filters.offset = offset;
  return { filters, problems, raw };
}

function pageHref(sp: SP, offset: number) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === 'string' && v && k !== 'offset') params.set(k, v);
  if (offset > 0) params.set('offset', String(offset));
  const q = params.toString();
  return `/proveedores${q ? `?${q}` : ''}`;
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireBuyer();
  const sp = await searchParams;
  const [productsRes, zonesRes] = await Promise.all([load(() => listProducts()), load(() => listDirectoryZones())]);
  const zones = zonesRes.ok ? zonesRes.data : [];
  const { filters, problems, raw } = parseFilters(sp, zones);
  const comunaOptions = comunasFor(zones, filters.region);
  const products = productsRes.ok ? productsRes.data : [];
  const results = problems.length ? null : await load(() => searchSuppliers(filters));
  const offset = filters.offset ?? 0;

  return (
    <>
      <PageHeader
        title="Buscar proveedores"
        description="Directorio de fichas publicadas voluntariamente por productores. Las cantidades y fechas son las que cada proveedor declaró; no se muestra disponibilidad que no haya publicado."
      />

      <form method="get" className="card mb-6 grid gap-4 md:grid-cols-2 lg:grid-cols-4" role="search" aria-label="Filtros del directorio">
        <div className="lg:col-span-2">
          <label htmlFor="q" className="field-label">
            Texto libre
          </label>
          <span id="q-hint" className="field-hint">
            Nombre comercial, producto, variedad o sinónimo
          </span>
          <input id="q" name="q" defaultValue={raw.q} className="input" aria-describedby="q-hint" />
        </div>
        <div>
          <label htmlFor="producto" className="field-label">
            Producto del catálogo
          </label>
          <span className="field-hint">&nbsp;</span>
          <select id="producto" name="producto" defaultValue={raw.product_id} className="input">
            <option value="">Todos</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="logistica" className="field-label">
            Logística
          </label>
          <span className="field-hint">&nbsp;</span>
          <select id="logistica" name="logistica" defaultValue={raw.logistics} className="input">
            <option value="">Cualquiera</option>
            <option value="pickup">Ofrece retiro</option>
            <option value="delivery">Ofrece despacho</option>
          </select>
        </div>
        <div>
          <label htmlFor="region" className="field-label">
            Región
          </label>
          <select id="region" name="region" defaultValue={raw.region} className="input">
            <option value="">Todas</option>
            {REGIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="comuna" className="field-label">
            Comuna
          </label>
          <input
            id="comuna"
            name="comuna"
            defaultValue={filters.comuna ?? raw.comuna}
            className="input"
            list="comunas-directorio"
            autoComplete="off"
            aria-describedby="comuna-hint"
          />
          <datalist id="comunas-directorio">
            {comunaOptions.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <span id="comuna-hint" className="field-hint mt-1">
            {comunaOptions.length
              ? 'Elige una de la lista; da igual mayúsculas o tildes'
              : 'Da igual mayúsculas o tildes'}
          </span>
        </div>
        <div>
          <label htmlFor="desde" className="field-label">
            Disponible desde
          </label>
          <input id="desde" name="desde" type="date" defaultValue={raw.available_from} className="input" />
        </div>
        <div>
          <label htmlFor="hasta" className="field-label">
            Disponible hasta
          </label>
          <input id="hasta" name="hasta" type="date" defaultValue={raw.available_to} className="input" />
        </div>
        <div>
          <label htmlFor="unidad" className="field-label">
            Unidad
          </label>
          <select id="unidad" name="unidad" defaultValue={raw.unit_code} className="input">
            <option value="">Cualquiera</option>
            {UNIT_CODES.map((u) => (
              <option key={u} value={u}>
                {UNITS[u].name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="cantidad" className="field-label">
            Cantidad mínima publicada
          </label>
          <input
            id="cantidad"
            name="cantidad"
            inputMode="decimal"
            defaultValue={raw.min_quantity}
            className="input"
            aria-describedby="cantidad-hint"
          />
          <span id="cantidad-hint" className="field-hint mt-1">
            Requiere elegir unidad
          </span>
        </div>
        <div className="flex items-center gap-3 md:col-span-2">
          <input
            id="con_disponibilidad"
            name="con_disponibilidad"
            type="checkbox"
            value="1"
            defaultChecked={raw.only_available === '1'}
            className="h-6 w-6 accent-leaf"
          />
          <label htmlFor="con_disponibilidad" className="font-semibold">
            Solo con disponibilidad publicada
          </label>
        </div>
        <div className="flex flex-wrap items-end gap-2 md:col-span-2 lg:justify-end">
          <button type="submit" className="btn btn-primary">
            Buscar
          </button>
          <Link href="/proveedores" className="btn btn-secondary">
            Limpiar filtros
          </Link>
        </div>
      </form>

      {!productsRes.ok ? (
        <div className="mb-4">
          <Notice tone="warn">No se pudo cargar el catálogo de productos; puedes buscar por texto libre.</Notice>
        </div>
      ) : null}

      {problems.length ? (
        <Notice tone="error" title="Revisa los filtros" role="alert">
          <ul className="list-disc pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Notice>
      ) : results && !results.ok ? (
        <LoadError message={results.message} />
      ) : results && results.ok ? (
        <section aria-labelledby="resultados">
          <h2 id="resultados" className="mb-3 text-xl font-bold">
            Resultados
          </h2>
          <p className="mb-4 text-sm text-ink-2" role="status">
            {results.data.items.length === 0
              ? 'Sin resultados'
              : `Mostrando ${offset + 1}–${offset + results.data.items.length}`}
            {filters.only_available || filters.unit_code || filters.available_from || filters.available_to
              ? ' · solo proveedores con una publicación vigente que cumple los filtros'
              : ' · se incluyen fichas sin disponibilidad publicada'}
          </p>
          {results.data.items.length === 0 ? (
            <EmptyState title="No encontramos proveedores con esos filtros">
              {filters.comuna && zonesRes.ok && !comunasFor(zones).includes(filters.comuna) ? (
                <p className="mb-2 font-semibold text-ink">
                  Ninguna ficha publicada indica la comuna «{filters.comuna}».
                </p>
              ) : null}
              Prueba con otra región, quita la cantidad mínima o publica una solicitud abierta para que los proveedores
              te respondan.
              <div className="mt-4">
                <Link href="/solicitudes/nueva" className="btn btn-secondary">
                  Crear solicitud abierta
                </Link>
              </div>
            </EmptyState>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2">
              {results.data.items.map((s) => (
                <li key={s.supplier_profile_id} className="flex">
                  <SupplierCardView s={s} productId={filters.product_id} />
                </li>
              ))}
            </ul>
          )}
          <nav aria-label="Paginación" className="mt-6 flex flex-wrap justify-between gap-2">
            {offset > 0 ? (
              <Link href={pageHref(sp, Math.max(0, offset - PAGE_SIZE))} className="btn btn-secondary">
                ← Anteriores
              </Link>
            ) : (
              <span />
            )}
            {results.data.next_offset !== null ? (
              <Link href={pageHref(sp, results.data.next_offset)} className="btn btn-secondary">
                Siguientes →
              </Link>
            ) : null}
          </nav>
        </section>
      ) : null}
    </>
  );
}
