// New accounts wait here until an admin approves them (server/auth.js). Coming back to the app checks again.
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, AppState, View } from 'react-native';
import { Text } from '../components/Text';
import { Button } from '../components/ui';
import { api, authHeader, SERVER } from '../lib/api';
import { getSession, saveSession } from '../lib/session';
import { type, useColors } from '../lib/theme';

export default function Waitlist() {
  const c = useColors(), { status } = useLocalSearchParams<{ status?: string }>(), denied = status === 'denied';
  const [busy, setBusy] = useState(false), me = getSession();
  const check = async () => {
    setBusy(true);
    try { const { user } = await api('/api/me'); if (user?.status === 'active') router.replace('/'); } catch {}
    setBusy(false);
  };
  useEffect(() => { const sub = AppState.addEventListener('change', st => st === 'active' && check()); return () => sub.remove(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const signOut = async () => { await saveSession(null); router.replace('/signin'); };
  const del = () => Alert.alert('Delete your account?', 'You leave the waitlist, and nothing is kept.', [{ text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => { try { await fetch(SERVER + '/api/me', { method: 'DELETE', headers: { Authorization: authHeader() } }); } catch {} signOut(); } }]);
  return (
    <View style={{ flex: 1, backgroundColor: c.ground, justifyContent: 'center', padding: 24 }}>
      <View style={{ backgroundColor: c.paper, borderRadius: 26, padding: 26, gap: 12 }}>
        <Image source={require('../../assets/brand-192.png')} style={{ width: 56, height: 56, borderRadius: 14 }} />
        <Text style={[type.xl, { color: c.ink }]}>{denied ? 'No access yet' : 'You’re on the waitlist'}</Text>
        <Text style={[type.body, { color: c.ink2 }]}>{denied ? 'This account hasn’t been given access to TripBook and FlightView.' : 'Thanks for signing up. TripBook and FlightView are invite-only for now: you’ll get in as soon as your account is approved.'}</Text>
        <Text style={[type.foot, { color: c.ink3 }]}>Signed in as {me?.email || me?.name || 'you'}</Text>
        <View style={{ gap: 10, marginTop: 8 }}>
          <Button title="Check again" kind="black" wide busy={busy} onPress={check} />
          <Button title="Sign out" wide onPress={signOut} />
          <View style={{ alignItems: 'center' }}><Button title="Delete my account" kind="link" onPress={del} /></View>
        </View>
      </View>
    </View>
  );
}
