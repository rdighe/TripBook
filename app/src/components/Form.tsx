// Sheet and form pieces: the Cancel / title / Save bar, grouped rows (text, choice, date, time, switch), menu items and
// read-only key–value rows. iOS settings-style, in TripBook's colours.
import DateTimePicker from '@react-native-community/datetimepicker';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ActionSheetIOS, ActivityIndicator, Pressable, StyleSheet, Switch, View, type TextInputProps } from 'react-native';
import { Text, TextInput } from './Text';
import { type, useColors } from '../lib/theme';
import { Icon, tap } from './ui';

export const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fromIso = (s: string) => new Date((s || isoDate(new Date())) + 'T12:00:00');
export const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const fromHhmm = (s: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(s || ''); const d = new Date(); d.setHours(m ? +m[1] : 12, m ? +m[2] : 0, 0, 0); return d; };

/** The bar at the top of a sheet. `left` defaults to Close (dismiss). */
export function SheetBar({ title, left = 'Close', onLeft, right, onRight, busy, rightDisabled }: { title?: string; left?: string; onLeft?: () => void; right?: string; onRight?: () => void; busy?: boolean; rightDisabled?: boolean }) {
  const c = useColors();
  return (
    <View style={st.bar}>
      <Pressable onPress={onLeft || (() => router.back())} hitSlop={12} style={st.barSide}><Text style={{ color: c.blue, fontSize: 17 }}>{left}</Text></Pressable>
      <Text style={[type.m, { color: c.ink, flex: 1, textAlign: 'center' }]} numberOfLines={1}>{title}</Text>
      <View style={[st.barSide, { alignItems: 'flex-end' }]}>
        {busy ? <ActivityIndicator /> : right ? <Pressable onPress={() => { tap(); onRight?.(); }} disabled={rightDisabled} hitSlop={12}>
          <Text style={{ color: rightDisabled ? c.ink3 : c.blue, fontSize: 17, fontWeight: '700' }}>{right}</Text></Pressable> : null}
      </View>
    </View>
  );
}

export function Group({ children, title, foot }: { children: ReactNode; title?: string; foot?: string }) {
  const c = useColors();
  return (
    <View style={{ marginBottom: 18 }}>
      {title ? <Text style={[type.caps, { color: c.ink2, marginLeft: 16, marginBottom: 6 }]}>{title}</Text> : null}
      <View style={[st.group, { backgroundColor: c.paper }]}>{children}</View>
      {foot ? <Text style={[type.foot, { color: c.ink3, marginHorizontal: 16, marginTop: 6 }]}>{foot}</Text> : null}
    </View>
  );
}

function Row({ label, children, last, tall }: { label: string; children: ReactNode; last?: boolean; tall?: boolean }) {
  const c = useColors();
  return (
    <View style={[st.row, tall && { alignItems: 'flex-start', paddingVertical: 12 }, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line }]}>
      <Text style={[type.body, { color: c.ink, width: 112, paddingTop: tall ? 1 : 0 }]}>{label}</Text>
      <View style={{ flex: 1, alignItems: tall ? 'stretch' : 'flex-end' }}>{children}</View>
    </View>
  );
}

export function TextRow({ label, last, multiline, ...p }: { label: string; last?: boolean } & TextInputProps) {
  const c = useColors();
  return (
    <Row label={label} last={last} tall={multiline}>
      <TextInput {...p} multiline={multiline} placeholderTextColor={c.ink3}
        style={[{ fontSize: 16, color: p.editable === false ? c.ink2 : c.ink, textAlign: multiline ? 'left' : 'right', alignSelf: 'stretch', minHeight: multiline ? 66 : undefined, paddingVertical: 0 }, multiline && { textAlignVertical: 'top' }]} />
    </Row>
  );
}

/** A choice from a short list, chosen in an action sheet. */
export function ChoiceRow<T extends string>({ label, value, options, onChange, last, disabled }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; last?: boolean; disabled?: boolean }) {
  const c = useColors(), cur = options.find(o => o.value === value);
  const open = () => {
    tap();
    const labels = [...options.map(o => o.label), 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions({ title: label, options: labels, cancelButtonIndex: labels.length - 1 }, i => { if (i < options.length) onChange(options[i].value); });
  };
  return (
    <Row label={label} last={last}>
      <Pressable onPress={open} disabled={disabled} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={[type.body, { color: disabled ? c.ink2 : c.ink }]} numberOfLines={1}>{cur?.label ?? 'Choose'}</Text>
        {!disabled ? <Icon name="chevron.up.chevron.down" size={13} color={c.ink3} /> : null}
      </Pressable>
    </Row>
  );
}

/** A date (YYYY-MM-DD); `optional` adds a switch so it can be left empty. */
export function DateRow({ label, value, onChange, optional, min, last }: { label: string; value: string; onChange: (v: string) => void; optional?: boolean; min?: string; last?: boolean }) {
  const c = useColors();
  return (
    <Row label={label} last={last}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {value ? <DateTimePicker value={fromIso(value)} mode="date" display="compact" minimumDate={min ? fromIso(min) : undefined} accentColor={c.coral} onChange={(_, d) => d && onChange(isoDate(d))} /> : null}
        {optional ? <Switch value={!!value} onValueChange={v => onChange(v ? min || isoDate(new Date()) : '')} /> : null}
      </View>
    </Row>
  );
}
export function TimeRow({ label, value, onChange, last }: { label: string; value: string; onChange: (v: string) => void; last?: boolean }) {
  return (
    <Row label={label} last={last}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {value ? <DateTimePicker value={fromHhmm(value)} mode="time" display="compact" minuteInterval={5} onChange={(_, d) => d && onChange(hhmm(d))} /> : null}
        <Switch value={!!value} onValueChange={v => onChange(v ? '12:00' : '')} />
      </View>
    </Row>
  );
}
export function SwitchRow({ label, value, onChange, last }: { label: string; value: boolean; onChange: (v: boolean) => void; last?: boolean }) {
  return <Row label={label} last={last}><Switch value={value} onValueChange={onChange} /></Row>;
}

/** A read-only line in a details card. */
export function KV({ k, v, children, last }: { k: string; v?: string; children?: ReactNode; last?: boolean }) {
  const c = useColors();
  if (!v && !children) return null;
  return (
    <View style={[st.kv, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line }]}>
      <Text style={[type.foot, { color: c.ink2, fontWeight: '600' }]}>{k}</Text>
      {children || <Text selectable style={[type.body, { color: c.ink }]}>{v}</Text>}
    </View>
  );
}

/** A tappable line in a menu list: an icon, a label (and a smaller line under it), a chevron. */
export function MenuItem({ icon, label, sub, onPress, danger, tint, last, right }: { icon: string; label: string; sub?: string; onPress: () => void; danger?: boolean; tint?: string; last?: boolean; right?: ReactNode }) {
  const c = useColors(), col = danger ? c.red : tint || c.ink;
  return (
    <Pressable onPress={() => { tap(); onPress(); }} accessibilityRole="button"
      style={({ pressed }) => [st.item, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line }, pressed && { backgroundColor: c.pill }]}>
      <Icon name={icon} size={19} color={danger ? c.red : tint || c.ink2} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.body, { color: col, fontWeight: '600' }]} numberOfLines={2}>{label}</Text>
        {sub ? <Text style={[type.foot, { color: c.ink3 }]} numberOfLines={2}>{sub}</Text> : null}
      </View>
      {right ?? (danger || tint ? null : <Icon name="chevron.right" size={13} color={c.ink3} />)}
    </Pressable>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, gap: 8 },
  barSide: { minWidth: 70 },
  group: { borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 16, gap: 10 },
  kv: { paddingHorizontal: 16, paddingVertical: 10, gap: 2 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, minHeight: 52, paddingVertical: 10 },
});
