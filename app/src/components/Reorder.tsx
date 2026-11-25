// Reordering a list by dragging: each row is the same height, so the row under your finger and the rows it passes
// can be worked out exactly. Hold a row (or grab its handle) and drag it; the others slide out of the way; letting
// go calls onMove(from, to).
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useColors } from '../lib/theme';
import { Icon, tap } from './ui';

export const ROW_H = 62;

export function ReorderList<T>({ items, keyOf, renderRow, onMove }: { items: T[]; keyOf: (x: T) => string; renderRow: (x: T, i: number) => ReactNode; onMove: (from: number, to: number) => void }) {
  const drag = useSharedValue(-1), dy = useSharedValue(0), [, setBusy] = useState(false);
  return (
    <View style={{ height: items.length * ROW_H }}>
      {items.map((x, i) => <Row key={keyOf(x)} i={i} n={items.length} drag={drag} dy={dy} onBusy={setBusy} onMove={onMove}>{renderRow(x, i)}</Row>)}
    </View>
  );
}

function Row({ i, n, drag, dy, onMove, onBusy, children }: { i: number; n: number; drag: any; dy: any; onMove: (from: number, to: number) => void; onBusy: (b: boolean) => void; children: ReactNode }) {
  const c = useColors();
  // Reanimated shared values are made to be written from gestures; the React compiler's lint can't tell them from props.
  /* eslint-disable react-hooks/immutability */
  const pan = usePanGesture({
    runOnJS: true, activateAfterLongPress: 120,
    onActivate: () => { drag.value = i; dy.value = 0; tap(); onBusy(true); },
    onUpdate: e => { dy.value = e.translationY; },
    onDeactivate: e => {
      const to = Math.max(0, Math.min(n - 1, i + Math.round(e.translationY / ROW_H)));
      drag.value = -1; dy.value = 0; onBusy(false);
      if (to !== i) { tap(); onMove(i, to); }
    },
  });
  /* eslint-enable react-hooks/immutability */
  const style = useAnimatedStyle(() => {
    if (drag.value === i) return { top: i * ROW_H, zIndex: 10, transform: [{ translateY: dy.value }, { scale: withSpring(1.03) }], shadowOpacity: withTiming(0.22) };
    let shift = 0;
    if (drag.value >= 0) {
      const to = Math.max(0, Math.min(n - 1, drag.value + Math.round(dy.value / ROW_H)));
      if (drag.value < i && i <= to) shift = -ROW_H; else if (drag.value > i && i >= to) shift = ROW_H;
    }
    return { top: i * ROW_H, zIndex: 1, transform: [{ translateY: withTiming(shift, { duration: 160 }) }, { scale: withSpring(1) }], shadowOpacity: withTiming(0.06) };
  });
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[st.row, { backgroundColor: c.paper }, style]}>
        <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
        <Icon name="line.3.horizontal" size={18} color={c.ink3} />
      </Animated.View>
    </GestureDetector>
  );
}
const st = StyleSheet.create({
  row: { position: 'absolute', left: 0, right: 0, height: ROW_H - 8, borderRadius: 14, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12,
    shadowColor: '#111827', shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
});
