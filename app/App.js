// TripBook iOS app: a native shell around the bundled TripBook web app (app/web/bundle.js).
// Native extras: Google and Apple sign-in, Face ID lock, local reminders, viewing/sharing PDFs and files, the share sheet
// for invites, and opening links in the right app.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Notifications from 'expo-notifications';
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as SplashScreen from 'expo-splash-screen';
import * as WebBrowser from 'expo-web-browser';
import * as AppleAuthentication from 'expo-apple-authentication';
import html from './web/bundle';

// The page runs at this origin so storage, crypto and document downloads work. The HTML itself is bundled,
// so the app opens offline. Keep in sync with server/wrangler.toml (the tripbook Worker).
const BASE_URL = 'https://tripbook.rohandighe1.workers.dev/';
const API = BASE_URL.replace(/\/$/, '');
const AUTH_RETURN = 'tripbook://auth';
const LOCK_AFTER_MS = 5 * 60 * 1000; // ask for Face ID again after five minutes in the background

SplashScreen.preventAutoHideAsync().catch(() => {});
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

const safeName = n => String(n || 'file').replace(/[^\w .()-]+/g, '').slice(0, 80) || 'file';
async function writeTemp(name, b64) {
  const uri = FS.cacheDirectory + Date.now() + '-' + safeName(name);
  await FS.writeAsStringAsync(uri, b64, { encoding: FS.EncodingType.Base64 });
  return uri;
}

async function scheduleReminders(items) {
  const perm = await Notifications.getPermissionsAsync();
  let granted = perm.granted;
  if (!granted && perm.canAskAgain) granted = (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) return;
  await Notifications.cancelAllScheduledNotificationsAsync();
  // iOS keeps at most 64 pending notifications; schedule the soonest 60.
  for (const r of items.filter(r => r.at > Date.now()).slice(0, 60)) {
    await Notifications.scheduleNotificationAsync({
      identifier: r.id,
      content: { title: r.title, body: r.body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(r.at) },
    });
  }
}

// Google: the server runs the OAuth flow in the system browser (Google blocks sign-in inside web views) and
// returns to tripbook://auth#token=… (server/auth.js). Apple: native sheet, then the server verifies the token.
async function signInGoogle() {
  const res = await WebBrowser.openAuthSessionAsync(`${API}/api/auth/google/start?redirect=${encodeURIComponent(AUTH_RETURN)}`, AUTH_RETURN);
  if (res.type !== 'success') return null;
  const p = new URLSearchParams(res.url.split('#')[1] || '');
  if (!p.get('token')) throw new Error(p.get('error') || 'Sign-in failed; try again');
  return { token: p.get('token'), email: p.get('email') || '', name: p.get('name') || '' };
}
async function signInApple() {
  let c;
  try { c = await AppleAuthentication.signInAsync({ requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL, AppleAuthentication.AppleAuthenticationScope.FULL_NAME] }); }
  catch (e) { if (e?.code === 'ERR_REQUEST_CANCELED') return null; throw e; }
  if (!c.identityToken) throw new Error('Apple sign-in failed; try again');
  const r = await fetch(`${API}/api/auth/apple`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identityToken: c.identityToken, givenName: c.fullName?.givenName || '' }) });
  const b = await r.json().catch(() => null);
  if (!r.ok || !b?.token) throw new Error(b?.error || 'Apple sign-in failed; try again');
  return b;
}

export default function App() {
  const [locked, setLocked] = useState(false);
  const [checking, setChecking] = useState(true);
  const [viewer, setViewer] = useState(null); // { uri, name }
  const [dark, setDark] = useState(false);
  const hasTrip = useRef(false);
  const web = useRef(null);
  const send = (fn, arg) => web.current?.injectJavaScript(`window.${fn} && window.${fn}(${JSON.stringify(arg)}); true;`);
  const bgAt = useRef(0);
  const authing = useRef(false);

  // One Face ID prompt at a time. The prompt itself sends the app to "inactive" and back to "active", so the
  // background timer is cleared before asking; otherwise coming back from the prompt would ask again, in a loop.
  const unlock = useCallback(async () => {
    if (authing.current) return;
    authing.current = true; bgAt.current = 0;
    try {
      const ok = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
      if (!ok) { setLocked(false); return; }
      const res = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock TripBook', fallbackLabel: 'Use passcode' });
      setLocked(!res.success);
    } finally { authing.current = false; bgAt.current = 0; }
  }, []);

  // Face ID on launch (once a trip has been opened on this phone) and after time in the background.
  useEffect(() => {
    (async () => {
      const flag = await FS.readAsStringAsync(FS.documentDirectory + 'has-trip').catch(() => '');
      hasTrip.current = flag === '1';
      if (hasTrip.current) { setLocked(true); await unlock(); }
      setChecking(false);
      SplashScreen.hideAsync().catch(() => {});
    })();
    const sub = AppState.addEventListener('change', s => {
      if (s === 'background' && !authing.current) bgAt.current = Date.now();
      if (s !== 'active' || authing.current) return;
      const away = bgAt.current ? Date.now() - bgAt.current : 0; bgAt.current = 0;
      if (hasTrip.current && away > LOCK_AFTER_MS) { setLocked(true); unlock(); }
    });
    // Invite links opened on the phone: tripbook://join/<code> or https://…/join/<code>.
    const onUrl = ({ url }) => { const m = /\/join\/([a-f0-9]{8,40})/.exec(url || ''); if (m) web.current?.injectJavaScript(`localStorage.setItem('tb:join', ${JSON.stringify(m[1])}); location.replace('/'); true;`); };
    Linking.getInitialURL().then(u => u && setTimeout(() => onUrl({ url: u }), 1500));
    const linkSub = Linking.addEventListener('url', onUrl);
    return () => { sub.remove(); linkSub.remove(); };
  }, [unlock]);

  const onMessage = useCallback(async e => {
    let m; try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    try {
      if (m.type === 'unlocked' && !hasTrip.current) { hasTrip.current = true; await FS.writeAsStringAsync(FS.documentDirectory + 'has-trip', '1'); }
      if (m.type === 'reminders' && Array.isArray(m.items)) await scheduleReminders(m.items);
      if (m.type === 'signin') {
        try {
          const s = m.provider === 'apple' ? (Platform.OS === 'ios' ? await signInApple() : null) : await signInGoogle();
          if (s) send('tbSignedIn', s);
        } catch (err) { send('tbSignInError', String(err?.message || err)); }
      }
      if (m.type === 'theme') setDark(!!m.dark);
      if (m.type === 'openFlightView') await Linking.openURL('flightview://').catch(() => Linking.openURL('https://flightview.rohandighe1.workers.dev/'));
      if (m.type === 'share') await Share.share({ message: m.message, url: m.url, title: m.title });
      if (m.type === 'open') {
        const uri = await writeTemp(m.name, m.b64);
        if (/pdf|image|text/.test(m.mime)) setViewer({ uri, name: m.name });
        else await Sharing.shareAsync(uri, { mimeType: m.mime });
      }
      if (m.type === 'save') { const uri = await writeTemp(m.name, m.b64); await Sharing.shareAsync(uri, { mimeType: m.mime, dialogTitle: m.name }); }
    } catch (err) { console.warn('TripBook bridge', m.type, err); }
  }, []);

  // Keep the app inside the page; send everything else (Maps, Gmail, phone, WhatsApp) to iOS.
  const onNav = useCallback(req => {
    const u = req.url || '';
    if (u.startsWith(BASE_URL) || u.startsWith('about:') || u.startsWith('blob:') || u.startsWith('data:')) return true;
    Linking.openURL(u).catch(() => {});
    return false;
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View style={[styles.fill, dark && { backgroundColor: "#0e0f11" }]}>
        <WebView
          ref={web}
          source={{ html, baseUrl: BASE_URL }}
          originWhitelist={['*']}
          onMessage={onMessage}
          onShouldStartLoadWithRequest={onNav}
          setSupportMultipleWindows={false}
          javaScriptEnabled
          domStorageEnabled
          allowsBackForwardNavigationGestures={false}
          allowsInlineMediaPlayback
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustContentInsets={false}
          style={styles.fill}
        />
        {(locked || checking) && (
          <View style={styles.lock}>
            {!checking && (
              <Pressable style={styles.btn} onPress={unlock}><Text style={styles.btnText}>Unlock TripBook</Text></Pressable>
            )}
          </View>
        )}
      </View>
      <Modal visible={!!viewer} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setViewer(null)}>
        <SafeAreaView style={styles.fill} edges={['top', 'bottom']}>
          <View style={styles.bar}>
            <Pressable onPress={() => setViewer(null)} hitSlop={12}><Text style={styles.barBtn}>Done</Text></Pressable>
            <Text style={styles.barTitle} numberOfLines={1}>{viewer?.name}</Text>
            <Pressable onPress={() => viewer && Sharing.shareAsync(viewer.uri)} hitSlop={12}><Text style={styles.barBtn}>Share</Text></Pressable>
          </View>
          {viewer && <WebView source={{ uri: viewer.uri }} originWhitelist={['*']} allowingReadAccessToURL={FS.cacheDirectory} allowFileAccess style={styles.fill} />}
        </SafeAreaView>
      </Modal>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#fff' },
  lock: { ...StyleSheet.absoluteFillObject, backgroundColor: '#f7f5f0', alignItems: 'center', justifyContent: 'center' },
  btn: { borderWidth: 1, borderColor: '#ddd8cc', borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10 },
  btnText: { color: '#555', fontSize: 15, fontWeight: '600' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#ddd' },
  barBtn: { color: '#2f6fde', fontSize: 16, fontWeight: '600' },
  barTitle: { flex: 1, textAlign: 'center', marginHorizontal: 12, fontWeight: '600', color: '#1c2430' },
});
