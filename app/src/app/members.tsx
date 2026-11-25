// Admins: who can use TripBook and FlightView. Approve or decline the waitlist, or take access away.
import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { Avatar, Button, Pill } from '../components/ui';
import { api } from '../lib/api';
import { type, useColors } from '../lib/theme';

type M = { id: number; name: string; email: string; created: number; status: string; admin?: boolean };
const when = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export default function Members() {
  const c = useColors();
  const [list, setList] = useState<M[] | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState<number | null>(null);
  const load = useCallback(async () => { try { setList((await api<{ members: M[] }>('/api/admin/members')).members); } catch (e: any) { setErr(e.message); } }, []);
  useEffect(() => { load(); }, [load]);
  const decide = async (m: M, to: string) => {
    const go = async () => { setBusy(m.id); try { await api(`/api/admin/members/${m.id}`, { method: 'POST', json: { status: to } }); } catch (e: any) { Alert.alert(e.message); } setBusy(null); load(); };
    if (to === 'denied' && m.status === 'active') Alert.alert(`Remove ${m.name || m.email}?`, 'Their trips and flights stay, but they can’t open the apps until you approve them again.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: go }]);
    else go();
  };
  const row = (m: M) => (
    <View key={m.id} style={[st.row, { borderColor: c.line }]}>
      <Avatar m={m} size={38} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.s, { color: c.ink }]} numberOfLines={1}>{m.name || m.email}</Text>
        <Text style={[type.foot, { color: c.ink2 }]} numberOfLines={1}>{m.email} · joined {when(m.created)}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {m.admin ? <Pill text="Admin" /> : m.status === 'waiting' ? <>
          <Button small kind="black" title="Approve" busy={busy === m.id} onPress={() => decide(m, 'active')} />
          <Button small title="Decline" disabled={busy === m.id} onPress={() => decide(m, 'denied')} />
        </> : m.status === 'active' ? <Button small title="Remove" busy={busy === m.id} onPress={() => decide(m, 'denied')} />
          : <Button small kind="black" title="Approve" busy={busy === m.id} onPress={() => decide(m, 'active')} />}
      </View>
    </View>
  );
  const sec = (title: string, ms: M[], empty: string) => (
    <View style={{ marginTop: 18 }}>
      <Text style={[type.m, { color: c.ink, marginBottom: 4 }]}>{title}{ms.length ? <Text style={{ color: c.ink3 }}>  {ms.length}</Text> : null}</Text>
      {ms.length ? ms.map(row) : empty ? <Text style={[type.sub, { color: c.ink3 }]}>{empty}</Text> : null}
    </View>
  );
  return (
    <ScrollView style={{ backgroundColor: c.ground }} contentContainerStyle={{ padding: 22, paddingBottom: 40 }}>
      <Text style={[type.xl, { color: c.ink }]}>Members</Text>
      <Text style={[type.sub, { color: c.ink2, marginTop: 4 }]}>Who can use TripBook and FlightView.</Text>
      {err ? <Text style={{ color: c.red, marginTop: 16 }}>{err}</Text> : !list ? <Text style={{ color: c.ink3, marginTop: 16 }}>Loading…</Text> : <>
        {sec('Waiting for approval', list.filter(m => m.status === 'waiting'), 'Nobody is waiting.')}
        {sec('Members', list.filter(m => m.status === 'active'), 'No members yet.')}
        {list.some(m => m.status === 'denied') ? sec('Declined', list.filter(m => m.status === 'denied'), '') : null}
      </>}
    </ScrollView>
  );
}
const st = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth } });
