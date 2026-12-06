// The trip on Apple Maps, told day by day. One day: a card with its name, stops and travel at the top, its stops
// numbered in its colour and joined by its route, and a swipeable story of photo cards along the bottom (time, what it
// is, notes, booking, travel to the next); swiping moves the map to that stop, tapping a pin finds its card. All days:
// every route, saved places, and a card per day to pick one.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from '../../../components/Text';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteSketch } from '../../../components/RouteSketch';
import { Icon, Photo, RoundButton, tap } from '../../../components/ui';
import * as core from '../../../core/trip';
import { openStop } from '../../../lib/nav';
import { LEGS, ROUTES, legModes, useLegsVersion, usePhoto, wantLeg } from '../../../lib/places';
import { useColors, useDark } from '../../../lib/theme';
import { useTrip, useTripId } from '../../../lib/useTrip';

const CARD = 300, GAP = 12;
const ll = (p: any) => ({ latitude: p.lat, longitude: p.lng });

export default function TripMap() {
  const id = useTripId(), { day } = useLocalSearchParams<{ day?: string }>(), c = useColors(), dark = useDark(), insets = useSafeAreaInsets(), { width } = useWindowDimensions();
  const { T, E, version } = useTrip(id), legsV = useLegsVersion();
  const [di, setDi] = useState(day != null ? +day : -1), [sel, setSel] = useState(0);
  const map = useRef<any>(null), list = useRef<FlatList>(null);

  const days = useMemo(() => (T ? T.days.map((d: any, i: number) => {
    const all = core.dayStops(T, E, i).filter((s: any) => s.status !== 'claude');
    const stops = all.map((s: any) => ({ s, p: core.posOf(T, s) })).filter((x: any) => x.p && !x.p.world);
    const story = all.filter((s: any) => s.type !== 'note').map((s: any) => { const p = core.posOf(T, s); return { s, p: p && !p.world ? p : null }; });
    return { d, i, stops, story, sum: core.daySummary(T, E, i, LEGS) };
  }) : []), [T, version, legsV]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = di >= 0 ? days[di] : null;
  const shown = cur ? [cur] : days;
  const saved = di < 0 ? E.places.filter((p: any) => p.lat != null) : [];

  const fit = (pts: { latitude: number; longitude: number }[]) => {
    if (!pts.length) return;
    if (pts.length === 1) return map.current?.animateToRegion({ ...pts[0], latitudeDelta: 0.05, longitudeDelta: 0.05 }, 400);
    map.current?.fitToCoordinates(pts, { edgePadding: { top: insets.top + 150, bottom: insets.bottom + (cur ? 360 : 260), left: 50, right: 50 }, animated: true });
  };
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
    const pts = [...shown.flatMap((x: any) => x.stops.map((y: any) => ll(y.p))), ...saved.map(ll)];
    const tm = setTimeout(() => fit(pts), 250); return () => clearTimeout(tm);
  }, [di, days.length]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!T) return null;

  const focus = (i: number) => {
    setSel(i);
    const y = cur?.story[i]; if (y?.p) map.current?.animateCamera({ center: ll(y.p), zoom: 14 }, { duration: 450 });
  };
  const pickDay = (i: number) => { tap(); setSel(0); setDi(i); };
  const modes = legModes(id);
  const travelAfter = (i: number) => {
    if (!cur) return null; const a = cur.story[i], b = cur.story[i + 1]; if (!b || !a.p || !b.p) return null;
    const L = core.legOf(T, a.s, b.s, { legs: LEGS, modes }); return L && !L.fly ? `${L.real ? '' : 'about '}${core.dur(L.m)} ${L.mode === 'walk' ? 'walk' : 'drive'} to ${b.s.title}` : null;
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <MapView ref={map} style={StyleSheet.absoluteFill} userInterfaceStyle={dark ? 'dark' : 'light'} showsUserLocation={false} showsPointsOfInterests={false}>
        {/* each leg as it's travelled: the road or footpath route, or a dashed arc for a flight */}
        {shown.flatMap((x: any) => core.dayPaths(T, x.story, { routes: ROUTES, modes, want: wantLeg }).map((L: any, j: number) =>
          <Polyline key={`r${x.i}-${j}-${L.real ? 1 : 0}`} coordinates={L.pts.map(ll)} strokeColor={x.d.color} strokeWidth={L.kind === 'fly' ? 2.5 : cur ? 4 : 3}
            lineDashPattern={L.kind === 'fly' ? [8, 6] : L.kind === 'walk' ? [2, 5] : undefined} lineCap="round" lineJoin="round" />))}
        {shown.flatMap((x: any) => x.stops.map((y: any, k: number) => {
          const on = !!cur && cur.story[sel]?.s.key === y.s.key;
          return (
            <Marker key={`${x.i}${y.s.key}${on ? 's' : ''}`} coordinate={ll(y.p)} tracksViewChanges={false} zIndex={on ? 10 : 1} anchor={{ x: 0.5, y: 0.5 }}
              onPress={() => { if (!cur) return pickDay(x.i); tap(); const j = cur.story.findIndex((z: any) => z.s.key === y.s.key); setSel(j); list.current?.scrollToIndex({ index: j, animated: true }); }}>
              <View style={[st.pin, { backgroundColor: x.d.color }, on && st.pinOn]}><Text style={[st.pinText, on && { fontSize: 16 }]}>{y.s._n || '•'}</Text></View>
            </Marker>);
        }))}
        {saved.map((p: any) => <Marker key={'p' + p.id} coordinate={ll(p)} title={p.name} description="Place to visit" pinColor={c.coral} />)}
      </MapView>

      <View style={[st.top, { top: insets.top + 8 }]} pointerEvents="box-none">
        <RoundButton icon="xmark" label="Close the map" onPress={() => router.back()} />
        {cur ? <View style={[st.dayHead, { backgroundColor: dark ? 'rgba(26,27,30,.94)' : 'rgba(255,255,255,.95)' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><View style={[st.dot, { backgroundColor: cur.d.color }]} /><Text style={[st.caps, { color: cur.d.color }]}>DAY {cur.i + 1} · {core.fmtShort(cur.d.date).toUpperCase()}</Text></View>
          <Text style={{ fontSize: 17, fontWeight: '800', color: c.ink, marginTop: 2 }} numberOfLines={1}>{core.dayTitle(E, cur.d) || core.dayLong(cur.d.date)}</Text>
          <Text style={{ fontSize: 12.5, color: c.ink2, marginTop: 1 }}>{cur.sum.stops ? `${cur.sum.stops} ${cur.sum.stops === 1 ? 'stop' : 'stops'}` : 'Nothing planned'}{cur.sum.mins ? ` · ${core.dur(cur.sum.mins)} travel · ${core.dist(cur.sum.km)}` : ''}{cur.stops.length < cur.sum.stops ? ` · ${cur.sum.stops - cur.stops.length} not on the map` : ''}</Text>
        </View> : <View style={[st.dayHead, { backgroundColor: dark ? 'rgba(26,27,30,.94)' : 'rgba(255,255,255,.95)' }]}>
          <Text style={[st.caps, { color: c.coral }]}>{T.days.length} DAYS · {core.fmtRange(T.start, T.end).toUpperCase()}</Text>
          <Text style={{ fontSize: 17, fontWeight: '800', color: c.ink, marginTop: 2 }} numberOfLines={1}>{T.title}</Text>
          <Text style={{ fontSize: 12.5, color: c.ink2, marginTop: 1 }}>Pick a day to follow it stop by stop</Text>
        </View>}
      </View>

      <View style={[st.bottom, { bottom: insets.bottom + 12 }]} pointerEvents="box-none">
        {cur ? (cur.story.length ? <FlatList ref={list} data={cur.story} horizontal showsHorizontalScrollIndicator={false} keyExtractor={(y: any) => y.s.key}
            contentContainerStyle={{ paddingHorizontal: (width - CARD) / 2, gap: GAP }} snapToInterval={CARD + GAP} decelerationRate="fast"
            getItemLayout={(_, i) => ({ length: CARD + GAP, offset: (CARD + GAP) * i, index: i })}
            onMomentumScrollEnd={e => focus(Math.max(0, Math.min(cur.story.length - 1, Math.round(e.nativeEvent.contentOffset.x / (CARD + GAP)))))}
            renderItem={({ item: y, index: k }: any) => <StoryCard T={T} E={E} di={cur.i} s={y.s} color={cur.d.color} on={k === sel} next={travelAfter(k)} onPress={() => openStop(id, cur.i, y.s.key)} />} />
          : <View style={[st.empty, { backgroundColor: c.paper }]}><Text style={{ color: c.ink2 }}>Nothing planned on this day yet.</Text></View>)
          : <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 10 }}>
              {days.map((x: any) => <DayStory key={x.i} T={T} E={E} x={x} onPress={() => pickDay(x.i)} />)}
            </ScrollView>}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 8, paddingTop: 12 }}>
          {[{ i: -1, label: 'All days', color: c.ink }, ...T.days.map((d: any, i: number) => ({ i, label: core.fmtShort(d.date), color: d.color }))].map(x => (
            <Pressable key={x.i} onPress={() => pickDay(x.i)} style={[st.chip, { backgroundColor: di === x.i ? c.black : c.paper }]} accessibilityState={{ selected: di === x.i }}>
              {x.i >= 0 ? <View style={[st.dot, { backgroundColor: x.color }]} /> : null}
              <Text style={{ fontWeight: '700', color: di === x.i ? c.onBlack : c.ink }}>{x.label}</Text>
            </Pressable>))}
        </ScrollView>
      </View>
    </View>
  );
}

/** One stop's card in a day's story. */
function StoryCard({ T, E, di, s, color, on, next, onPress }: { T: any; E: any; di: number; s: any; color: string; on: boolean; next: string | null; onPress: () => void }) {
  const c = useColors(), p = core.posOf(T, s), name = core.isLodgePill(s) ? core.lodgeName(s) : core.photoName(T, s);
  const subj = core.photoSubject(T, E, di, s), ph = usePhoto(subj?.name || null, subj?.near || null), f = s.type === 'flight' ? core.stopFlight(T, E, di, s) : null;
  const r = s.res ? core.allReservations(T, E).find((x: any) => x.id === s.res) : null, tag = core.tagFrom(ph?.desc);
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => [st.card, { backgroundColor: c.paper, transform: [{ scale: pressed ? 0.98 : on ? 1 : 0.96 }], opacity: on ? 1 : 0.92 }]}>
      <View style={{ height: 150, backgroundColor: c.pill }}>
        {ph ? <Photo src={core.bigger(ph.src, 640)} style={StyleSheet.absoluteFill} radius={0} /> : f ? <View style={{ flex: 1, backgroundColor: '#3b5bdb', alignItems: 'center', justifyContent: 'center', paddingBottom: 30 }}><Icon name="airplane" size={40} color="rgba(255,255,255,.95)" /></View>
          : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Icon name={core.isLodgePill(s) ? 'bed.double.fill' : s.type === 'note' ? 'note.text' : 'mappin.and.ellipse'} size={30} color={c.ink3} /></View>}
        <View style={[st.num, { backgroundColor: color }]}><Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>{s._n || '•'}</Text></View>
        {f?.from && f.to ? <View style={st.route}><Text style={st.routeCode}>{f.from}</Text><Icon name="airplane" size={16} color="#fff" /><Text style={st.routeCode}>{f.to}</Text></View> : null}
        {s.time ? <View style={st.time}><Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>{s.time}</Text></View> : null}
      </View>
      <View style={{ padding: 12, paddingHorizontal: 14, gap: 3 }}>
        {tag || core.isLodgePill(s) ? <Text style={[st.caps, { color: c.ink3 }]} numberOfLines={1}>{core.isLodgePill(s) ? (/^check out/i.test(s.title) ? 'CHECK OUT' : 'CHECK IN') : tag.toUpperCase()}</Text> : null}
        <Text style={{ fontSize: 18, fontWeight: '800', color: c.ink }} numberOfLines={1}>{core.isLodgePill(s) ? name : s.title}</Text>
        {s.note ? <Text style={{ fontSize: 13.5, lineHeight: 18, color: c.ink2 }} numberOfLines={2}>{s.note}</Text> : p?.name && p.name !== s.title ? <Text style={{ fontSize: 13.5, color: c.ink2 }} numberOfLines={1}>{p.name}</Text> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
          {r?.conf ? <Text style={[st.booked, { color: c.blue, backgroundColor: c.blueSoft }]} numberOfLines={1}>Booked · {r.conf}</Text> : null}
          {next ? <Text style={{ fontSize: 12, color: c.ink2, flex: 1 }} numberOfLines={1}>Then {next}</Text> : null}
        </View>
      </View>
    </Pressable>
  );
}

/** A day's card on the all-days map. */
function DayStory({ T, E, x, onPress }: { T: any; E: any; x: any; onPress: () => void }) {
  const c = useColors(), ph = usePhoto(x.sum.hero?.name || null, x.sum.hero?.near || null), title = core.dayTitle(E, x.d);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [st.dayCard, { backgroundColor: c.paper, opacity: pressed ? 0.88 : 1 }]}>
      <View style={{ height: 96, backgroundColor: c.pill }}>
        {ph ? <Photo src={core.bigger(ph.src, 400)} style={StyleSheet.absoluteFill} radius={0} /> : <View style={{ flex: 1, padding: 14 }}><RouteSketch points={x.stops.map((y: any) => [y.p.lat, y.p.lng])} color={x.d.color} w={160} h={68} pad={8} fill={c.pill} /></View>}
        <View style={[st.dayTag, { backgroundColor: x.d.color }]}><Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>DAY {x.i + 1}</Text></View>
      </View>
      <View style={{ padding: 10, gap: 2 }}>
        <Text style={[st.caps, { color: c.ink3 }]}>{core.fmtShort(x.d.date).toUpperCase()}</Text>
        <Text style={{ fontSize: 14, fontWeight: '700', color: c.ink }} numberOfLines={1}>{title || (x.stops[0] ? core.photoName(T, x.stops[0].s) : 'Free day')}</Text>
        <Text style={{ fontSize: 12, color: c.ink2 }}>{x.sum.stops} {x.sum.stops === 1 ? 'stop' : 'stops'}{x.sum.km >= 1 ? ` · ${core.dist(x.sum.km)}` : ''}</Text>
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  pin: { minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  pinOn: { minWidth: 40, height: 40, borderRadius: 20, borderWidth: 3, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  pinText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  top: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  dayHead: { flex: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, shadowColor: '#111827', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  caps: { fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  bottom: { position: 'absolute', left: 0, right: 0 },
  card: { width: CARD, borderRadius: 22, overflow: 'hidden', shadowColor: '#111827', shadowOpacity: 0.2, shadowRadius: 16, shadowOffset: { width: 0, height: 8 } },
  num: { position: 'absolute', left: 12, top: 12, minWidth: 30, height: 30, borderRadius: 15, paddingHorizontal: 6, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  time: { position: 'absolute', right: 12, top: 12, backgroundColor: 'rgba(17,24,39,.6)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  route: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, paddingVertical: 10, backgroundColor: 'rgba(17,24,39,.55)' },
  routeCode: { color: '#fff', fontSize: 26, fontWeight: '800', letterSpacing: 1 },
  booked: { fontSize: 12, fontWeight: '700', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  empty: { marginHorizontal: 14, borderRadius: 18, padding: 16 },
  dayCard: { width: 180, borderRadius: 18, overflow: 'hidden', shadowColor: '#111827', shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 5 } },
  dayTag: { position: 'absolute', top: 8, left: 8, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 20, shadowColor: '#111827', shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
