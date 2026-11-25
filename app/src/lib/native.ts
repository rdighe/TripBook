// What only the phone does: Google and Apple sign-in, local reminders, and opening or sharing trip files.
import * as AppleAuthentication from 'expo-apple-authentication';
import * as FS from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import * as WebBrowser from 'expo-web-browser';
import { router } from 'expo-router';
import { Alert, Platform } from 'react-native';
import { kv } from './storage';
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
  if (__DEV__ && process.env.EXPO_PUBLIC_DEMO_TOUR) return; // the screenshot tour (lib/demoTour.ts): no permission prompt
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

/* ---------- picking and uploading files ---------- */
export type Picked = { uri: string; name: string; mime: string; size: number };
/** Let the person choose a file (Files) or a photo or screenshot (Photos). null if they cancel. */
export async function pickFile(from: 'files' | 'photos', types: string[] = ['*/*']): Promise<Picked | null> {
  if (from === 'photos') {
    const ImagePicker = await import('expo-image-picker');
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsMultipleSelection: false });
    const a = r.canceled ? null : r.assets?.[0]; if (!a) return null;
    return { uri: a.uri, name: a.fileName || `Photo ${new Date().toISOString().slice(0, 10)}.jpg`, mime: a.mimeType || 'image/jpeg', size: a.fileSize || 0 };
  }
  const DocumentPicker = await import('expo-document-picker');
  const r = await DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple: false });
  const a = r.canceled ? null : r.assets?.[0]; if (!a) return null;
  return { uri: a.uri, name: a.name, mime: a.mimeType || 'application/octet-stream', size: a.size || 0 };
}
async function postFile(path: string, f: Picked) {
  const r = await FS.uploadAsync(SERVER + path, f.uri, { httpMethod: 'POST', uploadType: FS.FileSystemUploadType.BINARY_CONTENT, headers: { Authorization: authHeader(), 'Content-Type': f.mime } });
  let body: any = {}; try { body = JSON.parse(r.body); } catch {}
  if (r.status < 200 || r.status >= 300) throw new Error(body.error || 'Upload failed');
  return body;
}
/** Attach a file to the trip, optionally to a booking (its id) or a stop (stop:<date>:<key>). */
export async function uploadTripFile(tripId: string, f: Picked, res = '') {
  if (f.size > 20e6) throw new Error(`${f.name} is over 20 MB`);
  return postFile(`/api/trips/${tripId}/files?name=${encodeURIComponent(f.name)}&res=${encodeURIComponent(res)}`, f);
}
/** Read a booking confirmation (PDF, saved email or screenshot) with the assistant; returns the bookings it found. */
export async function readConfirmation(tripId: string, f: Picked): Promise<any[]> {
  if (!(await aiConsent())) throw new Error('Reading confirmations uses the TripBook assistant. Agree to share with it to continue.');
  if (f.size > 15e6) throw new Error(`${f.name} is over 15 MB`);
  const mime = /\.eml$/i.test(f.name) ? 'message/rfc822' : f.mime;
  const j = await postFile(`/api/trips/${tripId}/extract?name=${encodeURIComponent(f.name)}`, { ...f, mime });
  if (!j.bookings?.length) throw new Error('No booking details found in that file');
  return j.bookings;
}
/** Hand a generated file (calendar, KML, backup) to the share sheet. */
export async function shareText(name: string, mime: string, text: string) {
  const uri = await writeTemp(name, text);
  await Sharing.shareAsync(uri, { mimeType: mime, dialogTitle: name, UTI: mime === 'text/calendar' ? 'public.calendar-event' : undefined });
}

/** App Store guideline 5.1.2(i): before trip details go to a third-party AI service (Google Gemini), say so and get a
 *  yes. Asked once; the answer is kept on this phone. Declining just cancels what was asked. As web/app.js aiConsent. */
export function aiConsent(): Promise<boolean> {
  if (kv.get('tb:ai-consent', false)) return Promise.resolve(true);
  return new Promise(ok => Alert.alert('Share trip details with Google Gemini?',
    'The TripBook assistant sends your question, a summary of this trip (days, places, bookings and notes) and any confirmation you ask it to read to Google’s Gemini service to answer you. It isn’t used for ads. Nothing is sent unless you agree. The privacy policy has more.',
    [{ text: 'Not now', style: 'cancel', onPress: () => ok(false) }, { text: 'Agree', onPress: () => { kv.set('tb:ai-consent', true); ok(true); } }]));
}
