import { MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type KeyboardTypeOptions, type TextInputProps, type ViewStyle } from 'react-native';
import { LOCAL_STATUS_DESCRIPTIONS, LOCAL_STATUS_LABELS, type LocalRecordStatus } from '../domain';
import { TOUCH, colors, font, radius, space } from '../theme';

export type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export function Icon({ name, size = 22, color = colors.text }: { name: IconName; size?: number; color?: string }) {
  return <MaterialCommunityIcons name={name} size={size} color={color} accessibilityElementsHidden importantForAccessibility="no" />;
}

export function Screen({ children, scroll = true }: { children: React.ReactNode; scroll?: boolean }) {
  if (!scroll) return <View style={styles.screen}>{children}</View>;
  return (
    <ScrollView style={styles.screenScroll} contentContainerStyle={styles.screenContent} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function Title({ children }: { children: React.ReactNode }) {
  return (
    <Text style={styles.title} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function H2({ children }: { children: React.ReactNode }) {
  return (
    <Text style={styles.h2} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function P({ children, muted, small, style }: { children: React.ReactNode; muted?: boolean; small?: boolean; style?: object }) {
  return <Text style={[styles.p, muted && styles.muted, small && styles.small, style]}>{children}</Text>;
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  disabled,
  loading,
  accessibilityHint,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  accessibilityHint?: string;
  style?: ViewStyle;
}) {
  const fg = variant === 'primary' || variant === 'danger' ? colors.onPrimary : variant === 'secondary' ? colors.primary : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: Boolean(disabled || loading), busy: Boolean(loading) }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' && { backgroundColor: pressed ? colors.primaryPressed : colors.primary },
        variant === 'danger' && { backgroundColor: pressed ? '#8F1C13' : colors.error },
        variant === 'secondary' && { backgroundColor: pressed ? colors.successBg : colors.surface, borderColor: colors.primary, borderWidth: 2 },
        variant === 'ghost' && { backgroundColor: pressed ? colors.infoBg : 'transparent', borderColor: colors.border, borderWidth: 1 },
        (disabled || loading) && styles.disabled,
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} color={fg} /> : null}
      <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  help,
  error,
  keyboardType,
  suffix,
  multiline,
  secureTextEntry,
  autoCapitalize,
  autoComplete,
  maxLength,
  inputMode,
}: {
  label: string;
  value: string;
  onChangeText: (s: string) => void;
  placeholder?: string;
  help?: string;
  error?: string | null;
  keyboardType?: KeyboardTypeOptions;
  /** Unidad visible a la derecha del campo (kg, $, …). */
  suffix?: string;
  multiline?: boolean;
  secureTextEntry?: boolean;
  autoCapitalize?: TextInputProps['autoCapitalize'];
  autoComplete?: TextInputProps['autoComplete'];
  maxLength?: number;
  inputMode?: TextInputProps['inputMode'];
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputRow, error ? { borderColor: colors.error } : null]}>
        <TextInput
          accessibilityLabel={suffix ? `${label} (${suffix})` : label}
          accessibilityHint={help}
          style={[styles.input, multiline && { minHeight: 88, textAlignVertical: 'top' }]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor="#7A847A"
          keyboardType={keyboardType}
          inputMode={inputMode}
          multiline={multiline}
          secureTextEntry={secureTextEntry}
          autoCapitalize={autoCapitalize}
          autoComplete={autoComplete}
          maxLength={maxLength}
        />
        {suffix ? <Text style={styles.suffix}>{suffix}</Text> : null}
      </View>
      {help && !error ? <Text style={styles.help}>{help}</Text> : null}
      {error ? (
        <View style={styles.errorRow} accessibilityLiveRegion="polite">
          <Icon name="alert-circle" size={18} color={colors.error} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
  help,
  error,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T | null;
  onChange: (v: T) => void;
  help?: string;
  error?: string | null;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => onChange(o.value)}
              style={[styles.chip, selected && styles.chipSelected]}
            >
              {selected ? <Icon name="check" size={18} color={colors.onPrimary} /> : null}
              <Text style={[styles.chipText, selected && { color: colors.onPrimary }]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {help && !error ? <Text style={styles.help}>{help}</Text> : null}
      {error ? (
        <View style={styles.errorRow}>
          <Icon name="alert-circle" size={18} color={colors.error} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={styles.toggle}
    >
      <Icon name={value ? 'checkbox-marked' : 'checkbox-blank-outline'} size={28} color={colors.primary} />
      <Text style={styles.p}>{label}</Text>
    </Pressable>
  );
}

type NoticeKind = 'info' | 'success' | 'warning' | 'error';
const NOTICE: Record<NoticeKind, { bg: string; fg: string; icon: IconName; label: string }> = {
  info: { bg: colors.infoBg, fg: colors.text, icon: 'information', label: 'Información' },
  success: { bg: colors.successBg, fg: colors.success, icon: 'check-circle', label: 'Listo' },
  warning: { bg: colors.warningBg, fg: '#7A4E10', icon: 'alert', label: 'Atención' },
  error: { bg: colors.errorBg, fg: colors.error, icon: 'alert-octagon', label: 'Error' },
};

export function Notice({ kind = 'info', title, children }: { kind?: NoticeKind; title?: string; children?: React.ReactNode }) {
  const n = NOTICE[kind];
  return (
    <View style={[styles.notice, { backgroundColor: n.bg, borderColor: n.fg }]} accessibilityRole={kind === 'error' ? 'alert' : undefined} accessibilityLiveRegion="polite">
      <Icon name={n.icon} color={n.fg} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.noticeTitle, { color: n.fg }]}>{title ?? n.label}</Text>
        {typeof children === 'string' ? <Text style={styles.noticeText}>{children}</Text> : children}
      </View>
    </View>
  );
}

export const STATUS_ICONS: Readonly<Record<LocalRecordStatus, { icon: IconName; color: string; bg: string }>> = {
  saved_local: { icon: 'cellphone-check', color: colors.text, bg: colors.infoBg },
  pending: { icon: 'clock-outline', color: '#7A4E10', bg: colors.warningBg },
  backed_up: { icon: 'cloud-check', color: colors.success, bg: colors.successBg },
  needs_review: { icon: 'alert-circle', color: colors.error, bg: colors.errorBg },
};

/** Estado de sincronización de un registro: SIEMPRE texto + icono. */
export function StatusBadge({ status, describe }: { status: LocalRecordStatus; describe?: boolean }) {
  const s = STATUS_ICONS[status];
  return (
    <View>
      <View style={[styles.badge, { backgroundColor: s.bg }]} accessibilityLabel={`Estado: ${LOCAL_STATUS_LABELS[status]}`}>
        <Icon name={s.icon} size={18} color={s.color} />
        <Text style={[styles.badgeText, { color: s.color }]}>{LOCAL_STATUS_LABELS[status]}</Text>
      </View>
      {describe ? <Text style={styles.help}>{LOCAL_STATUS_DESCRIPTIONS[status]}</Text> : null}
    </View>
  );
}

export function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel]}>{label}</Text>
      <Text style={[styles.rowValue, strong && { fontWeight: '700' }]}>{value}</Text>
    </View>
  );
}

export function ListItem({ title, subtitle, right, onPress, accessibilityLabel, children }: { title: string; subtitle?: string; right?: React.ReactNode; onPress?: () => void; accessibilityLabel?: string; children?: React.ReactNode }) {
  const content = (
    <View style={{ flex: 1, gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap' }}>
        <Text style={[styles.p, { fontWeight: '700', flexShrink: 1 }]}>{title}</Text>
        {right}
      </View>
      {subtitle ? <Text style={[styles.p, styles.muted, styles.small]}>{subtitle}</Text> : null}
      {children}
    </View>
  );
  if (!onPress) return <View style={styles.listItem}>{content}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? title} onPress={onPress} style={({ pressed }) => [styles.listItem, pressed && { backgroundColor: colors.infoBg }]}>
      {content}
      <Icon name="chevron-right" color={colors.textMuted} />
    </Pressable>
  );
}

export function BackButton({ onPress, label = 'Volver' }: { onPress: () => void; label?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.back}>
      <Icon name="arrow-left" color={colors.primary} />
      <Text style={[styles.p, { color: colors.primary, fontWeight: '700' }]}>{label}</Text>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: space.lg },
  screenScroll: { flex: 1, backgroundColor: colors.background },
  screenContent: { padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 },
  title: { fontSize: font.title, fontWeight: '700', color: colors.text },
  h2: { fontSize: font.h2, fontWeight: '700', color: colors.text, marginTop: space.sm },
  p: { fontSize: font.body, color: colors.text, lineHeight: 24 },
  muted: { color: colors.textMuted },
  small: { fontSize: font.small, lineHeight: 21 },
  card: { backgroundColor: colors.surface, borderRadius: radius, borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.sm },
  button: {
    minHeight: TOUCH + 4,
    borderRadius: radius,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  buttonText: { fontSize: font.label + 1, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  disabled: { opacity: 0.5 },
  field: { gap: 6 },
  label: { fontSize: font.label, fontWeight: '700', color: colors.text },
  inputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1.5, borderColor: '#B9B5A8', borderRadius: radius, minHeight: TOUCH + 4 },
  input: { flex: 1, fontSize: font.body + 1, color: colors.text, paddingHorizontal: space.md, paddingVertical: space.sm, minHeight: TOUCH + 2 },
  suffix: { fontSize: font.body, color: colors.textMuted, fontWeight: '700', paddingHorizontal: space.md },
  help: { fontSize: font.small, color: colors.textMuted, lineHeight: 20 },
  errorRow: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  errorText: { fontSize: font.small, color: colors.error, flex: 1, fontWeight: '600', lineHeight: 20 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    minHeight: TOUCH,
    paddingHorizontal: space.md,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#B9B5A8',
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: font.label, color: colors.text, fontWeight: '600' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: TOUCH },
  notice: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius, borderLeftWidth: 5, borderWidth: 0 },
  noticeTitle: { fontSize: font.label, fontWeight: '700' },
  noticeText: { fontSize: font.small + 1, color: colors.text, lineHeight: 22 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.sm, paddingVertical: 4, borderRadius: 14, alignSelf: 'flex-start' },
  badgeText: { fontSize: font.small, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border, flexWrap: 'wrap' },
  rowLabel: { fontSize: font.body, color: colors.textMuted, flexShrink: 1 },
  rowValue: { fontSize: font.body, color: colors.text, textAlign: 'right' },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.surface,
    borderRadius: radius,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    minHeight: TOUCH + 8,
  },
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: TOUCH, alignSelf: 'flex-start', paddingRight: space.md },
});
