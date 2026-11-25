// Trips: upcoming and past, with each trip's cover (or its route), when it starts, and who's on it.
import { Image } from 'expo-image';
import { SvgXml } from 'react-native-svg';
import { LOGO_SVG } from '../components/logoSvg';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActionSheetIOS, Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteSketch } from '../components/RouteSketch';
import { Avatar, Avatars, Button, Empty, Icon, tap } from '../components/ui';
import { bigger, daysUntil, fmtRange } from '../core/trip';
import { api, authHeader, SERVER } from '../lib/api';
import { saveSession, useSession } from '../lib/session';
import { kv } from '../lib/storage';
import { type, useColors } from '../lib/theme';

type TripRow = { id: string; title: string; start: string; end: string; role: string; members: any[]; cover?: { url?: string }; route?: [number, number][] };

export default function Trips() {
  const session = useSession(), c = useColors(), insets = useSafeAreaInsets();
  const [trips, setTrips] = useState<TripRow[] | null>(() => kv.get('tb:c:trips', null));
  const [me, setMe] = useState<any>(() => kv.get('tb:c:me', null));
  const [waiting, setWaiting] = useState(0), [refreshing, setRefreshing] = useState(false), [err, setErr] = useState('');

  const load = useCallback(async () => {
    try { const r = await api<{ trips: TripRow[] }>('/api/trips'); setTrips(r.trips); kv.set('tb:c:trips', r.trips); setErr(''); }
    catch (e: any) { if (!e.waitlist) setErr(e.message); if (!trips) setTrips([]); }
    try {
      const { user } = await api('/api/me'); setMe(user); kv.set('tb:c:me', user);
      if (user?.admin) setWaiting((await api<{ members: any[] }>('/api/admin/members')).members.filter(m => m.status === 'waiting').length);
    } catch {}
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => { if (session) load(); }, [session, load]));

  if (session === null) return <Redirect href="/signin" />;
  const today = new Date().toISOString().slice(0, 10);
  const up = (trips || []).filter(t => t.end >= today).sort((a, b) => a.start.localeCompare(b.start));
  const past = (trips || []).filter(t => t.end < today).sort((a, b) => b.start.localeCompare(a.start));

  const account = () => {
    tap();
    const items = [...(me?.admin ? [['Members', 'members']] : []), ['Join a trip with a link', 'join'], ['Sign out', 'out'], ['Delete account', 'del'], ['Cancel', 'cancel']];
    ActionSheetIOS.showActionSheetWithOptions({ title: session?.name || session?.email, message: me?.admin && waiting ? `${waiting} waiting for approval` : undefined,
      options: items.map(i => i[0]), cancelButtonIndex: items.length - 1, destructiveButtonIndex: items.findIndex(i => i[1] === 'del') }, i => {
      const a = items[i]?.[1];
      if (a === 'members') router.push('/members');
      if (a === 'join') Alert.prompt('Join a trip', 'Paste the invite link a tripmate sent you.', v => { const code = (v || '').trim().split('/').pop(); if (code && /^[a-f0-9]{8,40}$/.test(code)) router.push(`/join/${code}`); });
      if (a === 'out') saveSession(null).then(() => router.replace('/signin'));
      if (a === 'del') Alert.alert('Delete your TripBook account?', 'Trips only you are on are deleted. Trips you share stay with your tripmates.', [{ text: 'Cancel', style: 'cancel' },
        { text: 'Delete account', style: 'destructive', onPress: async () => {
          try { await fetch(SERVER + '/api/me', { method: 'DELETE', headers: { Authorization: authHeader() } }); } catch {}
          kv.del('tb:c:trips'); await saveSession(null); router.replace('/signin');
        } }]);
    });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <View style={st.top}>
          <View style={st.brand} accessibilityRole="header" accessibilityLabel="TripBook"><SvgXml xml={LOGO_SVG} width={62} height={37} /><Text style={[st.brandText, { color: c.ink }]}>TripBook</Text></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable onPress={() => Linking.openURL('flightview://').catch(() => Linking.openURL('https://flightview.rohandighe1.workers.dev/'))} accessibilityLabel="Go to FlightView" hitSlop={8}
              style={[st.fv, { backgroundColor: '#1B1A17' }]}><Text style={st.fvText}>GO TO FLIGHTVIEW</Text><Icon name="arrow.right" size={12} color="#D9472F" weight="bold" /></Pressable>
            <Pressable onPress={account} accessibilityLabel="Account" hitSlop={6}>
              <Avatar m={{ name: session?.name, email: session?.email }} size={38} />
              {waiting ? <View style={[st.badge, { backgroundColor: c.coral, borderColor: c.ground }]}><Text style={st.badgeText}>{waiting}</Text></View> : null}
            </Pressable>
          </View>
        </View>
        {err ? <Text style={{ color: c.ink2, paddingHorizontal: 20, marginBottom: 8 }}>{err}</Text> : null}
        <Text style={[type.l, st.h, { color: c.ink }]}>{up.length ? 'Upcoming trips' : 'Your trips'}</Text>
        {trips && !trips.length ? <View style={{ paddingHorizontal: 18 }}><Empty title="Where to next?" text="Plan a trip, or open an invite link from a friend." /></View> : null}
        <View style={st.grid}>{up.map(t => <TripCard key={t.id} t={t} />)}</View>
        {past.length ? <><Text style={[type.l, st.h, { color: c.ink, marginTop: 18 }]}>Past trips</Text><View style={st.grid}>{past.map(t => <TripCard key={t.id} t={t} />)}</View></> : null}
      </ScrollView>
      <View style={[st.fab, { bottom: insets.bottom + 16 }]} pointerEvents="box-none">
        <Pressable style={({ pressed }) => [st.fabBtn, { backgroundColor: c.black, opacity: pressed ? 0.85 : 1 }]} onPress={() => { tap(); router.push('/new-trip'); }} accessibilityRole="button">
          <Icon name="plus" size={18} color={c.onBlack} weight="bold" /><Text style={[st.fabText, { color: c.onBlack }]}>Plan new trip</Text>
        </Pressable>
      </View>
    </View>
  );
}

function TripCard({ t }: { t: TripRow }) {
  const c = useColors();
  const left = daysUntil(t.start), end = daysUntil(t.end);
  const when = left > 0 ? (left === 1 ? 'Tomorrow' : `In ${left} days`) : end >= 0 ? 'Happening now' : '';
  return (
      <Pressable onPress={() => { tap(); router.push(`/trip/${t.id}`); }} accessibilityRole="button" style={({ pressed }) => [st.card, { backgroundColor: c.paper, transform: [{ scale: pressed ? 0.985 : 1 }] }]}>
        <View style={[st.pic, { backgroundColor: c.coralSoft }]}>
          {t.cover?.url ? <Image source={{ uri: bigger(t.cover.url, 960) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} cachePolicy="disk" />
            : <View style={{ flex: 1, padding: 10 }}><RouteSketch points={t.route || []} color={c.coral} w={400} h={196} pad={26} fill={c.coralSoft} /></View>}
          {when ? <View style={st.when}><Text style={st.whenText}>{when}</Text></View> : null}
        </View>
        <View style={st.meta}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[type.m, { color: c.ink }]} numberOfLines={1}>{t.title}</Text>
            <Text style={[type.sub, { color: c.ink2, marginTop: 2 }]}>{fmtRange(t.start, t.end)}</Text>
          </View>
          <Avatars people={t.members || []} ring={c.paper} size={28} />
        </View>
      </Pressable>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingBottom: 14 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandText: { fontSize: 24, fontWeight: '800', letterSpacing: -0.6 },
  fv: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 10, borderRadius: 8 },
  fvText: { color: '#D9472F', fontSize: 11, fontWeight: '800', letterSpacing: 2.2, fontFamily: 'Menlo' },
  badge: { position: 'absolute', top: -4, right: -6, minWidth: 19, height: 19, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  h: { paddingHorizontal: 20, marginBottom: 12, marginTop: 6 },
  grid: { paddingHorizontal: 16, gap: 16 },
  card: { borderRadius: 22, overflow: 'hidden', shadowColor: '#111827', shadowOpacity: 0.08, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
  pic: { height: 190, overflow: 'hidden' },
  when: { position: 'absolute', left: 12, top: 12, backgroundColor: 'rgba(17,24,39,.72)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  whenText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  fab: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  fabBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 56, borderRadius: 28, paddingHorizontal: 24, shadowColor: '#111827', shadowOpacity: 0.2, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  fabText: { fontSize: 17, fontWeight: '700' },
});
