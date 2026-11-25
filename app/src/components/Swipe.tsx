// Swipe a row left to show a red Delete (or Leave) button, as in iOS lists. Off when `enabled` is false (viewers,
// suggestions, the trip's own to-dos).
import { useRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useColors } from '../lib/theme';
import { Text } from './Text';
import { Icon, tap } from './ui';

export function SwipeDelete({ children, onDelete, label = 'Delete', icon = 'trash.fill', enabled = true, radius = 18 }: { children: ReactNode; onDelete: () => void; label?: string; icon?: string; enabled?: boolean; radius?: number }) {
  const c = useColors(), ref = useRef<SwipeableMethods>(null);
  if (!enabled) return <>{children}</>;
  return (
    <Swipeable ref={ref} friction={1.6} rightThreshold={40} overshootRight={false} dragOffsetFromRight={12}
      onSwipeableWillOpen={() => tap()}
      renderRightActions={() => (
        <View style={st.wrap}>
          <Pressable onPress={() => { ref.current?.close(); onDelete(); }} accessibilityRole="button" accessibilityLabel={label}
            style={({ pressed }) => [st.btn, { backgroundColor: c.red, borderRadius: radius, opacity: pressed ? 0.85 : 1 }]}>
            <Icon name={icon} size={18} color="#fff" weight="semibold" />
            <Text style={st.text}>{label}</Text>
          </Pressable>
        </View>)}>
      {children}
    </Swipeable>
  );
}
const st = StyleSheet.create({
  wrap: { width: 96, paddingLeft: 8, justifyContent: 'center' },
  btn: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  text: { color: '#fff', fontSize: 13, fontWeight: '700' },
});
