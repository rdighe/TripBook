// TripBook's building blocks: SF Symbols, avatars, photos, cards, collapsible sections, pills and buttons.
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { authHeader, SERVER } from '../lib/api';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './Text';
import { hueFor, initials, personName } from '../core/trip';
import { kv } from '../lib/storage';
import { type, useColors } from '../lib/theme';

export const tap = () => { if (Platform.OS === 'ios') Haptics.selectionAsync().catch(() => {}); };

export function Icon({ name, size = 20, color, weight = 'medium' }: { name: SFSymbol | string; size?: number; color?: string; weight?: any }) {
  const c = useColors();
  return <SymbolView name={name as SFSymbol} size={size} tintColor={color || c.ink} weight={weight} resizeMode="scaleAspectFit" style={{ width: size, height: size }}
    fallback={<View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 1.5, borderColor: color || c.ink3 }} />} />;
}

export function Avatar({ m, size = 30, ring }: { m: { name?: string; email?: string }; size?: number; ring?: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: hueFor(m.email || m.name), alignItems: 'center', justifyContent: 'center', borderWidth: ring ? 2 : 0, borderColor: ring }}>
      <Text style={{ color: '#fff', fontWeight: '700', fontSize: size * 0.38 }} allowFontScaling={false}>{initials(personName(m))}</Text>
    </View>
  );
}
export function Avatars({ people, size = 28, max = 4, ring }: { people: any[]; size?: number; max?: number; ring: string }) {
  return <View style={{ flexDirection: 'row' }}>{people.slice(0, max).map((m, i) => <View key={i} style={{ marginLeft: i ? -size * 0.3 : 0 }}><Avatar m={m} size={size} ring={ring} /></View>)}</View>;
}

export function Photo({ src, style, radius = 12 }: { src?: string | null; style?: StyleProp<any>; radius?: number }) {
  const c = useColors();
  if (!src) return null;
  // Photos people added are trip files on the TripBook server, which needs the session.
  return <Image source={src.startsWith(SERVER + '/api/') ? { uri: src, headers: { Authorization: authHeader() }, cacheKey: src.replace(SERVER, '') } : { uri: src }} style={[{ borderRadius: radius, backgroundColor: c.pill }, style]} contentFit="cover" transition={180} cachePolicy="disk" />;
}

export function Card({ children, style, onPress, onLongPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; onLongPress?: () => void }) {
  const c = useColors();
  const base = [s.card, { backgroundColor: c.paper, shadowColor: '#111827' }, style];
  if (!onPress && !onLongPress) return <View style={base}>{children}</View>;
  return <Pressable onPress={onPress} onLongPress={onLongPress} style={({ pressed }) => [base, pressed && { opacity: 0.86, transform: [{ scale: 0.992 }] }]}>{children}</Pressable>;
}

/** A big bold heading that folds its section away; folded sections are remembered on the phone. */
export function Section({ id, title, right, children }: { id: string; title: string; right?: ReactNode; children: ReactNode }) {
  const c = useColors();
  const [open, setOpen] = useState(() => !kv.get<string[]>('tb:closedSecs', []).includes(id));
  const toggle = () => { tap(); const all = new Set(kv.get<string[]>('tb:closedSecs', [])); if (open) all.add(id); else all.delete(id); kv.set('tb:closedSecs', [...all]); setOpen(!open); };
  return (
    <View style={s.section}>
      <View style={s.secHead}>
        <Pressable onPress={toggle} style={s.secToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={6}>
          <View style={{ transform: [{ rotate: open ? '0deg' : '-90deg' }] }}><Icon name="chevron.down" size={15} color={c.ink2} weight="semibold" /></View>
          <Text style={[type.l, { color: c.ink }]}>{title}</Text>
        </Pressable>
        {right}
      </View>
      {open && <View>{children}</View>}
    </View>
  );
}

export function Pill({ text, tone = 'plain', icon }: { text: string; tone?: 'plain' | 'ok' | 'due' | 'warn' | 'coral'; icon?: string }) {
  const c = useColors();
  const [bg, fg] = { plain: [c.pill, c.ink2], ok: ['rgba(30,124,76,.12)', c.green], due: ['rgba(178,94,9,.13)', c.amber], warn: ['rgba(178,94,9,.13)', c.amber], coral: [c.coralSoft, c.coral] }[tone];
  return (
    <View style={[s.pill, { backgroundColor: bg }]}>
      {icon ? <Icon name={icon} size={11} color={fg} weight="semibold" /> : null}
      <Text style={[s.pillText, { color: fg }]} numberOfLines={1}>{text}</Text>
    </View>
  );
}

export function Button({ title, onPress, kind = 'plain', icon, wide, small, busy, disabled }: { title: string; onPress?: () => void; kind?: 'black' | 'plain' | 'link' | 'danger'; icon?: string; wide?: boolean; small?: boolean; busy?: boolean; disabled?: boolean } & Pick<PressableProps, 'onPress'>) {
  const c = useColors();
  const bg = kind === 'black' ? c.black : kind === 'plain' ? c.pill : 'transparent';
  const fg = kind === 'black' ? c.onBlack : kind === 'link' ? c.blue : kind === 'danger' ? c.red : c.ink;
  return (
    <Pressable onPress={() => { tap(); onPress?.(); }} disabled={disabled || busy} accessibilityRole="button"
      style={({ pressed }) => [s.btn, small && s.btnSm, { backgroundColor: bg, alignSelf: wide ? 'stretch' : 'flex-start', opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }]}>
      {busy ? <ActivityIndicator color={fg} /> : <>{icon ? <Icon name={icon} size={small ? 14 : 17} color={fg} weight="semibold" /> : null}<Text style={[s.btnText, small && { fontSize: 14 }, { color: fg }]}>{title}</Text></>}
    </Pressable>
  );
}

export function RoundButton({ icon, onPress, label, tone = 'glass', size = 44 }: { icon: string; onPress: () => void; label: string; tone?: 'glass' | 'black' | 'ai'; size?: number }) {
  const c = useColors();
  const bg = tone === 'black' ? c.black : tone === 'ai' ? c.coral : c.paper;
  const fg = tone === 'black' ? c.onBlack : tone === 'ai' ? '#fff' : c.ink;
  return (
    <Pressable onPress={() => { tap(); onPress(); }} accessibilityLabel={label} accessibilityRole="button" hitSlop={4}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.94 : 1 }] }, s.shadowUp]}>
      <Icon name={icon} size={size * 0.42} color={fg} weight="semibold" />
    </Pressable>
  );
}

export function Empty({ title, text }: { title?: string; text: string }) {
  const c = useColors();
  return (
    <View style={[s.empty, { backgroundColor: c.paper2, borderColor: c.line }]}>
      {title ? <Text style={[type.m, { color: c.ink, marginBottom: 4 }]}>{title}</Text> : null}
      <Text style={[type.sub, { color: c.ink2 }]}>{text}</Text>
    </View>
  );
}

export const s = StyleSheet.create({
  card: { borderRadius: 18, padding: 14, shadowOpacity: 0.07, shadowRadius: 12, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  section: { paddingHorizontal: 18, paddingTop: 26 },
  secHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, minHeight: 32 },
  secToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, alignSelf: 'flex-start' },
  pillText: { fontSize: 12.5, fontWeight: '700' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, paddingHorizontal: 20, borderRadius: 23 },
  btnSm: { minHeight: 34, paddingHorizontal: 14, borderRadius: 17 },
  btnText: { fontSize: 16, fontWeight: '700' },
  shadowUp: { shadowColor: '#111827', shadowOpacity: 0.16, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 6 },
  empty: { borderRadius: 18, padding: 18, borderWidth: StyleSheet.hairlineWidth },
});
