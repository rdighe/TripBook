// A booking: confirmation (copy), dates, address, phone, cost, its tickets and files, the booker's emails; tripmates'
// bookings can be deleted. As web/app.js resSheet.
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../../../components/Text';
import { FileItems } from '../../../components/Files';
import { PhotoPicker } from '../../../components/PhotoPicker';
import { Group, KV, MenuItem, SheetBar } from '../../../components/Form';
import { Button, Icon, Pill, tap } from '../../../components/ui';
import * as core from '../../../core/trip';
import { useFiles } from '../../../lib/useFiles';
import { type, useColors } from '../../../lib/theme';
import { useTrip, useTripId } from '../../../lib/useTrip';

export default function Reservation() {
  const id = useTripId(), { rid } = useLocalSearchParams<{ rid: string }>(), c = useColors();
  const t = useTrip(id), { T, E, me, canEdit } = t, { files } = useFiles(id);
  const r = T ? core.allReservations(T, E).find((x: any) => x.id === rid) : null;
  if (!T || !r) return <View style={{ flex: 1, backgroundColor: c.ground }}><SheetBar title="Booking" /><Text style={{ color: c.ink3, padding: 22 }}>This booking was deleted.</Text></View>;
  const p = T.places[r.place] || (r.lat != null ? { lat: r.lat, lng: r.lng } : null);
  const docs = T.docs.filter((d: any) => d.res === r.id), mine = files.filter(f => f.res === r.id), status = core.resStatus(r);
  const tone: any = { flight: [c.blueSoft, c.blue], lodging: [c.purpleSoft, c.purple], activity: [c.coralSoft, c.coral], food: [c.coralSoft, c.coral] }[r.kind] || [c.pill, c.ink];
  const copy = async () => { tap(); await Clipboard.setStringAsync(r.conf); Alert.alert('Copied', r.conf); };
  const del = () => { const { expenses, stops } = core.bookingParts(E, r), also = [expenses.length && 'its budget line', stops.length && (stops.length === 1 ? 'its itinerary entry' : 'its itinerary entries')].filter(Boolean);
    Alert.alert('Delete this booking for everyone?', `${r.title}${also.length ? `\n\nThis also deletes ${also.join(' and ')}.` : ''}`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { t.edit(E => core.deleteReservation(E, me, r)); router.back(); } }]); };

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <SheetBar title={core.RES_KINDS[r.kind]?.[2] || 'Booking'} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 50 }}>
        <View style={st.head}>
          <View style={[st.badge, { backgroundColor: tone[0] }]}><Icon name={core.RES_KINDS[r.kind]?.[1] || 'ticket.fill'} size={26} color={tone[1]} /></View>
          <Text style={[type.l, { color: c.ink, flex: 1 }]} selectable>{r.title}</Text>
        </View>
        {r.kind !== 'flight' ? <PhotoPicker tripId={id} me={me} name={core.resPhotoSubject(T, r)!.name} near={core.resPhotoSubject(T, r)!.near} canEdit={canEdit}
          onPick={(k, pick) => t.edit(E => core.setPhotoPick(E, me, k, r.title, pick))} /> : null}
        {r.flag ? <Text style={{ color: c.amber, fontWeight: '700', marginBottom: 14, marginHorizontal: 4 }}>{r.flag}</Text> : null}
        <Group>
          {r.conf ? <KV k="Confirmation"><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text selectable style={{ fontFamily: 'Menlo', fontSize: 20, fontWeight: '700', color: c.ink }}>{r.conf}</Text>
            <Button small title="Copy" icon="doc.on.doc" onPress={copy} />
          </View></KV> : null}
          <KV k="When" v={r.when} /><KV k="Check-in" v={r.checkin} /><KV k="Check-out" v={r.checkout} />
          {r.address ? <KV k="Address"><Text style={[type.body, { color: c.blue }]} onPress={() => Linking.openURL(core.mapsSearch(p, `${r.title}, ${r.address}`))}>{r.address}</Text></KV> : null}
          {r.phone ? <KV k={`Phone${r.phoneNote ? ' · ' + r.phoneNote : ''}`}><Text style={[type.body, { color: c.blue }]} onPress={() => Linking.openURL('tel:' + r.phone.replace(/[^\d+]/g, ''))}>{r.phone}</Text></KV> : null}
          <KV k="Also" v={r.extra} /><KV k="Booked with" v={r.provider} /><KV k="Details" v={r.details} /><KV k="Cancellation" v={r.cancel} />
          {r.cost || r.status ? <KV k="Cost" last><View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Text style={[type.body, { color: c.ink }]}>{r.cost || '—'}</Text>{status ? <Pill text={status} tone={r.status === 'owed' ? 'due' : 'ok'} /> : null}</View></KV> : null}
        </Group>
        {p ? <Group><MenuItem icon="arrow.triangle.turn.up.right.diamond.fill" label="Directions" last onPress={() => Linking.openURL(core.mapsDir(p))} /></Group> : null}
        <Group title="Tickets and files">
          <FileItems tripId={id} docs={docs} files={mine} canEdit={canEdit} attachTo={r.id} last />
          {!canEdit && !docs.length && !mine.length ? <Text style={{ color: c.ink3, padding: 16 }}>None yet.</Text> : null}
        </Group>
        {r.emails?.length ? <Group title="Emails" foot={`Opens in ${T.emailOwner || 'the booker'}’s Gmail`}>
          {r.emails.map((m: any, i: number) => <MenuItem key={i} icon="envelope.fill" label={m.label} sub={m.date} last={i === r.emails.length - 1} onPress={() => Linking.openURL(m.url)} />)}
        </Group> : null}
        {r.user && canEdit ? <View style={{ gap: 10 }}>
          <Button wide kind="danger" title="Delete booking" onPress={del} />
          <Text style={[type.foot, { color: c.ink3, marginHorizontal: 4 }]}>Added by {r.by || 'a tripmate'} · {core.ago(r.at)}</Text>
        </View> : null}
      </ScrollView>
    </View>
  );
}
const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 16, marginHorizontal: 4 },
  badge: { width: 52, height: 52, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
});
