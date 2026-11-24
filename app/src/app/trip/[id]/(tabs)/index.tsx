// Overview: the cover with its title card, bookings at a glance, shared notes, places to visit, bookings by kind,
// checklists, and tickets and files. Bookings, places and the cover still open their web sheets (src/app/trip/[id]/sheet.tsx).
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActionSheetIOS, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteSketch } from '../../../../components/RouteSketch';
import { Avatars, Button, Card, Empty, Icon, Pill, RoundButton, Section, tap } from '../../../../components/ui';
import { PlaceThumb } from '../../../../components/Stops';
import * as core from '../../../../core/trip';
import { api } from '../../../../lib/api';
import { openFile } from '../../../../lib/native';
import { kv } from '../../../../lib/storage';
import { type, useColors } from '../../../../lib/theme';
import { useTrip, useTripId } from '../../../../lib/useTrip';

const sheet = (id: string, open: string, a?: string, b?: string) => router.push({ pathname: '/trip/[id]/sheet', params: { id, open, ...(a != null ? { a } : {}), ...(b != null ? { b } : {}) } });

export default function Overview() {
  const id = useTripId(), c = useColors(), insets = useSafeAreaInsets();
  const t = useTrip(id), { T, E, me, canEdit, members } = t;
  const scroll = useRef<any>(null), secY = useRef<Record<string, number>>({});
  const [files, setFiles] = useState<any[]>(() => kv.get(`tb:c:files:${id}`, []));
  const [refreshing, setRefreshing] = useState(false), [scrolled, setScrolled] = useState(false);
  const loadFiles = useCallback(async () => { try { const r = await api(`/api/trips/${id}/files`); setFiles(r.files); kv.set(`tb:c:files:${id}`, r.files); } catch {} }, [id]);
  useEffect(() => { loadFiles(); }, [loadFiles]);
  useFocusEffect(useCallback(() => { t.store.pull(); loadFiles(); }, [t.store, loadFiles]));

  if (!T) return <View style={{ flex: 1, backgroundColor: c.ground, padding: 24, paddingTop: insets.top + 60 }}>{t.error ? <Empty title="This trip can’t be opened" text={t.error} /> : <Text style={{ color: c.ink3 }}>Opening the trip…</Text>}</View>;

  const all = core.allReservations(T, E), kinds = Object.keys(core.RES_KINDS).filter(k => all.some(r => r.kind === k));
  const fileCount = files.length + T.docs.length;
  const icons: [string, string, string][] = [['flight', 'airplane', 'Flight'], ['lodging', 'bed.double.fill', 'Lodging'], ['car', 'car.fill', 'Rental car'], ['transfer', 'bus.fill', 'Transfer'], ['files', 'paperclip', 'Attachment'], ['food', 'fork.knife', 'Restaurant'], ['other', 'ellipsis', 'Other']];
  const count = (k: string) => (k === 'files' ? fileCount : k === 'other' ? all.filter(r => r.kind === 'other' || r.kind === 'activity').length : all.filter(r => r.kind === k).length);
  const jump = (k: string) => { const y = secY.current[k === 'files' ? 'files' : `res-${k === 'other' ? 'activity' : k}`]; if (y != null) scroll.current?.scrollTo({ y: y - insets.top - 50, animated: true }); else if (canEdit && k !== 'files') sheet(id, 'addres', k === 'other' ? 'activity' : k); };
  const at = (k: string) => (e: any) => { secY.current[k] = e.nativeEvent.layout.y; };

  const tripMenu = () => {
    tap();
    const opts = ['Tripmates and sharing', 'Change cover photo', 'Activity', 'Files', 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions({ title: T.title, options: opts, cancelButtonIndex: opts.length - 1 }, i => {
      if (i === 0) sheet(id, 'view', 'people'); if (i === 1) sheet(id, 'cover'); if (i === 2) sheet(id, 'view', 'activity'); if (i === 3) sheet(id, 'view', 'files');
    });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <ScrollView ref={scroll} contentContainerStyle={{ paddingBottom: insets.bottom + 120 }} scrollEventThrottle={32}
        onScroll={e => setScrolled(e.nativeEvent.contentOffset.y > 220)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await t.store.load(); await loadFiles(); setRefreshing(false); }} />}>
        <View style={[st.cover, { height: 260 + insets.top, backgroundColor: c.coralSoft }]}>
          {T.cover?.url ? <Image source={{ uri: T.cover.url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} cachePolicy="disk" />
            : <View style={{ flex: 1, padding: 30, paddingTop: insets.top + 30 }}><RouteSketch points={core.coverCandidates(T, E).map((x: any) => [x.near.lat, x.near.lng])} color={c.coral} w={600} h={232} pad={40} fill={c.coralSoft} /></View>}
        </View>
        <View style={[st.titleCard, { backgroundColor: c.paper }]}>
          <Text style={[st.title, { color: c.ink }]}>{T.title}</Text>
          <View style={st.tcRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
              <Icon name="calendar" size={15} color={c.ink2} /><Text style={[type.sub, { color: c.ink2, fontWeight: '600' }]}>{core.md(T.start)} – {core.md(T.end)}</Text>
            </View>
            <Pressable onPress={() => sheet(id, 'view', 'people')} accessibilityLabel="Tripmates"><Avatars people={members} ring={c.paper} size={28} /></Pressable>
            <Button small kind="black" title="Share" onPress={() => sheet(id, 'view', 'people')} />
          </View>
        </View>

        <View style={{ paddingHorizontal: 16, paddingTop: 18 }}>
          <Card style={st.resIcons}>
            {icons.map(([k, ic, label]) => { const n = count(k); return (
              <Pressable key={k} style={st.resIcon} onPress={() => { tap(); jump(k); }} accessibilityLabel={`${label}${n ? `, ${n}` : ''}`}>
                <View><Icon name={ic} size={22} color={c.ink} />{n ? <View style={[st.num, { backgroundColor: c.coral }]}><Text style={st.numText}>{n}</Text></View> : null}</View>
                <Text style={[st.resLabel, { color: c.ink2 }]} numberOfLines={1}>{label}</Text>
              </Pressable>); })}
          </Card>
        </View>

        <Section id="notes" title="Notes"><Notes t={t} /></Section>

        <Section id="places" title="Places to visit" right={canEdit ? <RoundButton icon="plus" size={34} label="Add a place" onPress={() => router.push({ pathname: '/trip/[id]/add', params: { id, to: 'places' } })} /> : null}>
          <View style={{ gap: 10 }}>
            {E.places.length ? E.places.map((p: any) => (
              <Card key={p.id} style={st.place} onPress={() => sheet(id, 'place', p.id)}
                onLongPress={canEdit ? () => Alert.alert(p.name, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove from Places to visit', style: 'destructive', onPress: () => t.edit(E => core.deletePlace(E, me, p)) }]) : undefined}>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={[st.marker, { backgroundColor: c.coral }]}><Icon name="bookmark.fill" size={11} color="#fff" /></View>
                    <Text style={[type.s, { color: c.ink, flexShrink: 1 }]} numberOfLines={2}>{p.name}</Text>
                  </View>
                  {p.note || p.addr ? <Text style={[type.foot, { color: c.ink2 }]} numberOfLines={2}>{p.note || p.addr}</Text> : null}
                  {p.by && p.by !== me && members.length > 1 ? <Text style={[type.foot, { color: c.ink3 }]}>Saved by {p.by}</Text> : null}
                </View>
                <PlaceThumb name={p.name} near={p.lat != null ? p : null} />
              </Card>)) : <Text style={[type.sub, { color: c.ink2 }]}>Save places you might want to go. Add them to a day when you decide.</Text>}
          </View>
        </Section>

        {kinds.map(k => (
          <View key={k} onLayout={at('res-' + k)}>
            <Section id={'res-' + k} title={core.RES_KINDS[k][0]} right={canEdit ? <RoundButton icon="plus" size={34} label={`Add ${core.RES_KINDS[k][2]}`} onPress={() => sheet(id, 'addres', k)} /> : null}>
              <View style={{ gap: 10 }}>{all.filter(r => r.kind === k).map(r => <ResCard key={r.id} r={r} onPress={() => sheet(id, 'res', r.id)} />)}</View>
            </Section>
          </View>
        ))}

        <Section id="checklist" title="Checklists"><Checklists t={t} /></Section>

        <View onLayout={at('files')}>
          <Section id="files" title="Tickets and files" right={canEdit ? <RoundButton icon="plus" size={34} label="Add a file" onPress={() => sheet(id, 'view', 'files')} /> : null}>
            <Card style={{ paddingVertical: 4 }}>
              {T.docs.map((d: any) => <FileRow key={d.id} icon="ticket" title={d.title} onPress={() => openFile(`/api/trips/${id}/docs/${d.id}`, (d.title || d.id) + '.pdf', 'application/pdf').catch(e => Alert.alert(e.message))} />)}
              {files.map(f => <FileRow key={f.id} icon="paperclip" title={f.name} sub={`${f.size > 1e6 ? (f.size / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(f.size / 1e3)) + ' KB'} · ${f.by || ''} · ${core.ago(f.created)}`}
                onPress={() => openFile(`/api/trips/${id}/files/${f.id}`, f.name, f.type).catch(e => Alert.alert(e.message))} />)}
              {!fileCount ? <Text style={[type.sub, { color: c.ink2, padding: 10 }]}>No files yet.</Text> : null}
            </Card>
            <Text style={[type.foot, { color: c.ink3, marginTop: 10, marginHorizontal: 4 }]}>Boarding passes, vouchers and screenshots are shared with your tripmates and kept for offline use.</Text>
          </Section>
        </View>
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
      <RoundButton icon="sparkles" tone="ai" size={52} label="Ask TripBook assistant" onPress={() => router.push(`/trip/${id}/explore`)} />
      <RoundButton icon="map.fill" size={52} label="Open the map" onPress={() => router.push({ pathname: '/trip/[id]/map', params: { id, ...(day != null ? { day: String(day) } : {}) } })} />
      {canEdit ? <RoundButton icon="plus" tone="black" size={52} label="Add to the trip" onPress={() => sheet(id, 'add')} /> : null}
    </View>
  );
}

function Notes({ t }: { t: ReturnType<typeof useTrip> }) {
  const c = useColors(), { E, me, canEdit } = t;
  const [text, setText] = useState(E.notes.text || ''), focused = useRef(false), timer = useRef<any>(null);
  useEffect(() => { if (!focused.current) setText(E.notes.text || ''); }, [E.notes.text]);
  const change = (v: string) => { setText(v); clearTimeout(timer.current); timer.current = setTimeout(() => t.edit(E => core.setNotes(E, me, v)), 600); };
  return (
    <View>
      <TextInput value={text} onChangeText={change} editable={canEdit} multiline placeholder="Write or paste anything here: how to get around, tips, ideas" placeholderTextColor={c.ink3}
        onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; }}
        style={[st.notes, { backgroundColor: c.paper, color: c.ink, borderColor: c.line }]} />
      <Text style={[type.foot, { color: c.ink3, marginTop: 8, marginHorizontal: 4 }]}>{E.notes.by ? `Last edited by ${E.notes.by} · ${core.ago(E.notes.at)}` : 'Shared with everyone on the trip.'}</Text>
    </View>
  );
}

function ResCard({ r, onPress }: { r: any; onPress: () => void }) {
  const c = useColors(), status = core.resStatus(r);
  const tone: any = { flight: [c.blueSoft, c.blue], lodging: [c.purpleSoft, c.purple], car: [c.pill, c.ink], transfer: [c.pill, c.ink], activity: [c.coralSoft, c.coral], food: [c.coralSoft, c.coral], other: [c.pill, c.ink] }[r.kind] || [c.pill, c.ink];
  return (
    <Card style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }} onPress={onPress}>
      <View style={[st.badge, { backgroundColor: tone[0] }]}><Icon name={core.RES_KINDS[r.kind]?.[1] || 'ticket.fill'} size={19} color={tone[1]} /></View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={[type.s, { color: c.ink }]}>{r.title}</Text>
        {core.resWhen(r) ? <Text style={[type.foot, { color: c.ink2 }]}>{core.resWhen(r)}</Text> : null}
        {r.conf || status ? <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 4 }}>
          {r.conf ? <Text style={[type.foot, { color: c.ink2 }]}>Confirmation <Text style={{ fontFamily: 'Menlo', fontWeight: '700', color: c.ink }}>{r.conf}</Text></Text> : null}
          {status ? <Pill text={status} tone={r.status === 'owed' ? 'due' : 'ok'} /> : null}
        </View> : null}
      </View>
    </Card>
  );
}

function Checklists({ t }: { t: ReturnType<typeof useTrip> }) {
  const c = useColors(), { T, E, me, canEdit } = t;
  const [tab, setTab] = useState<'todo' | 'packing'>('todo'), [draft, setDraft] = useState('');
  const items = core.todoList(T, E, tab), left = items.filter((x: any) => !core.isDone(E, x.id)).length;
  const add = () => { const v = draft.trim(); if (!v) return; t.edit(E => core.addTodo(E, me, v, tab)); setDraft(''); };
  return (
    <View>
      <View style={[st.seg, { backgroundColor: c.pill }]}>
        {(['todo', 'packing'] as const).map(k => (
          <Pressable key={k} onPress={() => { tap(); setTab(k); }} style={[st.segBtn, tab === k && { backgroundColor: c.paper }]} accessibilityState={{ selected: tab === k }}>
            <Text style={{ fontWeight: '700', color: tab === k ? c.ink : c.ink2 }}>{k === 'todo' ? 'To-do' : 'Packing list'}</Text>
          </Pressable>))}
      </View>
      <Text style={[type.foot, { color: c.ink2, margin: 6 }]}>{left} of {items.length} left</Text>
      {items.map((x: any) => { const done = core.isDone(E, x.id), d = E.todoDone[x.id]; return (
        <Pressable key={x.id} disabled={!canEdit} onPress={() => { tap(); t.edit(E => core.toggleTodo(E, me, x)); }}
          onLongPress={x.by && canEdit ? () => Alert.alert(x.t, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => t.edit(E => core.deleteTodo(E, me, x)) }]) : undefined}
          style={[st.todo, { borderColor: c.line }]} accessibilityRole="checkbox" accessibilityState={{ checked: done }}>
          <Icon name={done ? 'checkmark.circle.fill' : 'circle'} size={24} color={done ? c.green : c.ink3} />
          <View style={{ flex: 1 }}>
            <Text style={[type.body, { color: done ? c.ink3 : c.ink, textDecorationLine: done ? 'line-through' : 'none' }]}>{x.t}</Text>
            {d?.by && d.v ? <Text style={[type.foot, { color: c.ink3 }]}>Done by {d.by} · {core.ago(d.at)}</Text> : x.by ? <Text style={[type.foot, { color: c.ink3 }]}>Added by {x.by}</Text> : null}
          </View>
        </Pressable>); })}
      {canEdit ? <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
        <TextInput value={draft} onChangeText={setDraft} onSubmitEditing={add} placeholder={tab === 'packing' ? 'Add an item' : 'Add a to-do'} placeholderTextColor={c.ink3} returnKeyType="done" blurOnSubmit={false}
          style={[st.field, { backgroundColor: c.paper, color: c.ink, borderColor: c.line, flex: 1 }]} />
        <Button title="Add" kind="black" onPress={add} />
      </View> : null}
      {tab === 'packing' && !items.length && canEdit ? <View style={{ marginTop: 10 }}><Button wide title="Start with common items" onPress={() => t.edit(E => { core.PACKING.forEach(p => E.todoExtra.push({ id: core.uid(), t: p, list: 'packing', by: me, at: Date.now() })); core.logAct(E, me, 'started the packing list', `${core.PACKING.length} items`); })} /></View> : null}
    </View>
  );
}

function FileRow({ icon, title, sub, onPress }: { icon: string; title: string; sub?: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => [st.fileRow, { opacity: pressed ? 0.6 : 1 }]}>
      <Icon name={icon} size={19} color={c.ink2} />
      <View style={{ flex: 1, minWidth: 0 }}><Text style={[type.s, { color: c.ink }]} numberOfLines={1}>{title}</Text>{sub ? <Text style={[type.foot, { color: c.ink3 }]} numberOfLines={1}>{sub}</Text> : null}</View>
      <Icon name="chevron.right" size={13} color={c.ink3} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  cover: { overflow: 'hidden' },
  titleCard: { marginTop: -54, marginHorizontal: 16, borderRadius: 22, padding: 18, gap: 12, shadowColor: '#111827', shadowOpacity: 0.12, shadowRadius: 18, shadowOffset: { width: 0, height: 6 } },
  title: { fontSize: 30, lineHeight: 34, fontWeight: '800', letterSpacing: -0.8 },
  tcRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  resIcons: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6, paddingVertical: 12 },
  resIcon: { alignItems: 'center', gap: 6, flex: 1, minHeight: 50 },
  resLabel: { fontSize: 10.5, fontWeight: '600' },
  num: { position: 'absolute', top: -7, right: -11, minWidth: 17, height: 17, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  numText: { color: '#fff', fontSize: 10.5, fontWeight: '800' },
  notes: { minHeight: 96, borderRadius: 16, padding: 14, paddingTop: 14, fontSize: 16, lineHeight: 22, borderWidth: StyleSheet.hairlineWidth, textAlignVertical: 'top' },
  place: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  marker: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  badge: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  seg: { flexDirection: 'row', borderRadius: 12, padding: 3 },
  segBtn: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10 },
  todo: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
  field: { height: 46, borderRadius: 14, paddingHorizontal: 14, fontSize: 16, borderWidth: StyleSheet.hairlineWidth },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 6, paddingVertical: 12 },
  topBtns: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  compact: { flex: 1, textAlign: 'center', fontWeight: '700', fontSize: 16, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 22, overflow: 'hidden' },
  fabs: { position: 'absolute', right: 16, gap: 12 },
});
