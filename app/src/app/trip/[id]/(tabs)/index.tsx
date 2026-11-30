// Overview, as travel documents: the cover with the trip as a boarding pass (dates, nights, tripmates, a countdown),
// what's next, the route as a map you scroll through by time, bookings in a travel wallet (flights as tickets and stays
// as cards, each in a stack that opens), notes on a postcard, places to visit as polaroids, checklists with their
// progress, and the documents. Mockups: https://claude.ai/artifact/Uz87f2EgwVjREvWxFccHU1
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, LayoutAnimation, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text, TextInput } from '../../../../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { attachFile } from '../../../../components/Files';
import { RouteSketch } from '../../../../components/RouteSketch';
import { TimeMap } from '../../../../components/TimeMap';
import { Avatar, Button, Empty, Icon, Photo, RoundButton, tap } from '../../../../components/ui';
import * as core from '../../../../core/trip';
import * as nav from '../../../../lib/nav';
import { openFile } from '../../../../lib/native';
import { usePhoto, useLegsVersion } from '../../../../lib/places';
import { kv } from '../../../../lib/storage';
import { useFiles } from '../../../../lib/useFiles';
import { getThemePref, THEME_LABEL, type, useColors, useDark } from '../../../../lib/theme';
import { appearanceMenu, showMenu } from '../../../../components/Menu';
import { SwipeDelete } from '../../../../components/Swipe';
import { useTrip, useTripId } from '../../../../lib/useTrip';

type TripT = ReturnType<typeof useTrip>;
const caps = { fontSize: 10.5, fontWeight: '800' as const, letterSpacing: 1.2 };
/** Ask the Itinerary tab to open on a day (it reads this when it comes into view). */
export const jumpToDay = (id: string, di: number) => { kv.set(`tb:${id}:jumpDay`, di); router.navigate(`/trip/${id}/itinerary`); };

export default function Overview() {
  const id = useTripId(), c = useColors(), insets = useSafeAreaInsets();
  const t = useTrip(id), { T, E, canEdit } = t, { files, reload } = useFiles(id);
  const [refreshing, setRefreshing] = useState(false), [scrolled, setScrolled] = useState(false), scrollRef = useRef<any>(null);
  const { scroll: demoScroll } = useLocalSearchParams<{ scroll?: string }>();
  useEffect(() => { if (__DEV__ && demoScroll) setTimeout(() => scrollRef.current?.scrollTo({ y: +demoScroll, animated: false }), 1500); }, [demoScroll]);
  useLegsVersion();
  useFocusEffect(useCallback(() => { t.store.pull(); reload(); }, [t.store, reload]));

  if (!T) return <View style={{ flex: 1, backgroundColor: c.ground, padding: 24, paddingTop: insets.top + 60 }}>{t.error ? <Empty title="This trip can’t be opened" text={t.error} /> : <Text style={{ color: c.ink3 }}>Opening the trip…</Text>}</View>;

  const tripMenu = () => showMenu({ title: T.title, message: core.fmtRange(T.start, T.end), items: [
    { label: 'Tripmates and sharing', sub: `${t.members.length} on this trip`, icon: 'person.2.fill', color: c.blue, onPress: () => nav.openPeople(id) },
    canEdit && { label: 'Change cover photo', icon: 'photo.on.rectangle', color: '#2b8a3e', onPress: () => nav.openCover(id) },
    canEdit && { label: 'Rename or change dates', icon: 'pencil', color: '#b25e09', onPress: () => nav.openDetails(id) },
    { label: 'Activity', sub: 'Who changed what', icon: 'clock.arrow.circlepath', color: '#0b7285', onPress: () => nav.openActivity(id) },
    { label: 'Files', icon: 'paperclip', color: '#5f3dc4', onPress: () => nav.openFiles(id) },
    { label: 'Appearance', sub: THEME_LABEL[getThemePref()], icon: 'circle.lefthalf.filled', color: c.purple, onPress: appearanceMenu },
  ] });

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <ScrollView ref={scrollRef} contentContainerStyle={{ paddingBottom: insets.bottom + 130 }} scrollEventThrottle={32}
        onScroll={e => setScrolled(e.nativeEvent.contentOffset.y > 240)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await t.store.load(); await reload(); setRefreshing(false); }} />}>
        <View style={[st.cover, { height: 300 + insets.top, backgroundColor: c.coralSoft }]}>
          {T.cover?.url ? <Image source={{ uri: T.cover.url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} cachePolicy="disk" />
            : <View style={{ flex: 1, padding: 30, paddingTop: insets.top + 40, paddingBottom: 100 }}><RouteSketch points={core.coverCandidates(T, E).map((x: any) => [x.near.lat, x.near.lng])} color={c.coral} w={600} h={200} pad={40} fill={c.coralSoft} /></View>}
        </View>
        <Pass t={t} />
        <NextUp t={t} />

        <View style={{ height: 24 }} />
        <TimeMap id={id} T={T} E={E} version={t.version} />

        <Wallet t={t} />
        <Head title="Notes" />
        <Postcard t={t} />
        <Head title="Places to visit" right={canEdit ? <RoundButton icon="plus" size={34} label="Add a place" onPress={() => nav.addPlace(id, 'places')} /> : null} />
        <Polaroids t={t} />
        <Head title="Before you go" />
        <Checklists t={t} />
        <Head title="Documents" right={canEdit ? <RoundButton icon="plus" size={34} label="Add a file" onPress={() => attachFile(id, '')} /> : null} />
        <Documents id={id} docs={T.docs} files={files} />
      </ScrollView>

      <View style={[st.topBtns, { top: insets.top + 6 }]} pointerEvents="box-none">
        <RoundButton icon="chevron.left" label="All trips" onPress={() => router.dismissTo('/')} />
        {scrolled ? <Text style={[st.compact, { color: c.ink, backgroundColor: c.paper }]} numberOfLines={1}>{T.title}</Text> : <View style={{ flex: 1 }} />}
        <RoundButton icon="ellipsis" label="Trip options" onPress={tripMenu} />
      </View>
      <Fabs id={id} canEdit={canEdit} bottom={insets.bottom + 70} />
    </View>
  );
}

export function Fabs({ id, canEdit, bottom, day }: { id: string; canEdit: boolean; bottom: number; day?: number }) {
  return (
    <View style={[st.fabs, { bottom }]} pointerEvents="box-none">
      <RoundButton icon="sparkles" tone="ai" size={52} label="Ask TripBook assistant" onPress={() => router.navigate(`/trip/${id}/explore`)} />
      <RoundButton icon="map.fill" size={52} label="Open the map" onPress={() => router.push({ pathname: '/trip/[id]/map', params: { id, ...(day != null ? { day: String(day) } : {}) } })} />
      {canEdit ? <RoundButton icon="plus" tone="black" size={52} label="Add to the trip" onPress={() => nav.addMenu(id, day)} /> : null}
    </View>
  );
}

function Head({ title, right }: { title: string; right?: React.ReactNode }) {
  const c = useColors();
  return <View style={st.head}><Text style={[type.l, { color: c.ink }]}>{title}</Text>{right}</View>;
}

/* ---------- the boarding pass ---------- */
function Pass({ t }: { t: TripT }) {
  const c = useColors(), { T, members, store } = t, id = store.id;
  const until = core.daysUntil(T.start), left = core.daysUntil(T.end), n = core.nights(T.start, T.end);
  const [label, big, unit] = until > 0 ? ['DEPARTS IN', String(until), until === 1 ? 'day' : 'days'] : left >= 0 ? ['TODAY IS DAY', String(1 - until), `of ${T.days.length}`] : ['TRIP DONE', '✓', core.fmtShort(T.end).replace(/^\w+, /, '')];
  return (
    <View style={[st.pass, { backgroundColor: c.paper }]}>
      <View style={{ flex: 1, padding: 16, paddingLeft: 18, gap: 12, minWidth: 0 }}>
        <Text style={[st.title, { color: c.ink }]}>{T.title}</Text>
        <View style={{ flexDirection: 'row', gap: 18 }}>
          <Field k="DATES" v={`${T.start ? core.md(T.start) : ''} – ${T.end ? core.md(T.end) : ''}`} />
          {n ? <Field k="NIGHTS" v={String(n)} /> : null}
          <Pressable onPress={() => nav.openPeople(id)} accessibilityLabel="Tripmates" style={{ gap: 4 }}>
            <Text style={[caps, { color: c.ink3, fontSize: 10 }]}>TRAVELLERS</Text>
            <View style={{ flexDirection: 'row' }}>
              {members.slice(0, 3).map((m, i) => <View key={m.id} style={{ marginLeft: i ? -7 : 0 }}><Avatar m={m} size={24} ring={c.paper} /></View>)}
              {members.length > 3 ? <View style={[st.more, { backgroundColor: c.pill2, borderColor: c.paper }]}><Text style={{ fontSize: 9, fontWeight: '800', color: c.ink }}>+{members.length - 3}</Text></View> : null}
            </View>
          </Pressable>
        </View>
      </View>
      <View style={[st.perf, { borderColor: c.dash }]} />
      <View style={[st.notch, { bottom: -9, backgroundColor: c.ground }]} />
      <View style={st.stub}>
        <Text style={[caps, { color: c.ink3, fontSize: 9.5, textAlign: 'center' }]}>{label}</Text>
        <Text style={[st.count, { color: c.coral }]} adjustsFontSizeToFit numberOfLines={1}>{big}</Text>
        <Text style={{ fontSize: 12, fontWeight: '700', color: c.ink2 }}>{unit}</Text>
      </View>
    </View>
  );
}
function Field({ k, v }: { k: string; v: string }) {
  const c = useColors();
  return <View style={{ gap: 2 }}><Text style={[caps, { color: c.ink3, fontSize: 10 }]}>{k}</Text><Text style={{ fontSize: 15, fontWeight: '700', color: c.ink }}>{v}</Text></View>;
}

/* ---------- next up ---------- */
const KIND_ICON: Record<string, string> = { flight: 'airplane', lodging: 'bed.double.fill', car: 'car.fill', transfer: 'bus.fill', activity: 'ticket.fill', food: 'fork.knife', safari: 'binoculars.fill', garden: 'leaf.fill' };
function NextUp({ t }: { t: TripT }) {
  const c = useColors(), dark = useDark(), { T, E, store } = t;
  const n = core.nextUp(T, E); if (!n) return null;
  const r = n.s.res ? core.allReservations(T, E).find((x: any) => x.id === n.s.res) : null;
  const when = new Date(n.at).toDateString() === new Date().toDateString() ? 'TODAY' : core.fmtShort(n.d.date).toUpperCase();
  return (
    <Pressable onPress={() => nav.openStop(store.id, n.di, n.s.key)} style={({ pressed }) => [st.next, { backgroundColor: dark ? c.paper2 : '#17181a', opacity: pressed ? 0.85 : 1 }]}>
      <View style={st.nextIcon}><Icon name={KIND_ICON[n.s.type] || 'mappin'} size={18} color="#fff" /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[caps, { color: '#ff8f7d' }]}>NEXT UP · {when}, {n.s.time}</Text>
        <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700', marginTop: 2 }} numberOfLines={1}>{core.isLodgePill(n.s) ? n.s.title : n.s.title}</Text>
      </View>
      {r?.conf ? <Text style={st.nextConf}>{r.conf}</Text> : <Icon name="chevron.right" size={13} color="rgba(255,255,255,.6)" />}
    </Pressable>
  );
}

/* ---------- travel wallet ---------- */
function Wallet({ t }: { t: TripT }) {
  const { T, E, canEdit, store } = t, id = store.id;
  const year = T.start.slice(0, 4), when = (date: string) => Date.parse(`${date.replace(/^\w{3} /, '')} ${year}`) || 0;
  const all = core.allReservations(T, E), byDate = (a: any, b: any) => when(core.firstWhen(a.when || a.checkin).date) - when(core.firstWhen(b.when || b.checkin).date);
  // Every flight is its own ticket: a round-trip booking shows as its outbound and return flights.
  const flights = all.filter((r: any) => r.kind === 'flight').flatMap((r: any) => core.flightLegs(r).map((f: any) => ({ id: `${r.id}:${f.leg}`, r, f }))).sort((a: any, b: any) => when(a.f.date) - when(b.f.date));
  const stays = all.filter((r: any) => r.kind === 'lodging').sort(byDate);
  const order = ['car', 'transfer', 'activity', 'food', 'other'], rest = all.filter((r: any) => r.kind !== 'flight' && r.kind !== 'lodging').sort((a: any, b: any) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return (
    <>
      <Head title="Travel wallet" right={canEdit ? <Button small kind="black" icon="plus" title="Booking" onPress={() => nav.addRes(id)} /> : null} />
      <View style={{ paddingHorizontal: 14, gap: 14 }}>
        {!all.length ? <Empty text={canEdit ? 'Flights, stays, cars and reservations go here. Add one, or import a confirmation from the + menu.' : 'No bookings yet.'} /> : null}
        {flights.length ? <Stack label="Flights" items={flights} height={FLIGHT_H} render={(x, onPress) => <FlightTicket r={x.r} f={x.f} onPress={onPress} />} onOpen={x => nav.openRes(id, x.r.id)} /> : null}
        {stays.length ? <Stack label="Stays" items={stays} height={STAY_H} render={(r, onPress) => <StayCard T={T} r={r} onPress={onPress} />} onOpen={r => nav.openRes(id, r.id)} /> : null}
        {rest.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{rest.map((r: any) => <Stub key={r.id} T={T} r={r} onPress={() => nav.openRes(id, r.id)} />)}</View> : null}
      </View>
    </>
  );
}
const FLIGHT_H = 108, STAY_H = 104;
const SPRING = { duration: 560, create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity }, update: { type: LayoutAnimation.Types.spring, springDamping: 0.74 }, delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity } };
/** A stack of cards: closed, the first sits in front with two peeking below; tap to open it like an accordion (with a
 *  small bounce), then tap a card for its booking. */
function Stack({ label, items, height, render, onOpen }: { label: string; items: any[]; height: number; render: (r: any, onPress: () => void) => React.ReactNode; onOpen: (r: any) => void }) {
  const c = useColors(), [open, setOpen] = useState(false), many = items.length > 1;
  const toggle = () => { tap(); LayoutAnimation.configureNext(SPRING as any); setOpen(o => !o); };
  return (
    <View>
      <View style={st.stackHead}>
        <Text style={[caps, { color: c.ink2 }]}>{label.toUpperCase()} · {items.length}</Text>
        {many ? <Pressable onPress={toggle} hitSlop={10}><Text style={{ color: c.blue, fontWeight: '700', fontSize: 14 }}>{open ? 'Collapse' : 'Show all'}</Text></Pressable> : null}
      </View>
      {items.map((r, i) => {
        const shut = many && !open, peek = i > 0 && i < 3;
        return (
          <View key={r.id} pointerEvents={shut && i > 0 ? 'none' : 'auto'}
            style={{ height, zIndex: items.length - i, marginTop: i === 0 ? 0 : shut ? -(height - (peek ? 9 : 0)) : 10, marginHorizontal: shut ? Math.min(i, 2) * 9 : 0, opacity: shut && i > 2 ? 0 : 1 }}>
            {render(r, shut ? toggle : () => onOpen(r))}
          </View>);
      })}
    </View>
  );
}
const statusPill = (r: any, c: any) => r.status === 'owed' ? <Text style={{ fontSize: 11, fontWeight: '700', color: c.amber }}>Payment due</Text> : r.status ? <Text style={[st.paid, { color: c.green }]}>{core.resStatus(r)}</Text> : null;
function FlightTicket({ r, f, onPress }: { r: any; f: any; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => [st.ticket, { height: FLIGHT_H, backgroundColor: c.paper, opacity: pressed ? 0.9 : 1 }]}>
      <View style={{ flex: 1, paddingHorizontal: 16, justifyContent: 'center', minWidth: 0 }}>
        <Text style={[caps, { color: c.blue }]} numberOfLines={1}>FLIGHT{f.date ? ' · ' + f.date : ''}{f.time ? ' · ' + f.time : ''}</Text>
        {f.from && f.to ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
          <Text style={[st.code, { color: c.ink }]}>{f.from}</Text>
          <View style={[st.dots, { borderColor: c.dash }]} /><Icon name="airplane" size={15} color={c.blue} /><View style={[st.dots, { borderColor: c.dash }]} />
          <Text style={[st.code, { color: c.ink }]}>{f.to}</Text>
        </View> : <Text style={{ fontSize: 22, fontWeight: '800', color: c.ink, marginTop: 4 }} numberOfLines={1}>{r.title}</Text>}
        {f.sub ? <Text style={{ fontSize: 13, color: c.ink2, marginTop: 1 }} numberOfLines={1}>{f.sub}</Text> : null}
      </View>
      <View style={[st.perf, { borderColor: c.line }]} />
      <View style={{ width: 92, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 6 }}>
        {r.conf ? <><Text style={[caps, { color: c.ink3, fontSize: 9.5 }]}>CONF</Text><Text style={{ fontFamily: 'Menlo', fontSize: 13, fontWeight: '800', color: c.ink }} numberOfLines={1} adjustsFontSizeToFit>{r.conf}</Text></> : <Icon name="airplane.departure" size={20} color={c.ink3} />}
        {statusPill(r, c)}
      </View>
    </Pressable>
  );
}
/** A booking's photo (as chosen on the trip), the same one its booking sheet shows; undefined while looking, null if none. */
const useResPhoto = (T: any, r: any) => { const s = core.resPhotoSubject(T, r); return usePhoto(s?.name || null, s?.near || null); };
function StayCard({ T, r, onPress }: { T: any; r: any; onPress: () => void }) {
  const c = useColors(), ph = useResPhoto(T, r), { inn, out } = core.stayInfo(r), day = (x: any) => (
    <View style={{ alignItems: 'center', minWidth: 34 }}><Text style={st.stayDay}>{x.day || '–'}</Text><Text style={[caps, { color: 'rgba(255,255,255,.8)', fontSize: 10 }]}>{x.mon}</Text></View>);
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => [st.key, { height: STAY_H, backgroundColor: c.purple, opacity: pressed ? 0.92 : 1 }]}>
      {ph ? <Photo src={core.bigger(ph.src, 250)} style={{ width: 64, height: 64 }} radius={14} /> : null}
      <View style={{ flex: 1, minWidth: 0, justifyContent: 'center' }}>
        <Text style={[caps, { color: 'rgba(255,255,255,.75)' }]}>STAY</Text>
        <Text style={{ color: '#fff', fontSize: 19, fontWeight: '800', marginTop: 3 }} numberOfLines={1}>{r.title}</Text>
        {r.conf ? <Text style={{ color: 'rgba(255,255,255,.85)', fontSize: 13, marginTop: 3 }} numberOfLines={1}>Conf {r.conf}</Text> : null}
      </View>
      {inn.day ? <View style={[st.perf, { borderColor: 'rgba(255,255,255,.35)', marginVertical: 6 }]} /> : null}
      {inn.day ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 6 }}>
        {day(inn)}{out.day ? <><Icon name="arrow.right" size={13} color="rgba(255,255,255,.8)" weight="bold" />{day(out)}</> : null}
      </View> : null}
    </Pressable>
  );
}
function Stub({ T, r, onPress }: { T: any; r: any; onPress: () => void }) {
  const ph = useResPhoto(T, r), c = useColors(), col = ({ car: '#2b8a3e', transfer: '#0b7285', activity: c.coral, food: c.coral } as any)[r.kind] || c.ink2, w = core.firstWhen(r.when || r.checkin);
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => [st.stub2, { backgroundColor: c.paper, opacity: pressed ? 0.85 : 1 }, ph ? { paddingTop: 0, overflow: 'hidden' } : null]}>
      {ph ? <Photo src={core.bigger(ph.src, 500)} style={{ height: 84, marginHorizontal: -14, marginBottom: 10 }} radius={0} /> : null}
      <Text style={[caps, { color: col, letterSpacing: 1 }]} numberOfLines={1}>{(core.RES_KINDS[r.kind]?.[2] || 'Booking').toUpperCase()}{w.date ? ' · ' + w.date.replace(/^\w{3} /, '') : ''}</Text>
      <Text style={{ fontSize: 15, fontWeight: '700', color: c.ink, marginTop: 3 }} numberOfLines={2}>{r.title}</Text>
      {r.conf ? <Text style={{ fontFamily: 'Menlo', fontSize: 12, color: c.ink2, marginTop: 3 }} numberOfLines={1}>{r.conf}</Text> : null}
      {r.status === 'owed' ? <Text style={{ fontSize: 12, fontWeight: '700', color: c.amber, marginTop: 3 }}>Payment due</Text> : null}
    </Pressable>
  );
}

/* ---------- notes ---------- */
function Postcard({ t }: { t: TripT }) {
  const dark = useDark(), { E, me, canEdit } = t;
  const [text, setText] = useState(E.notes.text || ''), focused = useRef(false), timer = useRef<any>(null);
  useEffect(() => { if (!focused.current) setText(E.notes.text || ''); }, [E.notes.text]);
  const change = (v: string) => { setText(v); clearTimeout(timer.current); timer.current = setTimeout(() => t.edit(E => core.setNotes(E, me, v)), 600); };
  const paper = dark ? '#24221d' : '#fffdf6', ink = dark ? '#ece6d6' : '#3a3328';
  return (
    <View style={[st.postcard, { backgroundColor: paper }]}>
      <View style={[st.margin, { backgroundColor: dark ? '#5a2c26' : '#f4c6bd' }]} />
      <TextInput value={text} onChangeText={change} editable={canEdit} multiline placeholder="How to get around, tips, ideas. Everyone on the trip sees this." placeholderTextColor={dark ? '#8b8576' : '#a79f8c'}
        onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; }} scrollEnabled={false}
        style={{ fontSize: 16, lineHeight: 26, color: ink, minHeight: 104, textAlignVertical: 'top', paddingTop: 0 }} />
      <Text style={{ fontSize: 12, color: dark ? '#8b8576' : '#9a927f', marginTop: 8 }}>{E.notes.by ? `Last edited by ${E.notes.by} · ${core.ago(E.notes.at)}` : 'Shared with everyone on the trip'}</Text>
    </View>
  );
}

/* ---------- places to visit ---------- */
function Polaroids({ t }: { t: TripT }) {
  const c = useColors(), { width } = useWindowDimensions(), { E, me, canEdit, members, store } = t;
  if (!E.places.length) return <View style={{ paddingHorizontal: 16 }}><Empty text="Save places you might want to go. Add them to a day when you decide." /></View>;
  const w = (width - 18 * 2 - 14) / 2;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, paddingHorizontal: 18, rowGap: 18 }}>
      {E.places.map((p: any, i: number) => <Polaroid key={p.id} p={p} w={w} rot={[-2, 1.5, 1, -1.5][i % 4]} sub={p.by && p.by !== me && members.length > 1 ? `Saved by ${p.by}` : p.addr?.split(',')[0] || ''}
        onPress={() => nav.openPlace(store.id, p.id)}
        onLongPress={canEdit ? () => showMenu({ title: p.name, message: p.addr || undefined, items: [
          { label: 'Add to a day', icon: 'calendar.badge.plus', color: c.blue, onPress: () => showMenu({ title: `Add ${p.name} to…`, items: t.T.days.map((d: any, j: number) => ({ label: core.dayLong(d.date), sub: core.dayTitle(E, d) || undefined, icon: 'calendar', color: d.color, onPress: () => t.edit(E => core.placeToDay(t.T, E, me, p, j)) })) }) },
          { label: 'Open', icon: 'arrow.up.right.square', onPress: () => nav.openPlace(store.id, p.id) },
          { label: 'Remove from Places to visit', icon: 'trash.fill', destructive: true, onPress: () => t.edit(E => core.deletePlace(E, me, p)) },
        ] }) : undefined} />)}
    </View>
  );
}
function Polaroid({ p, w, rot, sub, onPress, onLongPress }: { p: any; w: number; rot: number; sub: string; onPress: () => void; onLongPress?: () => void }) {
  const c = useColors(), ph = usePhoto(p.name, p.lat != null ? p : null);
  return (
    <Pressable onPress={() => { tap(); onPress(); }} onLongPress={onLongPress} style={({ pressed }) => [st.polaroid, { width: w, backgroundColor: c.paper, transform: [{ rotate: `${rot}deg` }, { scale: pressed ? 0.97 : 1 }] }]}>
      <View style={{ height: w * 0.8, backgroundColor: c.pill, alignItems: 'center', justifyContent: 'center' }}>
        {ph ? <Photo src={core.bigger(ph.src, 400)} style={StyleSheet.absoluteFill} radius={0} /> : <Icon name="mappin" size={22} color={c.ink3} />}
      </View>
      <Text style={{ fontSize: 14, fontWeight: '700', color: c.ink, marginTop: 8 }} numberOfLines={2}>{p.name}</Text>
      {sub ? <Text style={{ fontSize: 12, color: c.ink2 }} numberOfLines={1}>{sub}</Text> : null}
    </Pressable>
  );
}

/* ---------- checklists ---------- */
function Ring({ pct, color, label }: { pct: number; color: string; label: string }) {
  const c = useColors(), r = 27, L = 2 * Math.PI * r;
  return (
    <View style={{ width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={64} height={64} style={StyleSheet.absoluteFill}>
        <Circle cx={32} cy={32} r={r} stroke={c.pill2} strokeWidth={7} fill="none" />
        <Circle cx={32} cy={32} r={r} stroke={color} strokeWidth={7} fill="none" strokeDasharray={`${L * pct} ${L}`} strokeLinecap="round" transform="rotate(-90 32 32)" />
      </Svg>
      <Text style={{ fontSize: 14, fontWeight: '800', color: c.ink, fontVariant: ['tabular-nums'] }}>{label}</Text>
    </View>
  );
}
function Checklists({ t }: { t: TripT }) {
  const c = useColors(), { T, E, me, canEdit } = t;
  const [open, setOpen] = useState<'todo' | 'packing' | null>(null), [draft, setDraft] = useState('');
  const card = (kind: 'todo' | 'packing') => {
    const items = core.todoList(T, E, kind), done = items.filter((x: any) => core.isDone(E, x.id)).length, left = items.filter((x: any) => !core.isDone(E, x.id));
    const isOpen = open === kind, color = kind === 'packing' ? c.green : c.amber;
    const add = () => { const v = draft.trim(); if (!v) return; t.edit(E => core.addTodo(E, me, v, kind)); setDraft(''); };
    return (
      <View key={kind} style={[st.check, { backgroundColor: c.paper }]}>
        <Pressable onPress={() => { tap(); setOpen(isOpen ? null : kind); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }} accessibilityState={{ expanded: isOpen }}>
          <Ring pct={items.length ? done / items.length : 0} color={color} label={`${done}/${items.length}`} />
          <View style={{ flex: 1 }}>
            <Text style={[type.s, { color: c.ink }]}>{kind === 'packing' ? 'Packing list' : 'To-do'}</Text>
            <Text style={[type.foot, { color: c.ink2, marginTop: 2 }]} numberOfLines={2}>{!items.length ? (kind === 'packing' ? 'Nothing packed yet' : 'Nothing to do yet') : left.length ? `Next: ${left.slice(0, 2).map((x: any) => x.t).join(', ')}` : 'All done'}</Text>
          </View>
          <View style={{ transform: [{ rotate: isOpen ? '90deg' : '0deg' }] }}><Icon name="chevron.right" size={14} color={c.ink3} /></View>
        </Pressable>
        {isOpen ? <View style={{ marginTop: 10 }}>
          {items.map((x: any) => { const dn = core.isDone(E, x.id), d = E.todoDone[x.id]; return (
            <SwipeDelete key={x.id} enabled={!!x.by && canEdit} radius={12} onDelete={() => t.edit(E => core.deleteTodo(E, me, x))}>
            <Pressable disabled={!canEdit} onPress={() => { tap(); t.edit(E => core.toggleTodo(E, me, x)); }}
              style={[st.todo, { borderColor: c.line, backgroundColor: c.paper }]} accessibilityRole="checkbox" accessibilityState={{ checked: dn }}>
              <Icon name={dn ? 'checkmark.circle.fill' : 'circle'} size={24} color={dn ? color : c.ink3} />
              <View style={{ flex: 1 }}>
                <Text style={[type.body, { color: dn ? c.ink3 : c.ink, textDecorationLine: dn ? 'line-through' : 'none' }]}>{x.t}</Text>
                {d?.by && d.v ? <Text style={[type.foot, { color: c.ink3 }]}>Done by {d.by} · {core.ago(d.at)}</Text> : x.by ? <Text style={[type.foot, { color: c.ink3 }]}>Added by {x.by}</Text> : null}
              </View>
            </Pressable></SwipeDelete>); })}
          {canEdit ? <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <TextInput value={draft} onChangeText={setDraft} onSubmitEditing={add} placeholder={kind === 'packing' ? 'Add an item' : 'Add a to-do'} placeholderTextColor={c.ink3} returnKeyType="done" submitBehavior="submit"
              style={[st.field, { backgroundColor: c.paper2, color: c.ink, borderColor: c.line, flex: 1 }]} />
            <Button title="Add" kind="black" onPress={add} />
          </View> : null}
          {kind === 'packing' && !items.length && canEdit ? <View style={{ marginTop: 10 }}><Button wide title="Start with common items" onPress={() => t.edit(E => { core.PACKING.forEach(p => E.todoExtra.push({ id: core.uid(), t: p, list: 'packing', by: me, at: Date.now() })); core.logAct(E, me, 'started the packing list', `${core.PACKING.length} items`); })} /></View> : null}
        </View> : null}
      </View>
    );
  };
  return <View style={{ paddingHorizontal: 14, gap: 10 }}>{card('packing')}{card('todo')}</View>;
}

/* ---------- documents ---------- */
function Documents({ id, docs, files }: { id: string; docs: any[]; files: any[] }) {
  const c = useColors();
  const all = [...docs.map(d => ({ key: 'd' + d.id, title: d.title, sub: 'Ticket · PDF', kind: 'PDF', open: () => openFile(`/api/trips/${id}/docs/${d.id}`, (d.title || d.id).replace(/[^\w .()-]+/g, '') + '.pdf', 'application/pdf') })),
    ...files.map(f => ({ key: f.id, title: f.name, sub: `${f.by ? f.by + ' · ' : ''}${core.ago(f.created)}`, kind: (f.name.split('.').pop() || 'FILE').slice(0, 4).toUpperCase(), open: () => openFile(`/api/trips/${id}/files/${f.id}`, f.name, f.type) }))];
  if (!all.length) return <View style={{ paddingHorizontal: 16 }}><Empty text="Boarding passes, vouchers and screenshots, shared with your tripmates and kept on this phone." /></View>;
  const open = (f: (typeof all)[number]) => f.open().catch((e: any) => Alert.alert('Couldn’t open that file', e.message));
  return (
    <View style={{ marginHorizontal: 14, paddingTop: all.length > 1 ? 20 : 0 }}>
      {all.length > 2 ? <View style={[st.sheet, { top: 0, left: 18, right: 18, backgroundColor: c.pill2 }]} /> : null}
      {all.length > 1 ? <View style={[st.sheet, { top: 10, left: 9, right: 9, backgroundColor: c.pill }]} /> : null}
      <View style={[st.doc, { backgroundColor: c.paper }]}>
        {all.slice(0, 3).map((f, i) => (
          <Pressable key={f.key} onPress={() => { tap(); open(f); }} style={({ pressed }) => [st.docRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line }, { opacity: pressed ? 0.6 : 1 }]}>
            <View style={[st.docBadge, { backgroundColor: c.blueSoft }]}><Text style={{ color: c.blue, fontSize: 10.5, fontWeight: '800' }}>{f.kind}</Text></View>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={[type.s, { color: c.ink }]} numberOfLines={1}>{f.title}</Text><Text style={[type.foot, { color: c.ink2 }]} numberOfLines={1}>{f.sub}</Text></View>
          </Pressable>))}
        <Pressable onPress={() => nav.openFiles(id)} hitSlop={6} style={{ paddingTop: 10 }}><Text style={{ color: c.blue, fontWeight: '700' }}>{all.length > 3 ? `See all ${all.length} documents` : 'Open documents'}</Text></Pressable>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  cover: { overflow: 'hidden' },
  pass: { flexDirection: 'row', marginTop: -86, marginHorizontal: 14, borderRadius: 20, shadowColor: '#111827', shadowOpacity: 0.14, shadowRadius: 20, shadowOffset: { width: 0, height: 8 } },
  title: { fontSize: 28, lineHeight: 31, fontWeight: '800', letterSpacing: -0.7 },
  more: { width: 24, height: 24, borderRadius: 12, marginLeft: -7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  perf: { width: 0, borderLeftWidth: 2, borderStyle: 'dashed', marginVertical: 14 },
  notch: { position: 'absolute', right: 93, width: 18, height: 18, borderRadius: 9 },
  stub: { width: 96, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 6 },
  count: { fontSize: 40, lineHeight: 44, fontWeight: '800', letterSpacing: -1.5, fontVariant: ['tabular-nums'] },
  next: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 14, marginHorizontal: 14, borderRadius: 18, padding: 14, paddingHorizontal: 16 },
  nextIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(255,255,255,.12)', alignItems: 'center', justifyContent: 'center' },
  nextConf: { fontFamily: 'Menlo', fontSize: 13, fontWeight: '700', color: '#fff', backgroundColor: 'rgba(255,255,255,.14)', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, overflow: 'hidden' },
  stamps: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 26, marginHorizontal: 18 },
  stamp: { width: 78, height: 78, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, marginTop: 32, marginBottom: 12, minHeight: 34 },
  dayCard: { width: 136, borderRadius: 16, overflow: 'hidden', shadowColor: '#111827', shadowOpacity: 0.07, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  dayTag: { position: 'absolute', top: 8, left: 8, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8 },
  ticket: { flexDirection: 'row', borderRadius: 18, shadowColor: '#111827', shadowOpacity: 0.07, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  code: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  dots: { flex: 1, borderTopWidth: 2, borderStyle: 'dotted' },
  paid: { fontSize: 11, fontWeight: '700' },
  stackHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, marginHorizontal: 4 },
  stayDay: { color: '#fff', fontSize: 26, lineHeight: 28, fontWeight: '800', fontVariant: ['tabular-nums'] },
  key: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, paddingHorizontal: 16, shadowColor: '#6741d9', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 5 } },
  chip: { width: 44, height: 30, borderRadius: 6, backgroundColor: '#e8c66a', borderWidth: 1, borderColor: 'rgba(0,0,0,.12)' },
  stub2: { flexGrow: 1, flexBasis: '45%', borderRadius: 16, padding: 12, paddingHorizontal: 14, shadowColor: '#111827', shadowOpacity: 0.07, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  postcard: { marginHorizontal: 14, borderRadius: 6, padding: 18, paddingLeft: 26, transform: [{ rotate: '-0.6deg' }], shadowColor: '#111827', shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  margin: { position: 'absolute', left: 14, top: 0, bottom: 0, width: 1.5 },
  polaroid: { padding: 8, paddingBottom: 12, shadowColor: '#111827', shadowOpacity: 0.14, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
  check: { borderRadius: 18, padding: 14, shadowColor: '#111827', shadowOpacity: 0.07, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  todo: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 11, borderTopWidth: StyleSheet.hairlineWidth },
  field: { height: 46, borderRadius: 14, paddingHorizontal: 14, fontSize: 16, borderWidth: StyleSheet.hairlineWidth },
  sheet: { position: 'absolute', height: 60, borderRadius: 14 },
  doc: { borderRadius: 16, padding: 14, paddingTop: 4, shadowColor: '#111827', shadowOpacity: 0.09, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  docBadge: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  topBtns: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  compact: { flex: 1, textAlign: 'center', fontWeight: '700', fontSize: 16, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 22, overflow: 'hidden' },
  fabs: { position: 'absolute', right: 16, gap: 12 },
});
