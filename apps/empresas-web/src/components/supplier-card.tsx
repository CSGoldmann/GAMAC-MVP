import Link from 'next/link';
import type { SupplierCard as Card } from '@/lib/data/types';
import { formatDate, formatDayCL, formatQty } from '@/lib/format';
import { IconPin, IconStar, IconTruck } from './icons';
import { ListingKindBadge, Tag } from './ui';

function logistics(s: { offers_pickup: boolean; offers_delivery: boolean }) {
  const parts = [];
  if (s.offers_pickup) parts.push('Retiro en predio');
  if (s.offers_delivery) parts.push('Despacho');
  return parts.length ? parts.join(' · ') : 'Logística no informada';
}

/** Tarjeta de resultado del directorio. Solo datos comerciales publicados por el proveedor. */
export function SupplierCardView({ s, productId }: { s: Card; productId?: string }) {
  const listings = s.availability.slice(0, 3);
  // Conserva el producto filtrado para que «Solicitar cotización» lo preseleccione en la ficha.
  const href = `/proveedores/${s.supplier_profile_id}${productId ? `?producto=${productId}` : ''}`;
  return (
    <article className="card flex flex-col gap-3" aria-labelledby={`sp-${s.supplier_profile_id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 id={`sp-${s.supplier_profile_id}`} className="text-lg font-bold">
          <Link href={href} className="text-leaf">
            {s.trade_name}
          </Link>
        </h3>
        {s.is_favorite ? (
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-tomato">
            <IconStar size={16} filled /> En favoritos
          </span>
        ) : null}
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2">
        <span className="inline-flex items-center gap-1">
          <IconPin size={16} /> {[s.comuna, s.region].filter(Boolean).join(', ') || 'Zona no informada'}
        </span>
        <span className="inline-flex items-center gap-1">
          <IconTruck size={16} /> {logistics(s)}
        </span>
      </p>
      {s.products.length ? (
        <div>
          <p className="text-sm font-semibold text-ink-2">Productos</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {s.products.map((p) => (
              <li key={p.supplier_product_id}>
                <Tag>
                  {p.product_name}
                  {p.variety ? ` (${p.variety})` : ''}
                </Tag>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <p className="text-sm font-semibold text-ink-2">Disponibilidad publicada</p>
        {listings.length === 0 ? (
          <p className="mt-1 font-semibold">Sin disponibilidad publicada</p>
        ) : (
          <ul className="mt-1 space-y-2">
            {listings.map((l) => (
              <li key={l.listing_id} className="flex flex-col gap-1">
                <span>
                  <span className="font-semibold">{l.product_name}</span>
                  {l.variety ? ` (${l.variety})` : ''}: {formatQty(l.quantity, l.unit_code)}
                  <span className="text-ink-2">
                    {' '}
                    · desde {formatDate(l.available_from)}
                    {l.available_until ? ` hasta ${formatDate(l.available_until)}` : ''}
                  </span>
                </span>
                <span>
                  <ListingKindBadge kind={l.kind} />
                </span>
              </li>
            ))}
            {s.availability.length > listings.length ? (
              <li className="text-sm text-ink-2">y {s.availability.length - listings.length} publicaciones más en la ficha</li>
            ) : null}
          </ul>
        )}
      </div>
      <p className="mt-auto text-sm text-ink-2">
        Ficha actualizada el {formatDayCL(s.updated_at)} · Información declarada por el proveedor
      </p>
    </article>
  );
}
