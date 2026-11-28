/**
 * Valores iniciales de producto y unidad en /solicitudes/nueva (EW-02). Módulo puro (sin
 * dependencias) para poder probarlo desde la prueba de contrato.
 */

/** product_id → unidades que el proveedor publica (un producto puede tener varias variedades). */
export function supplierUnitsByProduct(products: { product_id: string; unit_codes: string[] }[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const p of products) {
    const units = out[p.product_id] ?? [];
    for (const u of p.unit_codes) if (!units.includes(u)) units.push(u);
    out[p.product_id] = units;
  }
  return out;
}

/**
 * Producto: el que el comprador venía filtrando (?producto=) si existe en el catálogo; si no, el
 * único producto del proveedor; si hay varios, ninguno (elección explícita). Nunca «el primero
 * alfabético». Unidad: solo si el proveedor publica ese producto en una única unidad.
 */
export function pickRequestDefaults(args: {
  catalogIds: ReadonlySet<string>;
  supplierUnits: Record<string, string[]>;
  requestedProduct?: string | null;
}): { product: string; unit: string } {
  const { catalogIds, supplierUnits, requestedProduct } = args;
  const supplierProductIds = Object.keys(supplierUnits).filter((id) => catalogIds.has(id));
  const product =
    requestedProduct && catalogIds.has(requestedProduct)
      ? requestedProduct
      : supplierProductIds.length === 1
        ? supplierProductIds[0]!
        : '';
  const offered = supplierUnits[product] ?? [];
  return { product, unit: offered.length === 1 ? offered[0]! : '' };
}
