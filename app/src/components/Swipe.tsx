// Swipe a row left to show a red Delete (or Leave) button, as in iOS lists. Off when `enabled` is false (viewers,
// suggestions, the trip's own to-dos).
//
// The swipe only takes the touch once it is clearly sideways (12 pt left or right) and gives it up as soon as the
// finger moves 8 pt up or down, so a drag that starts on a row scrolls the list. (The gesture library's own Swipeable
// can't be told to give up on vertical movement, so it held on to touches the list should have scrolled.)
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useColors } from '../lib/theme';
import { Text } from './Text';
import { Icon, tap } from './ui';

const W = 96; // how far the row slides to show its button
const SPRING = { damping: 22, stiffness: 240, mass: 0.8 };

export function SwipeDelete({ children, onDelete, label = 'Delete', icon = 'trash.fill', enabled = true, radius = 18 }: { children: ReactNode; onDelete: () => void; label?: string; icon?: string; enabled?: boolean; radius?: number }) {
  const c = useColors(), x = useSharedValue(0), [open, setOpen] = useState(false);
  const settle = (o: boolean) => { x.value = withSpring(o ? -W : 0, SPRING); if (o !== open) { setOpen(o); if (o) tap(); } };
  const pan = usePanGesture({
    enabled, runOnJS: true, activeOffsetX: [-12, 12], failOffsetY: [-8, 8],
    onUpdate: e => { x.value = Math.min(0, Math.max(-W * 1.35, (open ? -W : 0) + e.translationX)); },
    onDeactivate: e => settle(x.value < -W / 2 || e.velocityX < -600),
  });
  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const btnStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, -x.value / 40) }));
  if (!enabled) return <>{children}</>;
  return (
    <View>
      <Animated.View style={[StyleSheet.absoluteFill, st.behind, btnStyle]} pointerEvents={open ? 'auto' : 'none'}>
        <Pressable onPress={() => { settle(false); onDelete(); }} accessibilityRole="button" accessibilityLabel={label}
          style={({ pressed }) => [st.btn, { backgroundColor: c.red, borderRadius: radius, opacity: pressed ? 0.85 : 1 }]}>
          <Icon name={icon} size={18} color="#fff" weight="semibold" />
          <Text style={st.text}>{label}</Text>
        </Pressable>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={rowStyle}>
          {children}
          {/* While open, a tap on the row closes it instead of opening the row. */}
          {open ? <Pressable style={StyleSheet.absoluteFill} onPress={() => settle(false)} accessibilityLabel="Close" /> : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
const st = StyleSheet.create({
  behind: { alignItems: 'flex-end', justifyContent: 'center' },
  btn: { width: W - 8, height: '100%', alignItems: 'center', justifyContent: 'center', gap: 4 },
  text: { color: '#fff', fontSize: 13, fontWeight: '700' },
});
