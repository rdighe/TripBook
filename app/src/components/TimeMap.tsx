// The Overview's route: a map above a strip of every planned stop in time order. Scrolling the strip moves through
// the trip: the map follows to the stop in view, draws that day's route in its colour and enlarges the stop's pin.
// Tap a stop to open it, or the map to open the full map on that day.
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import * as core from '../core/trip';
import { openStop } from '../lib/nav';
import { useColors, useDark } from '../lib/theme';
import { Text } from './Text';
import { StopPhoto } from './Stops';
import { Icon, tap } from './ui';

const W = 150, GAP = 10;
const ll = (p: any) => ({ latitude: p.lat, longitude: p.lng });
type Item = { di: number; d: any; s: any; p: any; first: boolean };

export function TimeMap({ id, T, E, version, height = 210 }: { id: string; T: any; E: any; version: number; height?: number }) {
  const c = useColors(), dark = useDark(), map = useRef<any>(null);
  const items = useMemo(() => {
    const out: Item[] = [];
    T.days.forEach((d: any, di: number) => core.dayStops(T, E, di).filter((s: any) => s.status !== 'claude' && s.type !== 'note')
      .forEach((s: any, k: number) => { const p = core.posOf(T, s); out.push({ di, d, s, p: p && !p.world ? p : null, first: k === 0 }); }));
    return out;
  }, [T, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState(() => { const now = core.nextUp(T, E); return Math.max(0, now ? items.findIndex(x => x.s.key === now.s.key && x.di === now.di) : 0); });
  const list = useRef<FlatList>(null), cur = items[sel];
  const dayPts = useMemo(() => (cur ? items.filter(x => x.di === cur.di && x.p) : []), [items, cur?.di]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (sel > 0) setTimeout(() => list.current?.scrollToOffset({ offset: sel * (W + GAP), animated: false }), 50); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!cur) return;
    const tm = setTimeout(() => {
      // A stop without a place (a flight, say) shows the nearest stop that has one, after it if there is one.
      const near = cur.p || items.slice(sel + 1).find(x => x.p)?.p || items.slice(0, sel).reverse().find(x => x.p)?.p;
      if (cur.p || !dayPts.length) { if (near) map.current?.animateCamera({ center: ll(near), zoom: dayPts.length > 1 ? 12 : 11 }, { duration: 500 }); }
      else map.current?.fitToCoordinates(dayPts.map(x => ll(x.p)), { edgePadding: { top: 40, bottom: 40, left: 40, right: 40 }, animated: true });
    }, 60);
    return () => clearTimeout(tm);
  }, [sel, dayPts]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!items.length) return null;

  const onEnd = (x: number) => setSel(Math.max(0, Math.min(items.length - 1, Math.round(x / (W + GAP)))));
  return (
    <View>
      <Pressable onPress={() => { tap(); router.push({ pathname: '/trip/[id]/map', params: { id, day: String(cur?.di ?? 0) } }); }} accessibilityRole="button" accessibilityLabel="Open the map"
        style={[st.map, { height, backgroundColor: c.pill }]}>
        <MapView ref={map} style={StyleSheet.absoluteFill} pointerEvents="none" scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}
          userInterfaceStyle={dark ? 'dark' : 'light'} showsPointsOfInterests={false} showsCompass={false}
          initialRegion={(() => { const p = cur?.p || items.find(x => x.p)?.p; return p ? { ...ll(p), latitudeDelta: 0.3, longitudeDelta: 0.3 } : undefined; })()}>
          {dayPts.length > 1 ? <Polyline coordinates={dayPts.map(x => ll(x.p))} strokeColor={cur.d.color} strokeWidth={3} /> : null}
          {dayPts.map(x => { const on = x === cur; return (
            <Marker key={x.di + x.s.key + (on ? 's' : '')} coordinate={ll(x.p)} tracksViewChanges={false} anchor={{ x: 0.5, y: 0.5 }} zIndex={on ? 9 : 1}>
              <View style={[st.pin, { backgroundColor: x.d.color }, on && st.pinOn]}><Text style={[st.pinText, on && { fontSize: 14 }]}>{x.s._n || '•'}</Text></View>
            </Marker>); })}
        </MapView>
        {cur ? <View style={[st.label, { backgroundColor: dark ? 'rgba(26,27,30,.92)' : 'rgba(255,255,255,.94)' }]}>
          <View style={[st.dot, { backgroundColor: cur.d.color }]} />
          <Text style={{ fontSize: 12, fontWeight: '800', color: c.ink, letterSpacing: 0.6 }}>DAY {cur.di + 1} · {core.fmtShort(cur.d.date).toUpperCase()}</Text>
        </View> : null}
        <View style={[st.expand, { backgroundColor: dark ? 'rgba(26,27,30,.92)' : 'rgba(255,255,255,.94)' }]}><Icon name="arrow.up.left.and.arrow.down.right" size={13} color={c.ink} weight="semibold" /></View>
      </Pressable>
      <FlatList ref={list} data={items} horizontal showsHorizontalScrollIndicator={false} keyExtractor={x => x.d.date + x.s.key}
        contentContainerStyle={{ paddingHorizontal: 16, gap: GAP, paddingTop: 12, paddingBottom: 6 }} snapToInterval={W + GAP} decelerationRate="fast"
        getItemLayout={(_, i) => ({ length: W + GAP, offset: (W + GAP) * i, index: i })}
        onMomentumScrollEnd={e => onEnd(e.nativeEvent.contentOffset.x)} onScrollEndDrag={e => onEnd(e.nativeEvent.contentOffset.x)}
        renderItem={({ item: x, index: i }) => <Stop T={T} E={E} x={x} on={i === sel} onPress={() => { if (i !== sel) { setSel(i); list.current?.scrollToIndex({ index: i, animated: true }); } else openStop(id, x.di, x.s.key); }} />} />
    </View>
  );
}

function Stop({ T, E, x, on, onPress }: { T: any; E: any; x: Item; on: boolean; onPress: () => void }) {
  const c = useColors(), f = x.s.type === 'flight' ? core.stopFlight(T, E, x.di, x.s) : null, art = f && !core.photoSubject(T, E, x.di, x.s);
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => [st.card, { backgroundColor: c.paper, borderColor: on ? x.d.color : 'transparent', opacity: pressed ? 0.85 : 1 }]}>
      <View style={{ height: 78, backgroundColor: c.pill }}>
        <StopPhoto T={T} E={E} di={x.di} s={x.s} w={330} />
        {f?.from && f.to && !art ? <View style={st.route}><Text style={st.routeText}>{f.from} → {f.to}</Text></View> : null}
        {x.first ? <View style={[st.day, { backgroundColor: x.d.color }]}><Text style={{ color: '#fff', fontSize: 10.5, fontWeight: '800' }}>DAY {x.di + 1}</Text></View> : null}
      </View>
      <View style={{ padding: 9, gap: 2 }}>
        <Text style={{ fontSize: 11, fontWeight: '800', color: x.d.color, letterSpacing: 0.6 }} numberOfLines={1}>{core.fmtShort(x.d.date).toUpperCase()}{x.s.time ? ' · ' + x.s.time : ''}</Text>
        <Text style={{ fontSize: 13.5, fontWeight: '700', color: c.ink, lineHeight: 17 }} numberOfLines={2}>{core.isLodgePill(x.s) ? x.s.title.replace(/\s*·\s*/, ': ') : x.s.title}</Text>
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  map: { marginHorizontal: 14, borderRadius: 20, overflow: 'hidden' },
  pin: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  pinOn: { minWidth: 34, height: 34, borderRadius: 17, borderWidth: 3 },
  pinText: { color: '#fff', fontWeight: '800', fontSize: 11 },
  label: { position: 'absolute', left: 10, top: 10, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  expand: { position: 'absolute', right: 10, bottom: 10, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  card: { width: W, borderRadius: 14, overflow: 'hidden', borderWidth: 2, shadowColor: '#111827', shadowOpacity: 0.07, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  route: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingVertical: 5, backgroundColor: 'rgba(17,24,39,.55)', alignItems: 'center' },
  routeText: { color: '#fff', fontSize: 14, fontWeight: '800', letterSpacing: 1 },
  day: { position: 'absolute', top: 6, left: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 7 },
});
