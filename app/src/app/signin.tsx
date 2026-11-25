// Sign in: Google (through the system browser) or Apple (native). New accounts land on the waitlist. Under them,
// "App Review sign-in" takes the demo account's email and password (server/auth.js reviewSignIn), so Apple's reviewers
// aren't stuck on the waitlist; it does nothing unless the server has REVIEW_EMAIL and REVIEW_PASSWORD.
import * as AppleAuthentication from 'expo-apple-authentication';
import { SvgXml } from 'react-native-svg';
import { LOGO_SVG_WHITE } from '../components/logoSvg';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { SERVER } from '../lib/api';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteSketch } from '../components/RouteSketch';
import { Icon, tap } from '../components/ui';
import { signInApple, signInGoogle } from '../lib/native';
import { saveSession, type Session } from '../lib/session';
import { useColors, useDark } from '../lib/theme';

export default function SignIn() {
  const c = useColors(), dark = useDark(), insets = useSafeAreaInsets();
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(''), [review, setReview] = useState(false), [email, setEmail] = useState(''), [pass, setPass] = useState('');
  const reviewSignIn = async () => {
    tap(); setMsg(''); setBusy('review');
    try {
      const r = await fetch(`${SERVER}/api/auth/review`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), password: pass }) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok || !b.token) throw new Error(b.error || 'Sign-in failed; try again');
      await saveSession({ token: b.token, email: b.email || '', name: b.name || '' }); router.replace('/');
    } catch (e: any) { setMsg(e.message); }
    setBusy('');
  };
  const go = async (provider: 'google' | 'apple') => {
    tap(); setMsg(''); setBusy(provider);
    try {
      const s: Session | null = provider === 'apple' ? await signInApple() : await signInGoogle();
      if (s) { await saveSession({ token: s.token, email: s.email || '', name: s.name || '' }); router.replace('/'); }
    } catch (e: any) { setMsg(e?.message || "Sign-in didn't finish. Try again."); }
    setBusy('');
  };
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.ground }}>
      <View style={[st.hero, { paddingTop: insets.top + 36, backgroundColor: c.coral }]}>
        <View style={st.sketch} pointerEvents="none">
          <RouteSketch points={[[-33.92, 18.42], [-34.42, 19.24], [-34.06, 20.3], [-34.03, 23.05], [-33.96, 25.6], [-33.44, 25.75], [-32.3, 24.5]]} color="#fff" w={340} h={220} pad={16} fill={c.coral} />
        </View>
        <SvgXml xml={LOGO_SVG_WHITE} width={124} height={74} style={{ marginBottom: 16, marginLeft: -6 }} accessibilityLabel="TripBook" />
        <Text style={st.title}>TripBook</Text>
        <Text style={st.lede}>Plan trips together. Every day, booking and expense in one place.</Text>
      </View>
      <View style={[st.body, { paddingBottom: insets.bottom + 24 }]}>
        <Pressable onPress={() => go('google')} disabled={!!busy} style={({ pressed }) => [st.sso, { backgroundColor: c.paper, borderColor: c.line, opacity: pressed || busy === 'google' ? 0.7 : 1 }]}>
          <Text style={[st.g, { color: c.ink }]}>G</Text><Text style={[st.ssoText, { color: c.ink }]}>Continue with Google</Text>
        </Pressable>
        {Platform.OS === 'ios' && (
          <AppleAuthentication.AppleAuthenticationButton style={{ height: 54, marginTop: 12 }} cornerRadius={27}
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={dark ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
            onPress={() => go('apple')} />
        )}
        <Text style={[st.msg, { color: c.red }]} accessibilityLiveRegion="polite">{msg}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' }}>
          <Icon name="lock.fill" size={12} color={c.ink3} />
          <Text style={{ color: c.ink3, fontSize: 13 }}>Private and invite-only. Only your tripmates see your trips.</Text>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 18, marginTop: 14 }}>
          <Pressable onPress={() => Linking.openURL(PRIVACY_URL)} hitSlop={8}><Text style={{ color: c.ink2, fontSize: 13, fontWeight: '600' }}>Privacy policy</Text></Pressable>
          <Pressable onPress={() => { tap(); setReview(v => !v); }} hitSlop={8} accessibilityState={{ expanded: review }}><Text style={{ color: c.ink2, fontSize: 13, fontWeight: '600' }}>App Review sign-in</Text></Pressable>
        </View>
        {review ? <ScrollView keyboardShouldPersistTaps="handled" style={{ marginTop: 12 }} contentContainerStyle={{ gap: 8 }}>
          <TextInput value={email} onChangeText={setEmail} placeholder="Email" placeholderTextColor={c.ink3} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username"
            style={[st.field, { backgroundColor: c.paper, color: c.ink, borderColor: c.line }]} />
          <TextInput value={pass} onChangeText={setPass} placeholder="Password" placeholderTextColor={c.ink3} secureTextEntry textContentType="password" returnKeyType="go" onSubmitEditing={reviewSignIn}
            style={[st.field, { backgroundColor: c.paper, color: c.ink, borderColor: c.line }]} />
          <Pressable onPress={reviewSignIn} disabled={!!busy || !email || !pass} style={({ pressed }) => [st.sso, { backgroundColor: c.black, borderColor: c.black, opacity: pressed || busy === 'review' || !email || !pass ? 0.6 : 1 }]}>
            <Text style={[st.ssoText, { color: c.onBlack }]}>Sign in</Text>
          </Pressable>
        </ScrollView> : null}
      </View>
    </KeyboardAvoidingView>
  );
}
const PRIVACY_URL = 'https://foodscape.blog/travel/privacy.html';
const st = StyleSheet.create({
  field: { height: 48, borderRadius: 14, paddingHorizontal: 14, fontSize: 16, borderWidth: StyleSheet.hairlineWidth },
  hero: { flex: 1, paddingHorizontal: 28, justifyContent: 'flex-end', paddingBottom: 36, overflow: 'hidden' },
  sketch: { position: 'absolute', top: 90, left: 20, right: 20, height: 240, opacity: 0.4 },
  title: { color: '#fff', fontSize: 40, fontWeight: '800', letterSpacing: -1 },
  lede: { color: 'rgba(255,255,255,.92)', fontSize: 18, lineHeight: 24, marginTop: 8, maxWidth: 320 },
  body: { paddingHorizontal: 24, paddingTop: 28 },
  sso: { height: 54, borderRadius: 27, borderWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  g: { fontSize: 19, fontWeight: '800' },
  ssoText: { fontSize: 17, fontWeight: '700' },
  msg: { minHeight: 22, marginTop: 12, textAlign: 'center', fontWeight: '700' },
});
