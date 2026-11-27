// Swipe a row left to show a red Delete (or Leave) button, as in iOS lists. Off when `enabled` is false (viewers,
// suggestions, the trip's own to-dos).
//
// The row is a horizontal native scroll view holding the row (as wide as the list) and the button after it, which is
// how iOS lists have long done swipe-to-delete. iOS itself then sorts out every touch: a sideways swipe moves the row,
// an up-or-down drag scrolls the list (even when it starts on a row), and a tap goes to the row. There is no gesture
// handler on the row: the gesture-handler version (hook gestures, 3.x) left rows that wouldn't take a tap and could
// lock up a whole screen of them, as on the Budget tab.
import { useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { useColors } from '../lib/theme';
import { Text } from './Text';
import { Icon, tap } from './ui';

const W = 96; // how far the row slides to show its button

export function SwipeDelete({ children, onDelete, label = 'Delete', icon = 'trash.fill', enabled = true, radius = 18 }: { children: ReactNode; onDelete: () => void; label?: string; icon?: string; enabled?: boolean; radius?: number }) {
  const c = useColors(), scroll = useRef<ScrollViewInstance>(null), [width, setWidth] = useState(0), [open, setOpen] = useState(false);
  const close = () => scroll.current?.scrollTo({ x: 0, animated: true });
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const o = e.nativeEvent.contentOffset.x > W / 2;
    if (o !== open) { setOpen(o); if (o) tap(); }
  };
  if (!enabled) return <>{children}</>;
  // Until the row has been measured it shows as it is; then it becomes the scroll view at exactly that width.
  if (!width) return <View onLayout={e => setWidth(Math.round(e.nativeEvent.layout.width))}>{children}</View>;
  return (
    <View onLayout={e => { const w = Math.round(e.nativeEvent.layout.width); if (w && w !== width) setWidth(w); }}>
      <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} bounces={false} directionalLockEnabled
        snapToOffsets={[0, W]} snapToEnd={false} decelerationRate="fast" scrollEventThrottle={32} onScroll={onScroll}
        keyboardShouldPersistTaps="handled">
        <View style={{ width }}>
          {children}
          {/* While open, a tap on the row closes it instead of opening the row. */}
          {open ? <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close" /> : null}
        </View>
        <View style={st.behind}>
          <Pressable onPress={() => { close(); onDelete(); }} accessibilityRole="button" accessibilityLabel={label}
            style={({ pressed }) => [st.btn, { backgroundColor: c.red, borderRadius: radius, opacity: pressed ? 0.85 : 1 }]}>
            <Icon name={icon} size={18} color="#fff" weight="semibold" />
            <Text style={st.text}>{label}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}
const st = StyleSheet.create({
  behind: { width: W, paddingLeft: 8, justifyContent: 'center' },
  btn: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  text: { color: '#fff', fontSize: 13, fontWeight: '700' },
});
