// The photo at the top of a stop's or a saved place's sheet, with where it's from, and (for editors) "Another photo"
// to step through the place's other candidates and "Remove photo"; a removed photo can be brought back. The choice is
// saved in the trip, so tripmates and the website show the same photo everywhere.
import { useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, View } from 'react-native';
import * as core from '../core/trip';
import { pickFile, uploadTripFile } from '../lib/native';
import { usePhotoChoice } from '../lib/places';
import { useColors } from '../lib/theme';
import { Text } from './Text';
import { Icon, Photo, tap } from './ui';

type Pick = { hide?: boolean; n?: number; file?: string; byName?: string };
export function PhotoPicker({ name, near, canEdit, onPick, tripId, me }: { name: string | null; near: any; canEdit: boolean; onPick: (key: string, pick: Pick) => void; tripId: string; me: string }) {
  const c = useColors(), ch = usePhotoChoice(name, near), ph = ch.photo, [busy, setBusy] = useState(false);
  if (!name || ch.photo === undefined) return null;
  if (!ph && !canEdit) return null; // nothing to show
  // A photo from the phone becomes one of the trip's files (kept out of the Files list) and the place's photo for everyone.
  const upload = async () => {
    const f = await pickFile('photos').catch(() => null); if (!f) return;
    setBusy(true);
    try { const j = await uploadTripFile(tripId, f, `photo:${ch.key}`.slice(0, 64)); onPick(ch.key, { file: `/api/trips/${tripId}/files/${j.id}`, byName: (me || '').split(' ')[0] }); }
    catch (e: any) { Alert.alert('Couldn’t add that photo', e?.message || 'Try again.'); }
    finally { setBusy(false); }
  };
  const btn = (icon: string, label: string, pick: Pick | 'upload') => (
    <Pressable onPress={() => { tap(); if (pick === 'upload') upload(); else onPick(ch.key, pick); }} disabled={busy} hitSlop={6} style={({ pressed }) => [st.btn, { backgroundColor: c.pill, opacity: pressed ? 0.7 : 1 }]} accessibilityRole="button">
      <Icon name={icon} size={13} color={c.ink} weight="semibold" /><Text style={{ fontSize: 13.5, fontWeight: '700', color: c.ink }}>{label}</Text>
    </Pressable>);
  return (
    <View style={{ marginBottom: 14 }}>
      {ph ? <>
        <Photo src={core.bigger(ph.src, 960)} style={{ width: '100%', height: 200 }} radius={16} />
        {ph.credit ? <Text style={[st.credit, { color: c.ink3 }]} numberOfLines={1} onPress={ph.page ? () => Linking.openURL(ph.page!) : undefined}>Photo: {ph.credit}</Text> : null}
      </> : null}
      {canEdit ? <View style={st.row}>
        {busy ? <ActivityIndicator style={{ height: 32, marginHorizontal: 8 }} /> : null}
        {ph && (ch.mine ? ch.count > 0 : ch.count > 1) ? btn('arrow.triangle.2.circlepath', 'Another photo', { n: ch.mine ? ch.n : ch.n + 1 }) : null}
        {ph ? btn('photo.badge.plus', ch.mine ? 'Change your photo' : 'Use your own photo', 'upload') : btn('photo.badge.plus', 'Add a photo', 'upload')}
        {ph ? btn('eye.slash', 'Remove photo', { hide: true, n: ch.n }) : ch.count ? btn('photo', 'Show a found photo', { n: ch.n }) : null}
      </View> : null}
    </View>
  );
}
const st = StyleSheet.create({
  credit: { fontSize: 11.5, marginTop: 5, marginHorizontal: 4 },
  row: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 32, borderRadius: 16 },
});
