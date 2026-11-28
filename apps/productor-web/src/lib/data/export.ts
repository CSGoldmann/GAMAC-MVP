/**
 * Exportación CSV (RF17, CA28) desde rpc('export_notebook', { p_organization_id, p_dataset, p_offset, p_limit }):
 * solo el titular (owner) de la organización puede exportar y cada exportación queda auditada en el servidor
 * (spec §5: el colaborador no exporta; §15 «POST /exports autorizado y auditado»). Paginado de a 1000 filas.
 * Formato: UTF-8 con BOM, separador coma, comillas dobles (RFC 4180), decimales con punto,
 * importes en pesos enteros sin separador de miles, fechas comerciales AAAA-MM-DD, eventos
 * técnicos ISO 8601 UTC.
 */
import type { DB } from '../supabase/types';
import { fail, ok, type Result } from '../errors';

const PAGE = 1000;
const MAX_ROWS = 50_000;

type Dataset = 'documents' | 'lines' | 'settlements';

async function fetchAll(sb: DB, orgId: string, dataset: Dataset): Promise<Result<Record<string, unknown>[]>> {
  const rows: Record<string, unknown>[] = [];
  let offset: number | null = 0;
  while (offset !== null && offset < MAX_ROWS) {
    const { data, error } = await sb.rpc('export_notebook', { p_organization_id: orgId, p_dataset: dataset, p_offset: offset, p_limit: PAGE });
    if (error) return fail(error);
    const page = data as { rows?: Record<string, unknown>[]; next_offset?: number | null } | null;
    rows.push(...(page?.rows ?? []));
    offset = page?.next_offset ?? null;
  }
  return ok(rows);
}

export interface ExportColumn {
  key: string;
  header: string;
  description: string;
  get?: (row: Record<string, unknown>) => unknown;
}

export const DOCUMENT_EXPORT_COLUMNS: ExportColumn[] = [
  { key: 'id', header: 'id_documento', description: 'Identificador único del documento (UUID).' },
  { key: 'kind', header: 'tipo', description: 'sale = venta, expense = gasto.' },
  { key: 'occurred_on', header: 'fecha_operacion', description: 'Fecha comercial (AAAA-MM-DD, hora de Chile).' },
  { key: 'due_on', header: 'fecha_vencimiento', description: 'Vencimiento (AAAA-MM-DD) o vacío.' },
  { key: 'counterparty_name', header: 'contraparte', description: 'Nombre libre de la contraparte.' },
  { key: 'contact_id', header: 'id_contacto', description: 'Contacto privado vinculado (UUID) o vacío.' },
  { key: 'total_clp', header: 'total_clp', description: 'Total en pesos chilenos, entero sin separador de miles.' },
  { key: 'status', header: 'estado', description: 'confirmed = vigente, reversed = revertido.' },
  { key: 'document_role', header: 'rol', description: 'normal, reversal (reversa) o replacement (sustituto).' },
  { key: 'reverses_id', header: 'revierte_a', description: 'Documento original que esta reversa anula.' },
  { key: 'replaces_id', header: 'sustituye_a', description: 'Documento revertido que este reemplaza.' },
  { key: 'tax_treatment', header: 'impuestos', description: 'included, excluded o not_specified (no informado).' },
  { key: 'category', header: 'categoria_gasto', description: 'Código de categoría (solo gastos).' },
  { key: 'source', header: 'origen', description: 'manual, mobile (app), web u order (pedido).' },
  { key: 'notes', header: 'notas', description: 'Notas libres.' },
  { key: 'client_recorded_at', header: 'registrado_en_dispositivo_utc', description: 'Hora de registro en el dispositivo (ISO 8601 UTC).' },
  { key: 'created_at_server', header: 'recibido_servidor_utc', description: 'Hora de recepción en el servidor (ISO 8601 UTC).' },
];

export const LINE_EXPORT_COLUMNS: ExportColumn[] = [
  { key: 'document_id', header: 'id_documento', description: 'Documento al que pertenece la línea.' },
  { key: 'line_no', header: 'n_linea', description: 'Orden de la línea dentro del documento.' },
  { key: 'product_id', header: 'id_producto', description: 'Producto del catálogo (UUID) o vacío.' },
  { key: 'product_name', header: 'producto', description: 'Nombre del producto del catálogo.' },
  { key: 'concept', header: 'concepto', description: 'Concepto libre de la línea.' },
  { key: 'quantity', header: 'cantidad', description: 'Cantidad con punto decimal (hasta 4 decimales).' },
  { key: 'unit_code', header: 'unidad', description: 'kg, unidad, cajon, saco, malla, atado, bandeja o docena (sin conversión).' },
  { key: 'unit_price_clp', header: 'precio_unitario_clp', description: 'Precio por unidad en pesos, punto decimal.' },
  { key: 'line_total_clp', header: 'total_linea_clp', description: 'round(cantidad × precio) al peso, entero.' },
  { key: 'category', header: 'categoria', description: 'Categoría de gasto de la línea, si se informó.' },
];

export const SETTLEMENT_EXPORT_COLUMNS: ExportColumn[] = [
  { key: 'id', header: 'id_abono', description: 'Identificador del cobro o pago (UUID).' },
  { key: 'document_id', header: 'id_documento', description: 'Venta (cobro) o gasto (pago) vinculado.' },
  { key: 'kind', header: 'tipo', description: 'receipt = cobro, payment = pago.' },
  { key: 'settlement_role', header: 'rol', description: 'normal o reversal (reversa de un abono).' },
  { key: 'occurred_on', header: 'fecha', description: 'Fecha del abono (AAAA-MM-DD).' },
  { key: 'amount_clp', header: 'monto_clp', description: 'Monto en pesos, entero.' },
  { key: 'method', header: 'medio', description: 'cash (efectivo), transfer (transferencia) u other.' },
  { key: 'status', header: 'estado', description: 'applied (aplicado), in_review (en revisión, no suma) o reversed.' },
  { key: 'reverses_id', header: 'revierte_a', description: 'Abono que esta reversa anula.' },
  { key: 'notes', header: 'notas', description: 'Notas libres.' },
  { key: 'created_at_server', header: 'recibido_servidor_utc', description: 'Hora de recepción en el servidor (ISO 8601 UTC).' },
];

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  // Evita inyección de fórmulas en planillas (=, +, -, @ al inicio en textos).
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: Record<string, unknown>[], columns: ExportColumn[]): string {
  const lines = [columns.map((c) => csvCell(c.header)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvCell(c.get ? c.get(r) : r[c.key])).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

export type ExportKind = 'documentos' | 'lineas' | 'abonos';

export async function buildExport(sb: DB, orgId: string, kind: ExportKind): Promise<Result<{ csv: string; rows: number }>> {
  const spec =
    kind === 'documentos'
      ? { dataset: 'documents' as const, cols: DOCUMENT_EXPORT_COLUMNS }
      : kind === 'lineas'
        ? { dataset: 'lines' as const, cols: LINE_EXPORT_COLUMNS }
        : { dataset: 'settlements' as const, cols: SETTLEMENT_EXPORT_COLUMNS };
  const r = await fetchAll(sb, orgId, spec.dataset);
  if (!r.ok) return r;
  return ok({ csv: toCsv(r.data, spec.cols), rows: r.data.length });
}
