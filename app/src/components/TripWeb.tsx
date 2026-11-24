// Screens that aren't native yet: the bundled TripBook web page (web/, built into app/web/bundle.js), opened on one
// trip view with ?embed=1 so it hides its own tab bar (web/app.js EMBED). It shares this phone's sign-in, syncs with
// tripmates on its own, and asks the app for what only the phone does (share sheet, opening files).
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { router } from 'expo-router';
import { useMemo, useRef } from 'react';
import { Linking, Share, View } from 'react-native';
import { WebView } from 'react-native-webview';
import html from '../../web/bundle';
import { SERVER } from '../lib/api';
import { getSession } from '../lib/session';
import { useColors } from '../lib/theme';
import { tripStore } from '../lib/useTrip';

const safeName = (n: string) => String(n || 'file').replace(/[^\w .()-]+/g, '').slice(0, 80) || 'file';

export function TripWeb({ id, view = 'overview', open }: { id: string; view?: string; open?: [string, ...(string | number)[]] }) {
  const c = useColors(), web = useRef<any>(null);
  const base = `${SERVER}/?trip=${id}&embed=1#${view}`;
  // The page reads its session from localStorage, so hand it this phone's before it starts.
  const before = useMemo(() => {
    const s = getSession();
    return `try { localStorage.setItem('tb:session', ${JSON.stringify(JSON.stringify(s ? { token: s.token, email: s.email || '', name: s.name || '' } : null))}); } catch (e) {} true;`;
  }, []);
  const opened = useRef(false);

  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <WebView ref={web} source={{ html, baseUrl: base }} originWhitelist={['*']} javaScriptEnabled domStorageEnabled
        injectedJavaScriptBeforeContentLoaded={before}
        onLoadEnd={() => {
          if (!open || opened.current) return; opened.current = true;
          const args = open.map(a => JSON.stringify(a)).join(',');
          web.current?.injectJavaScript(`(function t(n){ if (window.tbOpen) window.tbOpen(${args}); else if (n) setTimeout(function(){ t(n-1); }, 150); })(40); true;`);
        }}
        onMessage={async e => {
          let m: any; try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
          try {
            if (m.type === 'share') await Share.share({ message: m.message, url: m.url, title: m.title });
            if (m.type === 'open' || m.type === 'save') {
              const uri = (FS.cacheDirectory || '') + Date.now() + '-' + safeName(m.name);
              await FS.writeAsStringAsync(uri, m.b64, { encoding: FS.EncodingType.Base64 });
              if (m.type === 'open' && /pdf|image|text/.test(m.mime)) router.push({ pathname: '/viewer', params: { uri, name: m.name } });
              else await Sharing.shareAsync(uri, { mimeType: m.mime, dialogTitle: m.name });
            }
          } catch {}
          tripStore(id).pull(); // whatever changed here reaches the native screens
        }}
        onShouldStartLoadWithRequest={req => {
          const u = req.url || '';
          if (u === base || u.startsWith(`${SERVER}/?trip=${id}`) || /^(about|blob|data):/.test(u)) return true;
          if (u.startsWith(SERVER)) {
            // The page's "back to trips" (or a trip deleted, or left): leave the trip.
            const t = /[?&]trip=([a-f0-9]+)/.exec(u)?.[1];
            if (t && t !== id) router.replace(`/trip/${t}`); else router.dismissTo('/');
            return false;
          }
          Linking.openURL(u).catch(() => {});
          return false;
        }}
        setSupportMultipleWindows={false} allowsInlineMediaPlayback allowsBackForwardNavigationGestures={false}
        style={{ flex: 1, backgroundColor: c.ground }} />
    </View>
  );
}
