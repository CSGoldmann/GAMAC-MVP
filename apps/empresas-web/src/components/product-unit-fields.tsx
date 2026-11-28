'use client';

import { useState } from 'react';
import { UNITS, UNIT_CODES, isUnitCode } from '@hortinexo/domain';

const unitName = (u: string) => (isUnitCode(u) ? UNITS[u].name : u);

/**
 * Producto + unidad de una solicitud. La unidad queda ligada al producto elegido: si la
 * cotización es dirigida y el proveedor publica ese producto, se ofrecen primero sus unidades y,
 * al cambiar de producto, una unidad que no corresponda se limpia para obligar a elegir de nuevo
 * (evita «200 unidades de tomate» heredadas de otro producto). No hay preselección implícita.
 */
export function ProductUnitFields({
  catalog,
  supplierName,
  supplierUnits,
  defaultProduct,
  defaultUnit,
}: {
  catalog: { id: string; name: string }[];
  supplierName: string | null;
  /** product_id → unidades que el proveedor publica para ese producto. */
  supplierUnits: Record<string, string[]>;
  defaultProduct: string;
  defaultUnit: string;
}) {
  const [product, setProduct] = useState(defaultProduct);
  const [unit, setUnit] = useState(defaultUnit);
  const offered = supplierUnits[product] ?? [];
  const others = UNIT_CODES.filter((u) => !offered.includes(u));
  const supplierProducts = catalog.filter((p) => p.id in supplierUnits);
  const rest = catalog.filter((p) => !(p.id in supplierUnits));
  const productName = catalog.find((p) => p.id === product)?.name ?? '';

  function onProductChange(next: string) {
    setProduct(next);
    const nextOffered = supplierUnits[next] ?? [];
    if (nextOffered.length === 1) setUnit(nextOffered[0]!);
    else if (nextOffered.length > 1 && !nextOffered.includes(unit)) setUnit('');
    else if (nextOffered.length === 0 && supplierName) setUnit('');
  }

  let hint: string;
  if (!product) hint = 'Elige primero el producto.';
  else if (offered.length) hint = `${supplierName} publica ${productName.toLowerCase()} en: ${offered.map(unitName).join(', ')}.`;
  else if (supplierName) hint = `${supplierName} no publica ${productName.toLowerCase()} en su ficha; elige la unidad que necesitas.`;
  else hint = 'Las ofertas deberán usar esta misma unidad; no se convierte cajón a kilo.';

  return (
    <>
      <div>
        <label htmlFor="product_id" className="field-label">
          Producto <span aria-hidden="true">*</span>
        </label>
        <select
          id="product_id"
          name="product_id"
          required
          value={product}
          onChange={(e) => onProductChange(e.target.value)}
          className="input"
        >
          <option value="">Elige un producto</option>
          {supplierName && supplierProducts.length ? (
            <optgroup label={`Productos de ${supplierName}`}>
              {supplierProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          ) : null}
          <optgroup label={supplierName ? 'Resto del catálogo' : 'Catálogo'}>
            {rest.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        </select>
      </div>
      <div>
        <label htmlFor="unit_code" className="field-label">
          Unidad <span aria-hidden="true">*</span>
        </label>
        <select
          id="unit_code"
          name="unit_code"
          required
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          className="input"
          aria-describedby="unit-hint"
        >
          <option value="">Elige una unidad</option>
          {offered.length ? (
            <>
              <optgroup label="Unidades que publica el proveedor">
                {offered.map((u) => (
                  <option key={u} value={u}>
                    {unitName(u)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Otras unidades">
                {others.map((u) => (
                  <option key={u} value={u}>
                    {unitName(u)}
                  </option>
                ))}
              </optgroup>
            </>
          ) : (
            UNIT_CODES.map((u) => (
              <option key={u} value={u}>
                {unitName(u)}
              </option>
            ))
          )}
        </select>
        <span id="unit-hint" className="field-hint mt-1" aria-live="polite">
          {hint}
        </span>
      </div>
    </>
  );
}
