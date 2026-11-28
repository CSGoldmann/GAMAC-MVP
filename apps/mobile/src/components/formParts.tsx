/**
 * Piezas comunes de los formularios de «Anotar»: fecha con atajos, producto del catálogo
 * descargado, contraparte (contactos recientes o texto libre) y aviso de guardado local.
 */

import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LOCAL_STATUS_DESCRIPTIONS, SAVED_LOCAL_MESSAGE, type LocalRecord } from '../domain';
import type { SaveFailure } from '../lib/commandErrors';
import { isoToInput } from '../lib/forms';
import { todayISO } from '../lib/dates';
import { recentCounterparties, type LocalSnapshot, type Product } from '../lib/localData';
import { useApp } from '../state/AppContext';
import { TOUCH, colors, font, space } from '../theme';
import { Button, Field, Icon, Notice, P, StatusBadge, styles as ui } from './ui';

/** Fecha de ayer en Chile ('AAAA-MM-DD'). */
function yesterdayISO(): string {
  const [y, m, d] = todayISO().split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return dt.toISOString().slice(0, 10);
}

export function DateField({ label, value, onChange, error, help, optional }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; help?: string; optional?: boolean }) {
  return (
    <View style={{ gap: 6 }}>
      <Field
        label={label}
        value={value}
        onChangeText={onChange}
        placeholder="DD-MM-AAAA"
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        error={error}
        help={help ?? (optional ? 'Opcional. Formato DD-MM-AAAA.' : 'Formato DD-MM-AAAA.')}
      />
      <View style={ui.chips}>
        <SmallChip label="Hoy" onPress={() => onChange(isoToInput(todayISO()))} />
        <SmallChip label="Ayer" onPress={() => onChange(isoToInput(yesterdayISO()))} />
        {optional && value ? <SmallChip label="Sin fecha" onPress={() => onChange('')} /> : null}
      </View>
    </View>
  );
}

export function SmallChip({ label, onPress, selected, icon }: { label: string; onPress: () => void; selected?: boolean; icon?: React.ComponentProps<typeof Icon>['name'] }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: Boolean(selected) }}
      onPress={onPress}
      style={[ui.chip, selected && ui.chipSelected]}
    >
      {selected ? <Icon name="check" size={18} color={colors.onPrimary} /> : icon ? <Icon name={icon} size={18} color={colors.primary} /> : null}
      <Text style={[ui.chipText, selected && { color: colors.onPrimary }]}>{label}</Text>
    </Pressable>
  );
}

/** Producto del catálogo descargado (buscador + botones grandes). */
export function ProductPicker({
  products,
  value,
  onChange,
  error,
  label = 'Producto',
  allowOther,
}: {
  products: Product[];
  value: string | null;
  onChange: (id: string | null) => void;
  error?: string | null;
  label?: string;
  /** Muestra la opción «Otro (escribir concepto)». */
  allowOther?: boolean;
}) {
  const [query, setQuery] = useState('');
  const selected = products.find((p) => p.id === value) ?? null;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? products.filter((p) => p.name.toLowerCase().includes(q) || (p.synonyms ?? []).some((s) => s.toLowerCase().includes(q)))
      : products;
    return list.slice(0, 12);
  }, [products, query]);

  if (products.length === 0) {
    return (
      <View style={{ gap: 6 }}>
        <Text style={ui.label}>{label}</Text>
        <Notice kind="info" title="Catálogo no descargado">
          {`Aún no hay productos en este teléfono. Sincroniza una vez con conexión para descargar el catálogo.${allowOther ? ' Mientras tanto, escribe el producto como concepto.' : ''}`}
        </Notice>
      </View>
    );
  }

  return (
    <View style={{ gap: 6 }}>
      <Text style={ui.label}>{label}</Text>
      {selected ? (
        <View style={local.selectedRow}>
          <Icon name="check-circle" color={colors.success} />
          <Text style={[ui.p, { flex: 1, fontWeight: '700' }]}>{selected.name}</Text>
          <Button label="Cambiar" variant="ghost" onPress={() => onChange(null)} style={{ minHeight: TOUCH }} />
        </View>
      ) : (
        <>
          {products.length > 12 ? <Field label="Buscar producto" value={query} onChangeText={setQuery} placeholder="Ej.: tomate" autoCapitalize="none" /> : null}
          <View style={ui.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
            {filtered.map((p) => (
              <SmallChip key={p.id} label={p.name} onPress={() => onChange(p.id)} />
            ))}
            {allowOther ? <SmallChip label="Otro (escribir)" icon="pencil" onPress={() => onChange(null)} /> : null}
          </View>
          {filtered.length === 0 ? <P small muted>No hay productos con ese nombre en el catálogo descargado.</P> : null}
        </>
      )}
      {error ? (
        <View style={ui.errorRow}>
          <Icon name="alert-circle" size={18} color={colors.error} />
          <Text style={ui.errorText}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Contraparte: botones con las recientes + nombre libre (no obliga a crear contacto). */
export function CounterpartyPicker({
  snap,
  kind,
  name,
  contactId,
  onChange,
  label,
  error,
}: {
  snap: LocalSnapshot | null;
  kind: 'sale' | 'expense';
  name: string;
  contactId: string | null;
  onChange: (v: { name: string; contactId: string | null }) => void;
  label: string;
  error?: string | null;
}) {
  const recent = snap ? recentCounterparties(snap, kind) : [];
  return (
    <View style={{ gap: 6 }}>
      {recent.length > 0 ? (
        <>
          <Text style={ui.label}>{`${label}: recientes`}</Text>
          <View style={ui.chips}>
            {recent.map((r) => (
              <SmallChip
                key={r.key}
                label={r.label}
                selected={(r.contactId && r.contactId === contactId) || (!r.contactId && !contactId && r.label === name)}
                onPress={() => onChange({ name: r.label, contactId: r.contactId })}
              />
            ))}
          </View>
        </>
      ) : null}
      <Field
        label={label}
        value={name}
        onChangeText={(t) => onChange({ name: t, contactId: null })}
        placeholder="Nombre (opcional)"
        help={contactId ? 'Contacto guardado en este teléfono.' : 'Opcional. Puedes escribir cualquier nombre.'}
        error={error}
        maxLength={160}
      />
    </View>
  );
}

export const MEMORY_ONLY_TITLE = 'Anotado solo en memoria: se pierde al cerrar la app';

/**
 * Aviso tras guardar: SOLO se muestra si la transacción local confirmó (CA10). Si el
 * almacenamiento es la memoria de respaldo (no persiste), NO se dice «Guardado en este
 * teléfono» (14.2): se advierte que se pierde al cerrar (L2).
 */
export function SavedNotice({ record, extra, children }: { record: LocalRecord; extra?: string | null; children?: React.ReactNode }) {
  const app = useApp();
  const memoryOnly = app.storage?.kind === 'memory-fallback';
  return (
    <View style={{ gap: space.sm }} accessibilityLiveRegion="polite">
      <Notice kind={memoryOnly ? 'warning' : 'success'} title={memoryOnly ? MEMORY_ONLY_TITLE : SAVED_LOCAL_MESSAGE}>
        <View style={{ gap: 6 }}>
          <StatusBadge status={record.sync_status} />
          <Text style={ui.noticeText}>{LOCAL_STATUS_DESCRIPTIONS[record.sync_status]}</Text>
          {memoryOnly ? <Text style={ui.noticeText}>Este dispositivo no permite guardar datos de forma permanente. Sincroniza ahora (con conexión) para no perderlo.</Text> : null}
          {extra ? <Text style={ui.noticeText}>{extra}</Text> : null}
        </View>
      </Notice>
      {children}
    </View>
  );
}

/** Error al guardar: no se muestra éxito y el formulario conserva lo escrito. */
export function SaveErrorNotice({ failure }: { failure: SaveFailure | null }) {
  if (!failure) return null;
  return (
    <Notice kind="error" title={failure.storage ? 'No se guardó en este teléfono' : 'Revisa el formulario'}>
      {failure.message}
    </Notice>
  );
}

/** Mapea el campo informado por el dominio a un campo del formulario. */
export function errorFor(failure: SaveFailure | null, ...fields: string[]): string | null {
  if (!failure?.field) return null;
  return fields.some((f) => failure.field === f || failure.field!.endsWith(`.${f}`)) ? failure.message : null;
}

export function TotalPreview({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={local.total} accessibilityLabel={`${label}: ${value}`}>
      <Text style={[ui.p, { color: colors.textMuted }]}>{label}</Text>
      <Text style={local.totalValue}>{value}</Text>
      {note ? <Text style={ui.help}>{note}</Text> : null}
    </View>
  );
}

const local = StyleSheet.create({
  selectedRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.successBg, borderRadius: 10, paddingLeft: space.md },
  total: { backgroundColor: colors.infoBg, borderRadius: 10, padding: space.md, gap: 2 },
  totalValue: { fontSize: font.big, fontWeight: '800', color: colors.text },
});
