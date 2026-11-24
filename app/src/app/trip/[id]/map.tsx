// The trip on Apple Maps: each day's stops numbered in its colour and joined by its route; one day or all of them.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RoundButton, tap } from '../../../components/ui';
import * as core from '../../../core/trip';
import { useColors, useDark } from '../../../lib/theme';
import { useTrip, useTripId } from '../../../lib/useTrip';

export default function TripMap() {
  const id = useTripId(), { day } = useLocalSearchParams<{ day?: string }>(), c = useColors(), dark = useDark(), insets = useSafeAreaInsets();
  const { T, E, version } = useTrip(id);
  const [di, setDi] = useState(day != null ? +day : -1), map = useRef<any>(null);
  const days = useMemo(() => (T ? T.days.map((d: any, i: number) => ({ d, i, stops: core.dayStops(T, E, i).filter((s: any) => s.status !== 'claude').map((s: any) => ({ s, p: core.posOf(T, s) })).filter((x: any) => x.p && !x.p.world) })) : []), [T, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = di < 0 ? days : days.filter((x: any) => x.i === di);
  const saved = di < 0 ? E.places.filter((p: any) => p.lat != null) : [];
  useEffect(() => {
    const pts = [...shown.flatMap((x: any) => x.stops.map((y: any) => ({ latitude: y.p.lat, longitude: y.p.lng }))), ...saved.map((p: any) => ({ latitude: p.lat, longitude: p.lng }))];
    if (pts.length) setTimeout(() => map.current?.fitToCoordinates(pts, { edgePadding: { top: insets.top + 120, bottom: insets.bottom + 140, left: 50, right: 50 }, animated: true }), 250);
  }, [di, days.length]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!T) return null;
  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <MapView ref={map} style={StyleSheet.absoluteFill} userInterfaceStyle={dark ? 'dark' : 'light'} showsUserLocation={false} showsPointsOfInterests={false}>
        {shown.map((x: any) => x.stops.length > 1 ? <Polyline key={'r' + x.i} coordinates={x.stops.map((y: any) => ({ latitude: y.p.lat, longitude: y.p.lng }))} strokeColor={x.d.color} strokeWidth={3} lineDashPattern={[1]} /> : null)}
        {shown.flatMap((x: any) => x.stops.map((y: any) => (
          <Marker key={x.i + y.s.key} coordinate={{ latitude: y.p.lat, longitude: y.p.lng }} title={y.s.title} description={[core.fmtShort(x.d.date), y.s.time].filter(Boolean).join(' · ')} tracksViewChanges={false}>
            <View style={[st.pin, { backgroundColor: x.d.color }]}><Text style={st.pinText}>{y.s._n || '•'}</Text></View>
          </Marker>)))}
        {saved.map((p: any) => <Marker key={'p' + p.id} coordinate={{ latitude: p.lat, longitude: p.lng }} title={p.name} description="Place to visit" pinColor={c.coral} />)}
      </MapView>
      <View style={[st.top, { top: insets.top + 8 }]}>
        <RoundButton icon="xmark" label="Close the map" onPress={() => router.back()} />
      </View>
      <View style={[st.chips, { bottom: insets.bottom + 18 }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 8 }}>
          {[{ i: -1, label: 'All days', color: c.ink }, ...T.days.map((d: any, i: number) => ({ i, label: core.fmtShort(d.date), color: d.color }))].map(x => (
            <Pressable key={x.i} onPress={() => { tap(); setDi(x.i); }} style={[st.chip, { backgroundColor: di === x.i ? c.black : c.paper }]}>
              {x.i >= 0 ? <View style={[st.dot, { backgroundColor: x.color }]} /> : null}
              <Text style={{ fontWeight: '700', color: di === x.i ? c.onBlack : c.ink }}>{x.label}</Text>
            </Pressable>))}
        </ScrollView>
      </View>
    </View>
  );
}
const st = StyleSheet.create({
  pin: { minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  pinText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  top: { position: 'absolute', left: 14 },
  chips: { position: 'absolute', left: 0, right: 0 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 20, shadowColor: '#111827', shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
