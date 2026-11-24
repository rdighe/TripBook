// Rename the trip or change its dates. As web/app.js editTripSheet.
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { DateRow, Group, SheetBar, TextRow } from '../../../components/Form';
import * as core from '../../../core/trip';
import { useColors } from '../../../lib/theme';
import { useTrip, useTripId } from '../../../lib/useTrip';

export default function Details() {
  const id = useTripId(), c = useColors(), t = useTrip(id), { T, me } = t;
  const [v, setV] = useState({ title: T?.title || '', start: T?.start || '', end: T?.end || '' }), [busy, setBusy] = useState(false);
  if (!T) return null;
  const save = async () => {
    if (!v.title.trim()) return Alert.alert('Give the trip a name');
    if (v.end < v.start) return Alert.alert('The trip ends before it starts');
    setBusy(true);
    try {
      await t.store.patch({ title: v.title.trim(), start: v.start, end: v.end });
      t.edit(E => core.logAct(E, me, 'changed the trip details', `${v.title.trim()} · ${v.start} to ${v.end}`));
      await t.store.load(); router.back();
    } catch (e: any) { Alert.alert(e.message); setBusy(false); }
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <SheetBar title="Trip details" left="Cancel" right="Save" onRight={save} busy={busy} />
      <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
        <Group foot="Days you remove keep their plans and stay at the end of the trip.">
          <TextRow label="Name" value={v.title} onChangeText={title => setV({ ...v, title })} maxLength={120} />
          <DateRow label="Start" value={v.start} onChange={start => setV({ ...v, start, end: v.end < start ? start : v.end })} />
          <DateRow label="End" value={v.end} min={v.start} onChange={end => setV({ ...v, end })} last />
        </Group>
      </ScrollView>
    </View>
  );
}
