// Tripmates and sharing: who is on the trip and what they can do (the owner can change it or remove them), and invite
// links (to edit, or view only), sent with the share sheet. As web/app.js vPeople.
import { useState } from 'react';
import { Alert, Pressable, ScrollView, Share, View } from 'react-native';
import { Text } from '../../../components/Text';
import { Group, SheetBar } from '../../../components/Form';
import { showMenu } from '../../../components/Menu';
import { Avatar, Button, Icon } from '../../../components/ui';
import * as core from '../../../core/trip';
import { api } from '../../../lib/api';
import { type, useColors } from '../../../lib/theme';
import { useTrip, useTripId, type Member } from '../../../lib/useTrip';

const ROLE = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' };

export default function People() {
  const id = useTripId(), c = useColors();
  const t = useTrip(id), { T, members, role, canEdit, raw } = t, myId = raw?.me?.id;
  const [busy, setBusy] = useState('');
  if (!T) return null;

  const change = (m: Member) => {
    const act = async (a: string) => {
      try {
        if (a === 'remove') await api(`/api/trips/${id}/members/${m.id}`, { method: 'DELETE' });
        else await api(`/api/trips/${id}/members/${m.id}`, { method: 'PATCH', json: { role: a } });
        await t.store.load();
      } catch (e: any) { Alert.alert(e.message); }
    };
    showMenu({ title: core.personName(m), message: m.email, items: [
      { header: 'Access' },
      { label: 'Can edit', sub: 'Add and change places, bookings and expenses', icon: 'pencil', color: '#3b5bdb', checked: m.role === 'editor', onPress: () => act('editor') },
      { label: 'Can view', sub: 'See the trip, change nothing', icon: 'eye', color: '#0b7285', checked: m.role === 'viewer', onPress: () => act('viewer') },
      { label: 'Make owner', sub: 'They can manage tripmates and delete the trip', icon: 'crown.fill', color: '#b25e09', onPress: () => act('owner') },
      { header: '' },
      { label: 'Remove from trip', icon: 'person.fill.xmark', destructive: true, onPress: () => act('remove') },
    ] });
  };
  const invite = async (r: 'editor' | 'viewer') => {
    setBusy(r);
    try {
      const j = await api<{ url: string }>(`/api/trips/${id}/invites`, { method: 'POST', json: { role: r } });
      await Share.share({ message: `Join “${T.title}” on TripBook: ${j.url}`, url: j.url, title: T.title });
    } catch (e: any) { Alert.alert(e.message); }
    setBusy('');
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <SheetBar title="Tripmates" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 50 }}>
        <Group>
          {members.map((m, i) => (
            <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: i < members.length - 1 ? 0.5 : 0, borderColor: c.line }}>
              <Avatar m={m} size={40} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[type.s, { color: c.ink }]} numberOfLines={1}>{core.personName(m)}{m.id === myId ? ' (you)' : ''}</Text>
                <Text style={[type.foot, { color: c.ink2 }]} numberOfLines={1}>{m.email}</Text>
              </View>
              {role === 'owner' && m.id !== myId
                ? <Pressable onPress={() => change(m)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: c.pill, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 15 }}>
                    <Text style={{ color: c.ink, fontWeight: '700', fontSize: 14 }}>{ROLE[m.role]}</Text><Icon name="chevron.down" size={10} color={c.ink2} /></Pressable>
                : <Text style={[type.foot, { color: c.ink2 }]}>{ROLE[m.role]}</Text>}
            </View>))}
        </Group>
        {canEdit ? <View style={{ gap: 10, marginTop: 6 }}>
          <Text style={[type.m, { color: c.ink, marginHorizontal: 4 }]}>Invite</Text>
          <Button wide kind="black" icon="square.and.arrow.up" title="Invite tripmates" busy={busy === 'editor'} onPress={() => invite('editor')} />
          <Button wide title="Share a view-only link" busy={busy === 'viewer'} onPress={() => invite('viewer')} />
          <Text style={[type.foot, { color: c.ink3, marginHorizontal: 4 }]}>Tripmates can add places, bookings and expenses. View-only links suit family following along. Links expire after 30 days.</Text>
        </View> : null}
      </ScrollView>
    </View>
  );
}
