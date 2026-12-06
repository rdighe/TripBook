// AI agents connected to TripBook and FlightView over MCP (server/mcp/): how to connect one, and the ones connected,
// each of which can be disconnected. As web/shell.js agentsSheet. With ?intro=1 it is the one-time introduction the
// trips screen opens on first launch. Claude takes an install link that opens its "Add custom connector" with the name
// and address filled in; ChatGPT has no such link, so its button opens its Apps & Connectors settings.
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { Button, Icon, tap } from '../components/ui';
import { api } from '../lib/api';
import { type, useColors } from '../lib/theme';
import { MCP_URL } from '../lib/agents';

type A = { id: string; name: string; canAdd: boolean; canEdit?: boolean; connected: number };


const claudeAdd = (u: string) => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent('TripBook & FlightView')}&connectorUrl=${encodeURIComponent(u)}`;
const CHATGPT_ADD = 'https://chatgpt.com/#settings/Connectors';
const STEPS: [string, string][] = [
  ['Claude', 'The button opens Claude’s “Add custom connector” with everything filled in. Tap Add, then Connect.'],
  ['ChatGPT', 'In Apps & Connectors, turn on Developer mode under Advanced settings, choose Create, and paste the address below (authentication: OAuth).'],
  ['Any other AI app', 'that connects to MCP servers: add a custom connector with this address.'],
  ['Then', 'sign in with your TripBook account and choose what it may do: read, add, and change and delete.'],
];
const when = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export default function Agents() {
  const c = useColors(), intro = useLocalSearchParams<{ intro?: string }>().intro === '1';
  const [data, setData] = useState<{ agents: A[]; url: string | null } | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [tick, setTick] = useState(0);
  const load = useCallback(() => setTick(t => t + 1), []);
  useEffect(() => {
    let live = true;
    api<{ agents: A[]; url: string | null }>('/api/me/agents').then(d => { if (live) { setData(d); setErr(''); } }).catch((e: any) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [tick]);
  const url = data?.url || MCP_URL;
  const copy = async () => { tap(); await Clipboard.setStringAsync(url); Alert.alert('Copied', url); };
  const open = (u: string) => Linking.openURL(u).catch(() => Alert.alert('Couldn’t open the link', u));
  const off = (a: A) => Alert.alert(`Disconnect ${a.name}?`, 'It can no longer read or add to your trips and flights. What it added stays.', [{ text: 'Cancel', style: 'cancel' },
    { text: 'Disconnect', style: 'destructive', onPress: async () => { setBusy(a.id); try { await api(`/api/me/agents/${encodeURIComponent(a.id)}`, { method: 'DELETE' }); } catch (e: any) { Alert.alert(e.message); } setBusy(''); load(); } }]);
  return (
    <ScrollView style={{ backgroundColor: c.ground }} contentContainerStyle={{ padding: 22, paddingBottom: 40 }}>
      <Text style={[type.xl, { color: c.ink }]}>{intro ? 'New: use TripBook from your AI' : 'Connect your AI assistant'}</Text>
      <Text style={[type.sub, { color: c.ink2, marginTop: 6 }]}>Ask Claude or ChatGPT about your plans (“when do we land in Lisbon?”), or forward it a booking email and have it add the reservation and flights for you.</Text>
      <View style={{ gap: 10, marginTop: 16 }}>
        <Button wide kind="black" icon="sparkles" title="Add to Claude" onPress={() => open(claudeAdd(url))} />
        <Button wide icon="sparkles" title="Add to ChatGPT" onPress={() => open(CHATGPT_ADD)} />
      </View>
      <View style={{ gap: 8, marginTop: 16 }}>
        {STEPS.map(([b, t], i) => <Text key={b} style={[type.sub, { color: c.ink2 }]}>{i + 1}.  <Text style={{ fontWeight: '700', color: c.ink }}>{b}</Text>{t.startsWith('that') || t.startsWith('sign') ? ' ' : ': '}{t}</Text>)}
      </View>
      <View style={[st.url, { backgroundColor: c.paper }]}>
        <Text selectable style={{ flex: 1, color: c.ink, fontFamily: 'Menlo', fontSize: 13 }} numberOfLines={1}>{url}</Text>
        <Button small title="Copy" onPress={copy} />
      </View>
      <Text style={[type.foot, { color: c.ink3, marginTop: 10 }]}>An agent changes or deletes things only when you ask it to, and only if you let it when connecting. What it adds or changes shows as done by your agent in the trip’s activity. Disconnect it any time here, under Connect your AI assistant in your account menu.</Text>
      {intro ? <View style={{ marginTop: 18 }}><Button wide title="Not now" onPress={() => router.back()} /></View> : <>
      <Text style={[type.m, { color: c.ink, marginTop: 24, marginBottom: 4 }]}>Connected</Text>
      {err ? <Text style={{ color: c.red }}>{err}</Text> : !data ? <Text style={{ color: c.ink3 }}>Loading…</Text> : !data.agents.length ? <Text style={[type.sub, { color: c.ink3 }]}>No agents connected yet.</Text> :
        data.agents.map(a => (
          <View key={a.id} style={[st.row, { borderColor: c.line }]}>
            <Icon name="sparkles" size={20} color={c.coral} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[type.s, { color: c.ink }]} numberOfLines={1}>{a.name}</Text>
              <Text style={[type.foot, { color: c.ink2 }]}>{a.canEdit ? 'Can read, add and change' : a.canAdd ? 'Can read and add' : 'Can read'} · connected {when(a.connected)}</Text>
            </View>
            <Button small kind="danger" title="Disconnect" busy={busy === a.id} onPress={() => off(a)} />
          </View>))}
      </>}
    </ScrollView>
  );
}
const st = StyleSheet.create({
  url: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, paddingLeft: 14, paddingRight: 8, paddingVertical: 8, marginTop: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
});
