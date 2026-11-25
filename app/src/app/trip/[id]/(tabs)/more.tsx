// More: the trip (tripmates, files, activity, cover, name and dates), exports (calendar, Google My Maps, a backup),
// suggestions on or off, leaving or deleting the trip, and the account. As web/app.js vMenu.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Linking, ScrollView, View } from 'react-native';
import { Text } from '../../../../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Group, MenuItem } from '../../../../components/Form';
import { Avatars } from '../../../../components/ui';
import * as core from '../../../../core/trip';
import { api } from '../../../../lib/api';
import { openActivity, openCover, openDetails, openFiles, openPeople } from '../../../../lib/nav';
import { shareText } from '../../../../lib/native';
import { getSession, saveSession } from '../../../../lib/session';
import { kv } from '../../../../lib/storage';
import { useFiles } from '../../../../lib/useFiles';
import { getThemePref, THEME_LABEL, type, useColors } from '../../../../lib/theme';
import { appearanceMenu } from '../../../../components/Menu';
import { useTrip, useTripId } from '../../../../lib/useTrip';

const PRIVACY_URL = 'https://foodscape.blog/travel/privacy.html';
const SYNC_TEXT: Record<string, string> = { off: 'Sync off', ok: 'Up to date', view: 'View only · up to date', pending: 'Saving…', offline: 'Offline · changes will sync later', error: 'Couldn’t sync · retrying' };

export default function More() {
  const id = useTripId(), c = useColors(), insets = useSafeAreaInsets();
  const t = useTrip(id), { T, E, me, canEdit, members, role } = t, { files } = useFiles(id);
  const [ideas, setIdeas] = useState(() => kv.get(`tb:${id}:ideas`, true));
  useFocusEffect(useCallback(() => { setIdeas(kv.get(`tb:${id}:ideas`, true)); }, [id]));
  if (!T) return <View style={{ flex: 1, backgroundColor: c.ground }} />;

  const share = (p: Promise<void>) => p.catch(e => Alert.alert('Couldn’t export', e.message));
  const leave = () => Alert.alert('Leave this trip?', 'You can rejoin with an invite link.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Leave', style: 'destructive', onPress: async () => {
    try { await api(`/api/trips/${id}/leave`, { method: 'POST' }); kv.del('tb:c:trips'); router.dismissTo('/'); } catch (e: any) { Alert.alert(e.message); } } }]);
  const del = () => Alert.alert(`Delete “${T.title}”?`, 'It is deleted for everyone on the trip. This can’t be undone.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete trip', style: 'destructive', onPress: async () => {
    try { await api(`/api/trips/${id}`, { method: 'DELETE' }); kv.del('tb:c:trips'); router.dismissTo('/'); } catch (e: any) { Alert.alert(e.message); } } }]);
  const signOut = () => Alert.alert('Sign out?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => saveSession(null).then(() => router.replace('/signin')) }]);
  const s = getSession();

  return (
    <ScrollView style={{ backgroundColor: c.ground }} contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: insets.bottom + 110 }}>
      <Text style={[type.xl, { color: c.ink, marginHorizontal: 4, marginTop: 6, marginBottom: 16 }]}>{T.title}</Text>
      <Group>
        <MenuItem icon="person.2.fill" label="Tripmates and sharing" sub={`${members.length} on this trip`} onPress={() => openPeople(id)} right={<Avatars people={members} size={24} max={3} ring={c.paper} />} />
        <MenuItem icon="paperclip" label="Files" sub={`${files.length + T.docs.length} files and tickets`} onPress={() => openFiles(id)} />
        <MenuItem icon="clock.arrow.circlepath" label="Activity" sub="Who changed what" onPress={() => openActivity(id)} last={!canEdit} />
        {canEdit ? <MenuItem icon="photo.on.rectangle" label="Change cover photo" onPress={() => openCover(id)} /> : null}
        {canEdit ? <MenuItem icon="pencil" label="Rename or change dates" onPress={() => openDetails(id)} last /> : null}
      </Group>
      <Group title="Export">
        <MenuItem icon="calendar.badge.plus" label="Add to calendar" sub="Every stop with a time, as calendar events" onPress={() => share(shareText(core.slug(T) + '.ics', 'text/calendar', core.tripICS(T, E)))} />
        <MenuItem icon="map" label="Export places for Google Maps" sub="A KML file for Google My Maps" onPress={() => share(shareText(core.slug(T) + '.kml', 'application/vnd.google-earth.kml+xml', core.tripKML(T, E)))} />
        <MenuItem icon="arrow.down.doc" label="Back up my changes" last onPress={() => share(shareText(`tripbook-${me.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', JSON.stringify({ v: 2, by: me, edits: E })))} />
      </Group>
      <Group foot="Suggestions are the TripBook assistant’s ideas, shown in each day of the itinerary.">
        <MenuItem icon={ideas ? 'eye.slash' : 'eye'} label={ideas ? 'Hide suggestions' : 'Show suggestions'} tint={c.ink} onPress={() => { const v = !ideas; setIdeas(v); kv.set(`tb:${id}:ideas`, v); }} />
        <MenuItem icon="circle.lefthalf.filled" label="Appearance" sub={THEME_LABEL[getThemePref()]} last onPress={appearanceMenu} />
      </Group>
      <Group>
        <MenuItem icon="rectangle.portrait.and.arrow.right" label="Leave trip" danger last={role !== 'owner'} onPress={leave} />
        {role === 'owner' ? <MenuItem icon="trash" label="Delete trip" danger last onPress={del} /> : null}
      </Group>
      <Group>
        <MenuItem icon="lock.shield" label="Privacy policy" onPress={() => Linking.openURL(PRIVACY_URL)} />
        <MenuItem icon="rectangle.portrait.and.arrow.right" label="Sign out" tint={c.ink} last onPress={signOut} />
      </Group>
      <Text style={[type.foot, { color: c.ink3, marginHorizontal: 16 }]}>
        {SYNC_TEXT[t.sync] || ''}{t.store.last && t.sync === 'ok' ? ' · ' + core.ago(t.store.last) : ''} · Signed in as {s?.email || me}{role === 'viewer' ? ' (view only)' : ''}
      </Text>
    </ScrollView>
  );
}
