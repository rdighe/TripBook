// What only the phone does: Google and Apple sign-in, local reminders, and opening or sharing trip files.
import * as AppleAuthentication from 'expo-apple-authentication';
import * as FS from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import * as WebBrowser from 'expo-web-browser';
import { router } from 'expo-router';
import { Platform } from 'react-native';
import { SERVER, authHeader } from './api';
import type { Session } from './session';

const AUTH_RETURN = 'tripbook://auth';

/** Google: the server runs the OAuth flow in the system browser, starting at foodscape.blog (so iOS and Google name
 *  that site), and returns to tripbook://auth#token=… (server/auth.js). null if cancelled. */
export async function signInGoogle(): Promise<Session | null> {
  const res = await WebBrowser.openAuthSessionAsync(`https://foodscape.blog/travel/signin/?redirect=${encodeURIComponent(AUTH_RETURN)}`, AUTH_RETURN);
  if (res.type !== 'success') return null;
  const p = new URLSearchParams(res.url.split('#')[1] || '');
  if (!p.get('token')) throw new Error(p.get('error') || 'Sign-in failed; try again');
  return { token: p.get('token')!, email: p.get('email') || '', name: p.get('name') || '' };
}
/** Apple: the native sheet, then the server checks Apple's token and returns a TripBook session. */
export async function signInApple(): Promise<Session | null> {
  if (Platform.OS !== 'ios') return null;
  let c;
  try { c = await AppleAuthentication.signInAsync({ requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL, AppleAuthentication.AppleAuthenticationScope.FULL_NAME] }); }
  catch (e: any) { if (e?.code === 'ERR_REQUEST_CANCELED') return null; throw e; }
  if (!c.identityToken) throw new Error('Apple sign-in failed; try again');
  const r = await fetch(`${SERVER}/api/auth/apple`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identityToken: c.identityToken, givenName: c.fullName?.givenName || '' }) });
  const b = await r.json().catch(() => null);
  if (!r.ok || !b?.token) throw new Error(b?.error || 'Apple sign-in failed; try again');
  return b;
}

/** Replace the scheduled reminders with these (iOS keeps 64 pending; the soonest 60 are kept). */
export async function scheduleReminders(items: { id: string; at: number; title: string; body: string }[]) {
  const perm = await Notifications.getPermissionsAsync();
  let granted = perm.granted;
  if (!granted && perm.canAskAgain) granted = (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) return;
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const r of items.filter(r => r.at > Date.now()).slice(0, 60)) {
    await Notifications.scheduleNotificationAsync({ identifier: r.id, content: { title: r.title, body: r.body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(r.at) } });
  }
}

const safeName = (n: string) => String(n || 'file').replace(/[^\w .()-]+/g, '').slice(0, 80) || 'file';
/** A trip file or ticket, downloaded once and kept for offline use (cache directory, named by its path on the server). */
export async function cachedFile(path: string, name: string) {
  const dir = FS.documentDirectory + 'files/';
  await FS.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
  const uri = dir + path.replace(/[^\w]+/g, '_') + '-' + safeName(name);
  if ((await FS.getInfoAsync(uri)).exists) return uri;
  const r = await FS.downloadAsync(SERVER + path, uri, { headers: { Authorization: authHeader() } });
  if (r.status !== 200) { await FS.deleteAsync(uri, { idempotent: true }); throw new Error('Couldn’t open that file'); }
  return uri;
}
/** Open a trip file: PDFs, images and text in the viewer, anything else in the share sheet. */
export async function openFile(path: string, name: string, mime = '') {
  const uri = await cachedFile(path, name);
  if (/pdf|image|text/.test(mime) || /\.(pdf|png|jpe?g|gif|heic|txt)$/i.test(name)) router.push({ pathname: '/viewer', params: { uri, name } });
  else await Sharing.shareAsync(uri, { mimeType: mime || undefined });
}
export async function writeTemp(name: string, text: string) {
  const uri = (FS.cacheDirectory || '') + Date.now() + '-' + safeName(name);
  await FS.writeAsStringAsync(uri, text);
  return uri;
}
