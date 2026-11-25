// A new trip: where and when. You're its owner; invite tripmates from the trip.
import DateTimePicker from '@react-native-community/datetimepicker';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { Button } from '../components/ui';
import { api } from '../lib/api';
import { type, useColors } from '../lib/theme';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export default function NewTrip() {
  const c = useColors();
  const [title, setTitle] = useState(''), [start, setStart] = useState(new Date(Date.now() + 30 * 864e5)), [end, setEnd] = useState(new Date(Date.now() + 34 * 864e5));
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const create = async () => {
    if (!title.trim()) return setMsg('Where are you going?');
    if (end < start) return setMsg('The trip ends before it starts.');
    setBusy(true);
    try { const { id } = await api<{ id: string }>('/api/trips', { method: 'POST', json: { title: title.trim(), start: iso(start), end: iso(end) } }); router.dismiss(); router.push(`/trip/${id}`); }
    catch (e: any) { setMsg(e.message); setBusy(false); }
  };
  return (
    <ScrollView style={{ backgroundColor: c.ground }} contentContainerStyle={{ padding: 22, gap: 16 }} keyboardShouldPersistTaps="handled">
      <Text style={[type.xl, { color: c.ink }]}>New trip</Text>
      <View style={{ gap: 6 }}>
        <Text style={[type.foot, { color: c.ink2, fontWeight: '700' }]}>Where to?</Text>
        <TextInput value={title} onChangeText={setTitle} placeholder="Lisbon and Porto" placeholderTextColor={c.ink3} autoFocus maxLength={120} returnKeyType="done"
          style={[st.field, { backgroundColor: c.paper, color: c.ink, borderColor: c.line }]} />
      </View>
      <View style={[st.row, { backgroundColor: c.paper, borderColor: c.line }]}>
        <Text style={[type.s, { color: c.ink }]}>Start</Text>
        <DateTimePicker value={start} mode="date" display="compact" onChange={(_, d) => d && (setStart(d), d > end && setEnd(new Date(d.getTime() + 4 * 864e5)))} accentColor={c.coral} />
      </View>
      <View style={[st.row, { backgroundColor: c.paper, borderColor: c.line }]}>
        <Text style={[type.s, { color: c.ink }]}>End</Text>
        <DateTimePicker value={end} mode="date" display="compact" minimumDate={start} onChange={(_, d) => d && setEnd(d)} accentColor={c.coral} />
      </View>
      <Text style={[type.foot, { color: c.ink2 }]}>You can change the dates later. Invite tripmates once it's created.</Text>
      {msg ? <Text style={{ color: c.red, fontWeight: '700' }}>{msg}</Text> : null}
      <Button title="Create trip" kind="black" wide busy={busy} onPress={create} />
    </ScrollView>
  );
}
const st = StyleSheet.create({
  field: { height: 50, borderRadius: 14, paddingHorizontal: 14, fontSize: 17, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 14, paddingHorizontal: 14, minHeight: 52, borderWidth: StyleSheet.hairlineWidth },
});
