// An invite link (tripbook://join/<code>, or pasted): see the trip, then join it.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Text } from '../../components/Text';
import { RouteSketch } from '../../components/RouteSketch';
import { Button, Empty } from '../../components/ui';
import { fmtRange } from '../../core/trip';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { type, useColors } from '../../lib/theme';

export default function Join() {
  const c = useColors(), session = useSession(), { code } = useLocalSearchParams<{ code: string }>();
  const [inv, setInv] = useState<any>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!session) return;
    api(`/api/invites/${code}`).then(r => { if (r.member) { router.dismiss(); router.push(`/trip/${r.id}`); } else setInv(r); }).catch(e => setErr(e.message));
  }, [code, session]);
  if (session === null) return <View style={{ padding: 24 }}><Empty title="Sign in first" text="Sign in to TripBook, then open the invite link again." /></View>;
  const accept = async () => { setBusy(true); try { const r = await api(`/api/invites/${code}/accept`, { method: 'POST' }); router.dismiss(); router.push(`/trip/${r.id}`); } catch (e: any) { setErr(e.message); setBusy(false); } };
  return (
    <ScrollView style={{ backgroundColor: c.ground }} contentContainerStyle={{ padding: 22, gap: 16 }}>
      {err ? <Empty title="This invite can’t be opened" text={err} /> : !inv ? <Text style={{ color: c.ink3 }}>Opening invite…</Text> : <>
        <View style={{ height: 150, borderRadius: 20, backgroundColor: c.coralSoft, padding: 10 }}><RouteSketch points={[]} color={c.coral} w={400} h={196} /></View>
        <Text style={[type.xl, { color: c.ink }]}>{inv.title}</Text>
        <Text style={[type.sub, { color: c.ink2 }]}>{fmtRange(inv.start, inv.end)}</Text>
        <Text style={[type.body, { color: c.ink }]}>{inv.invitedBy || 'A tripmate'} invited you to plan this trip together{inv.role === 'viewer' ? '. You’ll be able to see everything but not make changes' : ''}.</Text>
        <Button title="Join trip" kind="black" wide busy={busy} onPress={accept} />
        <Button title="Not now" wide onPress={() => router.dismiss()} />
      </>}
    </ScrollView>
  );
}
