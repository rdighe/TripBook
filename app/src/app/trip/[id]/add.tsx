// Add a place: to Places to visit or to a day (chips at the top; opened with ?to=places, or ?to=day&day=N). Places
// already on the trip and saved places come first, then OpenStreetMap results, then the words as typed (no map pin).
// A full-height sheet with the search box fixed at the top, so the keyboard coming and going never moves it.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SheetBar } from '../../../components/Form';
import { Text, TextInput } from '../../../components/Text';
import { Icon, tap } from '../../../components/ui';
import * as core from '../../../core/trip';
import { searchPlaces, type Found } from '../../../lib/places';
import { type, useColors } from '../../../lib/theme';
import { useTrip, useTripId } from '../../../lib/useTrip';

type Row = Found & { custom?: string; local?: string };
export default function Add() {
  const id = useTripId(), params = useLocalSearchParams<{ to?: 'day' | 'places'; day?: string }>(), c = useColors();
  const { T, E, me, store } = useTrip(id);
  const [dest, setDest] = useState<number>(params.to === 'day' && params.day != null ? +params.day : -1); // -1: Places to visit
  const [q, setQ] = useState(''), [rows, setRows] = useState<Row[]>([]), [busy, setBusy] = useState(false), seq = useRef(0), input = useRef<any>(null);
  useEffect(() => {
    const query = q.trim(), my = ++seq.current;
    if (query.length < 2 || !T) { const tm = setTimeout(() => { setRows([]); setBusy(false); }, 0); return () => clearTimeout(tm); }
    const ql = query.toLowerCase(), seen = new Set<string>();
    const local: Row[] = [...Object.values(T.places).map((p: any) => ({ ...p, local: 'Already in this trip' })), ...E.places.map((p: any) => ({ ...p, local: 'In Places to visit' }))]
      .filter((p: any) => p.name.toLowerCase().includes(ql) && !seen.has(p.name) && seen.add(p.name)).slice(0, 4);
    const custom = { name: query, addr: '', custom: query } as Row;
    const near = T.days.flatMap((_: any, i: number) => core.dayStops(T, E, i)).map((s: any) => core.posOf(T, s)).find((p: any) => p && !p.world) || null;
    const tm = setTimeout(() => {
      setRows([...local, custom]); setBusy(true);
      searchPlaces(query, near).then(found => { if (my === seq.current) setRows([...local, ...found, custom]); }).catch(() => {}).finally(() => my === seq.current && setBusy(false));
    }, 350);
    return () => clearTimeout(tm);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!T) return null;

  const pick = (r: Row) => {
    tap();
    const v = r.custom ? { name: r.custom } : { name: r.name, addr: r.local ? r.addr || '' : r.addr || '', lat: r.lat, lng: r.lng, tags: r.tags };
    store.edit(E => (dest < 0 ? core.savePlaceNote(E, me, v) : core.addStop(T, E, me, dest, v)));
    router.back();
  };
  const chip = (i: number, label: string, color?: string) => (
    <Pressable key={i} onPress={() => { tap(); setDest(i); }} style={[st.chip, { backgroundColor: dest === i ? c.black : c.pill }]} accessibilityState={{ selected: dest === i }}>
      {color ? <View style={[st.dot, { backgroundColor: color }]} /> : <Icon name="bookmark.fill" size={12} color={dest === i ? c.onBlack : c.coral} />}
      <Text style={{ color: dest === i ? c.onBlack : c.ink, fontWeight: '700', fontSize: 14 }}>{label}</Text>
    </Pressable>);

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.ground }}>
      <SheetBar title="Add a place" left="Cancel" />
      <View>
        <Text style={[type.caps, { color: c.ink2, marginHorizontal: 20, marginTop: 4, marginBottom: 8 }]}>Add to</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
          {chip(-1, 'Places to visit')}
          {T.days.map((d: any, i: number) => chip(i, core.fmtShort(d.date), d.color))}
        </ScrollView>
      </View>
      <Pressable onPress={() => input.current?.focus()} style={[st.search, { backgroundColor: c.paper, borderColor: c.line }]} accessibilityRole="search">
        <Icon name="magnifyingglass" size={17} color={c.ink3} />
        <TextInput ref={input} value={q} onChangeText={setQ} autoFocus placeholder="Search for a place, an address or an activity" placeholderTextColor={c.ink3}
          returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" style={{ flex: 1, fontSize: 17, color: c.ink, paddingVertical: 0 }} />
        {busy ? <ActivityIndicator size="small" /> : null}
      </Pressable>
      <FlatList data={rows} keyExtractor={(r, i) => (r.custom ? 'custom' : r.name + i)} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }} style={{ flex: 1 }}
        renderItem={({ item: r }) => (
          <Pressable onPress={() => pick(r)} style={({ pressed }) => [st.row, { borderColor: c.line, opacity: pressed ? 0.6 : 1 }]}>
            <View style={[st.ic, { backgroundColor: r.custom ? c.pill : r.local ? c.blueSoft : c.coralSoft }]}>
              <Icon name={r.custom ? 'text.cursor' : r.local ? 'bookmark.fill' : 'mappin'} size={16} color={r.custom ? c.ink2 : r.local ? c.blue : c.coral} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[type.s, { color: c.ink }]} numberOfLines={1}>{r.custom ? `Add “${r.custom}”` : r.name}</Text>
              <Text style={[type.foot, { color: c.ink2 }]} numberOfLines={1}>{r.custom ? 'Without a map pin' : r.local || r.addr}</Text>
            </View>
          </Pressable>)}
        ListEmptyComponent={<Text style={[type.sub, { color: c.ink3, paddingVertical: 14, paddingHorizontal: 4 }]}>{q.trim().length < 2 ? `Type at least two letters. ${dest < 0 ? 'It goes to Places to visit.' : `It goes to ${core.dayLong(T.days[dest].date)}.`}` : 'Searching…'}</Text>} />
    </KeyboardAvoidingView>
  );
}
const st = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 13, height: 34, borderRadius: 17 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 14, marginBottom: 6, height: 50, borderRadius: 14, paddingHorizontal: 14, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
  ic: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
