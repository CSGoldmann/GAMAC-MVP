import type { Metadata } from 'next';
import { requireProducer } from '@/lib/session';
import { getInventoryBalance, recentMovements } from '@/lib/data/inventory';
import { listProducts } from '@/lib/data/catalog';
import { formatDate, qty, todayCL } from '@/lib/format';
import { MOVEMENT_LABELS } from '@/lib/labels';
import { Alert, DataTable, EmptyState, ErrorAlert, PageHeader, SectionTitle, StatusBadge, td, th } from '@/components/ui';
import { InventoryForm } from './inventory-forms';

export const metadata: Metadata = { title: 'Cosechas e inventario' };

const SOURCE_TYPE_LABELS: Record<string, string> = {
  manual: 'Manual',
  harvest_lot: 'Cosecha',
  document_line: 'Venta del cuaderno',
  document_reversal: 'Reversa de venta',
  order: 'Pedido',
};

export default async function InventoryPage() {
  const s = await requireProducer();
  if (!s.org.inventory_enabled) {
    return (
      <>
        <PageHeader title="Cosechas e inventario" />
        <Alert tone="info" title="El inventario no está habilitado para esta organización">
          <p>
            Sin inventario, los pedidos confirmados <strong>solo registran el compromiso comercial</strong>: no se reserva ni se descuenta
            stock, y no se muestra «stock reservado».
          </p>
          <p className="mt-1">Puedes seguir publicando disponibilidad declarada o cosecha estimada en «Perfil comercial».</p>
        </Alert>
      </>
    );
  }

  const [bal, moves, products] = await Promise.all([
    getInventoryBalance(s.sb, s.org.organization_id),
    recentMovements(s.sb, s.org.organization_id, 30),
    s.canWrite ? listProducts(s.sb) : Promise.resolve(null),
  ]);
  const hasDiscrepancy = bal.ok && bal.data.items.some((i) => i.discrepancy);

  return (
    <>
      <PageHeader
        title="Cosechas e inventario"
        description="Existencia = cosechas y entradas − salidas (ventas, pedidos entregados, mermas). Disponible = existencia − reservas de pedidos confirmados. Por producto y unidad, sin conversiones."
      />
      {!bal.ok ? (
        <ErrorAlert error={bal.error} />
      ) : (
        <>
          {hasDiscrepancy ? (
            <div className="mb-4">
              <Alert tone="error" title="Hay discrepancias de inventario">
                La existencia o el disponible quedó bajo cero (por ejemplo, se vendió más de lo cosechado registrado). Las salidas se
                conservan para no perder información; registra un ajuste o la cosecha que faltó. Mientras exista, no se pueden confirmar
                pedidos de ese producto.
              </Alert>
            </div>
          ) : null}
          {bal.data.items.length === 0 ? (
            <EmptyState title="Sin movimientos de inventario.">Registra tu primera cosecha.</EmptyState>
          ) : (
            <DataTable caption="Saldo de inventario por producto y unidad">
              <thead>
                <tr>
                  <th scope="col" className={th}>Producto</th>
                  <th scope="col" className={`${th} text-right`}>Existencia</th>
                  <th scope="col" className={`${th} text-right`}>Reservado por pedidos</th>
                  <th scope="col" className={`${th} text-right`}>Disponible</th>
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody>
                {bal.data.items.map((i) => (
                  <tr key={`${i.product_id}-${i.unit_code}`}>
                    <td className={td}>{i.product_name}</td>
                    <td className={`${td} text-right tabular-nums`}>{qty(i.on_hand, i.unit_code)}</td>
                    <td className={`${td} text-right tabular-nums`}>{qty(i.reserved, i.unit_code)}</td>
                    <td className={`${td} text-right font-semibold tabular-nums`}>{qty(i.available, i.unit_code)}</td>
                    <td className={td}>{i.discrepancy ? <StatusBadge tone="error">Discrepancia</StatusBadge> : <StatusBadge tone="success">Cuadrado</StatusBadge>}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
        </>
      )}

      {s.canWrite && products ? (
        products.ok ? (
          <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
            <InventoryForm mode="harvest" products={products.data.map((p) => ({ id: p.id, name: p.name }))} today={todayCL()} />
            <InventoryForm mode="movement" products={products.data.map((p) => ({ id: p.id, name: p.name }))} today={todayCL()} />
          </div>
        ) : (
          <ErrorAlert error={products.error} title="No se pudo cargar el catálogo" />
        )
      ) : null}

      <section className="mt-8" aria-labelledby="movimientos">
        <SectionTitle id="movimientos">Últimos movimientos</SectionTitle>
        {!moves.ok ? (
          <ErrorAlert error={moves.error} />
        ) : moves.data.length === 0 ? (
          <p className="text-ink-muted">Sin movimientos.</p>
        ) : (
          <DataTable caption="Últimos movimientos de inventario">
            <thead>
              <tr>
                <th scope="col" className={th}>Fecha</th>
                <th scope="col" className={th}>Producto</th>
                <th scope="col" className={th}>Movimiento</th>
                <th scope="col" className={`${th} text-right`}>Cantidad</th>
                <th scope="col" className={th}>Origen / nota</th>
              </tr>
            </thead>
            <tbody>
              {moves.data.map((m) => (
                <tr key={m.id}>
                  <td className={td}>{formatDate(m.occurred_on)}</td>
                  <td className={td}>{m.products?.name ?? '—'}</td>
                  <td className={td}>{MOVEMENT_LABELS[m.kind] ?? m.kind}</td>
                  <td className={`${td} text-right tabular-nums`}>{qty(m.quantity, m.unit_code)}</td>
                  <td className={td}>
                    {SOURCE_TYPE_LABELS[m.source_type] ?? m.source_type}
                    {m.note ? <span className="block text-sm text-ink-muted">{m.note}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </section>
    </>
  );
}
