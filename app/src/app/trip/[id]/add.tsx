// Add a place: to a day (?to=day&day=N) or to Places to visit (?to=places). Places already on the trip and saved
// places come first, then OpenStreetMap results, then the words as typed (no map pin).
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../../../components/Text';
import { Icon, tap } from '../../../components/ui';
import * as core from '../../../core/trip';
import { searchPlaces, type Found } from '../../../lib/places';
import { type, useColors } from '../../../lib/theme';
import { useTrip, useTripId } from '../../../lib/useTrip';

type Row = Found & { custom?: string; note?: string };
export default function Add() {
  const id = useTripId(), { to, day } = useLocalSearchParams<{ to: 'day' | 'places'; day?: string }>(), c = useColors();
  const { T, E, me, store } = useTrip(id);
  const [q, setQ] = useState(''), [rows, setRows] = useState<Row[]>([]), [busy, setBusy] = useState(false), seq = useRef(0);
  const di = day != null ? +day : 0;
  useEffect(() => {
    const query = q.trim(); if (query.length < 2 || !T) { setRows([]); return; }
    const ql = query.toLowerCase(), seen = new Set<string>();
    const local: Row[] = [...Object.values(T.places).map((p: any) => ({ ...p, addr: 'Already in this trip' })), ...E.places.map((p: any) => ({ ...p, addr: 'Saved · ' + (p.addr || '') }))]
      .filter((p: any) => p.name.toLowerCase().includes(ql) && !seen.has(p.name) && seen.add(p.name)).slice(0, 4);
    const custom: Row = { name: `Add “${query}” without a map pin`, addr: '', custom: query } as Row;
    setRows([...local, custom]);
    const my = ++seq.current; setBusy(true);
    const near = T.days.flatMap((_: any, i: number) => core.dayStops(T, E, i)).map((s: any) => core.posOf(T, s)).find((p: any) => p && !p.world) || null;
    const timer = setTimeout(() => searchPlaces(query, near).then(found => { if (my === seq.current) setRows([...local, ...found, custom]); }).catch(() => {}).finally(() => my === seq.current && setBusy(false)), 400);
    return () => clearTimeout(timer);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!T) return null;
  const pick = (r: Row) => {
    tap();
    const v = r.custom ? { name: r.custom } : { name: r.name, addr: r.addr?.replace(/^(Saved · |Already in this trip)/, '') || '', lat: r.lat, lng: r.lng, tags: r.tags };
    store.edit(E => (to === 'places' ? core.savePlace(E, me, v) : core.addStop(T, E, me, di, v)));
    router.back();
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.ground, paddingTop: 18 }}>
      <Text style={[type.l, { color: c.ink, paddingHorizontal: 20 }]}>{to === 'places' ? 'Save a place' : `Add to ${core.fmtShort(T.days[di].date)}`}</Text>
      <View style={[st.search, { backgroundColor: c.paper, borderColor: c.line }]}>
        <Icon name="magnifyingglass" size={17} color={c.ink3} />
        <TextInput value={q} onChangeText={setQ} autoFocus placeholder="Search for a place" placeholderTextColor={c.ink3} returnKeyType="search" autoCorrect={false} style={{ flex: 1, fontSize: 17, color: c.ink }} />
        {busy ? <Text style={{ color: c.ink3, fontSize: 13 }}>Searching…</Text> : null}
      </View>
      <FlatList data={rows} keyExtractor={(r, i) => r.name + i} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
        renderItem={({ item: r }) => (
          <Pressable onPress={() => pick(r)} style={({ pressed }) => [st.row, { borderColor: c.line, opacity: pressed ? 0.6 : 1 }]}>
            <Icon name={r.custom ? 'note.text' : 'mappin.circle.fill'} size={22} color={r.custom ? c.ink3 : c.coral} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[type.s, { color: c.ink }]} numberOfLines={1}>{r.name}</Text>
              {r.addr ? <Text style={[type.foot, { color: c.ink2 }]} numberOfLines={1}>{r.addr}</Text> : null}
            </View>
          </Pressable>)}
        ListEmptyComponent={<Text style={[type.sub, { color: c.ink3, padding: 8 }]}>Type a place, an address or what you want to do.</Text>} />
    </View>
  );
}
const st = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, margin: 16, height: 50, borderRadius: 14, paddingHorizontal: 14, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
});
