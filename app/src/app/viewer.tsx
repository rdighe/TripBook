// A ticket, PDF or photo from the trip, full screen, with Share.
import * as Sharing from 'expo-sharing';
import { router, useLocalSearchParams } from 'expo-router';
import * as FS from 'expo-file-system/legacy';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { WebView } from 'react-native-webview';
import { useColors } from '../lib/theme';

export default function Viewer() {
  const c = useColors(), { uri, name } = useLocalSearchParams<{ uri: string; name: string }>();
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <View style={[st.bar, { borderColor: c.line }]}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Text style={[st.btn, { color: c.blue }]}>Done</Text></Pressable>
        <Text style={[st.title, { color: c.ink }]} numberOfLines={1}>{name}</Text>
        <Pressable onPress={() => Sharing.shareAsync(uri)} hitSlop={12}><Text style={[st.btn, { color: c.blue }]}>Share</Text></Pressable>
      </View>
      <WebView source={{ uri }} originWhitelist={['*']} allowingReadAccessToURL={FS.documentDirectory || undefined} allowFileAccess style={{ flex: 1 }} />
    </View>
  );
}
const st = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  btn: { fontSize: 17, fontWeight: '600' },
  title: { flex: 1, textAlign: 'center', marginHorizontal: 12, fontWeight: '700', fontSize: 16 },
});
