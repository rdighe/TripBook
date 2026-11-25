// Itinerary pieces: a stop's card (numbered in its day's colour, with its photo), a check-in/out pill, and the travel
// between two stops (walk or drive, real time from OpenStreetMap when known).
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import * as core from '../core/trip';
import { usePhoto } from '../lib/places';
import { type, useColors } from '../lib/theme';
import { Card, Icon, Photo, Pill, tap } from './ui';

const KIND_ICON: Record<string, string> = { flight: 'airplane', lodging: 'bed.double.fill', car: 'car.fill', transfer: 'bus.fill', activity: 'ticket.fill', safari: 'binoculars.fill', food: 'fork.knife', garden: 'leaf.fill', idea: 'lightbulb.fill', info: 'info.circle.fill', place: 'mappin', sight: 'mappin', note: 'note.text', photo: 'camera.fill' };

/** A stop's photo, as it fits the stop: a place shows itself, a stay its lodging, a flight its destination (or, when
 *  there's no photo of it, an airplane tile with the route). Fills its box; nothing for notes. */
export function StopPhoto({ T, E, di, s, w = 400, codes = true }: { T: any; E: any; di: number; s: any; w?: number; codes?: boolean }) {
  const subj = core.photoSubject(T, E, di, s), ph = usePhoto(subj?.name || null, subj?.near || null);
  if (ph) return <Photo src={core.bigger(ph.src, w)} style={StyleSheet.absoluteFill} radius={0} />;
  if (s.type !== 'flight') return null;
  const f = core.stopFlight(T, E, di, s);
  return (
    <View style={[StyleSheet.absoluteFill, st.flightArt]}>
      <Icon name="airplane" size={w >= 400 ? 34 : 24} color="rgba(255,255,255,.95)" />
      {codes && f?.from && f.to ? <Text style={st.flightArtText}>{f.from} → {f.to}</Text> : null}
    </View>
  );
}
export function StopThumb({ T, E, di, s, size = 76 }: { T: any; E: any; di: number; s: any; size?: number }) {
  if (!core.photoSubject(T, E, di, s) && s.type !== 'flight') return null;
  return <View style={{ width: size, height: size, borderRadius: 14, overflow: 'hidden' }}><StopPhoto T={T} E={E} di={di} s={s} w={250} codes={false} /></View>;
}

export function PlaceThumb({ name, near, size = 76 }: { name: string | null; near: any; size?: number }) {
  const p = usePhoto(name, near);
  if (!p) return null;
  return <Photo src={p.src} style={{ width: size, height: size }} radius={14} />;
}

export function StopCard({ T, E, s, d, res: r, me, shared, canEdit, onPress, onLongPress, onAdopt }: { T: any; E: any; s: any; d: any; res?: any; me: string; shared: boolean; canEdit: boolean; onPress: () => void; onLongPress?: () => void; onAdopt?: () => void }) {
  const c = useColors(), sug = s.status === 'claude';
  if (core.isLodgePill(s)) return (
    <Pressable onPress={onPress} onLongPress={onLongPress} style={({ pressed }) => [st.lodge, { backgroundColor: c.purpleSoft, opacity: pressed ? 0.8 : 1 }]}>
      <View style={[st.lodgeBdg, { backgroundColor: c.purple }]}><Icon name="bed.double.fill" size={13} color="#fff" /></View>
      <Text style={[type.s, { color: c.ink, flex: 1 }]} numberOfLines={1}>{core.lodgeName(s)}</Text>
      <Text style={[type.caps, { color: c.purple }]}>{/^check out/i.test(s.title) ? 'Check out' : 'Check in'}</Text>
    </Pressable>
  );
  const marker = sug ? <View style={[st.marker, { backgroundColor: c.coral }]}><Icon name="sparkles" size={11} color="#fff" /></View>
    : s._n ? <View style={[st.marker, { backgroundColor: d.color }]}><Text style={st.markerText}>{s._n}</Text></View>
    : <View style={[st.marker, { backgroundColor: c.pill }]}><Icon name={KIND_ICON[s.type] || 'mappin'} size={11} color={c.ink2} /></View>;
  return (
    <Card onPress={onPress} onLongPress={onLongPress} style={[st.card, sug && { backgroundColor: c.paper2, borderWidth: 1, borderColor: c.coralSoft, borderStyle: 'dashed' }]}>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        {sug ? <Text style={[type.caps, { color: c.coral }]}>TripBook assistant</Text> : null}
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>{marker}<Text style={[type.s, { color: c.ink, flex: 1 }]}>{s.title}</Text></View>
        {s.time && !sug ? <View style={st.info}><Icon name="clock" size={13} color={c.ink2} /><Text style={[type.foot, { color: c.ink2, fontWeight: '600' }]}>{s.time}</Text></View> : null}
        {s.note ? <Text style={[type.foot, { color: c.ink2 }]} numberOfLines={4}>{s.note}</Text> : null}
        <View style={st.tags}>
          {s.status === 'pending' ? <Pill text="Not confirmed" tone="warn" /> : null}
          {s.flag ? <Pill text={s.flag.length > 40 ? s.flag.slice(0, 38) + '…' : s.flag} tone="warn" /> : null}
          {r?.conf ? <Pill text={r.conf} icon={KIND_ICON[r.kind] || 'ticket.fill'} /> : null}
        </View>
        {s.user && s.by && s.by !== me && shared && !sug ? <Text style={[type.foot, { color: c.ink3 }]}>Added by {s.by}</Text> : null}
        {sug && canEdit && onAdopt ? <Pressable onPress={() => { tap(); onAdopt(); }} style={[st.adopt, { backgroundColor: c.pill }]}><Icon name="plus" size={13} color={c.ink} weight="bold" /><Text style={{ fontWeight: '700', color: c.ink }}>Add to day</Text></Pressable> : null}
      </View>
      <StopThumb T={T} E={E} di={T.days.indexOf(d)} s={s} />
    </Card>
  );
}

export function Leg({ L, onToggle }: { L: any; onToggle: () => void }) {
  const c = useColors();
  if (!L) return <View style={{ height: 12 }} />;
  return (
    <View style={st.leg}>
      <View style={[st.dash, { borderColor: c.dash }]} />
      {L.fly ? <View style={st.legRow}><Icon name="airplane" size={14} color={c.ink3} /><Text style={[type.foot, { color: c.ink2 }]}>{core.dist(L.straight)} apart</Text></View>
        : <View style={st.legRow}>
          <Icon name={L.mode === 'walk' ? 'figure.walk' : 'car.fill'} size={14} color={c.ink2} />
          <Pressable onPress={() => { tap(); onToggle(); }} hitSlop={8} accessibilityLabel="Switch between driving and walking" style={st.legBtn}>
            <Text style={[type.foot, { color: c.ink2, fontWeight: '600' }]}>{L.real ? '' : 'About '}{core.dur(L.m)} · {core.dist(L.km)}</Text>
            <Icon name="chevron.down" size={10} color={c.ink3} />
          </Pressable>
          <Pressable hitSlop={8} onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&origin=${L.p.lat},${L.p.lng}&destination=${L.q.lat},${L.q.lng}&travelmode=${L.mode === 'walk' ? 'walking' : 'driving'}`)}>
            <Text style={[type.foot, { color: c.blue, fontWeight: '700' }]}>Directions</Text>
          </Pressable>
        </View>}
    </View>
  );
}

const st = StyleSheet.create({
  flightArt: { backgroundColor: '#3b5bdb', alignItems: 'center', justifyContent: 'center', gap: 6 },
  flightArtText: { color: '#fff', fontSize: 15, fontWeight: '800', letterSpacing: 1 },
  card: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  marker: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: -1 },
  markerText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  info: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  adopt: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, marginTop: 4 },
  lodge: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  lodgeBdg: { width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  leg: { flexDirection: 'row', alignItems: 'center', minHeight: 38, paddingLeft: 24 },
  dash: { position: 'absolute', left: 25, top: 0, bottom: 0, borderLeftWidth: 2, borderStyle: 'dashed' },
  legRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 18 },
  legBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
