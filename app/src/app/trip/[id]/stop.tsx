// A stop on a day: its photo and Wikipedia line, then its day, time and notes (and name, for tripmates' stops and
// notes); directions, its booking, its files; move, add (a suggestion) or remove. As web/app.js stopSheet.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, ScrollView, View } from 'react-native';
import { Text } from '../../../components/Text';
import { FileItems } from '../../../components/Files';
import { ChoiceRow, Group, MenuItem, SheetBar, TextRow } from '../../../components/Form';
import * as core from '../../../core/trip';
import { openRes } from '../../../lib/nav';
import { usePhoto } from '../../../lib/places';
import { PhotoPicker } from '../../../components/PhotoPicker';
import { useFiles } from '../../../lib/useFiles';
import { type, useColors } from '../../../lib/theme';
import { useTrip, useTripId } from '../../../lib/useTrip';

export default function Stop() {
  const id = useTripId(), { day, key } = useLocalSearchParams<{ day: string; key: string }>(), c = useColors();
  const t = useTrip(id), { T, E, me, canEdit } = t, di = +day, { files } = useFiles(id);
  const list = T ? core.dayStops(T, E, di) : [], i = list.findIndex((s: any) => s.key === key), s: any = list[i];
  const [v, setV] = useState(() => ({ title: s?.title || '', time: s?.time || '', note: s?.note || '', day: String(di) }));
  const p = s ? core.posOf(T, s) : null, lodge = s && core.isLodgePill(s), name = s ? (lodge ? core.lodgeName(s) : core.photoName(T, s)) : null;
  const subj = s ? core.photoSubject(T, E, di, s) : null, ph = usePhoto(subj?.name || null, subj?.near || null);
  if (!T || !s) return <View style={{ flex: 1, backgroundColor: c.ground }}><SheetBar title="Stop" /><Text style={{ color: c.ink3, padding: 22 }}>This stop was removed.</Text></View>;

  const d = T.days[di], sug = s.status === 'claude', ro = !canEdit || sug;
  const r = s.res ? core.allReservations(T, E).find((x: any) => x.id === s.res) : null;
  const attachKey = `stop:${d.date}:${key}`, mine = files.filter(f => f.res === attachKey);
  const done = () => router.back();
  const save = () => { t.edit(E => core.saveStop(T, E, me, di, s, { time: v.time.trim(), note: v.note.trim(), title: v.title.trim(), day: +v.day })); done(); };
  const move = (dir: -1 | 1) => { t.edit(E => core.moveStop(T, E, me, di, i, i + dir)); done(); };
  const remove = () => Alert.alert(sug ? 'Hide this suggestion?' : `Remove ${s.title}?`, sug ? undefined : `From ${core.fmtShort(d.date)}, for everyone.`,
    [{ text: 'Cancel', style: 'cancel' }, { text: sug ? 'Hide' : 'Remove', style: 'destructive', onPress: () => { t.edit(E => core.deleteStop(T, E, me, di, s)); done(); } }]);

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.ground }}>
      <SheetBar title={core.fmtShort(d.date)} right={ro ? undefined : 'Save'} onRight={save} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <PhotoPicker tripId={id} me={me} name={subj?.name || null} near={subj?.near || null} canEdit={canEdit && !sug} onPick={(k, pick) => t.edit(E => core.setPhotoPick(E, me, k, subj!.name, pick))} />
        <Text style={[type.l, { color: c.ink, marginHorizontal: 4 }]} selectable>{lodge ? core.lodgeName(s) : s.title}</Text>
        {ph?.desc ? <Text style={[type.sub, { color: c.ink2, margin: 4, marginBottom: 12 }]}>{core.cap(ph.desc)} · <Text style={{ color: c.blue }} onPress={() => Linking.openURL(ph.page || core.wikiPage(ph.title))}>{ph.from === 'wikipedia' || !ph.from ? 'Wikipedia' : 'Source'}</Text></Text>
          : p?.name && p.name !== s.title ? <Text style={[type.sub, { color: c.ink2, margin: 4, marginBottom: 12 }]}>{p.name}</Text> : <View style={{ height: 12 }} />}
        {sug ? <Text style={[type.sub, { color: c.ink2, marginHorizontal: 4, marginBottom: 14 }]}>A suggestion, not a booking. Add it to the day to plan it.</Text> : null}
        {s.flag ? <Text style={{ color: c.amber, fontWeight: '700', marginHorizontal: 4, marginBottom: 14 }}>{s.flag}</Text> : null}
        <Group>
          {s.user || s.type === 'note' ? <TextRow label="Name" value={v.title} onChangeText={x => setV({ ...v, title: x })} editable={!ro} /> : null}
          <ChoiceRow label="Day" value={v.day} disabled={ro} onChange={x => setV({ ...v, day: x })} options={T.days.map((x: any, j: number) => ({ value: String(j), label: core.fmtShort(x.date) }))} />
          <TextRow label="Time" value={v.time} onChangeText={x => setV({ ...v, time: x })} placeholder="e.g. 10:30" editable={!ro} />
          <TextRow label="Notes" value={v.note} onChangeText={x => setV({ ...v, note: x })} placeholder="Add notes for everyone" multiline editable={!ro} last />
        </Group>
        <Group>
          {p && !p.world ? <MenuItem icon="arrow.triangle.turn.up.right.diamond.fill" label="Directions" onPress={() => Linking.openURL(core.mapsDir(p))} /> : null}
          {p ? <MenuItem icon="magnifyingglass" label="Look up on Google Maps" onPress={() => Linking.openURL(core.mapsSearch(p, name + (p.name && p.name !== name ? ', ' + p.name : '')))} /> : null}
          {r ? <MenuItem icon={core.RES_KINDS[r.kind]?.[1] || 'ticket.fill'} label="Booking details" sub={r.title} onPress={() => { done(); setTimeout(() => openRes(id, r.id), 350); }} /> : null}
          <FileItems tripId={id} files={mine} canEdit={canEdit && !sug} attachTo={attachKey} />
          {canEdit ? (sug
            ? <MenuItem icon="plus.circle.fill" label={`Add to ${core.fmtShort(d.date)}`} tint={c.blue} onPress={() => { t.edit(E => core.adoptSuggestion(T, E, me, di, key)); done(); }} />
            : <>{i > 0 ? <MenuItem icon="arrow.up" label="Move earlier" onPress={() => move(-1)} /> : null}{i < list.length - 1 ? <MenuItem icon="arrow.down" label="Move later" onPress={() => move(1)} /> : null}</>) : null}
          {canEdit ? <MenuItem icon="trash" label={sug ? 'Hide this suggestion' : 'Remove from trip'} danger last onPress={remove} /> : <View />}
        </Group>
        {s.user && s.by ? <Text style={[type.foot, { color: c.ink3, marginHorizontal: 4 }]}>Added by {s.by} · {core.ago(s.at)}{s.updBy && s.upd !== s.at ? ` · edited by ${s.updBy} ${core.ago(s.upd)}` : ''}</Text> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
