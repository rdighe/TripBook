// Earlier versions of the app kept the sign-in in the web page's storage (origin tripbook.rohandighe1.workers.dev).
// Once, read it from there so people who were signed in stay signed in.
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SERVER } from '../lib/api';
import { saveSession } from '../lib/session';
import { kv } from '../lib/storage';

export function SessionMigration({ onDone }: { onDone: () => void }) {
  const html = `<script>try{window.ReactNativeWebView.postMessage(JSON.stringify({s:localStorage.getItem('tb:session'),t:localStorage.getItem('tb:theme')}))}catch(e){window.ReactNativeWebView.postMessage('{}')}</script>`;
  return (
    <View style={{ width: 1, height: 1, position: 'absolute', opacity: 0 }} pointerEvents="none">
      <WebView source={{ html, baseUrl: SERVER + '/' }} originWhitelist={['*']} javaScriptEnabled domStorageEnabled
        onMessage={async e => {
          kv.set('tb:migrated', true);
          try { const { s } = JSON.parse(e.nativeEvent.data); const v = s && JSON.parse(s); if (v?.token) await saveSession({ token: v.token, email: v.email, name: v.name }); } catch {}
          onDone();
        }}
        onError={() => { kv.set('tb:migrated', true); onDone(); }} />
    </View>
  );
}
