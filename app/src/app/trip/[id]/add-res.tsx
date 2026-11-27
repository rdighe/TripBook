// Add a reservation: by hand, filled in from a confirmation the assistant reads (PDF, saved email or screenshot), or
// picked from the person's FlightView flights during the trip. Optionally adds its stops to the itinerary and its cost
// as an expense. As web/app.js addResSheet. Opened with ?kind=…&from=import|flightview.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../../../components/Text';
import { ChoiceRow, DateRow, Group, SheetBar, SwitchRow, TextRow, TimeRow } from '../../../components/Form';
import { chooseSource } from '../../../components/Files';
import { Button, Icon, tap } from '../../../components/ui';
import * as core from '../../../core/trip';
import { api } from '../../../lib/api';
import { pickFile, readConfirmation, uploadTripFile, type Picked } from '../../../lib/native';
import { geocode, searchPlaces, type Found } from '../../../lib/places';
import { reloadFiles } from '../../../lib/useFiles';
import { type, useColors } from '../../../lib/theme';
import { useTrip, useTripId } from '../../../lib/useTrip';

/** What the form asks, by kind (as web/app.js RES_FIELDS). */
const FIELDS: Record<string, { title: string; ph: string; date: string; time: string; until: string; untilTime: string }> = {
  flight: { title: 'Flight no.', ph: 'UA 990', date: 'Departs', time: 'Departure', until: 'Arrives', untilTime: 'Arrival' },
  lodging: { title: 'Name', ph: 'Hotel, lodge or rental', date: 'Check-in', time: 'Check-in time', until: 'Check-out', untilTime: 'Check-out time' },
  other: { title: 'Name', ph: 'Restaurant, tour or activity', date: 'Date', time: 'Time', until: 'Until', untilTime: 'Until time' },
};
type F = { kind: string; title: string; from: string; to: string; conf: string; date: string; time: string; until: string; untilTime: string; address: string; phone: string; details: string; amt: string; cur: string; paid: boolean; toDay: boolean };

export default function AddReservation() {
  const id = useTripId(), { kind = 'flight', from } = useLocalSearchParams<{ kind?: string; from?: string }>(), c = useColors();
  const t = useTrip(id), { T, E, me, members } = t;
  const local = T ? core.localCur(T, E) : 'USD', people = members.map(m => core.personName(m));
  const [f, setF] = useState<F>({ kind, title: '', from: '', to: '', conf: '', date: T?.start || '', time: '', until: '', untilTime: '', address: '', phone: '', details: '', amt: '', cur: local, paid: true, toDay: true });
  const set = (p: Partial<F>) => setF(x => ({ ...x, ...p }));
  const L = FIELDS[f.kind] || FIELDS.other;
  const [place, setPlace] = useState<Found | null>(null), [hits, setHits] = useState<Found[]>([]), [addrFocus, setAddrFocus] = useState(false);
  const [found, setFound] = useState<any[] | null>(null), [file, setFile] = useState<Picked | null>(null), [pick, setPick] = useState(0);
  const [fv, setFv] = useState<any[] | null>(null), [fvPick, setFvPick] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(''), [saving, setSaving] = useState(false), started = useRef(false);

  useEffect(() => {
    if (started.current) return; started.current = true;
    if (from === 'import') importFile(); if (from === 'flightview') loadFlightView();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const q = f.address.trim(), off = !addrFocus || q.length < 3 || !!(place && q.startsWith(place.name));
    const near = T?.days.flatMap((_: any, i: number) => core.dayStops(T, E, i)).map((s: any) => core.posOf(T, s)).find((p: any) => p && !p.world) || null;
    const tm = setTimeout(() => (off ? setHits([]) : searchPlaces(q, near).then(setHits).catch(() => {})), off ? 0 : 450); return () => clearTimeout(tm);
  }, [f.address, addrFocus]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!T) return null;

  const fill = (b: any) => {
    setPlace(null);
    set({ kind: core.RES_KINDS[b.kind] ? b.kind : 'other', title: b.title || '', conf: b.conf || '', date: b.date || '', time: b.time || '', until: b.endDate || '', untilTime: b.endTime || '', address: b.address || '', phone: b.phone || '',
      details: [b.details, b.provider && `Booked with ${b.provider}`, b.cancel && `Cancellation: ${b.cancel}`].filter(Boolean).join('\n'), amt: b.amount ? String(b.amount) : '',
      cur: b.currency && [local, 'USD'].includes(b.currency) ? b.currency : local, paid: b.paid !== false });
  };
  async function importFile() {
    const src = await chooseSource('Fill in from a confirmation', 'A PDF or a saved email (.eml)');
    if (!src) return;
    const fl = await pickFile(src, ['application/pdf', 'message/rfc822', 'image/*', 'public.email-message']).catch(() => null); if (!fl) return;
    setBusy(`Reading ${fl.name}…`); setFv(null);
    try { const bs = await readConfirmation(id, fl); setFound(bs); setFile(fl); setPick(0); fill(bs[0]); } catch (e: any) { Alert.alert('Couldn’t read that file', e.message); }
    setBusy('');
  }
  async function loadFlightView() {
    setBusy('Getting your FlightView flights…'); setFound(null);
    try {
      const j = await api<{ flights: any[] }>(`/api/trips/${id}/flightview`); const had = new Set(core.allReservations(T, E).map((r: any) => r.fv).filter(Boolean));
      setFv(j.flights || []); setFvPick(new Set((j.flights || []).map((x: any, i: number) => (had.has(x.id) ? -1 : i)).filter((i: number) => i >= 0)));
    } catch (e: any) { Alert.alert('FlightView', e.message); }
    setBusy('');
  }
  const addFlightView = () => {
    const picked = [...fvPick].map(i => fv![i]); if (!picked.length) return Alert.alert('Choose at least one flight');
    t.edit(E => picked.forEach(x => core.createReservation(T, E, me, people, core.fromFlightView(x))));
    router.back();
  };
  const addAll = async () => {
    setSaving(true); const ids: string[] = [];
    const geos = await Promise.all(found!.map(b => geocode(b.address)));
    t.edit(E => found!.forEach((b, i) => ids.push(core.createReservation(T, E, me, people, core.fromFound(T, E, b, { lat: geos[i].lat, lng: geos[i].lng })))));
    if (file) { try { await uploadTripFile(id, file, ids[0]); await reloadFiles(id); } catch (e: any) { Alert.alert(e.message); } }
    router.back();
  };
  const save = async () => {
    if (!f.title.trim()) return Alert.alert(f.kind === 'flight' ? 'Add the flight number' : 'Add a name', f.kind === 'flight' ? 'Like UA 990.' : 'The hotel, restaurant or activity.');
    if (f.kind === 'flight' && (f.from || f.to) && !(/^[A-Z]{3}$/.test(f.from) && /^[A-Z]{3}$/.test(f.to))) return Alert.alert('Enter both airports', 'Three-letter codes, like SFO and CPT.');
    setSaving(true);
    const b = found?.[pick], geo = place ? { lat: place.lat, lng: place.lng } : f.address.trim() ? await geocode(f.address.trim()) : {};
    let rid = '';
    t.edit(E => { rid = core.createReservation(T, E, me, people, { ...f, title: f.title.trim(), conf: f.conf.trim(), address: f.address.trim(), phone: f.phone.trim(), details: f.details.trim(),
      amt: parseFloat(f.amt) || 0, lat: geo.lat ?? null, lng: geo.lng ?? null, segments: b && (core.RES_KINDS[b.kind] ? b.kind : 'other') === f.kind ? b.segments : null }); });
    if (file) { try { await uploadTripFile(id, file, rid); await reloadFiles(id); } catch (e: any) { Alert.alert(e.message); } }
    router.back();
  };

  const box = busy ? <View style={[st.box, { backgroundColor: c.paper }]}><ActivityIndicator /><Text style={[type.sub, { color: c.ink2 }]}>{busy}</Text></View>
    : fv ? <View style={[st.box, { backgroundColor: c.paper, flexDirection: 'column', alignItems: 'stretch' }]}>
        {!fv.length ? <Text style={[type.sub, { color: c.ink2 }]}>No FlightView flights between {core.fmtShort(T.start)} and {core.fmtShort(T.end)}. Flights you add in FlightView for those dates show up here.</Text>
          : <>{fv.map((x, i) => { const on = fvPick.has(i); return (
            <Pressable key={x.id} onPress={() => { tap(); const n = new Set(fvPick); if (on) n.delete(i); else n.add(i); setFvPick(n); }} style={st.fvRow} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
              <Icon name={on ? 'checkmark.circle.fill' : 'circle'} size={22} color={on ? c.coral : c.ink3} />
              <View style={{ flex: 1 }}><Text style={[type.s, { color: c.ink }]}>{core.fvLabel(x)}</Text>
                <Text style={[type.foot, { color: c.ink2 }]}>{[core.fmtShort(x.date), x.time, x.airline, x.seat && 'Seat ' + x.seat].filter(Boolean).join(' · ')}</Text></View>
            </Pressable>); })}
            <Button kind="black" icon="plus" title="Add selected flights" onPress={addFlightView} /></>}
        <Pressable onPress={() => setFv(null)} hitSlop={8}><Text style={{ color: c.blue, fontWeight: '600', marginTop: 6 }}>Add by hand instead</Text></Pressable>
      </View>
    : found ? <View style={[st.box, { backgroundColor: c.paper, flexDirection: 'column', alignItems: 'stretch' }]}>
        <View style={{ flexDirection: 'row', gap: 10 }}><Icon name="sparkles" size={18} color={c.coral} /><View style={{ flex: 1 }}>
          <Text style={[type.s, { color: c.ink }]}>Filled in from {file?.name || 'your file'}</Text>
          <Text style={[type.foot, { color: c.ink2 }]}>Check the details before adding. The file is attached to the reservation.</Text></View></View>
        {found.length > 1 ? <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {found.map((b, i) => <Pressable key={i} onPress={() => { setPick(i); fill(b); }} style={[st.chip, { backgroundColor: i === pick ? c.black : c.pill }]}>
              <Text style={{ color: i === pick ? c.onBlack : c.ink, fontWeight: '700' }} numberOfLines={1}>{b.title || `Booking ${i + 1}`}</Text></Pressable>)}
          </ScrollView>
          <Button small kind="black" icon="plus" title={`Add all ${found.length}`} busy={saving} onPress={addAll} />
        </> : null}
      </View>
    : <View style={[st.importCard, { backgroundColor: c.paper }]}>
        <Pressable onPress={importFile} style={st.importRow}><Icon name="sparkles" size={19} color={c.coral} /><View style={{ flex: 1 }}><Text style={[type.s, { color: c.ink }]}>Fill in from a confirmation</Text><Text style={[type.foot, { color: c.ink2 }]}>A PDF, a saved email or a screenshot</Text></View></Pressable>
        {f.kind === 'flight' ? <><View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line, marginLeft: 46 }} />
        <Pressable onPress={loadFlightView} style={st.importRow}><Icon name="airplane" size={19} color={c.blue} /><View style={{ flex: 1 }}><Text style={[type.s, { color: c.ink }]}>Import from FlightView</Text><Text style={[type.foot, { color: c.ink2 }]}>Your flights in FlightView during this trip</Text></View></Pressable></> : null}
      </View>;

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.ground }}>
      <SheetBar title={({ flight: 'Add flight', lodging: 'Add stay' } as any)[f.kind] || 'Add reservation'} left="Cancel" right={fv ? undefined : 'Add'} onRight={save} busy={saving} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        {box}
        {!fv ? <>
          <Group>
            <ChoiceRow label="Type" value={f.kind} onChange={v => set({ kind: v })} options={Object.entries(core.RES_KINDS).map(([k, v]: any) => ({ value: k, label: v[2] }))} />
            <TextRow label={L.title} value={f.title} onChangeText={v => set({ title: v })} placeholder={L.ph} />
            {f.kind === 'flight' ? <TextRow label="From" value={f.from} onChangeText={v => set({ from: v.toUpperCase().slice(0, 3) })} placeholder="SFO" autoCapitalize="characters" autoCorrect={false} /> : null}
            {f.kind === 'flight' ? <TextRow label="To" value={f.to} onChangeText={v => set({ to: v.toUpperCase().slice(0, 3) })} placeholder="CPT" autoCapitalize="characters" autoCorrect={false} /> : null}
            <TextRow label="Confirmation" value={f.conf} onChangeText={v => set({ conf: v })} autoCapitalize="characters" autoCorrect={false} last />
          </Group>
          <Group>
            <DateRow label={L.date} value={f.date} onChange={v => set({ date: v })} />
            <TimeRow label={L.time} value={f.time} onChange={v => set({ time: v })} />
            <DateRow label={L.until} value={f.until} onChange={v => set({ until: v })} optional min={f.date} />
            {f.until ? <TimeRow label={L.untilTime} value={f.untilTime} onChange={v => set({ untilTime: v })} last /> : null}
          </Group>
          <Group>
            {f.kind !== 'flight' ? <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line }}>
              <Text style={[type.foot, { color: c.ink2, fontWeight: '600' }]}>Address</Text>
              <TextInput value={f.address} onChangeText={v => { set({ address: v }); setPlace(null); }} onFocus={() => setAddrFocus(true)} onBlur={() => setTimeout(() => setAddrFocus(false), 200)}
                placeholder="Search for the place" placeholderTextColor={c.ink3} style={{ fontSize: 16, color: c.ink }} />
              {hits.map((h, i) => <Pressable key={i} onPress={() => { tap(); setPlace(h); set({ address: h.name + (h.addr ? ', ' + h.addr : '') }); setHits([]); }} style={st.hit}>
                <Icon name="mappin.circle.fill" size={18} color={c.coral} /><View style={{ flex: 1 }}><Text style={{ color: c.ink, fontWeight: '600' }} numberOfLines={1}>{h.name}</Text><Text style={[type.foot, { color: c.ink2 }]} numberOfLines={1}>{h.addr}</Text></View></Pressable>)}
            </View> : null}
            {f.kind !== 'flight' ? <TextRow label="Phone" value={f.phone} onChangeText={v => set({ phone: v })} keyboardType="phone-pad" /> : null}
            <TextRow label="Notes" value={f.details} onChangeText={v => set({ details: v })} multiline last />
          </Group>
          <Group>
            <TextRow label="Cost" value={f.amt} onChangeText={v => set({ amt: v.replace(/[^\d.]/g, '') })} keyboardType="decimal-pad" placeholder="0" />
            {local !== 'USD' ? <ChoiceRow label="Currency" value={f.cur} onChange={v => set({ cur: v })} options={[{ value: local, label: local }, { value: 'USD', label: 'USD' }]} /> : null}
            <SwitchRow label="Already paid" value={f.paid} onChange={v => set({ paid: v })} />
            <SwitchRow label="Add to the itinerary" value={f.toDay} onChange={v => set({ toDay: v })} last />
          </Group>
        </> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const st = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, padding: 14, marginBottom: 18 },
  importCard: { borderRadius: 16, marginBottom: 18, overflow: 'hidden' },
  importRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 },
  fvRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  chip: { paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center', maxWidth: 220 },
  hit: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
});
