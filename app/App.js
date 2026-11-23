// TripBook iOS app: a native shell around the bundled TripBook web app (app/web/bundle.js).
// Native extras: Face ID lock, local reminders, viewing/sharing PDFs and files, opening links in the right app.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Notifications from 'expo-notifications';
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as SplashScreen from 'expo-splash-screen';
import html from './web/bundle';

// The page runs at this origin so storage, crypto and document downloads work. The HTML itself is bundled,
// so the app opens offline. Keep in sync with server/wrangler.toml (the tripbook Worker).
const BASE_URL = 'https://tripbook.rohandighe1.workers.dev/';
const LOCK_AFTER_MS = 60 * 1000; // ask for Face ID again after a minute in the background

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

export default function App() {
  const [locked, setLocked] = useState(false);
  const [checking, setChecking] = useState(true);
  const [viewer, setViewer] = useState(null); // { uri, name }
  const hasTrip = useRef(false);
  const bgAt = useRef(0);

  const unlock = useCallback(async () => {
    const ok = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
    if (!ok) { setLocked(false); return; }
    const res = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock TripBook', fallbackLabel: 'Use passcode' });
    setLocked(!res.success);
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
      if (s === 'background') bgAt.current = Date.now();
      if (s === 'active' && hasTrip.current && bgAt.current && Date.now() - bgAt.current > LOCK_AFTER_MS) { setLocked(true); unlock(); }
    });
    return () => sub.remove();
  }, [unlock]);

  const onMessage = useCallback(async e => {
    let m; try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    try {
      if (m.type === 'unlocked' && !hasTrip.current) { hasTrip.current = true; await FS.writeAsStringAsync(FS.documentDirectory + 'has-trip', '1'); }
      if (m.type === 'reminders' && Array.isArray(m.items)) await scheduleReminders(m.items);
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
      <StatusBar style="dark" />
      <View style={styles.fill}>
        <WebView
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
