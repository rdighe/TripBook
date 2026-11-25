// Itinerary: day chips, then each day with its heading and subheading, total travel, and its stops joined by travel
// legs. Tap a stop to open it; hold one to move or remove it.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActionSheetIOS, Alert, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../../../../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Leg, StopCard } from '../../../../components/Stops';
import { MiniMap } from '../../../../components/MiniMap';
import { Icon, tap } from '../../../../components/ui';
import * as core from '../../../../core/trip';
import { LEGS, legModes, setLegMode, useLegsVersion, wantLeg } from '../../../../lib/places';
import { kv } from '../../../../lib/storage';
import { type, useColors } from '../../../../lib/theme';
import { useTrip, useTripId } from '../../../../lib/useTrip';
import { Fabs } from './index';
import * as nav from '../../../../lib/nav';


export default function Itinerary() {
  const id = useTripId(), c = useColors(), insets = useSafeAreaInsets();
  const t = useTrip(id), { T, E, me, canEdit, members } = t;
  const legsV = useLegsVersion();
  const [ideas, setIdeas] = useState(() => kv.get(`tb:${id}:ideas`, true)), [chip, setChip] = useState(0), [modesV, setModesV] = useState(0);
  const scroll = useRef<any>(null), chips = useRef<any>(null), dayY = useRef<number[]>([]), chipX = useRef<number[]>([]), jumping = useRef(0);
  const [inset, setInset] = useState(() => kv.get('tb:mapInset', true)), [pending, setPending] = useState<number | null>(null);
  useFocusEffect(useCallback(() => {
    t.store.pull(); setIdeas(kv.get(`tb:${id}:ideas`, true));
    const j = kv.get<number | null>(`tb:${id}:jumpDay`, null); if (j != null) { kv.del(`tb:${id}:jumpDay`); setPending(j); }
  }, [t.store, id]));
  // A day asked for from the Overview's filmstrip: scroll there once the days are laid out.
  useEffect(() => {
    if (pending == null) return;
    const tm = setTimeout(() => {
      setChip(pending); jumping.current = Date.now() + 900;
      scroll.current?.scrollTo({ y: Math.max(0, (dayY.current[pending] || 0) - 4), animated: true });
      chips.current?.scrollTo({ x: Math.max(0, (chipX.current[pending] || 0) - 120), animated: true });
      setPending(null);
    }, 350);
    return () => clearTimeout(tm);
  }, [pending]);

  const days = useMemo(() => {
    if (!T) return [];
    const modes = legModes(id);
    return T.days.map((d: any, di: number) => {
      const list = core.dayStops(T, E, di).filter((s: any) => ideas || s.status !== 'claude');
      let tm = 0, tk = 0;
      const legs = list.map((s: any, i: number) => {
        const nx = list.slice(i + 1).find((x: any) => ideas || x.status !== 'claude');
        const L = nx ? core.legOf(T, s, nx, { legs: LEGS, modes, want: wantLeg }) : null;
        const real = list.slice(i + 1).find((x: any) => x.status !== 'claude');
        if (s.status !== 'claude' && real) { const R = core.legOf(T, s, real, { legs: LEGS, modes }); if (R && !R.fly) { tm += R.m; tk += R.km; } }
        return L;
      });
      return { d, di, list, legs, tm, tk };
    });
  }, [T, t.version, ideas, legsV, modesV]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!T) return <View style={{ flex: 1, backgroundColor: c.ground }} />;
  const shared = members.length > 1, resById = new Map(core.allReservations(T, E).map((r: any) => [r.id, r]));

  const jump = (di: number) => {
    tap(); setChip(di); jumping.current = Date.now() + 900;
    scroll.current?.scrollTo({ y: Math.max(0, (dayY.current[di] || 0) - 4), animated: true });
    chips.current?.scrollTo({ x: Math.max(0, (chipX.current[di] || 0) - 120), animated: true });
  };
  const onScroll = (y: number) => {
    if (Date.now() < jumping.current) return;
    let cur = 0; dayY.current.forEach((dy, i) => { if (dy - 30 <= y) cur = i; });
    if (cur !== chip) { setChip(cur); chips.current?.scrollTo({ x: Math.max(0, (chipX.current[cur] || 0) - 120), animated: true }); }
  };
  const stopMenu = (di: number, s: any, i: number, n: number) => {
    if (!canEdit) return;
    tap();
    const opts = [...(i > 0 ? ['Move earlier'] : []), ...(i < n - 1 ? ['Move later'] : []), 'Edit', s.status === 'claude' ? 'Hide suggestion' : 'Remove from this day', 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions({ title: s.title, options: opts, cancelButtonIndex: opts.length - 1, destructiveButtonIndex: opts.length - 2 }, k => {
      const o = opts[k], all = core.dayStops(T, E, di), from = all.findIndex((x: any) => x.key === s.key);
      if (o === 'Move earlier' || o === 'Move later') {
        // Move past the next visible stop (suggestions may be hidden).
        const vis = days[di].list, j = vis.findIndex((x: any) => x.key === s.key), other = vis[o === 'Move earlier' ? j - 1 : j + 1];
        const to = all.findIndex((x: any) => x.key === other.key);
        t.edit(E => core.moveStop(T, E, me, di, from, to));
      }
      if (o === 'Edit') nav.openStop(id, di, s.key);
      if (o === 'Hide suggestion' || o === 'Remove from this day') t.edit(E => core.deleteStop(T, E, me, di, s));
    });
  };
  const dayMenu = (di: number) => {
    tap();
    const url = core.dayRouteUrl(T, E, di);
    const opts = ['Show on map', ...(url ? ['Open route in Google Maps'] : []), ...(canEdit ? ['Optimize route', 'Add a note', 'Suggest things to do'] : []), 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions({ title: core.fmtShort(T.days[di].date), options: opts, cancelButtonIndex: opts.length - 1 }, k => {
      const o = opts[k];
      if (o === 'Show on map') router.push({ pathname: '/trip/[id]/map', params: { id, day: String(di) } });
      if (o === 'Open route in Google Maps') Linking.openURL(url);
      if (o === 'Optimize route') optimize(di);
      if (o === 'Add a note') addNote(di);
      if (o === 'Suggest things to do') router.push(`/trip/${id}/explore`);
    });
  };
  const optimize = (di: number) => {
    let r: any; t.edit(E => { r = core.optimizeDay(T, E, me, di); });
    Alert.alert(r?.error ? 'Optimize route' : 'Route optimized', r?.error || `Reordered: about ${core.dist(r.saved)} less travel.`);
  };
  const addNote = (di: number) => Alert.prompt('Add a note', 'The first line is the title.', v => {
    const text = (v || '').trim(); if (!text) return;
    const [h, ...rest] = text.split('\n'); t.edit(E => core.addStop(T, E, me, di, { name: h.slice(0, 80) }, { type: 'note', note: rest.join(' ') }));
  });

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <View style={[st.head, { paddingTop: insets.top + 4, backgroundColor: c.ground, borderColor: c.line }]}>
        <View style={st.titleRow}>
          <Pressable onPress={() => router.dismissTo('/')} hitSlop={10} accessibilityLabel="All trips"><Icon name="chevron.left" size={20} color={c.ink} weight="semibold" /></Pressable>
          <Text style={[type.m, { color: c.ink, flex: 1, textAlign: 'center' }]} numberOfLines={1}>{T.title}</Text>
          <Pressable onPress={() => { tap(); const v = !ideas; setIdeas(v); kv.set(`tb:${id}:ideas`, v); }} hitSlop={10} accessibilityLabel={ideas ? 'Hide suggestions' : 'Show suggestions'}>
            <Icon name="sparkles" size={19} color={ideas ? c.coral : c.ink3} />
          </Pressable>
          <Pressable onPress={() => { tap(); const v = !inset; setInset(v); kv.set('tb:mapInset', v); }} hitSlop={10} accessibilityLabel={inset ? 'Hide the map' : 'Show the map'}>
            <Icon name="map" size={19} color={inset ? c.blue : c.ink3} />
          </Pressable>
        </View>
        <ScrollView ref={chips} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 8, paddingBottom: 10 }}>
          {T.days.map((d: any, di: number) => (
            <Pressable key={d.date} onLayout={e => { chipX.current[di] = e.nativeEvent.layout.x; }} onPress={() => jump(di)}
              style={[st.chip, { backgroundColor: chip === di ? c.black : c.pill }]} accessibilityState={{ selected: chip === di }}>
              <Text style={{ color: chip === di ? c.onBlack : c.ink, fontWeight: '700', fontSize: 14 }}>{core.fmtShort(d.date)}</Text>
            </Pressable>))}
        </ScrollView>
        {inset ? <View style={{ paddingHorizontal: 14, paddingBottom: 10 }}><MiniMap id={id} T={T} E={E} di={chip} version={t.version} height={140} /></View> : null}
      </View>
      <ScrollView ref={scroll} contentContainerStyle={{ paddingBottom: insets.bottom + 140 }} scrollEventThrottle={48} onScroll={e => onScroll(e.nativeEvent.contentOffset.y)} keyboardShouldPersistTaps="handled">
        {days.map(({ d, di, list, legs, tm, tk }: any) => (
          <View key={d.date} style={st.day} onLayout={e => { dayY.current[di] = e.nativeEvent.layout.y; }}>
            <View style={st.dayHead}>
              <View style={[st.dot, { backgroundColor: d.color }]} />
              <Text style={[type.xl, { color: c.ink, flex: 1 }]}>{core.dayLong(d.date)}</Text>
              <Pressable onPress={() => dayMenu(di)} hitSlop={10} accessibilityLabel="Day options"><Icon name="ellipsis" size={20} color={c.ink2} /></Pressable>
            </View>
            <DayTitle value={core.dayTitle(E, d)} editable={canEdit} onSave={v => t.edit(E => core.setDayTitle(E, me, d, v))} />
            {tm ? <View style={st.tools}>
              {canEdit ? <Pressable onPress={() => optimize(di)} hitSlop={6} style={st.toolBtn}><Icon name="point.topleft.down.to.point.bottomright.curvepath" size={14} color={c.blue} /><Text style={{ color: c.blue, fontWeight: '700' }}>Optimize route</Text></Pressable> : null}
              <Text style={[type.foot, { color: c.ink2 }]}>{canEdit ? '· ' : ''}{core.dur(tm)}, {core.dist(tk)}</Text>
            </View> : null}
            {list.length ? list.map((s: any, i: number) => (
              <View key={s.key}>
                <StopCard T={T} E={E} s={s} d={d} res={s.res ? resById.get(s.res) : undefined} me={me} shared={shared} canEdit={canEdit}
                  onPress={() => nav.openStop(id, di, s.key)} onLongPress={() => stopMenu(di, s, i, list.length)}
                  onAdopt={() => t.edit(E => core.adoptSuggestion(T, E, me, di, s.key))} />
                {i < list.length - 1 ? <Leg L={legs[i]} onToggle={() => { const nx = list.slice(i + 1).find((x: any) => ideas || x.status !== 'claude'); setLegMode(id, `${s.key}|${nx.key}`, legs[i].mode === 'walk' ? 'car' : 'walk'); setModesV(v => v + 1); }} /> : null}
              </View>
            )) : <Text style={[type.sub, { color: c.ink3, paddingVertical: 8 }]}>Nothing planned yet. Add places, notes or bookings to this day.</Text>}
            {canEdit ? <View style={st.addRow}>
              <Pressable onPress={() => { tap(); router.push({ pathname: '/trip/[id]/add', params: { id, to: 'day', day: String(di) } }); }} style={[st.addPlace, { backgroundColor: c.paper, borderColor: c.line }]}>
                <Icon name="mappin" size={16} color={c.ink3} /><Text style={{ color: c.ink3, fontSize: 16 }}>Add a place</Text>
              </Pressable>
              <Pressable onPress={() => addNote(di)} style={[st.sq, { backgroundColor: c.paper, borderColor: c.line }]} accessibilityLabel="Add a note"><Icon name="note.text" size={18} color={c.ink2} /></Pressable>
            </View> : null}
          </View>
        ))}
      </ScrollView>
      <Fabs id={id} canEdit={canEdit} bottom={insets.bottom + 70} day={chip} />
    </View>
  );
}

function DayTitle({ value, editable, onSave }: { value: string; editable: boolean; onSave: (v: string) => void }) {
  const c = useColors(), [v, setV] = useState(value), [focus, setFocus] = useState(false);
  const shown = focus ? v : value;
  return <TextInput value={shown} onChangeText={setV} editable={editable} placeholder="Add subheading" placeholderTextColor={c.ink3} returnKeyType="done"
    onFocus={() => { setV(value); setFocus(true); }} onBlur={() => { setFocus(false); if (v.trim() !== value) onSave(v); }}
    style={{ fontSize: 17, fontWeight: '600', color: c.ink2, paddingVertical: 4, marginBottom: 6 }} />;
}

const st = StyleSheet.create({
  head: { borderBottomWidth: StyleSheet.hairlineWidth, zIndex: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 10, gap: 12 },
  chip: { paddingHorizontal: 14, height: 36, borderRadius: 18, justifyContent: 'center' },
  day: { paddingHorizontal: 16, paddingTop: 26 },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  toolBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  addRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  addPlace: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, borderRadius: 14, paddingHorizontal: 14, borderWidth: StyleSheet.hairlineWidth },
  sq: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
});
