// AI agents connected to TripBook and FlightView over MCP (server/mcp/): how to connect one, and the ones connected,
// each of which can be disconnected. As web/shell.js agentsSheet.
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { Button, Icon, tap } from '../components/ui';
import { api } from '../lib/api';
import { type, useColors } from '../lib/theme';

type A = { id: string; name: string; canAdd: boolean; connected: number };
const when = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export default function Agents() {
  const c = useColors();
  const [data, setData] = useState<{ agents: A[]; url: string | null } | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [tick, setTick] = useState(0);
  const load = useCallback(() => setTick(t => t + 1), []);
  useEffect(() => {
    let live = true;
    api<{ agents: A[]; url: string | null }>('/api/me/agents').then(d => { if (live) { setData(d); setErr(''); } }).catch((e: any) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [tick]);
  const copy = async () => { if (!data?.url) return; tap(); await Clipboard.setStringAsync(data.url); Alert.alert('Copied', data.url); };
  const off = (a: A) => Alert.alert(`Disconnect ${a.name}?`, 'It can no longer read or add to your trips and flights. What it added stays.', [{ text: 'Cancel', style: 'cancel' },
    { text: 'Disconnect', style: 'destructive', onPress: async () => { setBusy(a.id); try { await api(`/api/me/agents/${encodeURIComponent(a.id)}`, { method: 'DELETE' }); } catch (e: any) { Alert.alert(e.message); } setBusy(''); load(); } }]);
  return (
    <ScrollView style={{ backgroundColor: c.ground }} contentContainerStyle={{ padding: 22, paddingBottom: 40 }}>
      <Text style={[type.xl, { color: c.ink }]}>Connected AI agents</Text>
      <Text style={[type.sub, { color: c.ink2, marginTop: 6 }]}>Let an AI app (Claude, ChatGPT and others that connect to MCP servers) read your trips and flights, and add bookings and plans from your emails. In the app, add a custom connector with this address, then sign in and choose what it may do.</Text>
      {data?.url ? <View style={[st.url, { backgroundColor: c.paper }]}>
        <Text selectable style={{ flex: 1, color: c.ink, fontFamily: 'Menlo', fontSize: 13 }} numberOfLines={1}>{data.url}</Text>
        <Button small title="Copy" onPress={copy} />
      </View> : null}
      <Text style={[type.foot, { color: c.ink3, marginTop: 10 }]}>An agent can add things but never change or delete them. What it adds shows as added by your agent, and you can delete it like anything else.</Text>
      <Text style={[type.m, { color: c.ink, marginTop: 24, marginBottom: 4 }]}>Connected</Text>
      {err ? <Text style={{ color: c.red }}>{err}</Text> : !data ? <Text style={{ color: c.ink3 }}>Loading…</Text> : !data.agents.length ? <Text style={[type.sub, { color: c.ink3 }]}>No agents connected.</Text> :
        data.agents.map(a => (
          <View key={a.id} style={[st.row, { borderColor: c.line }]}>
            <Icon name="sparkles" size={20} color={c.coral} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[type.s, { color: c.ink }]} numberOfLines={1}>{a.name}</Text>
              <Text style={[type.foot, { color: c.ink2 }]}>{a.canAdd ? 'Can read and add' : 'Can read'} · connected {when(a.connected)}</Text>
            </View>
            <Button small kind="danger" title="Disconnect" busy={busy === a.id} onPress={() => off(a)} />
          </View>))}
    </ScrollView>
  );
}
const st = StyleSheet.create({
  url: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, paddingLeft: 14, paddingRight: 8, paddingVertical: 8, marginTop: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
});
