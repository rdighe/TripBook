// The signed-in account. The token is TripBook's own (server/auth.js), kept in the Keychain. Older versions of the app
// kept it in the web page's storage: src/components/SessionMigration.tsx carries it over once.
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
// The browser preview (expo export -p web) keeps it in localStorage instead of the Keychain.
const store = Platform.OS === 'web'
  ? { getItemAsync: async (k: string) => localStorage.getItem(k), setItemAsync: async (k: string, v: string) => localStorage.setItem(k, v), deleteItemAsync: async (k: string) => localStorage.removeItem(k) }
  : SecureStore;

export type Session = { token: string; email?: string; name?: string };
const KEY = 'tb.session';
let current: Session | null = null, loaded = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());

export async function loadSession() {
  if (loaded) return current;
  try { const v = await store.getItemAsync(KEY); current = v ? JSON.parse(v) : null; } catch { current = null; }
  // Development builds only (screenshots against a local server): start signed in as EXPO_PUBLIC_DEMO_TOKEN.
  if (__DEV__ && process.env.EXPO_PUBLIC_DEMO_TOKEN) current = { token: process.env.EXPO_PUBLIC_DEMO_TOKEN, email: 'demo@tripbook.local', name: 'Alex Morgan' };
  loaded = true; emit(); return current;
}
export async function saveSession(s: Session | null) {
  current = s; loaded = true;
  try { if (s) await store.setItemAsync(KEY, JSON.stringify(s)); else await store.deleteItemAsync(KEY); } catch {}
  emit();
}
export const getSession = () => current;
export const sessionLoaded = () => loaded;
export function useSession() {
  return useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => (loaded ? current : undefined));
}
