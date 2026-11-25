// A small, still map of one day (its numbered stops and route) for the top of the Itinerary. Tap it to open the full
// map on that day. Falls back to the whole trip when the day has nothing on the map.
import { router } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import MapView, { Marker, Polyline } from 'react-native-maps';
import * as core from '../core/trip';
import { useColors, useDark } from '../lib/theme';
import { Icon, tap } from './ui';

export function MiniMap({ id, T, E, di, version, height = 150 }: { id: string; T: any; E: any; di: number; version: number; height?: number }) {
  const c = useColors(), dark = useDark(), map = useRef<any>(null);
  const d = T.days[di];
  const pts = useMemo(() => {
    const day = core.dayStops(T, E, di).filter((s: any) => s.status !== 'claude').map((s: any) => ({ s, p: core.posOf(T, s) })).filter((x: any) => x.p && !x.p.world);
    return day;
  }, [T, di, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const fallback = useMemo(() => (pts.length ? [] : core.coverCandidates(T, E).map((x: any) => x.near)), [T, pts.length, version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const co = (pts.length ? pts.map((x: any) => x.p) : fallback).map((p: any) => ({ latitude: p.lat, longitude: p.lng }));
    if (!co.length) return;
    const tm = setTimeout(() => co.length === 1
      ? map.current?.animateToRegion({ ...co[0], latitudeDelta: 0.04, longitudeDelta: 0.04 }, 300)
      : map.current?.fitToCoordinates(co, { edgePadding: { top: 28, bottom: 36, left: 28, right: 28 }, animated: true }), 120);
    return () => clearTimeout(tm);
  }, [di, pts, fallback]);
  if (!d) return null;
  const open = () => { tap(); router.push({ pathname: '/trip/[id]/map', params: { id, day: String(di) } }); };
  return (
    <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`Open the map for ${core.fmtShort(d.date)}`} style={[st.box, { height, backgroundColor: c.pill }]}>
      <MapView ref={map} style={StyleSheet.absoluteFill} pointerEvents="none" scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}
        userInterfaceStyle={dark ? 'dark' : 'light'} showsPointsOfInterests={false} showsCompass={false} toolbarEnabled={false}>
        {pts.length > 1 ? <Polyline coordinates={pts.map((x: any) => ({ latitude: x.p.lat, longitude: x.p.lng }))} strokeColor={d.color} strokeWidth={3} /> : null}
        {pts.map((x: any) => (
          <Marker key={x.s.key + version} coordinate={{ latitude: x.p.lat, longitude: x.p.lng }} tracksViewChanges={false} anchor={{ x: 0.5, y: 0.5 }}>
            <View style={[st.pin, { backgroundColor: d.color }]}><Text style={st.pinText}>{x.s._n || '•'}</Text></View>
          </Marker>))}
      </MapView>
      <View style={[st.label, { backgroundColor: dark ? 'rgba(26,27,30,.92)' : 'rgba(255,255,255,.94)' }]}>
        <View style={[st.dot, { backgroundColor: d.color }]} />
        <Text style={{ fontSize: 12, fontWeight: '700', color: c.ink }}>{core.fmtShort(d.date)}{pts.length ? ` · ${pts.length} on the map` : ' · nothing on the map yet'}</Text>
      </View>
      <View style={[st.expand, { backgroundColor: dark ? 'rgba(26,27,30,.92)' : 'rgba(255,255,255,.94)' }]}>
        <Icon name="arrow.up.left.and.arrow.down.right" size={13} color={c.ink} weight="semibold" />
      </View>
    </Pressable>
  );
}
const st = StyleSheet.create({
  box: { borderRadius: 18, overflow: 'hidden' },
  pin: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  pinText: { color: '#fff', fontWeight: '800', fontSize: 11 },
  label: { position: 'absolute', left: 10, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  expand: { position: 'absolute', right: 10, bottom: 10, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
});
