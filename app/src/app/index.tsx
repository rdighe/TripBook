// Trips: upcoming and past, with each trip's cover (or its route), when it starts, and who's on it.
import { Image } from 'expo-image';
import { SvgXml } from 'react-native-svg';
import { LOGO_SVG } from '../components/logoSvg';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteSketch } from '../components/RouteSketch';
import { Avatar, Avatars, Button, Empty, Icon, tap } from '../components/ui';
import { bigger, daysUntil, fmtRange } from '../core/trip';
import { api, authHeader, SERVER } from '../lib/api';
import { saveSession, useSession } from '../lib/session';
import { kv } from '../lib/storage';
import { getThemePref, THEME_LABEL, type, useColors } from '../lib/theme';
import { appearanceMenu, showMenu } from '../components/Menu';
import { SwipeDelete } from '../components/Swipe';
import { AGENTS_INTRO } from '../lib/agents';

type TripRow = { id: string; title: string; start: string; end: string; role: string; members: any[]; cover?: { url?: string }; route?: [number, number][] };

export default function Trips() {
  const session = useSession(), c = useColors(), insets = useSafeAreaInsets();
  const [trips, setTrips] = useState<TripRow[] | null>(() => kv.get('tb:c:trips', null));
  const [me, setMe] = useState<any>(() => kv.get('tb:c:me', null));
  const [waiting, setWaiting] = useState(0), [refreshing, setRefreshing] = useState(false), [err, setErr] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await api<{ trips: TripRow[] }>('/api/trips'); setTrips(r.trips); kv.set('tb:c:trips', r.trips); setErr('');
      // Once, the first time the app opens signed in: how to use TripBook from Claude or ChatGPT.
      if (!kv.get(AGENTS_INTRO, false)) { kv.set(AGENTS_INTRO, true); setTimeout(() => router.push('/agents?intro=1'), 600); }
    }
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

  const account = () => showMenu({ title: session?.name || session?.email, message: me?.admin && waiting ? `${waiting} waiting for approval` : session?.name ? session?.email : undefined, items: [
    { label: 'Connect your AI assistant', sub: 'Use your trips and flights from Claude or ChatGPT', icon: 'sparkles', color: c.coral, onPress: () => router.push('/agents') },
    { label: 'Go to FlightView', sub: 'Your flights, live', icon: 'airplane', color: '#D9472F', onPress: () => Linking.openURL('flightview://').catch(() => Linking.openURL('https://flightview.rohandighe1.workers.dev/')) },
    { label: 'Appearance', sub: THEME_LABEL[getThemePref()], icon: 'circle.lefthalf.filled', color: c.purple, onPress: appearanceMenu },
    me?.admin ? { label: 'Members', sub: waiting ? `${waiting} waiting for approval` : 'Who can use TripBook and FlightView', icon: 'person.badge.key.fill', color: c.blue, onPress: () => router.push('/members') } : null,
    { label: 'Join a trip with a link', icon: 'link', color: '#0b7285', onPress: () => Alert.prompt('Join a trip', 'Paste the invite link a tripmate sent you.', v => { const code = (v || '').trim().split('/').pop(); if (code && /^[a-f0-9]{8,40}$/.test(code)) router.push(`/join/${code}`); }) },
    { header: 'Account' },
    { label: 'Sign out', icon: 'rectangle.portrait.and.arrow.right', onPress: () => saveSession(null).then(() => router.replace('/signin')) },
    { label: 'Delete account', sub: 'Trips only you are on are deleted', icon: 'trash.fill', destructive: true, onPress: () => Alert.alert('Delete your TripBook account?', 'Trips only you are on are deleted. Trips you share stay with your tripmates.', [{ text: 'Cancel', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: async () => {
        try { await fetch(SERVER + '/api/me', { method: 'DELETE', headers: { Authorization: authHeader() } }); } catch {}
        kv.del('tb:c:trips'); await saveSession(null); router.replace('/signin');
      } }]) },
  ] });
  /** Leave a trip (or, as its owner, delete it) by swiping its card. */
  const removeTrip = (t: TripRow) => {
    const owner = t.role === 'owner';
    Alert.alert(owner ? `Delete “${t.title}”?` : `Leave “${t.title}”?`, owner ? 'It is deleted for everyone on the trip. This can’t be undone.' : 'You can rejoin with an invite link.', [{ text: 'Cancel', style: 'cancel' },
      { text: owner ? 'Delete trip' : 'Leave', style: 'destructive', onPress: async () => {
        try { await api(owner ? `/api/trips/${t.id}` : `/api/trips/${t.id}/leave`, { method: owner ? 'DELETE' : 'POST' }); await load(); } catch (e: any) { Alert.alert(e.message); }
      } }]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <View style={st.top}>
          <View style={st.brand} accessibilityRole="header" accessibilityLabel="TripBook"><SvgXml xml={LOGO_SVG} width={62} height={37} /><Text style={[st.brandText, { color: c.ink }]}>TripBook</Text></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable onPress={account} accessibilityLabel="Account" hitSlop={6}>
              <Avatar m={{ name: session?.name, email: session?.email }} size={38} />
              {waiting ? <View style={[st.badge, { backgroundColor: c.coral, borderColor: c.ground }]}><Text style={st.badgeText}>{waiting}</Text></View> : null}
            </Pressable>
          </View>
        </View>
        {err ? <Text style={{ color: c.ink2, paddingHorizontal: 20, marginBottom: 8 }}>{err}</Text> : null}
        <Text style={[type.l, st.h, { color: c.ink }]}>{up.length ? 'Upcoming trips' : 'Your trips'}</Text>
        {trips && !trips.length ? <View style={{ paddingHorizontal: 18 }}><Empty title="Where to next?" text="Plan a trip, or open an invite link from a friend." /></View> : null}
        <View style={st.grid}>{up.map(t => <SwipeDelete key={t.id} radius={22} label={t.role === 'owner' ? 'Delete' : 'Leave'} icon={t.role === 'owner' ? 'trash.fill' : 'rectangle.portrait.and.arrow.right'} onDelete={() => removeTrip(t)}><TripCard t={t} /></SwipeDelete>)}</View>
        {past.length ? <><Text style={[type.l, st.h, { color: c.ink, marginTop: 18 }]}>Past trips</Text><View style={st.grid}>{past.map(t => <SwipeDelete key={t.id} radius={22} label={t.role === 'owner' ? 'Delete' : 'Leave'} icon={t.role === 'owner' ? 'trash.fill' : 'rectangle.portrait.and.arrow.right'} onDelete={() => removeTrip(t)}><TripCard t={t} /></SwipeDelete>)}</View></> : null}
        {trips ? <Pressable onPress={() => { tap(); router.push('/agents'); }} accessibilityRole="button" style={({ pressed }) => [st.agent, { backgroundColor: c.paper, opacity: pressed ? 0.85 : 1 }]}>
          <Icon name="sparkles" size={22} color={c.coral} />
          <View style={{ flex: 1 }}><Text style={[type.s, { color: c.ink }]}>Connect your AI assistant</Text><Text style={[type.foot, { color: c.ink2, marginTop: 2 }]}>Ask Claude or ChatGPT about your trips, or have it add bookings from your emails.</Text></View>
          <Icon name="chevron.right" size={14} color={c.ink3} />
        </Pressable> : null}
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
  badge: { position: 'absolute', top: -4, right: -6, minWidth: 19, height: 19, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  h: { paddingHorizontal: 20, marginBottom: 12, marginTop: 6 },
  grid: { paddingHorizontal: 16, gap: 16 },
  card: { borderRadius: 22, overflow: 'hidden', shadowColor: '#111827', shadowOpacity: 0.08, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
  pic: { height: 190, overflow: 'hidden' },
  when: { position: 'absolute', left: 12, top: 12, backgroundColor: 'rgba(17,24,39,.72)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  whenText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  agent: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginTop: 24, padding: 16, borderRadius: 18 },
  fab: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  fabBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 56, borderRadius: 28, paddingHorizontal: 24, shadowColor: '#111827', shadowOpacity: 0.2, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  fabText: { fontSize: 17, fontWeight: '700' },
});
