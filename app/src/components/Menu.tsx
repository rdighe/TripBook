// TripBook's menus: a bottom sheet with an SF Symbol and an optional line of detail on each choice, a check on the
// current one, red for destructive ones, and Cancel. Used everywhere the app used to show a plain iOS action sheet.
// showMenu() opens it from anywhere; <MenuHost /> (in the root layout) draws it. A choice runs once the sheet has
// closed, so it can open another sheet, a prompt or a screen.
//
// It is drawn in a FullWindowOverlay (above everything, sheets included), not a React Native <Modal>: a Modal is a
// screen iOS has to present from the app's root, and while a sheet such as Add reservation is already presented there
// iOS refuses, so the menu never appeared (dropdowns did nothing) and the Modal, still "open", came back as an invisible
// layer over the app after leaving and returning, which froze it.
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getThemePref, setThemePref, THEME_LABEL, useColors, useDark } from '../lib/theme';
import { Text } from './Text';
import { Icon, tap } from './ui';

export type MenuItem = { label: string; icon?: string; sub?: string; color?: string; destructive?: boolean; checked?: boolean; disabled?: boolean; onPress?: () => void } | { header: string };
export type MenuSpec = { title?: string; message?: string; items: (MenuItem | null | false | undefined)[]; onCancel?: () => void };

let open: ((m: MenuSpec) => void) | null = null;
/** Show a menu. Falsy items are skipped, so choices can be written inline with conditions. */
export function showMenu(m: MenuSpec) { tap(); open?.(m); }

export function MenuHost() {
  const c = useColors(), dark = useDark(), insets = useSafeAreaInsets(), { height } = useWindowDimensions();
  const [menu, setMenu] = useState<MenuSpec | null>(null), [visible, setVisible] = useState(false);
  const [y] = useState(() => new Animated.Value(600)), [fade] = useState(() => new Animated.Value(0)), after = useRef<(() => void) | null>(null);
  useEffect(() => {
    open = m => { after.current = null; setMenu(m); setVisible(true); y.setValue(600); fade.setValue(0);
      Animated.parallel([Animated.spring(y, { toValue: 0, useNativeDriver: true, damping: 22, stiffness: 260, mass: 0.9 }), Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true })]).start(); };
    return () => { open = null; };
  }, [y, fade]);
  const close = (then?: () => void, chose = false) => {
    after.current = chose ? then || null : menu?.onCancel || null;
    Animated.parallel([Animated.timing(y, { toValue: 600, duration: 200, useNativeDriver: true }), Animated.timing(fade, { toValue: 0, duration: 180, useNativeDriver: true })]).start(() => { setVisible(false); done(); });
  };
  const done = () => { const f = after.current; after.current = null; setMenu(null); if (f) setTimeout(f, 30); };
  const items = (menu?.items || []).filter(Boolean) as MenuItem[];

  if (!visible) return null;
  return (
    <FullWindowOverlay>
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim, opacity: fade }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityLabel="Close the menu" />
      </Animated.View>
      <Animated.View style={[st.sheet, { backgroundColor: dark ? c.paper : c.ground, paddingBottom: insets.bottom + 8, maxHeight: height * 0.86, transform: [{ translateY: y }] }]}>
        <View style={[st.grab, { backgroundColor: c.dash }]} />
        {menu?.title || menu?.message ? <View style={st.head}>
          {menu.title ? <Text style={{ fontSize: 17, fontWeight: '700', color: c.ink, textAlign: 'center' }} numberOfLines={2}>{menu.title}</Text> : null}
          {menu.message ? <Text style={{ fontSize: 13.5, color: c.ink2, textAlign: 'center', marginTop: 2 }}>{menu.message}</Text> : null}
        </View> : null}
        <ScrollView bounces={false} contentContainerStyle={{ paddingHorizontal: 12, gap: 8 }}>
          {groups(items).map((g, gi) => (
            <View key={gi}>
              {g.header ? <Text style={[st.section, { color: c.ink3 }]}>{g.header.toUpperCase()}</Text> : null}
              <View style={[st.group, { backgroundColor: dark ? c.paper2 : c.paper }]}>
                {g.items.map((it, i) => {
                  const col = it.destructive ? c.red : it.color || c.ink;
                  return (
                    <Pressable key={i} disabled={it.disabled} onPress={() => close(it.onPress, true)} accessibilityRole="button" accessibilityState={{ selected: !!it.checked, disabled: !!it.disabled }}
                      style={({ pressed }) => [st.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line }, pressed && { backgroundColor: c.pill }, it.disabled && { opacity: 0.4 }]}>
                      {it.icon ? <View style={[st.iconTile, { backgroundColor: it.destructive ? 'rgba(201,42,42,.1)' : (it.color ? it.color + '1f' : c.pill) }]}><Icon name={it.icon} size={17} color={it.destructive ? c.red : it.color || c.ink} weight="semibold" /></View> : null}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 16.5, fontWeight: '600', color: col }} numberOfLines={1}>{it.label}</Text>
                        {it.sub ? <Text style={{ fontSize: 13, color: c.ink2, marginTop: 1 }} numberOfLines={2}>{it.sub}</Text> : null}
                      </View>
                      {it.checked ? <Icon name="checkmark" size={16} color={c.coral} weight="bold" /> : null}
                    </Pressable>);
                })}
              </View>
            </View>))}
          <Pressable onPress={() => close()} style={({ pressed }) => [st.cancel, { backgroundColor: dark ? c.paper2 : c.paper, opacity: pressed ? 0.7 : 1 }]} accessibilityRole="button">
            <Text style={{ fontSize: 17, fontWeight: '700', color: c.ink }}>Cancel</Text>
          </Pressable>
        </ScrollView>
      </Animated.View>
    </View>
    </FullWindowOverlay>
  );
}
function groups(items: MenuItem[]) {
  const out: { header?: string; items: Exclude<MenuItem, { header: string }>[] }[] = [];
  for (const it of items) {
    if ('header' in it) out.push({ header: it.header, items: [] });
    else { if (!out.length) out.push({ items: [] }); out[out.length - 1].items.push(it); }
  }
  return out.filter(g => g.items.length);
}
const st = StyleSheet.create({
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 8, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 20, shadowOffset: { width: 0, height: -4 } },
  grab: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, marginBottom: 6 },
  head: { paddingHorizontal: 24, paddingTop: 6, paddingBottom: 12 },
  section: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.6, marginLeft: 10, marginTop: 6, marginBottom: 6 },
  group: { borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 12, paddingVertical: 9 },
  iconTile: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  cancel: { borderRadius: 16, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 2, marginBottom: 4 },
});

/** Light, dark or the phone's setting, for the whole app (from the account menu and each trip's menu). */
export function appearanceMenu() {
  const cur = getThemePref();
  showMenu({ title: 'Appearance', message: 'Kept on this phone', items: [
    { label: THEME_LABEL.system, sub: 'Light or dark as your iPhone is set', icon: 'iphone', checked: cur === 'system', onPress: () => setThemePref('system') },
    { label: THEME_LABEL.light, icon: 'sun.max.fill', color: '#e8590c', checked: cur === 'light', onPress: () => setThemePref('light') },
    { label: THEME_LABEL.dark, icon: 'moon.fill', color: '#6741d9', checked: cur === 'dark', onPress: () => setThemePref('dark') },
  ] });
}
