import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Field, Icon, Notice, P, Screen, Title, type IconName } from '../components/ui';
import { RULES_LABEL, expenseCategoryLabel, formatCLP, parseQuickEntry, type QuickEntryDraft } from '../domain';
import { useApp } from '../state/AppContext';
import { useNav, type Route } from '../state/nav';
import { TOUCH, colors, font, radius, space } from '../theme';

const ACTIONS: Array<{ label: string; hint: string; icon: IconName; route: Route }> = [
  { label: 'Venta', hint: 'Lo que vendiste', icon: 'cart-arrow-up', route: { name: 'sale' } },
  { label: 'Gasto', hint: 'Lo que compraste o pagaste', icon: 'cash-minus', route: { name: 'expense' } },
  { label: 'Cobro', hint: 'Dinero que te pagaron', icon: 'hand-coin-outline', route: { name: 'settlement', kind: 'receipt' } },
  { label: 'Pago', hint: 'Dinero que pagaste de una deuda', icon: 'cash-check', route: { name: 'settlement', kind: 'payment' } },
  { label: 'Cosecha', hint: 'Lo que cosechaste', icon: 'basket-outline', route: { name: 'harvest' } },
];

export function NoteScreen() {
  const app = useApp();
  const nav = useNav();
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<QuickEntryDraft | null>(null);
  const notLinked = !app.meta.organizationId;

  function interpret() {
    setDraft(text.trim() ? parseQuickEntry(text) : null);
  }

  /** Abre el formulario con el borrador: el usuario revisa y guarda (nunca se confirma solo). */
  function review(kind: 'sale' | 'expense') {
    if (!draft) return;
    if (kind === 'expense') {
      nav.push({
        name: 'expense',
        prefill: {
          amount: draft.amount_clp ? String(draft.amount_clp) : '',
          concept: draft.description.slice(0, 200),
          category: draft.category,
          categoryFromRules: Boolean(draft.category),
          fromRules: true,
        },
      });
    } else {
      nav.push({
        name: 'sale',
        prefill: {
          concept: draft.description.slice(0, 200),
          quantity: draft.amount_clp ? '1' : '',
          unit: 'unidad',
          price: draft.amount_clp ? String(draft.amount_clp) : '',
          fromRules: true,
        },
      });
    }
  }

  return (
    <Screen>
      <Title>Anotar</Title>
      {notLinked ? (
        <Notice kind="warning" title="Falta vincular el teléfono">
          Para anotar, inicia sesión con conexión una vez en «Mi cuenta». Después podrás anotar sin señal.
        </Notice>
      ) : (
        <P muted small>Todo lo que anotes queda guardado en este teléfono, con o sin señal.</P>
      )}

      <View style={s.grid}>
        {ACTIONS.map((a) => (
          <Pressable
            key={a.label}
            accessibilityRole="button"
            accessibilityLabel={`Anotar ${a.label}`}
            accessibilityHint={a.hint}
            onPress={() => nav.push(a.route)}
            style={({ pressed }) => [s.big, pressed && { backgroundColor: colors.primaryPressed }]}
          >
            <Icon name={a.icon} size={36} color={colors.onPrimary} />
            <Text style={s.bigLabel}>{a.label}</Text>
            <Text style={s.bigHint}>{a.hint}</Text>
          </Pressable>
        ))}
      </View>

      <Card>
        <Text style={s.h}>Entrada rápida</Text>
        <P small muted>
          Escribe como hablas, por ejemplo «gasté 35 mil en fertilizante». Se arma un borrador que tú revisas: no se guarda solo.
        </P>
        <Field label="¿Qué pasó?" value={text} onChangeText={(t) => (setText(t), setDraft(null))} placeholder="gasté 35 mil en fertilizante" maxLength={200} />
        <Button label="Armar borrador" icon="text-box-search-outline" variant="secondary" onPress={interpret} disabled={!text.trim()} />
        {draft ? (
          <View style={s.draft} accessibilityLiveRegion="polite">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="lightbulb-on-outline" color="#7A4E10" />
              <Text style={[s.h, { color: '#7A4E10' }]}>{RULES_LABEL}</Text>
            </View>
            <P small muted>Borrador por reglas fijas (no es inteligencia artificial). Revísalo antes de guardar.</P>
            <P>{`Tipo: ${draft.kind === 'expense' ? 'Gasto' : draft.kind === 'sale' ? 'Venta' : 'sin determinar'}`}</P>
            <P>{`Monto: ${draft.amount_clp !== null ? formatCLP(draft.amount_clp) : 'sin determinar'}`}</P>
            {draft.kind !== 'sale' ? <P>{`Categoría: ${draft.category ? expenseCategoryLabel(draft.category) : 'sin determinar'}`}</P> : null}
            {draft.issues.map((i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 6 }}>
                <Icon name="alert" size={18} color="#7A4E10" />
                <Text style={[s.issue]}>{i}</Text>
              </View>
            ))}
            {draft.kind !== 'sale' ? <Button label="Revisar como gasto" icon="cash-minus" onPress={() => review('expense')} /> : null}
            {draft.kind !== 'expense' ? <Button label="Revisar como venta" icon="cart-arrow-up" variant={draft.kind === 'sale' ? 'primary' : 'secondary'} onPress={() => review('sale')} /> : null}
          </View>
        ) : null}
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  big: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 112,
    minWidth: 140,
    backgroundColor: colors.primary,
    borderRadius: radius,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.md,
    gap: 2,
  },
  bigLabel: { color: colors.onPrimary, fontSize: font.title, fontWeight: '800' },
  bigHint: { color: '#DCEBDD', fontSize: font.small, textAlign: 'center' },
  h: { fontSize: font.h2, fontWeight: '700', color: colors.text },
  draft: { backgroundColor: colors.warningBg, borderRadius: radius, padding: space.md, gap: space.sm, borderLeftWidth: 5, borderLeftColor: colors.warning, minHeight: TOUCH },
  issue: { flex: 1, fontSize: font.small, color: '#5C3B0C', lineHeight: 20 },
});
