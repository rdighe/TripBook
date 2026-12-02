// TripBook, native. The stack: trips (index), sign-in, the waitlist, a trip (its own tabs), and sheets.
// Face ID guards the app once a trip has been opened on this phone, and again after five minutes away.
import { Stack } from 'expo-router';
import { useFonts } from 'expo-font';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import { FONTS, Text } from '../components/Text';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { MenuHost } from '../components/Menu';
import { SessionMigration } from '../components/SessionMigration';
import { Icon } from '../components/ui';
import { loadSession, useSession } from '../lib/session';
import { kv } from '../lib/storage';
import { applyThemePref, useColors, useDark } from '../lib/theme';
import { startDemoTour } from '../lib/demoTour';

SplashScreen.preventAutoHideAsync().catch(() => {});
applyThemePref();
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});
const LOCK_AFTER_MS = 5 * 60 * 1000;

export default function RootLayout() {
  const c = useColors(), dark = useDark(), session = useSession();
  const [fontsLoaded, fontError] = useFonts(FONTS);
  const [migrated, setMigrated] = useState(() => kv.get('tb:migrated', false));
  const [locked, setLocked] = useState(() => kv.get('tb:hasTrip', false));
  const authing = useRef(false), bgAt = useRef(0);

  useEffect(() => { loadSession(); }, []);
  const ready = session !== undefined && (migrated || !!session) && (fontsLoaded || !!fontError);
  useEffect(() => { if (ready) { SplashScreen.hideAsync().catch(() => {}); startDemoTour(); } }, [ready]);

  const unlock = useCallback(async () => {
    if (authing.current) return;
    authing.current = true; bgAt.current = 0;
    try {
      const ok = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
      if (!ok) return setLocked(false);
      const res = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock TripBook', fallbackLabel: 'Use passcode' });
      setLocked(!res.success);
    } finally { authing.current = false; bgAt.current = 0; }
  }, []);
  useEffect(() => {
    if (locked) unlock();
    const sub = AppState.addEventListener('change', st => {
      if (st === 'background' && !authing.current) bgAt.current = Date.now();
      if (st !== 'active' || authing.current) return;
      const away = bgAt.current ? Date.now() - bgAt.current : 0; bgAt.current = 0;
      if (kv.get('tb:hasTrip', false) && away > LOCK_AFTER_MS) { setLocked(true); unlock(); }
    });
    return () => sub.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.ground }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {!migrated && session === null && <SessionMigration onDone={() => setMigrated(true)} />}
      {ready && (
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.ground } }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="signin" options={{ animation: 'fade' }} />
          <Stack.Screen name="waitlist" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="trip/[id]" />
          <Stack.Screen name="join/[code]" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.6, 1], sheetGrabberVisible: true }} />
          <Stack.Screen name="new-trip" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.55, 1], sheetGrabberVisible: true }} />
          <Stack.Screen name="members" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true }} />
          <Stack.Screen name="agents" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true }} />
          <Stack.Screen name="viewer" options={{ presentation: 'pageSheet' }} />
        </Stack>
      )}
      <MenuHost />
      {locked && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: c.ground, alignItems: 'center', justifyContent: 'center', gap: 18 }]}>
          <Icon name="lock.fill" size={34} color={c.ink3} />
          <Pressable onPress={unlock} style={{ borderRadius: 22, paddingHorizontal: 20, paddingVertical: 11, backgroundColor: c.pill }}>
            <Text style={{ color: c.ink, fontWeight: '700', fontSize: 16 }}>Unlock TripBook</Text>
          </Pressable>
        </View>
      )}
    </GestureHandlerRootView>
  );
}
